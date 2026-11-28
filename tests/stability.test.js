'use strict';
/*
 * Stability — устойчивость и производительность под нагрузкой и при сбоях:
 *  - фаззинг движка случайными URL/данными;
 *  - циклические и огромные объекты;
 *  - отказ storage / filterResponseData / tabs.remove;
 *  - ограниченный рост кэшей и статистики;
 *  - (в Firefox) шторм мутаций DOM, тысячи элементов, «мёртвый» background.
 * Запуск: npm run test:stability
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const { loadEngine, read } = require('./helpers/env');
const { createBackground } = require('./helpers/background');
const { launch, skipReason } = require('./helpers/firefox');
const { contentPage, SETTLE } = require('./helpers/pages');
const { MOVIE_PAGE, YOUTUBE_PAGE, STATE } = require('./helpers/fixtures');

const { E, S } = loadEngine();
const FILM = 'https://uakinogo.io/filmy/1.html';

/** Детерминированный ГПСЧ, чтобы падения воспроизводились. */
function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 0x100000000;
  };
}
const ms = (t) => Number(process.hrtime.bigint() - t) / 1e6;

// ---------------------------------------------------------------------------
describe('движок под нагрузкой', () => {
  test('STB-01 фаззинг checkRequest: 20 000 случайных URL без исключений, < 1.5 с', () => {
    const r = rng(42);
    const parts = ['http://', 'https://', 'ws://', 'javascript:', 'data:,', '', '//', 'ftp://'];
    const hosts = ['uakinogo.io', 'cdn77.srv224.com', 'youtube.com', 'a..b', '[::1]', '127.0.0.1', 'xn--80ak6aa92e.com', '%00', 'агл007.site', ''];
    const tops = ['uakinogo.io', 'youtube.com', 'example.com', '', null, undefined, 'x'.repeat(300)];
    const s = S.normalize({ siteModes: { 'example.com': 'movie' } });
    const t = process.hrtime.bigint();
    for (let i = 0; i < 20000; i++) {
      const junk = Array.from({ length: Math.floor(r() * 40) }, () => String.fromCharCode(32 + Math.floor(r() * 2000))).join('');
      const url = parts[Math.floor(r() * parts.length)] + hosts[Math.floor(r() * hosts.length)] + '/' + junk;
      const res = E.checkRequest({ url, type: 'script', topHost: tops[Math.floor(r() * tops.length)] }, s);
      assert.ok(res === null || (res && typeof res.rule === 'string'));
    }
    assert.ok(ms(t) < 1500, `${ms(t).toFixed(0)} мс`);
  });

  test('STB-02 фаззинг stripPlayerConfigAds: случайные «конфиги» не роняют функцию', () => {
    const r = rng(7);
    const alphabet = ['preroll', 'midroll', ':', '"', "'", '[', ']', '{', '}', ',', '\\', ' ', 'x', '\n'];
    for (let i = 0; i < 3000; i++) {
      const s = Array.from({ length: Math.floor(r() * 200) }, () => alphabet[Math.floor(r() * alphabet.length)]).join('');
      const res = E.stripPlayerConfigAds(s, E.rules.playerConfigAdKeys);
      assert.equal(typeof res.text, 'string');
      assert.ok(res.text.length <= s.length);
    }
  });

  test('STB-03 pruneAds: циклические ссылки и глубокая вложенность завершаются', () => {
    const a = { adPlacements: [1] };
    a.playerResponse = a;
    a.response = { response: { response: a } };
    const arr = [];
    arr.push(arr, a);
    assert.doesNotThrow(() => E.pruneAds(a, E.rules.youtube.playerAdKeys));
    assert.doesNotThrow(() => E.pruneAds(arr, E.rules.youtube.playerAdKeys));
    let deep = {};
    const root = deep;
    for (let i = 0; i < 10000; i++) deep = deep.playerResponse = {};
    assert.doesNotThrow(() => E.pruneAds(root, E.rules.youtube.playerAdKeys));
  });

  test('STB-04 огромный ответ плеера YouTube (5 МБ) обрабатывается < 1 с', async () => {
    const bg = createBackground();
    await bg.flush();
    bg.navigate(1, 'https://www.youtube.com/watch?v=x');
    bg.request({ url: 'https://www.youtube.com/youtubei/v1/player', type: 'xmlhttprequest', method: 'POST' });
    const big = JSON.stringify({ adPlacements: [1], streamingData: { blob: 'x'.repeat(5 * 1024 * 1024) } });
    const t = process.hrtime.bigint();
    const out = bg.filters.at(-1).feed(big, 64 * 1024);
    assert.ok(ms(t) < 1000, `${ms(t).toFixed(0)} мс`);
    assert.equal(JSON.parse(out).adPlacements, undefined);
  });

  test('STB-05 бинарный ответ (не UTF-8) проходит через фильтр плеера без порчи', async () => {
    const bg = createBackground();
    await bg.flush();
    bg.navigate(1, FILM);
    bg.request({ url: 'https://cinemar.cc/embed/1', type: 'sub_frame', frameAncestors: [{ url: FILM }] });
    const f = bg.filters.at(-1);
    const bin = Buffer.from([0xff, 0xfe, 0x00, 0x70, 0x72, 0x65, 0x72, 0x6f, 0x6c, 0x6c, 0xc3]);
    f.ondata({ data: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length) });
    f.onstop();
    assert.deepEqual(Buffer.concat(f.written), bin);
    assert.ok(f.closed);
  });
});

// ---------------------------------------------------------------------------
describe('background при сбоях API', () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  before(() => process.on('unhandledRejection', onUnhandled));
  after(() => process.off('unhandledRejection', onUnhandled));

  test('STB-06 сломанное хранилище: настройки по умолчанию, блокировка работает', async () => {
    const bg = createBackground({ fail: ['storage'] });
    await bg.flush(5);
    bg.navigate(1, FILM);
    assert.ok(bg.subresource('https://cdn77.srv224.com/a.js', FILM));
  });

  test('STB-07 нет filterResponseData (не Firefox): ничего не падает', async () => {
    const bg = createBackground({ noFilterResponseData: true });
    await bg.flush();
    bg.navigate(1, FILM);
    assert.doesNotThrow(() => bg.request({ url: 'https://cinemar.cc/embed/1', type: 'sub_frame', frameAncestors: [{ url: FILM }] }));
    assert.doesNotThrow(() => bg.request({ url: 'https://www.youtube.com/youtubei/v1/player', type: 'xmlhttprequest' }));
  });

  test('STB-08 tabs.remove и insertCSS отклоняются: нет необработанных промисов', async () => {
    const bg = createBackground({ fail: ['tabsRemove', 'insertCSS'] });
    await bg.flush();
    bg.navigate(1, FILM);
    bg.createTab(5, 1);
    bg.navigate(5, 'https://landing.example/');
    await bg.message({ type: 'getState', scope: 'movies', wantCSS: true }, bg.contentSender(FILM));
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(unhandled, []);
  });

  test('STB-09 статистика не растёт бесконечно: максимум 300 доменов', async () => {
    const bg = createBackground({ fastTimers: true });
    await bg.flush();
    for (let i = 0; i < 1000; i++) {
      bg.navigate(1, `https://kino${i}.example/`);
      await bg.message({ type: 'count', counts: { elements: 1 + (i % 7) } }, bg.contentSender(`https://kino${i}.example/`));
    }
    await new Promise((r) => setTimeout(r, 50));
    const saved = bg.store.stats;
    assert.ok(saved && Object.keys(saved.domains).length <= 300, String(saved && Object.keys(saved.domains).length));
  });

  test('STB-10 100 000 запросов на одной странице обрабатываются < 2 с', async () => {
    const bg = createBackground();
    await bg.flush();
    bg.navigate(1, FILM);
    const t = process.hrtime.bigint();
    for (let i = 0; i < 100000; i++) {
      bg.subresource(i % 3 ? `https://uakinogo.io/uploads/${i}.jpg` : `https://cdn77.srv224.com/${i}.js`, FILM, { type: 'image' });
    }
    assert.ok(ms(t) < 2000, `${ms(t).toFixed(0)} мс`);
  });
});

// ---------------------------------------------------------------------------
describe('планировщик content scripts', () => {
  test('STB-11 1000 вызовов подряд схлопываются в один запуск', async () => {
    const ctx = vm.createContext({ browser: {}, setTimeout, clearTimeout, console });
    vm.runInContext(read('content/common.js'), ctx);
    let runs = 0;
    const schedule = ctx.BFAContent.scheduler(() => runs++, 30, 200);
    for (let i = 0; i < 1000; i++) schedule();
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(runs, 1);
  });

  test('STB-12 maxWait: при непрерывных вызовах функция всё равно запускается', async () => {
    const ctx = vm.createContext({ browser: {}, setTimeout, clearTimeout, console });
    vm.runInContext(read('content/common.js'), ctx);
    let runs = 0;
    const schedule = ctx.BFAContent.scheduler(() => runs++, 50, 150);
    const until = Date.now() + 600;
    while (Date.now() < until) {
      schedule();
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.ok(runs >= 2, 'запусков: ' + runs);
  });
});

// ---------------------------------------------------------------------------
describe('в браузере (Firefox): нагрузка и сбои', { skip: skipReason() || false }, () => {
  let page;
  before(async () => { page = await launch(); });
  after(async () => { if (page) await page.close(); });

  test('STB-13 background недоступен (sendMessage падает): без ошибок на странице', async () => {
    for (const kind of ['movies', 'youtube']) {
      await page.goto(contentPage({ kind, body: kind === 'youtube' ? YOUTUBE_PAGE : MOVIE_PAGE, state: null, rejectMessages: true }));
      const r = await page.run(`${SETTLE} return { errors: __errors, hidden: document.querySelectorAll('[data-bfa-hidden]').length };`);
      assert.deepEqual(r.errors, [], kind);
      assert.equal(r.hidden, 0, 'без ответа background страница не меняется');
    }
  });

  test('STB-14 шторм мутаций: 5000 узлов за 0.5 с → сканирований немного, всё скрыто', async () => {
    await page.goto(contentPage({ kind: 'movies', body: MOVIE_PAGE, state: STATE.movies }));
    const r = await page.run(`
      ${SETTLE}
      let scans = 0;
      const orig = BFAContent.hideBySelectors;
      BFAContent.hideBySelectors = function (...a) { scans++; return orig.apply(this, a); };
      const box = document.getElementById('dyn');
      const t0 = performance.now();
      for (let batch = 0; batch < 50; batch++) {
        const frag = document.createDocumentFragment();
        for (let i = 0; i < 100; i++) {
          const d = document.createElement('div');
          d.className = i % 10 === 0 ? 'kng-rekl' : 'item';
          d.textContent = 'узел ' + i;
          frag.append(d);
        }
        box.append(frag);
        await new Promise((r) => setTimeout(r, 10));
      }
      const insertMs = performance.now() - t0;
      await new Promise((r) => setTimeout(r, 2000));
      const ads = box.querySelectorAll('.kng-rekl');
      return { scans, insertMs, ads: ads.length,
               hidden: [...ads].filter((e) => getComputedStyle(e).display === 'none').length,
               visibleItems: [...box.querySelectorAll('.item')].filter((e) => getComputedStyle(e).display !== 'none').length,
               errors: __errors };`);
    assert.deepEqual(r.errors, []);
    assert.equal(r.hidden, r.ads, 'все рекламные блоки скрыты');
    assert.equal(r.visibleItems, 4500, 'обычные элементы не тронуты');
    assert.ok(r.scans <= 6, 'слишком много сканирований: ' + r.scans);
  });

  test('STB-15 изменения только текста (таймер плеера) не запускают сканирование', async () => {
    await page.goto(contentPage({ kind: 'movies', body: MOVIE_PAGE + '<span id="timer">00:00</span>', state: STATE.movies }));
    const r = await page.run(`
      ${SETTLE}
      let scans = 0;
      const orig = BFAContent.hideBySelectors;
      BFAContent.hideBySelectors = function (...a) { scans++; return orig.apply(this, a); };
      const t = document.getElementById('timer');
      for (let i = 0; i < 200; i++) { t.textContent = '00:' + i; await new Promise((r) => setTimeout(r, 5)); }
      await new Promise((r) => setTimeout(r, 1500));
      return scans;`);
    assert.equal(r, 0);
  });

  test('STB-16 3000 рекламных ссылок на странице скрываются без ошибок', async () => {
    const links = Array.from({ length: 3000 }, (_, i) => `<a class="l" href="https://cdn77.srv224.com/${i}">ad ${i}</a>`).join('');
    await page.goto(contentPage({ kind: 'movies', body: MOVIE_PAGE + `<div id="many">${links}</div>`, state: STATE.movies }));
    const r = await page.run(`${SETTLE} await new Promise((r) => setTimeout(r, 1000));
      return { hidden: [...document.querySelectorAll('#many a')].filter((a) => getComputedStyle(a).display === 'none').length, errors: __errors };`);
    assert.deepEqual(r.errors, []);
    assert.equal(r.hidden, 3000);
  });

  test('STB-17 YouTube: многократные SPA-переходы не плодят наблюдателей и ошибок', async () => {
    await page.goto(contentPage({ kind: 'youtube', body: YOUTUBE_PAGE, state: STATE.youtube }));
    const r = await page.run(`
      ${SETTLE}
      for (let i = 0; i < 100; i++) {
        document.dispatchEvent(new Event('yt-navigate-finish'));
        const ad = document.createElement('ytd-ad-slot-renderer');
        ad.className = 'spa-ad';
        document.body.append(ad);
      }
      await new Promise((r) => setTimeout(r, 1500));
      const ads = [...document.querySelectorAll('.spa-ad')];
      return { hidden: ads.filter((a) => getComputedStyle(a).display === 'none').length, errors: __errors };`);
    assert.deepEqual(r.errors, []);
    assert.equal(r.hidden, 100);
  });
});
