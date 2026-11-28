'use strict';
/*
 * Синтетические фикстуры: повторяют СТРУКТУРУ реальных страниц
 * (uakinogo.io, плеер cinemar.cc, YouTube), но без их контента.
 */

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Страница фильма в стиле uakinogo.io (DLE-шаблон kinogoB). */
const MOVIE_PAGE = `
<style>
  body { margin: 0; font: 14px sans-serif; }
  #player-wrap { position: relative; width: 640px; height: 360px; margin: 20px; }
  #player { width: 640px; height: 360px; border: 0; display: block; }
  #clickjack { position: absolute; inset: 0; z-index: 9999; }
  #dropdown { position: absolute; top: 10px; left: 10px; width: 120px; height: 40px; z-index: 50; background: #fff; }
</style>
<div class="ad-branding" id="branding"><ins class="7236739a" data-key="07d8a7b16ba9"></ins></div>
<nav class="topNav"><a id="nav-ext" href="https://kinogo.ec/" target="_blank">Киного / Топ</a></nav>
<main id="main">
  <article class="fullStory">
    <h1 id="title">Тестовый фильм (2026)</h1>
    <div id="rekl-top" class="kng-rekl" style="min-height:200px"><ins class="7236739a" data-key="274ff3"></ins>
      <div class="kinogo-short"><a rel="noindex" href="https://kinogo.luxury" target="_blank"><img src="${GIF}" width="600" height="200"></a></div>
    </div>
    <ul class="js-player-tabs player-tabs" id="tabs"><li data-src="x">Смотреть онлайн</li><li data-src="y">Плеер 1</li></ul>
    <div id="player-wrap">
      <iframe id="player" src="data:text/html,<p>player</p>" allowfullscreen></iframe>
      <div id="clickjack"></div>
    </div>
    <select id="voice"><option>Дубляж</option><option>Оригинал</option></select>
    <a id="fake-btn" href="https://ads.example.org/watch" target="_blank" style="display:inline-block;padding:8px 20px">▶ Смотреть онлайн</a>
    <a id="ad-link" href="https://cdn77.srv224.com/go?z=1">Реклама</a>
    <a id="legit-int" href="/filmy/2-drugoy-film.html">Похожий фильм</a>
    <a id="legit-ext" href="https://t.me/example" target="_blank">Наш Telegram</a>
    <div id="eas-123-container">eas</div>
  </article>
  <div id="dyn"></div>
</main>`;

/** HTML iframe плеера cinemar.cc: конфиг с VAST-рекламой. */
function cinemarEmbed() {
  const cfg = {
    vid: 118242,
    file: '#2abcdef',
    host: 'uakinogo.io',
    vastConfig: { resetTime: 18000, prerollCount: 4, midrollCount: 1 },
    preroll: [[
      '[adera11350]https://aj2517.bid/z2Lh?cp.pubdomain=uakinogo.io[skip:15]',
      '[angel721]https://cvt-s2.agl007.site/v/_jMv.xml?cp.host=1|kinogo.biz&cp.domain=uakinogo.io[skip:15]',
      '[vibix72]https://wrapper.bracdn.online/wrapper4.php?vast=//yandex.ru/ads/adfox/1/getCode?p1=a;p2=b[skip:15]'
    ]],
    midroll: [{ time: '40%', vast: [['[a]https://srv224.com/zdW?cp.pubdomain=uakinogo.io[skip:15]']] }],
    dp_vast: true,
    title: 'Озвучка "HDrezka" [укр] {проф.}'
  };
  return {
    cfg,
    html: `<!DOCTYPE html><html><head><title>Плеер</title></head><body class="preload">` +
      `<div id="player"></div><script>Cinemar(${JSON.stringify(cfg)})</script>` +
      `<script async src="https://metrics.temptcdn.com/users-stats/api/v1/sdk.js"></script></body></html>`
  };
}

/** Страница YouTube с рекламой в ленте, в плеере и диалогом анти-адблока. */
const YOUTUBE_PAGE = `
<div id="masthead-ad">Реклама в шапке</div>
<ytd-rich-grid-renderer>
  <ytd-rich-item-renderer id="feed-ad"><div id="content"><ytd-ad-slot-renderer>Реклама</ytd-ad-slot-renderer></div></ytd-rich-item-renderer>
  <ytd-rich-item-renderer id="feed-video"><div id="content"><ytd-rich-grid-media>Обычное видео</ytd-rich-grid-media></div></ytd-rich-item-renderer>
</ytd-rich-grid-renderer>
<div id="movie_player" class="html5-video-player ad-showing">
  <video id="vid"></video>
  <div class="ytp-ad-module"><button class="ytp-skip-ad-button" id="skip">Пропустить</button></div>
</div>
<ytd-popup-container>
  <tp-yt-paper-dialog id="enforcement"><ytd-enforcement-message-view-model>Блокировщики рекламы запрещены</ytd-enforcement-message-view-model></tp-yt-paper-dialog>
</ytd-popup-container>
<tp-yt-iron-overlay-backdrop id="backdrop"></tp-yt-iron-overlay-backdrop>
<script>
  window.__skipClicks = 0;
  document.getElementById('skip').addEventListener('click', () => { window.__skipClicks++; });
</script>`;

/** Ответы background для content scripts. */
const STATE = {
  movies: { active: true, kind: 'movies', profileId: 'uakinogo', topHost: 'uakinogo.io', cssApplied: false, options: { antiPause: true, strip: true } },
  youtube: { active: true, kind: 'youtube', profileId: null, topHost: 'youtube.com', cssApplied: false, options: { antiPause: true, strip: true } },
  inactive: { active: false, kind: 'general', reason: 'general', topHost: 'example.com', canDetect: false }
};

/** popupInfo для типичных состояний. */
const counts = (r, e, p, a) => ({ requests: r, elements: e, popups: p, ads: a });
const INFO = {
  uakinogo: {
    host: 'uakinogo.io', key: 'uakinogo.io', kind: 'movies', mode: 'auto', whitelisted: false, known: true,
    detected: false, profileName: 'UAKinoGo', active: true,
    tab: counts(148, 23, 6, 7), domain: counts(1204, 180, 41, 52), session: counts(3000, 400, 60, 90)
  },
  youtube: {
    host: 'youtube.com', key: 'youtube.com', kind: 'youtube', mode: 'auto', whitelisted: false, known: false,
    detected: false, profileName: null, active: true,
    tab: counts(12, 5, 0, 2), domain: counts(12, 5, 0, 2), session: counts(12, 5, 0, 2)
  },
  whitelisted: {
    host: 'www-long-subdomain.example-cinema.com.ua', key: 'example-cinema.com.ua', kind: 'general', mode: 'off',
    whitelisted: true, known: false, detected: false, profileName: null, active: false,
    tab: counts(0, 0, 0, 0), domain: counts(0, 0, 0, 0), session: counts(0, 0, 0, 0)
  },
  service: {
    host: '', key: '', kind: 'none', mode: 'auto', whitelisted: false, known: false, detected: false,
    profileName: null, active: false, tab: counts(0, 0, 0, 0), domain: counts(0, 0, 0, 0), session: counts(0, 0, 0, 0)
  }
};

module.exports = { MOVIE_PAGE, YOUTUBE_PAGE, cinemarEmbed, STATE, INFO, GIF };
