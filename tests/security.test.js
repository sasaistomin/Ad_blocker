'use strict';
/*
 * Security — безопасность и приватность:
 *  - статический анализ: нет eval / innerHTML / удалённого кода / телеметрии;
 *  - минимальные права и строгий CSP в manifest.json;
 *  - привилегированные сообщения нельзя подделать из content script;
 *  - устойчивость к вредным входным данным (javascript:-URL, XSS, prototype pollution, ReDoS);
 *  - (в Firefox) XSS в popup и на странице блокировки.
 * Запуск: npm run test:security
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { read, manifest, extensionJsFiles, loadEngine } = require('./helpers/env');
const { createBackground } = require('./helpers/background');
const { launch, skipReason } = require('./helpers/firefox');
const { popupPage, blockedPage } = require('./helpers/pages');
const { INFO } = require('./helpers/fixtures');

const { E, S } = loadEngine();
const FILM = 'https://uakinogo.io/filmy/1.html';

/** Код без комментариев (грубо, но достаточно для поиска опасных вызовов). */
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');

// ---------------------------------------------------------------------------
describe('статический анализ кода', () => {
  const files = extensionJsFiles().map((f) => [f, stripComments(read(f))]);

  test('SEC-01 нет eval, new Function, строкового setTimeout', () => {
    for (const [f, src] of files) {
      assert.doesNotMatch(src, /\beval\s*\(/, f);
      assert.doesNotMatch(src, /new\s+Function\s*\(/, f);
      assert.doesNotMatch(src, /set(Timeout|Interval)\s*\(\s*['"`]/, f);
    }
  });

  test('SEC-02 нет вставки HTML-строк (innerHTML, outerHTML, insertAdjacentHTML, document.write)', () => {
    for (const [f, src] of files) {
      assert.doesNotMatch(src, /\.(inner|outer)HTML\s*[+]?=/, f);
      assert.doesNotMatch(src, /insertAdjacentHTML|document\.write/, f);
    }
  });

  test('SEC-03 нет сетевых запросов из кода расширения (никакой телеметрии)', () => {
    for (const [f, src] of files) {
      assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|new\s+WebSocket|new\s+EventSource|importScripts/, f);
    }
  });

  test('SEC-04 нет захардкоженных http(s)-адресов, кроме внутренних URL расширения', () => {
    for (const [f, src] of files) {
      if (f === 'common/rules.js') continue; // там домены без схемы и шаблоны
      assert.doesNotMatch(src, /['"`]https?:\/\//, f);
    }
  });

  test('SEC-05 HTML-страницы: нет inline-скриптов, обработчиков on*= и внешних ресурсов', () => {
    for (const page of ['popup/popup.html', 'pages/blocked.html']) {
      const html = read(page);
      assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, page + ': inline <script>');
      assert.doesNotMatch(html, /\son[a-z]+\s*=/i, page + ': inline-обработчик');
      assert.doesNotMatch(html, /(src|href)="(https?:)?\/\//i, page + ': внешний ресурс');
    }
  });
});

// ---------------------------------------------------------------------------
describe('manifest.json', () => {
  const m = manifest();

  test('SEC-06 только необходимые права', () => {
    const allowed = new Set(['storage', 'tabs', 'webRequest', 'webRequestBlocking', '<all_urls>']);
    for (const p of m.permissions) assert.ok(allowed.has(p), 'лишнее право: ' + p);
    for (const p of ['cookies', 'history', 'downloads', 'nativeMessaging', 'management', 'clipboardRead', 'bookmarks', 'webNavigation']) {
      assert.ok(!m.permissions.includes(p), p);
    }
    assert.equal(m.optional_permissions, undefined);
  });

  test('SEC-07 CSP не ослаблен, нет внешних подключений', () => {
    const csp = m.content_security_policy || '';
    assert.doesNotMatch(csp, /unsafe-eval|unsafe-inline|https?:/);
    assert.equal(m.externally_connectable, undefined);
  });

  test('SEC-08 наружу доступна только страница блокировки', () => {
    assert.deepEqual(m.web_accessible_resources, ['pages/blocked.html']);
  });

  test('SEC-09 объявлено отсутствие сбора данных', () => {
    assert.deepEqual(m.browser_specific_settings.gecko.data_collection_permissions.required, ['none']);
  });
});

// ---------------------------------------------------------------------------
describe('сообщения: защита от подделки из content script', () => {
  let bg;
  before(async () => {
    bg = createBackground();
    await bg.flush();
    bg.navigate(1, FILM);
    bg.subresource('https://cdn77.srv224.com/a.js', FILM);
  });

  const evil = () => bg.contentSender('https://evil.example/', 0);

  test('SEC-10 popupInfo / resetStats / allowOnce недоступны страницам', async () => {
    assert.equal(await bg.message({ type: 'popupInfo', tabId: 1 }, evil()), undefined);
    assert.equal(await bg.message({ type: 'resetStats', all: true }, evil()), undefined);
    assert.equal(await bg.message({ type: 'allowOnce', url: 'https://cdn77.srv224.com/' }, evil()), undefined);
    const info = await bg.message({ type: 'popupInfo', tabId: 1 }, bg.extSender);
    assert.equal(info.tab.requests, 1, 'статистика не сброшена');
    // allowOnce не сработал: переход на рекламу всё ещё перехватывается
    assert.match(bg.navigate(1, 'https://cdn77.srv224.com/x').redirectUrl, /^moz-extension:\/\/test-uuid\/pages\/blocked\.html/);
  });

  test('SEC-11 подделка счётчиков: огромные, отрицательные и чужие ключи отбрасываются', async () => {
    const t = await bgFresh();
    await t.message({ type: 'count', counts: { requests: 1e9, elements: -5, popups: 'x', __proto__: 3, constructor: 2, ads: 2.7 } }, t.contentSender(FILM));
    const info = await t.message({ type: 'popupInfo', tabId: 1 }, t.extSender);
    assert.deepEqual({ ...info.tab }, { requests: 0, elements: 0, popups: 0, ads: 2 });
  });

  test('SEC-12 detectMovie из iframe игнорируется (нельзя «назначить» сайт киносайтом из рекламы)', async () => {
    const t = await bgFresh('https://news.example/');
    await t.message({ type: 'detectMovie', evidence: 'player' }, t.contentSender('https://news.example/', 3, 'https://ads.example/'));
    const info = await t.message({ type: 'popupInfo', tabId: 1 }, t.extSender);
    assert.equal(info.kind, 'general');
  });

  test('SEC-13 allowOnce принимает только http(s)', async () => {
    assert.equal(await bg.message({ type: 'allowOnce', url: 'javascript:alert(1)' }, bg.extSender), false);
    assert.equal(await bg.message({ type: 'allowOnce', url: 'data:text/html,x' }, bg.extSender), false);
  });

  test('SEC-14 мусорные сообщения не роняют background', async () => {
    for (const m of [null, undefined, 1, 'x', {}, { type: 1 }, { type: 'nope' }, { type: 'getState' }]) {
      await assert.doesNotReject(async () => bg.message(m, {}));
    }
  });

  async function bgFresh(url = FILM) {
    const b = createBackground();
    await b.flush();
    b.navigate(1, url);
    return b;
  }
});

// ---------------------------------------------------------------------------
describe('вредные входные данные', () => {
  test('SEC-15 hostOf не принимает javascript:, data:, file:, about:', () => {
    for (const u of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'about:blank', 'moz-extension://x/']) {
      assert.equal(E.hostOf(u), '', u);
    }
  });

  test('SEC-16 prototype pollution через siteModes невозможен', () => {
    const raw = JSON.parse('{"siteModes":{"__proto__":{"polluted":"off"},"constructor":"off"},"__proto__":{"enabled":false}}');
    const s = S.normalize(raw);
    assert.equal({}.polluted, undefined);
    assert.equal(Object.prototype.polluted, undefined);
    assert.equal(s.enabled, true);
  });

  test('SEC-17 редирект на страницу блокировки корректно кодирует URL', async () => {
    const bg = createBackground();
    await bg.flush();
    bg.navigate(1, FILM);
    const evil = 'https://cdn77.srv224.com/"><script>alert(1)</script>?a=1&b=2#x';
    const r = bg.navigate(1, evil);
    const u = new URL(r.redirectUrl);
    assert.equal(u.searchParams.get('url'), evil, 'адрес восстанавливается без искажений');
    assert.doesNotMatch(r.redirectUrl, /[<>"]/);
  });

  test('SEC-18 регулярные выражения правил не подвержены ReDoS', () => {
    const { rules } = E;
    const sources = [...rules.commonPatterns, ...rules.moviePatterns, ...rules.youtube.blockPatterns, ...rules.youtube.neverBlock, rules.movies.fakeButtonText];
    const evil = [
      'https://' + 'a.'.repeat(20000) + 'com/' + '/-'.repeat(20000),
      'https://x.com/?' + 'vast'.repeat(20000),
      'https://' + 'agl1'.repeat(10000) + '.x/',
      ' '.repeat(50000) + '▶'
    ];
    for (const src of sources) {
      const re = new RegExp(src, 'i');
      const t = process.hrtime.bigint();
      for (const s of evil) re.test(s);
      const ms = Number(process.hrtime.bigint() - t) / 1e6;
      assert.ok(ms < 100, `${src}: ${ms.toFixed(0)} мс`);
    }
  });

  test('SEC-19 вырезание рекламы из плеера не исполняет и не «оживляет» код', () => {
    const payload = '{"preroll":["</script><script>alert(1)</script>"],"x":"</script>"}';
    const { text } = E.stripPlayerConfigAds(payload, E.rules.playerConfigAdKeys);
    assert.equal(text, '{"preroll":[],"x":"</script>"}');
  });
});

// ---------------------------------------------------------------------------
describe('в браузере (Firefox): XSS и опасные URL', { skip: skipReason() || false }, () => {
  let page;
  before(async () => { page = await launch({ width: 800, height: 700 }); });
  after(async () => { if (page) await page.close(); });

  test('SEC-20 popup показывает вредный host как текст, а не HTML', async () => {
    const xss = '<img src=x onerror="window.__xss=1">.example';
    await page.goto(popupPage({ info: { ...INFO.uakinogo, host: xss, profileName: '<b id=pn>X</b>' } }));
    const r = await page.run(`
      await new Promise((r) => setTimeout(r, 300));
      return { xss: window.__xss || 0, img: document.querySelectorAll('img[src=x]').length,
               bold: !!document.getElementById('pn'), host: document.getElementById('site-host').textContent, errors: __errors };`);
    assert.equal(r.xss, 0);
    assert.equal(r.img, 0);
    assert.equal(r.bold, false);
    assert.equal(r.host, xss);
    assert.deepEqual(r.errors, []);
  });

  test('SEC-21 страница блокировки: javascript:-URL нельзя открыть', async () => {
    await page.goto(blockedPage('javascript:alert(document.domain)'));
    const r = await page.run(`
      const btn = document.getElementById('open');
      btn.click();
      await new Promise((r) => setTimeout(r, 200));
      return { disabled: btn.disabled, calls: __calls, href: location.protocol };`);
    assert.equal(r.disabled, true);
    assert.deepEqual(r.calls, []);
    assert.equal(r.href, 'file:');
  });

  test('SEC-22 страница блокировки: HTML в адресе выводится как текст', async () => {
    const target = 'https://ads.example/<img src=x onerror="window.__xss=1">';
    await page.goto(blockedPage(target));
    const r = await page.run(`
      await new Promise((r) => setTimeout(r, 200));
      return { xss: window.__xss || 0, img: document.querySelectorAll('code img').length,
               text: document.getElementById('url').textContent, disabled: document.getElementById('open').disabled };`);
    assert.equal(r.xss, 0);
    assert.equal(r.img, 0);
    assert.equal(r.text, target);
    assert.equal(r.disabled, false);
  });
});
