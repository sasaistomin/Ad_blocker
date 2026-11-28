'use strict';
/*
 * UI — интерфейс и поведение на странице в настоящем Firefox (headless, WebDriver BiDi):
 *  - popup: состояния экрана сайта, режимы, статистика, переключатели, вёрстка;
 *  - страница «Переход заблокирован»;
 *  - content scripts на фикстурах uakinogo.io и YouTube.
 * Если Firefox не найден, набор пропускается. Путь можно задать в FIREFOX_BIN.
 * Запуск: npm run test:ui
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, skipReason } = require('./helpers/firefox');
const { popupPage, blockedPage, contentPage, SETTLE } = require('./helpers/pages');
const { INFO, STATE, MOVIE_PAGE, YOUTUBE_PAGE } = require('./helpers/fixtures');

const SKIP = skipReason() || false;
const tick = 'await new Promise((r) => setTimeout(r, 250));';

/** Снимок состояния popup для проверок. */
const SNAPSHOT = `${tick}
  const $ = (id) => document.getElementById(id);
  const modes = [...document.querySelectorAll('#site-mode button')];
  return {
    state: $('screen').dataset.state,
    kind: $('site-kind').textContent,
    host: $('site-host').textContent,
    hostClass: $('site-host').className,
    status: $('site-state').textContent,
    modes: Object.fromEntries(modes.map((b) => [b.dataset.mode, { checked: b.getAttribute('aria-checked'), disabled: b.disabled, h: b.offsetHeight }])),
    stats: ['requests', 'elements', 'popups', 'ads'].map((k) => $('st-' + k).textContent),
    mix: [...document.querySelectorAll('#mix span')].map((s) => parseFloat(s.style.width) || 0),
    toggles: Object.fromEntries([...document.querySelectorAll('input[type=checkbox]')].map((i) => [i.id, { on: i.checked, disabled: i.disabled }])),
    resetDisabled: $('reset-btn').disabled,
    reloadHidden: $('reload-hint').hidden,
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    errors: __errors
  };`;

// ---------------------------------------------------------------------------
describe('popup', { skip: SKIP }, () => {
  let page;
  before(async () => { page = await launch({ width: 360, height: 900 }); });
  after(async () => { if (page) await page.close(); });

  test('UI-01 киносайт с профилем: экран «светится», статистика вкладки', async () => {
    await page.goto(popupPage({ info: INFO.uakinogo }));
    const s = await page.run(SNAPSHOT);
    assert.deepEqual(s.errors, []);
    assert.equal(s.state, 'on');
    assert.equal(s.kind, 'Киносайт');
    assert.equal(s.host, 'uakinogo.io');
    assert.equal(s.status, 'Защищено профилем UAKinoGo');
    assert.equal(s.modes.auto.checked, 'true');
    assert.equal(s.modes.off.checked, 'false');
    assert.deepEqual(s.stats, ['148', '23', '6', '7']);
    assert.ok(Math.abs(s.mix.reduce((a, b) => a + b, 0) - 100) < 0.01, 'доли в сумме 100%');
    assert.ok(s.mix[0] > s.mix[1] && s.mix[1] > s.mix[3], 'доли пропорциональны');
    assert.equal(s.overflowX, false, 'нет горизонтальной прокрутки');
  });

  test('UI-02 YouTube: свой статус, режим «Киносайт» недоступен', async () => {
    await page.goto(popupPage({ info: INFO.youtube }));
    const s = await page.run(SNAPSHOT);
    assert.equal(s.kind, 'YouTube');
    assert.equal(s.status, 'Реклама YouTube блокируется');
    assert.equal(s.modes.movie.disabled, true);
    assert.equal(s.modes.off.disabled, false);
  });

  test('UI-03 сайт в белом списке: красная лампа, длинный домен уменьшен', async () => {
    await page.goto(popupPage({ info: INFO.whitelisted }));
    const s = await page.run(SNAPSHOT);
    assert.equal(s.state, 'paused');
    assert.equal(s.status, 'Выключено на этом сайте');
    assert.equal(s.modes.off.checked, 'true');
    assert.match(s.hostClass, /xlong/);
    assert.deepEqual(s.stats, ['0', '0', '0', '0']);
    assert.deepEqual(s.mix, [0, 0, 0, 0]);
    assert.equal(s.overflowX, false);
  });

  test('UI-04 служебная страница: режимы недоступны, понятная подсказка', async () => {
    await page.goto(popupPage({ info: INFO.service }));
    const s = await page.run(SNAPSHOT);
    assert.equal(s.state, 'off');
    assert.equal(s.host, 'Здесь не работает');
    assert.ok(Object.values(s.modes).every((m) => m.disabled));
    assert.equal(s.resetDisabled, true);
  });

  test('UI-05 расширение выключено: экран погашен, переключатели защиты неактивны', async () => {
    await page.goto(popupPage({ info: INFO.uakinogo, settings: { enabled: false } }));
    const s = await page.run(SNAPSHOT);
    assert.equal(s.state, 'off');
    assert.equal(s.status, 'Расширение выключено');
    assert.equal(s.toggles['opt-enabled'].on, false);
    assert.equal(s.toggles['opt-youtube'].disabled, true);
    assert.equal(s.toggles['opt-movies'].disabled, true);
  });

  test('UI-06 выбор режима «Отключить» сохраняет белый список и предлагает обновить страницу', async () => {
    await page.goto(popupPage({ info: INFO.uakinogo }));
    const r = await page.run(`${tick}
      document.querySelector('#site-mode [data-mode="off"]').click();
      ${tick}
      const set = __calls.filter((c) => c.type === 'storage.set').at(-1);
      return { siteModes: set && set.value.settings.siteModes, reloadHidden: document.getElementById('reload-hint').hidden };`);
    assert.deepEqual(r.siteModes, { 'uakinogo.io': 'off' });
    assert.equal(r.reloadHidden, false);
  });

  test('UI-07 кнопка «Обновить» перезагружает вкладку и закрывает popup', async () => {
    await page.goto(popupPage({ info: INFO.uakinogo }));
    const calls = await page.run(`${tick}
      document.querySelector('#site-mode [data-mode="movie"]').click(); ${tick}
      document.getElementById('reload-btn').click(); ${tick}
      return __calls.filter((c) => c.type === 'tabs.reload' || c.type === 'window.close').map((c) => c.type);`);
    assert.deepEqual(calls, ['tabs.reload', 'window.close']);
  });

  test('UI-08 переключатель защиты сохраняет настройку', async () => {
    await page.goto(popupPage({ info: INFO.uakinogo }));
    const r = await page.run(`${tick}
      document.getElementById('opt-movies').click(); ${tick}
      const set = __calls.filter((c) => c.type === 'storage.set').at(-1);
      return { movies: set.value.settings.movies, youtube: set.value.settings.youtube };`);
    assert.deepEqual(r, { movies: false, youtube: true });
  });

  test('UI-09 вкладки статистики: вкладка / сайт / сессия', async () => {
    await page.goto(popupPage({ info: INFO.uakinogo }));
    const r = await page.run(`${tick}
      const pick = async (scope) => { document.querySelector('[data-scope="' + scope + '"]').click(); ${tick}
        return { req: document.getElementById('st-requests').textContent, reset: document.getElementById('reset-btn').disabled }; };
      return { domain: await pick('domain'), session: await pick('session'), tab: await pick('tab') };`);
    assert.equal(r.domain.req.replace(/\s/g, ''), '1204');
    assert.equal(r.session.req.replace(/\s/g, ''), '3000');
    assert.equal(r.session.reset, true, 'сессию нельзя сбросить кнопкой сайта');
    assert.equal(r.tab.req, '148');
  });

  test('UI-10 живое обновление счётчиков, пока popup открыт', async () => {
    await page.goto(popupPage({ info: INFO.uakinogo }));
    const v = await page.run(`${tick}
      window.__INFO = { ...window.__INFO, tab: { requests: 150, elements: 23, popups: 6, ads: 8 } };
      await new Promise((r) => setTimeout(r, 1300));
      return [document.getElementById('st-requests').textContent, document.getElementById('st-ads').textContent];`);
    assert.deepEqual(v, ['150', '8']);
  });

  test('UI-11 кнопки режима в одну строку во всех состояниях', async () => {
    for (const info of [INFO.uakinogo, INFO.whitelisted]) {
      await page.goto(popupPage({ info }));
      const s = await page.run(SNAPSHOT);
      const heights = Object.values(s.modes).map((m) => m.h);
      assert.ok(Math.max(...heights) < 40, 'кнопка переносится: ' + heights);
    }
  });

  test('UI-12 доступность: роли и подписи у управляющих элементов', async () => {
    await page.goto(popupPage({ info: INFO.uakinogo }));
    const r = await page.run(`${tick}
      const unnamed = [...document.querySelectorAll('button, input')].filter((el) => {
        const label = el.getAttribute('aria-label') || el.textContent.trim() || (el.closest('label') && el.closest('label').textContent.trim());
        return !label;
      }).map((el) => el.id || el.outerHTML.slice(0, 60));
      return { unnamed, radios: document.querySelectorAll('#site-mode [role=radio]').length,
               tabs: document.querySelectorAll('#stats-scope [role=tab]').length,
               switches: document.querySelectorAll('input[role=switch]').length };`);
    assert.deepEqual(r.unnamed, []);
    assert.equal(r.radios, 3);
    assert.equal(r.tabs, 3);
    assert.equal(r.switches, 8);
  });

  test('UI-13 тёмная тема: цвета меняются, текст читается', async () => {
    const dark = await launch({ dark: true, width: 360, height: 900 });
    try {
      await dark.goto(popupPage({ info: INFO.uakinogo }));
      const r = await dark.run(`${tick}
        const bg = getComputedStyle(document.body).backgroundColor;
        const fg = getComputedStyle(document.querySelector('.pref-title')).color;
        return { dark: matchMedia('(prefers-color-scheme: dark)').matches, bg, fg };`);
      assert.equal(r.dark, true);
      const lum = (c) => { const [r1, g, b] = c.match(/\d+/g).map(Number); return 0.2126 * r1 + 0.7152 * g + 0.0722 * b; };
      assert.ok(lum(r.bg) < 60, 'тёмный фон: ' + r.bg);
      assert.ok(lum(r.fg) > 180, 'светлый текст: ' + r.fg);
    } finally {
      await dark.close();
    }
  });
});

// ---------------------------------------------------------------------------
describe('страница «Переход заблокирован»', { skip: SKIP }, () => {
  let page;
  before(async () => { page = await launch({ width: 760, height: 600 }); });
  after(async () => { if (page) await page.close(); });

  test('UI-14 показывает адрес и разрешает открыть его один раз', async () => {
    const target = 'https://cvt-s2.agl008.shop/v/x.xml?cp.domain=uakinogo.io';
    await page.goto(blockedPage(target));
    const r = await page.run(`${tick}
      const url = document.getElementById('url').textContent;
      const open = document.getElementById('open');
      return { url, disabled: open.disabled, title: document.querySelector('h1').textContent };`);
    assert.equal(r.url, target);
    assert.equal(r.disabled, false);
    assert.equal(r.title, 'Сеанс рекламы отменён');
  });

  test('UI-15 «Всё равно открыть» сначала просит разрешение у background', async () => {
    await page.goto(blockedPage('https://ads.example/landing'));
    const r = await page.run(`${tick}
      // background «думает» бесконечно: переход не должен случиться без разрешения
      browser.runtime.sendMessage = (m) => { __calls.push(m); return new Promise(() => {}); };
      document.getElementById('open').click();
      await new Promise((r) => setTimeout(r, 400));
      return { calls: __calls, still: location.protocol };`);
    assert.deepEqual(r.calls, [{ type: 'allowOnce', url: 'https://ads.example/landing' }]);
    assert.equal(r.still, 'file:', 'без ответа background страница не уходит');
  });
});

// ---------------------------------------------------------------------------
describe('content script киносайтов (фикстура uakinogo.io)', { skip: SKIP }, () => {
  let page;
  before(async () => { page = await launch({ width: 1200, height: 900 }); });
  after(async () => { if (page) await page.close(); });

  const VIS = `const vis = (id) => { const el = document.getElementById(id); return !!el && getComputedStyle(el).display !== 'none'; };`;

  test('UI-16 реклама скрыта, интерфейс сайта и плеер — нет', async () => {
    await page.goto(contentPage({ kind: 'movies', body: MOVIE_PAGE, state: STATE.movies }));
    const r = await page.run(`${SETTLE} ${VIS}
      return {
        branding: vis('branding'), rekl: vis('rekl-top'), eas: vis('eas-123-container'),
        fake: vis('fake-btn'), ad: vis('ad-link'),
        title: vis('title'), tabs: vis('tabs'), player: vis('player'), voice: vis('voice'),
        legitInt: vis('legit-int'), legitExt: vis('legit-ext'), nav: vis('nav-ext'),
        getState: __calls.some((c) => c.type === 'getState' && c.scope === 'movies'),
        errors: __errors
      };`);
    assert.deepEqual(r.errors, []);
    assert.equal(r.getState, true);
    for (const k of ['branding', 'rekl', 'eas', 'fake', 'ad']) assert.equal(r[k], false, k + ' должен быть скрыт');
    for (const k of ['title', 'tabs', 'player', 'voice', 'legitInt', 'legitExt', 'nav']) assert.equal(r[k], true, k + ' должен остаться');
  });

  test('UI-17 прозрачный оверлей над плеером обезврежен, плеер кликабелен', async () => {
    await page.goto(contentPage({ kind: 'movies', body: MOVIE_PAGE, state: STATE.movies }));
    const r = await page.run(`${SETTLE}
      const p = document.getElementById('player').getBoundingClientRect();
      const hit = document.elementFromPoint(p.left + p.width / 2, p.top + p.height / 2);
      return { pe: getComputedStyle(document.getElementById('clickjack')).pointerEvents, hit: hit && hit.id };`);
    assert.equal(r.pe, 'none');
    assert.equal(r.hit, 'player');
  });

  test('UI-18 синтетический клик по внешней ссылке (попандер) отменяется', async () => {
    await page.goto(contentPage({ kind: 'movies', body: MOVIE_PAGE, state: STATE.movies }));
    const r = await page.run(`${SETTLE}
      const a = document.createElement('a');
      a.href = 'https://popunder.example/'; a.target = '_blank'; a.textContent = 'x';
      document.body.append(a);
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
      a.dispatchEvent(ev);
      return { prevented: ev.defaultPrevented, href: location.protocol };`);
    assert.equal(r.prevented, true);
    assert.equal(r.href, 'file:');
  });

  test('UI-19 динамически добавленная реклама скрывается', async () => {
    await page.goto(contentPage({ kind: 'movies', body: MOVIE_PAGE, state: STATE.movies }));
    const r = await page.run(`${SETTLE}
      const d = document.createElement('div'); d.className = 'kng-rekl'; d.id = 'late';
      document.getElementById('dyn').append(d);
      ${SETTLE}
      return getComputedStyle(d).display;`);
    assert.equal(r, 'none');
  });

  test('UI-20 счётчики отправляются в background', async () => {
    await page.goto(contentPage({ kind: 'movies', body: MOVIE_PAGE, state: STATE.movies }));
    const c = await page.run(`${SETTLE} await new Promise((r) => setTimeout(r, 900)); return __counts();`);
    assert.ok(c.elements >= 5, JSON.stringify(c));
  });

  test('UI-21 выключение защиты возвращает страницу в исходный вид', async () => {
    await page.goto(contentPage({ kind: 'movies', body: MOVIE_PAGE, state: STATE.movies }));
    const r = await page.run(`${SETTLE}
      window.__state = { active: false, reason: 'whitelist' };
      window.__storageListener({ settings: {} }, 'local');
      ${SETTLE}
      return { rekl: getComputedStyle(document.getElementById('rekl-top')).display,
               pe: getComputedStyle(document.getElementById('clickjack')).pointerEvents,
               marked: document.querySelectorAll('[data-bfa-hidden],[data-bfa-overlay]').length };`);
    assert.notEqual(r.rekl, 'none');
    assert.equal(r.pe, 'auto');
    assert.equal(r.marked, 0);
  });

  test('UI-22 на обычном сайте скрипт ничего не трогает', async () => {
    await page.goto(contentPage({ kind: 'movies', body: MOVIE_PAGE, state: STATE.inactive }));
    const r = await page.run(`${SETTLE} return document.querySelectorAll('[data-bfa-hidden],[data-bfa-overlay]').length;`);
    assert.equal(r, 0);
  });
});

// ---------------------------------------------------------------------------
describe('content script YouTube (фикстура)', { skip: SKIP }, () => {
  let page;
  before(async () => { page = await launch({ width: 1200, height: 900 }); });
  after(async () => { if (page) await page.close(); });

  test('UI-23 реклама в ленте и шапке скрыта, обычные видео — нет', async () => {
    await page.goto(contentPage({ kind: 'youtube', body: YOUTUBE_PAGE, state: STATE.youtube }));
    const r = await page.run(`${SETTLE}
      const vis = (id) => getComputedStyle(document.getElementById(id)).display !== 'none';
      return { masthead: vis('masthead-ad'), feedAd: vis('feed-ad'), feedVideo: vis('feed-video'), errors: __errors };`);
    assert.deepEqual(r.errors, []);
    assert.equal(r.masthead, false);
    assert.equal(r.feedAd, false, 'карточка с рекламой (:has) скрыта');
    assert.equal(r.feedVideo, true);
  });

  test('UI-24 видеореклама: нажата «Пропустить», звук выключен на время рекламы и возвращён после', async () => {
    await page.goto(contentPage({ kind: 'youtube', body: YOUTUBE_PAGE, state: STATE.youtube }));
    const r = await page.run(`${SETTLE}
      const v = document.getElementById('vid');
      const during = { skip: window.__skipClicks, muted: v.muted };
      document.getElementById('movie_player').classList.remove('ad-showing');
      await new Promise((r) => setTimeout(r, 1000));
      return { during, after: { muted: v.muted, rate: v.playbackRate }, ads: __counts().ads };`);
    assert.ok(r.during.skip >= 1, 'кнопка «Пропустить» нажата');
    assert.equal(r.during.muted, true);
    assert.equal(r.after.muted, false, 'звук вернулся');
    assert.ok(r.after.rate <= 4, 'скорость вернулась: ' + r.after.rate);
    assert.ok(r.ads >= 1);
  });

  test('UI-25 диалог «Блокировщики рекламы запрещены» и затемнение удалены', async () => {
    await page.goto(contentPage({ kind: 'youtube', body: YOUTUBE_PAGE, state: STATE.youtube }));
    const r = await page.run(`${SETTLE}
      return { dialog: !!document.getElementById('enforcement'), backdrop: !!document.getElementById('backdrop'), popups: __counts().popups };`);
    assert.equal(r.dialog, false);
    assert.equal(r.backdrop, false);
    assert.ok(r.popups >= 1);
  });

  test('UI-26 SPA-навигация: реклама на новой «странице» тоже скрывается', async () => {
    await page.goto(contentPage({ kind: 'youtube', body: YOUTUBE_PAGE, state: STATE.youtube }));
    const r = await page.run(`${SETTLE}
      history.pushState({}, '', '#watch2');
      const ad = document.createElement('ytd-promoted-video-renderer'); ad.id = 'spa-ad';
      document.body.append(ad);
      document.dispatchEvent(new Event('yt-navigate-finish'));
      ${SETTLE}
      return getComputedStyle(ad).display;`);
    assert.equal(r, 'none');
  });

  test('UI-27 при выключенной защите YouTube страница не меняется', async () => {
    await page.goto(contentPage({ kind: 'youtube', body: YOUTUBE_PAGE, state: { ...STATE.youtube, active: false } }));
    const r = await page.run(`${SETTLE}
      return { masthead: getComputedStyle(document.getElementById('masthead-ad')).display,
               dialog: !!document.getElementById('enforcement'), skip: window.__skipClicks };`);
    assert.notEqual(r.masthead, 'none');
    assert.equal(r.dialog, true);
    assert.equal(r.skip, 0);
  });
});
