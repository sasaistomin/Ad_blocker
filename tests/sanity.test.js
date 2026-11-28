'use strict';
/*
 * Sanity — быстрая проверка, что основные сценарии работают «по-настоящему»
 * (через background с имитацией API Firefox), после любого изменения кода.
 * Запуск: npm run test:sanity
 */
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createBackground } = require('./helpers/background');
const { cinemarEmbed } = require('./helpers/fixtures');

const FILM = 'https://uakinogo.io/filmy/118084-test.html';
let bg;

beforeEach(async () => {
  bg = createBackground();
  await bg.flush();
  bg.navigate(1, FILM);
});

test('SAN-01 uakinogo.io: рекламные сети блокируются, сайт и плеер — нет', () => {
  assert.ok(bg.subresource('https://cdn77.srv224.com/ee314b03.js', FILM));
  assert.ok(bg.subresource('https://deltarockme.com/services/?ns=1&rt=2', FILM));
  assert.equal(bg.subresource('https://uakinogo.io/templates/kinogoB/js/app.js', FILM), undefined);
  assert.equal(bg.subresource('https://uakinogo.io/engine/classes/js/jquery3.js', FILM), undefined);
  assert.equal(bg.request({ url: 'https://cinemar.cc/embed/1', type: 'sub_frame', frameAncestors: [{ url: FILM }] })?.cancel, undefined);
});

test('SAN-02 uakinogo.io: из HTML плеера cinemar.cc вырезаются preroll и midroll', () => {
  const { html, cfg } = cinemarEmbed();
  bg.request({ url: 'https://cinemar.cc/embed/118242/+abc', type: 'sub_frame', frameAncestors: [{ url: FILM }] });
  const f = bg.filters.at(-1);
  assert.ok(f, 'filterResponseData должен быть подключён к iframe плеера');
  const out = f.feed(html, 64);
  assert.ok(f.closed);
  const parsed = JSON.parse(out.match(/Cinemar\((.*)\)<\/script>/)[1]);
  assert.deepEqual(parsed.preroll, []);
  assert.deepEqual(parsed.midroll, []);
  assert.equal(parsed.file, cfg.file, 'ссылка на видео не должна меняться');
  assert.equal(parsed.title, cfg.title);
});

test('SAN-03 VAST-запросы внутри iframe плеера блокируются', () => {
  const ctx = { type: 'xmlhttprequest', documentUrl: 'https://cinemar.cc/embed/1', frameId: 5, frameAncestors: [{ url: FILM }] };
  assert.ok(bg.request({ url: 'https://cvt-s2.agl007.site/v/_jMv.xml', ...ctx }));
  assert.ok(bg.request({ url: 'https://adx.stack.bidster.net/vast/6021', ...ctx }));
  assert.equal(bg.request({ url: 'https://cinemar.cc/api/player/hls.m3u8', ...ctx }), undefined);
});

test('SAN-04 YouTube: реклама вырезается из ответа /youtubei/v1/player', () => {
  bg.navigate(2, 'https://www.youtube.com/watch?v=abc');
  bg.request({ url: 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false', type: 'xmlhttprequest', tabId: 2, method: 'POST' });
  const f = bg.filters.at(-1);
  const out = JSON.parse(f.feed(JSON.stringify({ videoDetails: { videoId: 'abc' }, streamingData: { formats: [1] }, adPlacements: [{}], playerAds: [{}] })));
  assert.equal(out.adPlacements, undefined);
  assert.equal(out.playerAds, undefined);
  assert.deepEqual(out.streamingData, { formats: [1] });
});

test('SAN-05 YouTube: пинги рекламы блокируются, видео — нет', () => {
  const page = 'https://www.youtube.com/watch?v=abc';
  bg.navigate(2, page);
  assert.ok(bg.subresource('https://www.youtube.com/api/stats/ads?ver=2', page, { tabId: 2, type: 'ping' }));
  assert.ok(bg.subresource('https://googleads.g.doubleclick.net/pagead/id', page, { tabId: 2, type: 'xmlhttprequest' }));
  assert.equal(bg.subresource('https://rr1---sn-x.googlevideo.com/videoplayback?id=1', page, { tabId: 2, type: 'media' }), undefined);
});

test('SAN-06 счётчики и popupInfo отражают заблокированное', async () => {
  bg.subresource('https://cdn77.srv224.com/a.js', FILM);
  bg.subresource('https://cdn77.s2517.com/b.js', FILM);
  await bg.message({ type: 'count', counts: { elements: 3, popups: 1 } }, bg.contentSender(FILM));
  const info = await bg.message({ type: 'popupInfo', tabId: 1 }, bg.extSender);
  assert.equal(info.host, 'uakinogo.io');
  assert.equal(info.kind, 'movies');
  assert.equal(info.profileName, 'UAKinoGo');
  assert.equal(info.active, true);
  assert.deepEqual({ ...info.tab }, { requests: 2, elements: 3, popups: 1, ads: 0 });
  assert.equal(info.domain.requests, 2);
});

test('SAN-07 выключатели настроек и белый список действуют сразу', async () => {
  const url = 'https://cdn77.srv224.com/a.js';
  await bg.setSettings({ movies: false });
  assert.equal(bg.subresource(url, FILM), undefined, '«Сайты с фильмами» выключено');
  await bg.setSettings({ movies: true, siteModes: { 'uakinogo.io': 'off' } });
  assert.equal(bg.subresource(url, FILM), undefined, 'сайт в белом списке');
  await bg.setSettings({ siteModes: {} });
  assert.ok(bg.subresource(url, FILM), 'защита вернулась');
  await bg.setSettings({ enabled: false });
  assert.equal(bg.subresource(url, FILM), undefined, 'расширение выключено');
});

test('SAN-08 getState: content script киносайта активируется и получает CSS', async () => {
  const st = await bg.message({ type: 'getState', scope: 'movies', wantCSS: true }, bg.contentSender(FILM));
  assert.equal(st.active, true);
  assert.equal(st.profileId, 'uakinogo');
  assert.equal(st.cssApplied, true);
  const css = bg.calls.insertCSS.at(-1);
  assert.equal(css.cssOrigin, 'user');
  assert.match(css.code, /\.kng-rekl \{ display: none !important; \}/);
});

test('SAN-09 сброс статистики из popup обнуляет вкладку и домен', async () => {
  bg.subresource('https://cdn77.srv224.com/a.js', FILM);
  await bg.message({ type: 'resetStats', tabId: 1 }, bg.extSender);
  const info = await bg.message({ type: 'popupInfo', tabId: 1 }, bg.extSender);
  assert.equal(info.tab.requests, 0);
  assert.equal(info.domain.requests, 0);
});
