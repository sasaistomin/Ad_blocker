'use strict';
/*
 * Имитация WebExtension API Firefox для background/background.js.
 * Позволяет прогонять сетевые запросы, сообщения и события вкладок без браузера.
 */
const vm = require('vm');
const { run, manifest } = require('./env');

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Match pattern WebExtensions → RegExp (упрощённо, достаточно для тестов). */
function patternToRe(p) {
  if (p === '<all_urls>') return /^(https?|wss?|ftp|file|data):/;
  const m = p.match(/^(\*|https?|wss?):\/\/([^/]*)(\/.*)$/);
  if (!m) throw new Error('bad pattern ' + p);
  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  const scheme = m[1] === '*' ? '(https?|wss?)' : m[1];
  let host;
  if (m[2] === '*') host = '[^/]+';
  else if (m[2].startsWith('*.')) host = '([^/]*\\.)?' + esc(m[2].slice(2));
  else host = esc(m[2]);
  const pathRe = esc(m[3]).replace(/\*/g, '.*');
  return new RegExp('^' + scheme + '://' + host + pathRe + '$');
}

function createBackground(opts = {}) {
  const listeners = {
    request: [],
    message: [],
    created: [],
    updated: [],
    removed: [],
    storage: []
  };
  const store = clone(opts.storage || {});
  const calls = { insertCSS: [], removeCSS: [], tabsRemoved: [], badge: [], storageSet: [] };
  const filters = [];
  let reqId = 0;

  const fail = (what) => {
    if (opts.fail && opts.fail.includes(what)) throw new Error(what + ' failed (test)');
  };

  const browser = {
    storage: {
      local: {
        async get(key) {
          fail('storage');
          return key in store ? { [key]: clone(store[key]) } : {};
        },
        async set(obj) {
          fail('storage');
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: clone(store[k]), newValue: clone(v) };
            store[k] = clone(v);
          }
          calls.storageSet.push(clone(obj));
          for (const l of listeners.storage) l(changes, 'local');
        }
      },
      onChanged: { addListener: (fn) => listeners.storage.push(fn) }
    },
    webRequest: {
      onBeforeRequest: {
        addListener: (fn, filter, extra) =>
          listeners.request.push({ fn, filter, extra, res: filter.urls.map(patternToRe) })
      },
      filterResponseData: opts.noFilterResponseData ? undefined : (requestId) => {
        const f = {
          requestId,
          written: [],
          closed: false,
          disconnected: false,
          write(d) { this.written.push(Buffer.from(d)); },
          close() { this.closed = true; },
          disconnect() { this.disconnected = true; },
          /** Имитирует приход тела ответа и его завершение. */
          feed(text, chunkSize = 1000) {
            const buf = Buffer.from(text, 'utf8');
            for (let i = 0; i < buf.length; i += chunkSize) {
              const part = buf.subarray(i, i + chunkSize);
              this.ondata({ data: part.buffer.slice(part.byteOffset, part.byteOffset + part.length) });
            }
            this.onstop();
            return Buffer.concat(this.written).toString('utf8');
          }
        };
        filters.push(f);
        return f;
      }
    },
    runtime: {
      getURL: (p) => 'moz-extension://test-uuid/' + p,
      getManifest: () => manifest(),
      onMessage: { addListener: (fn) => listeners.message.push(fn) }
    },
    tabs: {
      query: async () => clone(opts.tabs || []),
      onCreated: { addListener: (fn) => listeners.created.push(fn) },
      onUpdated: { addListener: (fn) => listeners.updated.push(fn) },
      onRemoved: { addListener: (fn) => listeners.removed.push(fn) },
      async insertCSS(tabId, d) {
        fail('insertCSS');
        calls.insertCSS.push({ tabId, ...d });
      },
      async removeCSS(tabId, d) {
        calls.removeCSS.push({ tabId, ...d });
      },
      async remove(tabId) {
        fail('tabsRemove');
        calls.tabsRemoved.push(tabId);
      },
      async reload() {}
    },
    browserAction: {
      setBadgeText: async (d) => calls.badge.push(d),
      setBadgeBackgroundColor: async () => {},
      setBadgeTextColor: async () => {}
    }
  };

  const wrapTimer = (fn) => (cb, ms, ...a) => {
    const t = fn(cb, opts.fastTimers ? 0 : ms, ...a);
    if (t && t.unref) t.unref();
    return t;
  };

  const ctx = vm.createContext({
    browser,
    URL,
    URLSearchParams,
    TextDecoder,
    TextEncoder,
    Promise,
    console: opts.verbose ? console : { log() {}, warn() {}, info() {}, debug() {}, error: console.error },
    setTimeout: wrapTimer(setTimeout),
    setInterval: wrapTimer(setInterval),
    clearTimeout,
    clearInterval
  });

  for (const f of manifest().background.scripts) run(ctx, f);

  const flush = async (n = 3) => {
    for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
  };

  function request(d) {
    const details = {
      requestId: String(++reqId),
      tabId: 1,
      frameId: 0,
      parentFrameId: -1,
      type: 'script',
      method: 'GET',
      frameAncestors: [],
      ...d
    };
    for (const l of listeners.request) {
      if (l.filter.types && !l.filter.types.includes(details.type)) continue;
      if (!l.res.some((re) => re.test(details.url))) continue;
      const r = l.fn(details);
      if (r !== undefined) return r;
    }
    return undefined;
  }

  /** Запрос подресурса страницы `pageUrl` (верхний документ вкладки). */
  function subresource(url, pageUrl, extra = {}) {
    return request({ url, documentUrl: pageUrl, originUrl: pageUrl, ...extra });
  }

  async function message(msg, sender = {}) {
    let res;
    for (const fn of listeners.message) {
      const r = fn(msg, sender);
      if (r !== undefined) res = r;
    }
    return res === undefined ? undefined : await res;
  }

  function createTab(id, opener) {
    for (const fn of listeners.created) fn({ id, openerTabId: opener });
  }

  function navigate(tabId, url) {
    const r = request({ url, tabId, type: 'main_frame' });
    if (!r) for (const fn of listeners.updated) fn(tabId, { url }, { id: tabId, url });
    return r;
  }

  const extSender = { url: 'moz-extension://test-uuid/popup/popup.html' };
  const contentSender = (tabUrl, frameId = 0, frameUrl = tabUrl, tabId = 1) =>
    ({ tab: { id: tabId, url: tabUrl }, frameId, url: frameUrl });

  async function setSettings(patch) {
    const cur = (await browser.storage.local.get('settings')).settings || {};
    await browser.storage.local.set({ settings: { ...ctx.BFAStorage.normalize(cur), ...patch } });
    await flush();
  }

  return {
    ctx,
    browser,
    listeners,
    calls,
    filters,
    store,
    flush,
    request,
    subresource,
    message,
    createTab,
    navigate,
    setSettings,
    extSender,
    contentSender,
    eval: (code) => vm.runInContext(code, ctx)
  };
}

module.exports = { createBackground, patternToRe };
