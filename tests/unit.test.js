'use strict';
/*
 * Unit — юнит-тесты движка правил (чистые функции, без браузера).
 * Запуск: npm run test:unit
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('./helpers/env');

const { E, S } = loadEngine();
const defaults = () => S.normalize(null);

test('UNIT-01 hostOf', () => {
  assert.equal(E.hostOf('https://www.YouTube.com/watch?v=1'), 'youtube.com');
  assert.equal(E.hostOf('https://uakinogo.io/filmy/1.html'), 'uakinogo.io');
  assert.equal(E.hostOf('about:blank'), '');
  assert.equal(E.hostOf('moz-extension://x/popup.html'), '');
  assert.equal(E.hostOf('not a url'), '');
});

test('UNIT-02 matchDomain: домен и поддомены, но не «похожие» домены', () => {
  assert.equal(E.matchDomain('cdn77.srv224.com', E.sets.ad), 'srv224.com');
  assert.equal(E.matchDomain('googleads.g.doubleclick.net', E.sets.ad), 'doubleclick.net');
  assert.equal(E.matchDomain('notdoubleclick.net', E.sets.ad), null);
  assert.equal(E.matchDomain('yandex.ru', E.sets.ad), null);
  assert.equal(E.matchDomain('an.yandex.ru', E.sets.ad), 'an.yandex.ru');
});

test('UNIT-03 siteKey / sameSite', () => {
  assert.equal(E.siteKey('v206.cinemap.cc'), 'cinemap.cc');
  assert.equal(E.siteKey('anitube.in.ua'), 'anitube.in.ua');
  assert.equal(E.siteKey('www.foo.com.ua'), 'foo.com.ua');
  assert.ok(E.sameSite('m.youtube.com', 'youtube.com'));
  assert.ok(!E.sameSite('uakinogo.io', 'kinogo.ec'));
});

test('UNIT-04 classifyTop', () => {
  const s = defaults();
  assert.equal(E.classifyTop('uakinogo.io', s).kind, 'movies');
  assert.equal(E.classifyTop('uakinogo.io', s).profileId, 'uakinogo');
  assert.equal(E.classifyTop('m.youtube.com', s).kind, 'youtube');
  assert.equal(E.classifyTop('example.com', s).kind, 'general');
  assert.equal(E.classifyTop('example.com', s, new Set(['example.com'])).kind, 'movies');
  s.siteModes = { 'uakinogo.io': 'off', 'example.org': 'movie' };
  assert.ok(E.classifyTop('www.uakinogo.io', s).whitelisted);
  assert.equal(E.classifyTop('sub.example.org', s).kind, 'movies');
});

test('UNIT-05 checkRequest: рекламные сети uakinogo блокируются, плеер — нет', () => {
  const s = defaults();
  const top = 'uakinogo.io';
  assert.ok(E.checkRequest({ url: 'https://cdn77.srv224.com/ee314b03.js', topHost: top }, s));
  assert.ok(E.checkRequest({ url: 'https://deltarockme.com/services/?ns=185929&rt=196986', topHost: top }, s));
  assert.ok(E.checkRequest({ url: 'https://js10.somecdn.net/js/customs/e911500521.js?0.5', topHost: top }, s));
  assert.equal(E.checkRequest({ url: 'https://cinemar.cc/embed/118242/+abc', topHost: top }, s), null);
  assert.equal(E.checkRequest({ url: 'https://api.datavex.ws/embed/movie/91271', topHost: top }, s), null);
  assert.equal(E.checkRequest({ url: 'https://uakinogo.io/templates/kinogoB/js/app.js', topHost: top }, s), null);
  assert.equal(E.checkRequest({ url: 'https://uakinogo.io/engine/classes/js/dle_js.min.js', topHost: top }, s), null);
});

test('UNIT-06 checkRequest: белый список и выключатели', () => {
  const s = defaults();
  const req = { url: 'https://cdn77.srv224.com/ee314b03.js', topHost: 'uakinogo.io' };
  s.siteModes = { 'uakinogo.io': 'off' };
  assert.equal(E.checkRequest(req, s), null);
  const s2 = defaults();
  s2.movies = false;
  assert.equal(E.checkRequest(req, s2), null);
  const s3 = defaults();
  s3.enabled = false;
  assert.equal(E.checkRequest(req, s3), null);
});

test('UNIT-07 checkRequest: YouTube', () => {
  const s = defaults();
  const top = 'youtube.com';
  assert.ok(E.checkRequest({ url: 'https://www.youtube.com/api/stats/ads?ver=2', topHost: top }, s));
  assert.ok(E.checkRequest({ url: 'https://www.youtube.com/pagead/adview?ai=1', topHost: top }, s));
  assert.ok(E.checkRequest({ url: 'https://googleads.g.doubleclick.net/pagead/id', topHost: top }, s));
  assert.equal(E.checkRequest({ url: 'https://www.youtube.com/youtubei/v1/player?key=1', topHost: top }, s), null);
  assert.equal(E.checkRequest({ url: 'https://rr1---sn-abc.googlevideo.com/videoplayback?id=1', topHost: top }, s), null);
  assert.equal(E.checkRequest({ url: 'https://www.youtube.com/s/player/abc/base.js', topHost: top }, s), null);
  assert.equal(E.checkRequest({ url: 'https://i.ytimg.com/vi/abc/hqdefault.jpg', topHost: top }, s), null);
});

test('UNIT-08 YouTube: служебные запросы плеера не блокируются (иначе «Нет подключения к Интернету»)', () => {
  const s = defaults();
  const top = 'youtube.com';
  for (const [url, type] of [
    ['https://www.youtube.com/youtubei/v1/player/ad_break?prettyPrint=false', 'xmlhttprequest'],
    ['https://www.youtube.com/get_midroll_info?ei=1', 'xmlhttprequest'],
    ['https://www.youtube.com/get_midroll_info?ei=1', 'other'],
    ['https://www.youtube.com/youtubei/v1/next?key=1', 'xmlhttprequest'],
    ['https://www.youtube.com/api/stats/ads?ver=2', 'xmlhttprequest'],
    ['https://rr3---sn-x.googlevideo.com/videoplayback?ctier=L&ad=1', 'media'],
    ['https://rr3---sn-x.googlevideo.com/videoplayback?ctier=L&ad=1', 'xmlhttprequest']
  ]) assert.equal(E.checkRequest({ url, type, topHost: top }, s), null, type + ' ' + url);
  // а пинги рекламной статистики (картинки/beacon) и внешние рекламные сети — блокируются
  assert.ok(E.checkRequest({ url: 'https://www.youtube.com/api/stats/ads?ver=2', type: 'ping', topHost: top }, s));
  assert.ok(E.checkRequest({ url: 'https://www.youtube.com/pagead/adview?ai=1', type: 'image', topHost: top }, s));
  assert.ok(E.checkRequest({ url: 'https://googleads.g.doubleclick.net/pagead/id', type: 'xmlhttprequest', topHost: top }, s));
});

test('UNIT-09 checkRequest: обычные сайты — только домены, без URL-шаблонов', () => {
  const s = defaults();
  assert.ok(E.checkRequest({ url: 'https://pagead2.googlesyndication.com/x.js', topHost: 'example.com' }, s));
  assert.equal(E.checkRequest({ url: 'https://example.com/blog/vast-review', topHost: 'example.com' }, s), null);
  s.generalNetwork = false;
  assert.equal(E.checkRequest({ url: 'https://pagead2.googlesyndication.com/x.js', topHost: 'example.com' }, s), null);
});

test('UNIT-10 VAST-шаблоны только на киносайтах и без ложных срабатываний', () => {
  assert.ok(E.isAdUrl('https://ads.example/vast.xml?id=1', 'movies'));
  assert.ok(E.isAdUrl('https://x.example/get?type=vast&z=1', 'movies'));
  assert.equal(E.isAdUrl('https://x.example/devastator.mp4', 'movies'), null);
});

test('UNIT-11 protectionFor', () => {
  const s = defaults();
  assert.equal(E.protectionFor('movies', 'uakinogo.io', 'cinemar.cc', s).active, true);
  assert.equal(E.protectionFor('movies', 'example.com', 'example.com', s).active, false);
  assert.equal(E.protectionFor('movies', 'example.com', 'example.com', s).canDetect, true);
  assert.equal(E.protectionFor('youtube', 'youtube.com', 'youtube.com', s).active, true);
  // YouTube-embed на киносайте — включается защита YouTube
  assert.equal(E.protectionFor('youtube', 'uakinogo.io', 'youtube.com', s).active, true);
  s.youtube = false;
  assert.equal(E.protectionFor('youtube', 'youtube.com', 'youtube.com', s).active, false);
});

test('UNIT-12 pruneAds: ответ /player и /get_watch', () => {
  const keys = E.rules.youtube.playerAdKeys;
  const r1 = { videoDetails: {}, adPlacements: [1], playerAds: [2], streamingData: {} };
  assert.equal(E.pruneAds(r1, keys), 2);
  assert.ok(!('adPlacements' in r1) && 'streamingData' in r1);
  const r2 = [{ playerResponse: { adSlots: [], videoDetails: {} } }, { response: { contents: {} } }];
  assert.equal(E.pruneAds(r2, keys), 1);
  assert.equal(E.pruneAds(null, keys), 0);
});

test('UNIT-13 buildCss: profile topCss только в верхнем фрейме', () => {
  const top = E.buildCss('movies', 'uakinogo', true);
  const frame = E.buildCss('movies', 'uakinogo', false);
  assert.ok(top.includes('.ad-branding { display: none !important; }'));
  assert.ok(top.includes('margin-top: 0'));
  assert.ok(!frame.includes('margin-top: 0'));
  const yt = E.buildCss('youtube');
  assert.ok(yt.includes('ytd-ad-slot-renderer { display: none !important; }'));
  // каждый селектор — отдельное правило (запятых в селекторной части нет, кроме :has(...))
  for (const line of yt.split('\n')) assert.ok(line.endsWith('{ display: none !important; }'), line);
});

test('UNIT-14 storage.normalize отбрасывает мусор', () => {
  const n = S.normalize({ enabled: 'yes', youtube: false, siteModes: { 'A.com': 'off', 'b.com': 'weird' }, extra: 1 });
  assert.equal(n.enabled, true);
  assert.equal(n.youtube, false);
  assert.deepEqual({ ...n.siteModes }, { 'a.com': 'off' });
  assert.ok(!('extra' in n));
});

test('UNIT-15 регулярные выражения правил компилируются', () => {
  const R = E.rules;
  for (const src of [...R.commonPatterns, ...R.moviePatterns, ...R.youtube.blockPatterns, R.movies.fakeButtonText]) {
    new RegExp(src, 'i');
  }
  const fake = new RegExp(R.movies.fakeButtonText, 'i');
  assert.ok(fake.test('▶ Смотреть онлайн'));
  assert.ok(fake.test('Скачать фильм'));
  assert.ok(!fake.test('Трейлер'));
});

test('UNIT-16 stripPlayerConfigAds: JSON-конфиг cinemar.cc', () => {
  const keys = E.rules.playerConfigAdKeys;
  const cfg = {
    vid: 1,
    file: '#2abc',
    vastConfig: { prerollCount: 4, midrollCount: 1 },
    preroll: [['[adera1]https://aj2517.bid/z?cp.pubdomain=x[skip:15]', '[v]https://w.bracdn.online/w.php?vast=//yandex.ru/ads/a?p1=a;p2=b[skip:15]']],
    midroll: [{ time: '40%', vast: [['[a]https://srv224.com/z[skip:15]']] }],
    dp_vast: true,
    title: 'Фильм "в кавычках" [и скобках] {тоже}'
  };
  const html = `<html><script>Cinemar(${JSON.stringify(cfg)})</script></html>`;
  const res = E.stripPlayerConfigAds(html, keys);
  assert.equal(res.n, 2);
  const parsed = JSON.parse(res.text.match(/Cinemar\((.*)\)<\/script>/)[1]);
  assert.deepEqual([...parsed.preroll], []);
  assert.deepEqual([...parsed.midroll], []);
  assert.equal(parsed.file, '#2abc');
  assert.equal(parsed.title, cfg.title);
  assert.equal(parsed.vastConfig.prerollCount, 4);
});

test('UNIT-17 stripPlayerConfigAds: JS-объект PlayerJS и отсутствие ложных замен', () => {
  const keys = E.rules.playerConfigAdKeys;
  const js = `new Playerjs({id:"p", file:"x.m3u8", preroll:"id1 or id2", pauseroll:'id3'}); options.preroll=t(options.preroll);`;
  const res = E.stripPlayerConfigAds(js, keys);
  assert.equal(res.n, 2);
  assert.ok(res.text.includes('preroll:""'));
  assert.ok(res.text.includes("pauseroll:''"));
  assert.ok(res.text.includes('options.preroll=t(options.preroll)'));
  assert.equal(E.stripPlayerConfigAds('<p>no ads here</p>', keys).n, 0);
  assert.equal(E.stripPlayerConfigAds('{"preroll":[]}', keys).n, 0);
  // незакрытый литерал — не трогаем
  assert.equal(E.stripPlayerConfigAds('{"preroll":["abc', keys).n, 0);
});

test('UNIT-18 VAST-сети плеера cinemar.cc блокируются на uakinogo.io', () => {
  const s = defaults();
  for (const u of [
    'https://cvt-s2.agl007.site/v/_jMv.xml?cp.host=1',
    'https://cvt-s2.agl009.online/v/_x.xml',
    'https://r51.adstag0103.xyz/code/video-steam/?id=190',
    'https://adx.stack.bidster.net/vast/6021',
    'https://wrapper.bracdn.online/wrapper4.php?x=1',
    'https://yandex.ru/ads/system/adsdk.js',
    'https://metrics.temptcdn.com/users-stats/api/v1/sdk.js'
  ]) assert.ok(E.checkRequest({ url: u, topHost: 'uakinogo.io' }, s), u);
  // сам плеер и его ресурсы — никогда
  assert.equal(E.checkRequest({ url: 'https://cinemar.cc/assets/a4b9.js', topHost: 'uakinogo.io' }, s), null);
  // поиск Яндекса на обычных сайтах не трогаем
  assert.equal(E.checkRequest({ url: 'https://yandex.ru/search/?text=1', topHost: 'uakinogo.io' }, s), null);
});
