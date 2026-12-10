/*
 * BolerForAd — фоновый скрипт.
 *  - сетевая фильтрация (webRequest, blocking);
 *  - вырезание рекламы из ответов плеера YouTube (filterResponseData — только Firefox);
 *  - закрытие вкладок-попандеров и блокировка редиректов на рекламные домены;
 *  - вставка CSS скрытия элементов (tabs.insertCSS, cssOrigin: 'user');
 *  - счётчики (вкладка / домен / сессия) и бейдж на иконке.
 */
'use strict';

const api = browser;
const E = BFAEngine;
const S = BFAStorage;

const DEBUG = false;
const log = (...a) => DEBUG && console.log('[BolerForAd]', ...a);

// ---------------------------------------------------------------------------
// Состояние
// ---------------------------------------------------------------------------

let settings = S.normalize(null);
/** siteKey доменов, автоматически распознанных как киносайты (на время сессии). */
const detected = new Set();

/**
 * Кэш классификации сайта верхнего уровня: на странице киносайта сотни запросов
 * относятся к одному и тому же хосту, а classifyTop проходит по профилям и режимам.
 * Сбрасывается при изменении настроек и автоопределении.
 */
const topCache = new Map();
function classify(host) {
  let c = topCache.get(host);
  if (!c) {
    if (topCache.size > 500) topCache.clear();
    c = E.classifyTop(host, settings, detected);
    topCache.set(host, c);
  }
  return c;
}

function applySettings(s) {
  settings = s;
  topCache.clear();
  for (const id of tabs.keys()) scheduleBadge(id);
}

const ready = S.getSettings().then(applySettings);
S.onSettingsChanged(applySettings);

/** tabId → { url, host, counts, created, opener, navigated, lastUserLink } */
const tabs = new Map();
/** host → timestamp, до которого разрешён переход (кнопка «Всё равно открыть»). */
const allowOnce = new Map();
/** Счётчики за сессию браузера. */
const session = S.emptyCounts();
/** Постоянная статистика по доменам. */
let stats = { domains: {} };
let statsDirty = false;
let statsTimer = null;

S.getStats().then((s) => {
  // Слияние с тем, что успели насчитать до загрузки.
  for (const [k, v] of Object.entries(stats.domains)) {
    const cur = s.domains[k] || S.emptyCounts();
    for (const f of Object.keys(v)) cur[f] = (cur[f] || 0) + v[f];
    s.domains[k] = cur;
  }
  stats = s;
});

function tabInfo(tabId) {
  let t = tabs.get(tabId);
  if (!t) {
    t = { url: '', host: '', counts: S.emptyCounts(), created: 0, opener: null, navigated: false, lastUserLink: null };
    tabs.set(tabId, t);
  }
  return t;
}

function setTabUrl(tabId, url) {
  const t = tabInfo(tabId);
  const host = E.hostOf(url);
  if (host !== t.host) {
    // Новый сайт во вкладке — счётчик «текущей вкладки» начинается заново.
    t.counts = S.emptyCounts();
    scheduleBadge(tabId);
  }
  t.url = url;
  t.host = host;
}

api.tabs.query({}).then((list) => {
  for (const tab of list) {
    const t = tabInfo(tab.id);
    t.url = tab.url || '';
    t.host = E.hostOf(t.url);
    t.navigated = true;
  }
}).catch(() => {});

api.tabs.onCreated.addListener((tab) => {
  const t = tabInfo(tab.id);
  t.created = Date.now();
  t.opener = typeof tab.openerTabId === 'number' ? tab.openerTabId : null;
  t.navigated = false;
});

api.tabs.onUpdated.addListener((tabId, change) => {
  if (change.url) setTabUrl(tabId, change.url);
});

api.tabs.onRemoved.addListener((tabId) => {
  tabs.delete(tabId);
  badgeTimers.delete(tabId);
});

// ---------------------------------------------------------------------------
// Счётчики и бейдж
// ---------------------------------------------------------------------------

const badgeTimers = new Map();

/** Допустимые виды счётчиков. Проверка через Set, а не `kind in session`:
 *  иначе ключи вроде "constructor" из Object.prototype проходили бы проверку. */
const COUNT_KINDS = new Set(Object.keys(S.emptyCounts()));

function addCount(tabId, kind, n) {
  if (!n || !COUNT_KINDS.has(kind)) return;
  session[kind] += n;
  if (tabId == null || tabId < 0) return;
  const t = tabInfo(tabId);
  t.counts[kind] += n;
  const key = E.siteKey(t.host);
  if (key) {
    const d = stats.domains[key] || (stats.domains[key] = S.emptyCounts());
    d[kind] = (d[kind] || 0) + n;
    statsDirty = true;
    scheduleStatsSave();
  }
  scheduleBadge(tabId);
}

function scheduleStatsSave() {
  if (statsTimer) return;
  statsTimer = setTimeout(() => {
    statsTimer = null;
    if (!statsDirty) return;
    statsDirty = false;
    trimStats();
    S.saveStats(stats);
  }, 3000);
}

function trimStats(max = 300) {
  const entries = Object.entries(stats.domains);
  if (entries.length <= max) return;
  const total = (c) => c.requests + c.elements + c.popups + c.ads;
  entries.sort((a, b) => total(b[1]) - total(a[1]));
  stats.domains = Object.fromEntries(entries.slice(0, max));
}

function formatBadge(n) {
  if (!n) return '';
  if (n < 1000) return String(n);
  if (n < 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return Math.floor(n / 1000) + 'k';
}

function scheduleBadge(tabId) {
  if (badgeTimers.has(tabId)) return;
  badgeTimers.set(tabId, setTimeout(() => {
    badgeTimers.delete(tabId);
    const t = tabs.get(tabId);
    if (!t) return;
    const c = t.counts;
    const text = settings.enabled ? formatBadge(c.requests + c.elements + c.popups + c.ads) : '';
    badge('setBadgeText', { tabId, text });
  }, 400));
}

/**
 * Безопасный вызов API бейджа. В Firefox для Android часть методов browserAction
 * может отсутствовать: прямой вызов бросил бы TypeError и остановил бы весь background.
 */
function badge(method, details) {
  const ba = api.browserAction;
  if (!ba || typeof ba[method] !== 'function') return;
  try {
    const r = ba[method](details);
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch (_) { /* метод не поддерживается на этой платформе */ }
}

badge('setBadgeBackgroundColor', { color: '#d92d3a' });
badge('setBadgeTextColor', { color: '#ffffff' });

// ---------------------------------------------------------------------------
// Сетевая фильтрация
// ---------------------------------------------------------------------------

/** Хост документа верхнего уровня, к которому относится запрос. */
function topHostOf(d) {
  if (d.type === 'main_frame') return E.hostOf(d.url);
  const fa = d.frameAncestors;
  if (Array.isArray(fa) && fa.length) return E.hostOf(fa[fa.length - 1].url);
  if (d.frameId === 0 && d.documentUrl) return E.hostOf(d.documentUrl);
  if (d.tabId >= 0) {
    const t = tabs.get(d.tabId);
    if (t && t.host) return t.host;
  }
  return E.hostOf(d.documentUrl || d.originUrl || '');
}

const EXT_ORIGIN = api.runtime.getURL('');

function onBeforeRequest(d) {
  if (!settings.enabled) return undefined;
  if (d.originUrl && d.originUrl.startsWith(EXT_ORIGIN)) return undefined;
  if (d.type === 'main_frame') return handleMainFrame(d);

  const top = classify(topHostOf(d));
  if (top.whitelisted) return undefined; // быстрый выход: белый список без разбора URL
  const verdict = E.checkRequest({ url: d.url, type: d.type, top }, settings, detected);
  if (!verdict) return undefined;
  addCount(d.tabId, 'requests', 1);
  log('blocked', d.type, d.url, verdict);
  return { cancel: true };
}

function handleMainFrame(d) {
  const tabId = d.tabId;
  if (tabId < 0) return undefined;
  const host = E.hostOf(d.url);
  if (!host) return undefined;
  const t = tabInfo(tabId);

  // 1) Свежая вкладка, открытая киносайтом без клика пользователя по ссылке → попандер.
  if (settings.closePopunders && settings.movies && !t.navigated && t.opener != null &&
      Date.now() - t.created < 5000) {
    const op = tabs.get(t.opener);
    if (op && op.host) {
      const opTop = classify(op.host);
      if (!opTop.whitelisted && opTop.kind === 'movies') {
        const link = op.lastUserLink;
        const userClicked = link && Date.now() - link.ts < 4000 && E.sameSite(link.host, host);
        const own = E.sameSite(host, op.host) || E.isPlayerHost(host);
        if (!userClicked && !own) {
          log('popunder closed', d.url);
          addCount(t.opener, 'popups', 1);
          api.tabs.remove(tabId).catch(() => {});
          return { cancel: true };
        }
      }
    }
  }
  t.navigated = true;

  // 2) Переход/редирект на рекламный домен в основной вкладке.
  const until = allowOnce.get(host);
  if (until && until > Date.now()) {
    setTabUrl(tabId, d.url);
    return undefined;
  }
  if ((settings.movies || settings.generalNetwork) && E.isAdHost(host)) {
    const prev = classify(t.host);
    if (!prev.whitelisted) {
      addCount(tabId, 'requests', 1);
      log('ad navigation blocked', d.url);
      return { redirectUrl: api.runtime.getURL('pages/blocked.html') + '?url=' + encodeURIComponent(d.url) };
    }
  }

  setTabUrl(tabId, d.url);
  return undefined;
}

api.webRequest.onBeforeRequest.addListener(onBeforeRequest, { urls: ['<all_urls>'] }, ['blocking']);

// ---------------------------------------------------------------------------
// YouTube: вырезание рекламы из ответов плеера (Firefox filterResponseData)
// ---------------------------------------------------------------------------

const YT_AD_KEYS = E.rules.youtube.playerAdKeys;

function onYouTubePlayerRequest(d) {
  if (!settings.enabled || !settings.youtube || !settings.ytStripPlayerAds) return undefined;
  if (d.method && d.method !== 'POST' && d.method !== 'GET') return undefined;
  if (/\/ad_break/.test(d.url)) return undefined;
  const top = classify(topHostOf(d));
  if (top.whitelisted) return undefined;
  if (typeof api.webRequest.filterResponseData !== 'function') return undefined;

  let filter;
  try {
    filter = api.webRequest.filterResponseData(d.requestId);
  } catch (_) {
    return undefined;
  }
  const chunks = [];
  filter.ondata = (e) => chunks.push(e.data);
  filter.onstop = () => {
    let out = null;
    try {
      const dec = new TextDecoder('utf-8');
      let text = '';
      for (const c of chunks) text += dec.decode(c, { stream: true });
      text += dec.decode();
      const prefix = text.startsWith(")]}'") ? ")]}'" : '';
      const json = JSON.parse(prefix ? text.slice(prefix.length) : text);
      if (E.pruneAds(json, YT_AD_KEYS) > 0) {
        out = new TextEncoder().encode(prefix + JSON.stringify(json));
        addCount(d.tabId, 'ads', 1);
        log('pruned player response', d.url);
      }
    } catch (_) {
      out = null; // не JSON (например, protobuf) — отдаём ответ как есть
    }
    try {
      if (out) filter.write(out);
      else for (const c of chunks) filter.write(c);
    } catch (_) { /* фильтр мог быть закрыт */ }
    try {
      filter.close();
    } catch (_) { /* noop */ }
  };
  filter.onerror = () => {
    try {
      filter.disconnect();
    } catch (_) { /* noop */ }
  };
  return undefined;
}

api.webRequest.onBeforeRequest.addListener(
  onYouTubePlayerRequest,
  { urls: E.rules.youtube.responseFilterUrls, types: ['xmlhttprequest'] },
  ['blocking']
);

// ---------------------------------------------------------------------------
// Киноплееры: вырезание preroll/midroll из HTML iframe плеера (filterResponseData)
// ---------------------------------------------------------------------------
// Плеер (например cinemar.cc на uakinogo.io) получает список VAST-реклам прямо в HTML:
//   Cinemar({..., "preroll":[["[adera]https://…", …]], "midroll":[{"time":"40%","vast":[…]}]})
// Домены рекламных сетей постоянно меняются, поэтому надёжнее убрать сам список:
// для плеера пустое значение означает «реклама выключена».

const PLAYER_AD_KEYS = E.rules.playerConfigAdKeys;
const PLAYER_AD_HINT = new RegExp(PLAYER_AD_KEYS.join('|'));

function onPlayerFrameRequest(d) {
  if (!settings.enabled || !settings.movies) return undefined;
  if (typeof api.webRequest.filterResponseData !== 'function') return undefined;
  if (!E.isPlayerHost(E.hostOf(d.url))) return undefined;
  const top = classify(topHostOf(d));
  if (top.whitelisted || top.kind !== 'movies') return undefined;

  let filter;
  try {
    filter = api.webRequest.filterResponseData(d.requestId);
  } catch (_) {
    return undefined;
  }
  const chunks = [];
  filter.ondata = (e) => chunks.push(e.data);
  filter.onstop = () => {
    let out = null;
    try {
      // fatal: true — если страница не в UTF-8, ничего не трогаем, чтобы не испортить текст.
      const dec = new TextDecoder('utf-8', { fatal: true });
      let text = '';
      for (const c of chunks) text += dec.decode(c, { stream: true });
      text += dec.decode();
      if (PLAYER_AD_HINT.test(text)) {
        const res = E.stripPlayerConfigAds(text, PLAYER_AD_KEYS);
        if (res.n > 0) {
          out = new TextEncoder().encode(res.text);
          addCount(d.tabId, 'ads', res.n);
          log('player ads stripped', d.url, res.n);
        }
      }
    } catch (_) {
      out = null;
    }
    try {
      if (out) filter.write(out);
      else for (const c of chunks) filter.write(c);
    } catch (_) { /* noop */ }
    try {
      filter.close();
    } catch (_) { /* noop */ }
  };
  filter.onerror = () => {
    try {
      filter.disconnect();
    } catch (_) { /* noop */ }
  };
  return undefined;
}

api.webRequest.onBeforeRequest.addListener(
  onPlayerFrameRequest,
  { urls: ['<all_urls>'], types: ['sub_frame'] },
  ['blocking']
);

// ---------------------------------------------------------------------------
// Сообщения от content scripts, popup и страницы блокировки
// ---------------------------------------------------------------------------

function isExtensionPage(sender) {
  return !!sender && typeof sender.url === 'string' && sender.url.startsWith(EXT_ORIGIN);
}

function cssDetails(scope, prot, sender) {
  return {
    code: E.buildCss(scope, prot.profileId, sender.frameId === 0),
    frameId: sender.frameId,
    cssOrigin: 'user',
    matchAboutBlank: true
  };
}

async function getState(msg, sender) {
  await ready;
  const tab = sender.tab;
  if (!tab) return { active: false, reason: 'no-tab' };
  const scope = msg.scope === 'youtube' ? 'youtube' : 'movies';
  const topHost = E.hostOf(tab.url || '');
  const frameHost = E.hostOf(sender.url || '');
  const prot = E.protectionFor(scope, topHost, frameHost, settings, detected);

  let cssApplied = false;
  if (prot.active && msg.wantCSS) {
    const details = { ...cssDetails(scope, prot, sender), runAt: 'document_start' };
    if (details.code) {
      cssApplied = true;
      api.tabs.insertCSS(tab.id, details).catch((e) => log('insertCSS failed', e));
    }
  }
  return {
    ...prot,
    cssApplied,
    topHost,
    isTopFrame: sender.frameId === 0,
    options: { antiPause: settings.antiPause, strip: settings.ytStripPlayerAds }
  };
}

async function removeCss(msg, sender) {
  const tab = sender.tab;
  if (!tab) return false;
  const scope = msg.scope === 'youtube' ? 'youtube' : 'movies';
  // Тот же profileId, что и при вставке (classifyTop → findProfile), — иначе removeCSS не найдёт стиль.
  const profile = E.findProfile(E.hostOf(tab.url || ''));
  const prot = { profileId: profile ? profile.id : null };
  try {
    await api.tabs.removeCSS(tab.id, cssDetails(scope, prot, sender));
  } catch (_) { /* CSS мог быть не вставлен */ }
  return true;
}

function popupInfo(tabId) {
  const t = tabs.get(tabId) || tabInfo(tabId);
  const top = classify(t.host);
  const profile = E.getProfile(top.profileId);
  const prot = E.protectionFor(top.kind === 'youtube' ? 'youtube' : 'movies', t.host, t.host, settings, detected);
  return {
    host: t.host,
    key: top.key,
    kind: top.kind,
    mode: top.mode,
    whitelisted: top.whitelisted,
    known: top.known,
    detected: top.detected,
    profileName: profile ? profile.name : null,
    active: prot.active || (top.kind === 'general' && settings.enabled && settings.generalNetwork && !top.whitelisted),
    tab: { ...t.counts },
    domain: { ...S.emptyCounts(), ...(stats.domains[top.key] || {}) },
    session: { ...session }
  };
}

api.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg.type !== 'string') return undefined;
  switch (msg.type) {
    case 'getState':
      return getState(msg, sender);

    case 'removeCSS':
      return removeCss(msg, sender);

    case 'count': {
      if (!sender.tab || !msg.counts) return undefined;
      for (const [k, v] of Object.entries(msg.counts)) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0 && n < 10000) addCount(sender.tab.id, k, Math.floor(n));
      }
      return undefined;
    }

    case 'userLink': {
      // Пользователь сам кликнул по внешней ссылке — новая вкладка не попандер.
      if (!sender.tab) return undefined;
      const host = E.hostOf(String(msg.href || ''));
      if (host) tabInfo(sender.tab.id).lastUserLink = { host, ts: Date.now() };
      return undefined;
    }

    case 'detectMovie': {
      if (!sender.tab || sender.frameId !== 0) return undefined;
      if (!settings.autoDetect || !settings.movies) return Promise.resolve(false);
      const key = E.siteKey(E.hostOf(sender.tab.url || ''));
      if (!key || E.isYouTubeHost(key)) return Promise.resolve(false);
      detected.add(key);
      topCache.clear();
      log('movie site detected', key, msg.evidence);
      return Promise.resolve(true);
    }

    case 'popupInfo':
      if (!isExtensionPage(sender)) return undefined;
      return ready.then(() => popupInfo(msg.tabId));

    case 'resetStats': {
      if (!isExtensionPage(sender)) return undefined;
      if (msg.all) {
        for (const k of Object.keys(session)) session[k] = 0;
        stats = { domains: {} };
        for (const [id, t] of tabs) {
          t.counts = S.emptyCounts();
          scheduleBadge(id);
        }
      } else {
        const t = tabs.get(msg.tabId);
        if (t) {
          t.counts = S.emptyCounts();
          delete stats.domains[E.siteKey(t.host)];
          scheduleBadge(msg.tabId);
        }
      }
      statsDirty = true;
      scheduleStatsSave();
      return Promise.resolve(true);
    }

    case 'allowOnce': {
      if (!isExtensionPage(sender)) return undefined;
      const host = E.hostOf(String(msg.url || ''));
      if (host) allowOnce.set(host, Date.now() + 60000);
      return Promise.resolve(!!host);
    }

    default:
      return undefined;
  }
});
