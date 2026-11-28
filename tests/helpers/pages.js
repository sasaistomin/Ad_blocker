'use strict';
/*
 * Генератор тестовых HTML-страниц для браузерных тестов.
 * Подключает НАСТОЯЩИЕ файлы расширения (по file://) и подменяет browser.* заглушкой,
 * которая записывает вызовы в window.__calls, а ошибки — в window.__errors.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { ROOT, read } = require('./env');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bfa-pages-'));
let counter = 0;

const fileUrl = (rel) => pathToFileURL(path.join(ROOT, rel)).href;
const script = (rel) => `<script src="${fileUrl(rel)}"></script>`;

function write(html) {
  const file = path.join(TMP, `page-${++counter}.html`);
  fs.writeFileSync(file, html);
  return pathToFileURL(file).href;
}

/** Общая часть заглушки: журнал вызовов и ошибок. */
const RECORDER = `
  window.__calls = [];
  window.__errors = [];
  addEventListener('error', (e) => __errors.push('error: ' + e.message));
  addEventListener('unhandledrejection', (e) => __errors.push('unhandled: ' + (e.reason && e.reason.message || e.reason)));
  window.__counts = () => {
    const sum = { requests: 0, elements: 0, popups: 0, ads: 0 };
    for (const c of __calls) if (c.type === 'count') for (const k in c.counts) sum[k] = (sum[k] || 0) + c.counts[k];
    return sum;
  };
`;

/**
 * Страница popup с заглушкой API.
 * @param {object} o.info ответ background на popupInfo
 * @param {object} [o.settings] сохранённые настройки
 * @param {Array}  [o.tabs] результат tabs.query
 */
function popupPage({ info, settings = {}, tabs = [{ id: 1 }] }) {
  const html = read('popup/popup.html');
  const body = html
    .slice(html.indexOf('<body>') + 6, html.indexOf('<script src="../common/rules.js">'))
    .replace(/\.\.\/icons\//g, fileUrl('icons/'));
  return write(`<!doctype html><html lang="ru"><head><meta charset="utf-8">
<link rel="stylesheet" href="${fileUrl('popup/popup.css')}">
<style>*,*::before,*::after{transition:none!important}</style></head><body>
${body}
<script>
${RECORDER}
window.__INFO = ${JSON.stringify(info)};
const __store = { settings: ${JSON.stringify(settings)} };
window.browser = {
  runtime: {
    getManifest: () => ({ version: 'test' }),
    sendMessage: async (m) => { __calls.push(m); return m.type === 'popupInfo' ? window.__INFO : true; }
  },
  tabs: {
    query: async () => ${JSON.stringify(tabs)},
    reload: (id) => __calls.push({ type: 'tabs.reload', id })
  },
  storage: {
    local: {
      get: async (k) => ({ [k]: __store[k] }),
      set: async (o) => { Object.assign(__store, o); __calls.push({ type: 'storage.set', value: JSON.parse(JSON.stringify(o)) }); }
    },
    onChanged: { addListener() {} }
  }
};
window.close = () => __calls.push({ type: 'window.close' });
</script>
${script('common/rules.js')}${script('common/engine.js')}${script('common/storage.js')}${script('popup/popup.js')}
</body></html>`);
}

/** Страница «Переход заблокирован» с параметром ?url=… */
function blockedPage(targetUrl) {
  const html = read('pages/blocked.html')
    .replace('href="blocked.css"', `href="${fileUrl('pages/blocked.css')}"`)
    .replace(/\.\.\/icons\//g, fileUrl('icons/'))
    .replace('<script src="blocked.js"></script>', `<script>
${RECORDER}
window.browser = { runtime: { sendMessage: async (m) => { __calls.push(m); return true; } } };
</script>${script('pages/blocked.js')}`);
  return write(html) + '?url=' + encodeURIComponent(targetUrl);
}

/**
 * Страница с content-скриптом (movies или youtube) и разметкой body.
 * state — ответ background на getState (или null — background «недоступен»).
 */
function contentPage({ kind, body, state, rejectMessages = false, head = '' }) {
  const scripts = kind === 'youtube'
    ? ['common/rules.js', 'common/engine.js', 'content/common.js', 'content/youtube.js']
    : ['common/rules.js', 'common/engine.js', 'content/common.js', 'content/movies.js'];
  return write(`<!doctype html><html lang="ru"><head><meta charset="utf-8">${head}</head><body>
${body}
<script>
${RECORDER}
window.__state = ${JSON.stringify(state)};
window.browser = {
  runtime: {
    sendMessage: async (m) => {
      __calls.push(m);
      ${rejectMessages ? "throw new Error('Could not establish connection. Receiving end does not exist.');" : ''}
      if (m.type === 'getState') return window.__state;
      return true;
    }
  },
  storage: { onChanged: { addListener(fn) { window.__storageListener = fn; } } }
};
</script>
${scripts.map(script).join('')}
</body></html>`);
}

/** Ждёт, пока сработают дебаунс-сканирования content-скрипта. */
const SETTLE = 'await new Promise((r) => setTimeout(r, 1500));';

module.exports = { popupPage, blockedPage, contentPage, fileUrl, SETTLE, TMP };
