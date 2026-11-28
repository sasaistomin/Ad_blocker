'use strict';
/*
 * Regression — тесты на уже исправленные ошибки. Каждый тест описывает баг,
 * который был, и проверяет, что он не вернулся.
 * Запуск: npm run test:regression
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine, read } = require('./helpers/env');
const { createBackground } = require('./helpers/background');

const { E, S } = loadEngine();
const FILM = 'https://uakinogo.io/filmy/1.html';
const YT = 'https://www.youtube.com/watch?v=abc';

async function bgWith(url, tabId = 1) {
  const bg = createBackground();
  await bg.flush();
  bg.navigate(tabId, url);
  return bg;
}

test('REG-01 YouTube «Нет подключения к Интернету»: ad_break и get_midroll_info не блокируются', async () => {
  const bg = await bgWith(YT);
  for (const url of [
    'https://www.youtube.com/youtubei/v1/player/ad_break?prettyPrint=false',
    'https://www.youtube.com/get_midroll_info?ei=1&m_pos=0'
  ]) {
    for (const type of ['xmlhttprequest', 'other', 'script']) {
      assert.equal(bg.subresource(url, YT, { type, method: 'POST' }), undefined, `${type} ${url}`);
    }
  }
  // и к ad_break не подключается фильтр ответа (его подмена тоже ломала плеер)
  const before = bg.filters.length;
  bg.subresource('https://www.youtube.com/youtubei/v1/player/ad_break', YT, { type: 'xmlhttprequest', method: 'POST' });
  assert.equal(bg.filters.length, before);
});

test('REG-02 реклама в плеере uakinogo: ротация доменов agl00N / adstag0N блокируется', () => {
  const s = S.normalize(null);
  for (const host of ['cvt-s2.agl007.site', 'cvt-s2.agl008.shop', 'cvt-s9.agl011.online', 'r51.adstag0102.xyz', 'r7.adstag0999.top']) {
    assert.ok(E.checkRequest({ url: `https://${host}/v/x.xml`, topHost: 'uakinogo.io' }, s), host);
  }
});

test('REG-03 вырезание preroll ломало JSON, если в строках есть скобки и кавычки', () => {
  const cfg = { a: '[x]{y}"z"', preroll: [['[adera]https://a.b/?q=[1]&r={2}[skip:15]']], midroll: [{ vast: [['"]}']] }], b: 1 };
  const res = E.stripPlayerConfigAds(`Cinemar(${JSON.stringify(cfg)})`, E.rules.playerConfigAdKeys);
  const parsed = JSON.parse(res.text.slice(8, -1));
  assert.deepEqual({ ...parsed, preroll: [...parsed.preroll], midroll: [...parsed.midroll] }, { a: cfg.a, preroll: [], midroll: [], b: 1 });
});

test('REG-04 ReDoS: незакрытые «preroll:[» обрабатывались O(n²) (5,4 с на 220 КБ)', () => {
  const evil = '{' + ',preroll:['.repeat(20000);
  const t = process.hrtime.bigint();
  E.stripPlayerConfigAds(evil, E.rules.playerConfigAdKeys);
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  assert.ok(ms < 200, `слишком долго: ${ms.toFixed(0)} мс`);
});

test('REG-05 бесконечная рекурсия в кэше classify() после рефакторинга', async () => {
  const bg = await bgWith(FILM);
  // тысячи запросов с разных «сайтов» — не должно быть RangeError и роста кэша без предела
  for (let i = 0; i < 2000; i++) {
    bg.subresource('https://cdn.example/x.js', `https://site${i}.example/`, { tabId: -1 });
  }
  assert.ok(bg.eval('topCache.size') <= 501);
});

test('REG-06 селектор «reklama» мог скрыть <body> с таким классом', () => {
  const css = E.buildCss('movies', 'uakinogo', true);
  for (const line of css.split('\n')) {
    if (/reklama/.test(line)) assert.match(line, /^div\[/, line);
  }
});

test('REG-07 removeCSS не снимал стиль: код должен совпадать со вставленным', async () => {
  const bg = await bgWith(FILM);
  for (const frameId of [0, 7]) {
    const sender = bg.contentSender(FILM, frameId, frameId ? 'https://cinemar.cc/embed/1' : FILM);
    await bg.message({ type: 'getState', scope: 'movies', wantCSS: true }, sender);
    await bg.message({ type: 'removeCSS', scope: 'movies' }, sender);
    const ins = bg.calls.insertCSS.at(-1);
    const rem = bg.calls.removeCSS.at(-1);
    assert.equal(rem.code, ins.code);
    assert.equal(rem.frameId, ins.frameId);
    assert.equal(rem.cssOrigin, ins.cssOrigin);
  }
});

test('REG-08 topCss профиля (margin-top) попадал во фреймы плеера', async () => {
  const bg = await bgWith(FILM);
  await bg.message({ type: 'getState', scope: 'movies', wantCSS: true }, bg.contentSender(FILM, 3, 'https://cinemar.cc/embed/1'));
  assert.doesNotMatch(bg.calls.insertCSS.at(-1).code, /margin-top/);
});

test('REG-09 попандер: вкладка без клика закрывается, а ссылка, по которой кликнули, — нет', async () => {
  const bg = await bgWith(FILM);
  bg.createTab(10, 1);
  assert.deepEqual({ ...bg.navigate(10, 'https://random-landing.example/') }, { cancel: true });
  assert.deepEqual(bg.calls.tabsRemoved, [10]);

  await bg.message({ type: 'userLink', href: 'https://t.me/example' }, bg.contentSender(FILM));
  bg.createTab(11, 1);
  assert.equal(bg.navigate(11, 'https://t.me/example'), undefined);
  assert.ok(!bg.calls.tabsRemoved.includes(11));
});

test('REG-10 новая вкладка своего же сайта не считается попандером', async () => {
  const bg = await bgWith(FILM);
  bg.createTab(12, 1);
  assert.equal(bg.navigate(12, 'https://uakinogo.io/serialy/'), undefined);
});

test('REG-11 YouTube-embed внутри киносайта получает защиту YouTube', () => {
  const s = S.normalize(null);
  assert.equal(E.protectionFor('youtube', 'uakinogo.io', 'youtube.com', s).active, true);
});

test('REG-12 popup: кнопка режима «Отключить» не должна переноситься (была «Выключить здесь»)', () => {
  const html = read('popup/popup.html');
  assert.match(html, /data-mode="off" role="radio">Отключить</);
});

test('REG-13 двойной обработчик onSettingsChanged в background (бейджи обновлялись дважды)', () => {
  const src = read('background/background.js');
  assert.equal((src.match(/S\.onSettingsChanged\(/g) || []).length, 1);
});

test('REG-14 счётчик «constructor» из Object.prototype портил статистику', async () => {
  const bg = await bgWith(FILM);
  await bg.message({ type: 'count', counts: { constructor: 2, toString: 1, hasOwnProperty: 1, elements: 1 } }, bg.contentSender(FILM));
  const info = await bg.message({ type: 'popupInfo', tabId: 1 }, bg.extSender);
  assert.deepEqual(Object.keys(info.tab).sort(), ['ads', 'elements', 'popups', 'requests']);
  assert.deepEqual(Object.keys(info.session).sort(), ['ads', 'elements', 'popups', 'requests']);
  assert.equal(info.tab.elements, 1);
});

test('REG-15 ReDoS в регулярке фейковых кнопок (4 с на 50 000 пробелов)', () => {
  const re = new RegExp(E.rules.movies.fakeButtonText, 'i');
  const t = process.hrtime.bigint();
  re.test(' '.repeat(50000) + '▶');
  assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 50);
  assert.ok(re.test('  ▶  Смотреть онлайн'));
});
