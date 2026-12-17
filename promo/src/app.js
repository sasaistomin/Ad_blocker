/* Ad Blocker promo — детерминированная временная шкала.
 * window.render(t) рисует кадр для момента t (секунды). Никаких CSS-анимаций и таймеров:
 * один и тот же t всегда даёт один и тот же кадр, поэтому рендер покадровый и точный. */
'use strict';
(function () {
  const stage = document.getElementById('stage');
  const W = 1080;
  const CX = 490; // центр безопасной зоны по горизонтали

  // ------------------------------------------------------------------ утилиты
  const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, k) => a + (b - a) * k;
  const E = {
    lin: (x) => x,
    out: (x) => 1 - Math.pow(1 - x, 3),
    in: (x) => x * x * x,
    io: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    back: (x) => { const c1 = 1.7, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); },
    expo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x))
  };
  const P = (t, a, b, e = E.io) => e(clamp((t - a) / (b - a)));
  const win = (t, a, b) => t >= a && t < b;
  function h(tag, cls, parent, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    if (parent) parent.appendChild(e);
    return e;
  }
  const T = (x = 0, y = 0, s = 1, r = 0) => `translate(${x}px,${y}px) scale(${s}) rotate(${r}deg)`;
  const show = (e, on) => { e.style.display = on ? '' : 'none'; };
  // псевдослучайный шум, зависящий только от t
  const noise = (t, seed) => Math.sin(t * 91.7 + seed * 12.9) * 0.6 + Math.sin(t * 57.3 + seed * 4.1) * 0.4;

  const CUES = [];
  const cue = (t, s, v = 1) => CUES.push({ t: +t.toFixed(3), s, v });

  // ------------------------------------------------------------------ иконки
  const I = {
    play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z" fill="#fff"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z" fill="#fff"/></svg>',
    mute: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z" fill="#fff"/><path d="M16 9l5 6M21 9l-5 6"/></svg>',
    vol: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z" fill="#fff"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
    ff: '<svg viewBox="0 0 24 24"><path d="M3 5l9 7-9 7zM12 5l9 7-9 7z" fill="#fff"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="#e04a60" stroke-width="3.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    dl: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/></svg>',
    server: '<svg viewBox="0 0 24 24" fill="none" stroke="#f3f1ea" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="4" width="17" height="6.5" rx="2"/><rect x="3.5" y="13.5" width="17" height="6.5" rx="2"/><path d="M7 7.3h.01M7 16.8h.01M11 7.3h6M11 16.8h6"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="#f3f1ea" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8.5" r="4"/><path d="M4.5 20c1.2-3.8 4-5.6 7.5-5.6s6.3 1.8 7.5 5.6"/></svg>',
    tele: '<svg viewBox="0 0 24 24" fill="none" stroke="#f3f1ea" stroke-width="1.8" stroke-linecap="round"><path d="M12 13v8M9 21h6"/><circle cx="12" cy="11" r="2"/><path d="M8 7.5a5.5 5.5 0 0 0 0 7M16 7.5a5.5 5.5 0 0 1 0 7M5.2 4.8a9.5 9.5 0 0 0 0 12.4M18.8 4.8a9.5 9.5 0 0 1 0 12.4"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>',
    cursor: '<svg viewBox="0 0 32 32"><path d="M6 3l19 13.5-8.4 1.6 4.9 9.6-3.9 2-4.9-9.7L6 26z" fill="#fff" stroke="#111" stroke-width="2" stroke-linejoin="round"/></svg>'
  };

  // ------------------------------------------------------------------ шрифты
  (function fonts() {
    const CYR = 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116';
    const LAT = 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
    const fams = [['Roboto Condensed', 'roboto-condensed'], ['Inter', 'inter'], ['JetBrains Mono', 'jetbrains-mono']];
    let css = '';
    for (const [fam, file] of fams) {
      for (const w of [400, 500, 600, 700, 800]) {
        css += `@font-face{font-family:"${fam}";font-weight:${w};font-style:normal;src:url(fonts/${file}-cyrillic-${w}-normal.woff2) format("woff2");unicode-range:${CYR}}`;
        css += `@font-face{font-family:"${fam}";font-weight:${w};font-style:normal;src:url(fonts/${file}-latin-${w}-normal.woff2) format("woff2");unicode-range:${LAT}}`;
      }
      css += `@font-face{font-family:"${fam}";font-weight:900;src:url(fonts/${file}-cyrillic-800-normal.woff2) format("woff2");unicode-range:${CYR}}`;
      css += `@font-face{font-family:"${fam}";font-weight:900;src:url(fonts/${file}-latin-800-normal.woff2) format("woff2");unicode-range:${LAT}}`;
    }
    h('style', '', document.head, css);
  })();

  // ------------------------------------------------------------------ общий слой
  const bg = h('div', '', stage); bg.id = 'bg';
  const beam = h('div', '', stage); beam.id = 'beam';
  const beamRed = h('div', '', stage); beamRed.id = 'beamRed';
  const SC = {};
  for (const k of ['hook', 'yt', 'mv', 'pp', 'pv', 'inst', 'cta']) SC[k] = h('div', 'scene', stage);
  const vign = h('div', '', stage); vign.id = 'vignette';
  const chipEl = h('div', '', stage); chipEl.id = 'chip';
  const hlEl = h('div', '', stage); hlEl.id = 'hl';
  const subsEl = h('div', '', stage); subsEl.id = 'subs';
  const ringEl = h('div', '', stage); ringEl.id = 'ring';
  const cursorEl = h('div', '', stage, I.cursor); cursorEl.id = 'cursor';

  // разбор «*акцент*»
  function tokens(s) {
    const out = [];
    let acc = false;
    for (let w of s.split(' ')) {
      let a = acc;
      if (w.startsWith('*')) { w = w.slice(1); a = true; acc = true; }
      if (w.endsWith('*')) { w = w.slice(0, -1); acc = false; }
      out.push({ w, acc: a });
    }
    return out;
  }

  // ------------------------------------------------------------------ курсор
  let CUR = null;
  function cursor(t, pts, clicks = []) {
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    if (t < t0 - 0.2 || t > t1 + 0.45) return;
    const v = (q) => (typeof q === 'function' ? q() : q);
    let x, y;
    if (t <= t0) { x = v(pts[0][1]); y = v(pts[0][2]); }
    else if (t >= t1) { const p = pts[pts.length - 1]; x = v(p[1]); y = v(p[2]); }
    else {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        if (t >= a[0] && t <= b[0]) {
          const k = P(t, a[0], b[0], E.io);
          x = lerp(v(a[1]), v(b[1]), k); y = lerp(v(a[2]), v(b[2]), k);
          break;
        }
      }
    }
    const op = Math.min(P(t, t0 - 0.2, t0, E.out), 1 - P(t, t1 + 0.25, t1 + 0.45, E.in));
    CUR = { x, y, op, clicks };
  }
  function renderCursor(t) {
    if (!CUR) { show(cursorEl, false); show(ringEl, false); return; }
    let press = 0, ring = -1;
    for (const c of CUR.clicks) {
      const d = t - c;
      if (d > -0.08 && d < 0.14) press = Math.max(press, 1 - Math.abs(d - 0.02) / 0.1);
      if (d >= 0 && d < 0.42) ring = d / 0.42;
    }
    show(cursorEl, true);
    cursorEl.style.opacity = CUR.op;
    cursorEl.style.transform = `translate(${CUR.x - 12}px,${CUR.y - 6}px) scale(${1 - 0.16 * clamp(press)})`;
    if (ring >= 0) {
      show(ringEl, true);
      ringEl.style.left = CUR.x + 'px'; ringEl.style.top = CUR.y + 'px';
      ringEl.style.transform = `scale(${0.3 + 0.9 * E.out(ring)})`;
      ringEl.style.opacity = (1 - ring) * CUR.op;
    } else show(ringEl, false);
  }
  const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const cx = (el, dx = 0) => () => center(el)[0] + dx;
  const cy = (el, dy = 0) => () => center(el)[1] + dy;

  // ------------------------------------------------------------------ компоненты
  function makeFilm(parent, cls = '') {
    const f = h('div', 'film ' + cls, parent);
    h('div', 'sun', f); const m1 = h('div', 'm1', f); const m2 = h('div', 'm2', f);
    return { el: f, set(t) { m1.style.transform = `translateX(${-((t * 6) % 40)}px)`; m2.style.transform = `translateX(${-((t * 14) % 60)}px)`; } };
  }
  function makePlayer(parent, w = 820, hgt = 461, filmCls = '') {
    const el = h('div', 'player', parent);
    el.style.width = w + 'px'; el.style.height = hgt + 'px';
    const film = makeFilm(el, filmCls);
    const ad = h('div', 'adv', el, 'МЕГА<br>РАСПРОДАЖА<small>−70% ТОЛЬКО СЕГОДНЯ</small>');
    const dim = h('div', 'dim', el);
    const badge = h('div', 'badge-ad', el, 'Реклама · 0:15');
    const skip = h('div', 'skip', el, 'Пропустить <svg viewBox="0 0 24 24" width="30" height="30"><path d="M5 5l9 7-9 7zM16 5h3v14h-3z" fill="#fff"/></svg>');
    const prog = h('div', 'prog', el); const fill = h('i', '', prog);
    const big = h('div', 'bigicon', el, I.play);
    const chips = h('div', 'pchips', el);
    const ok = h('div', 'ok', el, I.check + 'без рекламы');
    return { el, film, ad, dim, badge, skip, prog, fill, big, chips, ok };
  }
  function makeWindow(parent, tabTitle, url) {
    const el = h('div', 'win', parent);
    const top = h('div', 'top', el);
    h('div', 'dots', top, '<i></i><i></i><i></i>');
    const tab = h('div', 'tab', top, '<b></b><span></span>');
    tab.querySelector('span').textContent = tabTitle;
    const addr = h('div', 'addr', el);
    h('div', 'nav', addr, '‹ ›');
    const urlEl = h('div', 'url', addr); urlEl.textContent = url;
    h('div', 'ext', addr, '<img src="vendor/icon.svg" alt="">');
    const body = h('div', 'body', el);
    return { el, top, tab, url: urlEl, body };
  }
  function collapse(el, t, t0, H, M = 0, prop = 'marginBottom') {
    const k = P(t, t0, t0 + 0.3, E.io);
    const f = clamp(1 - Math.abs(t - (t0 - 0.06)) / 0.14);
    el.style.height = H * (1 - k) + 'px';
    el.style[prop] = M * (1 - k) + 'px';
    el.style.opacity = 1 - k;
    el.style.transform = `scale(${1 - 0.05 * k})`;
    el.style.boxShadow = f > 0 ? `0 0 0 5px rgba(224,74,96,${f.toFixed(3)})` : 'none';
  }
  function popIn(el, t, t0, d = 0.32, from = 0.6) {
    const k = P(t, t0, t0 + d, E.back);
    el.style.opacity = clamp((t - t0) / (d * 0.5));
    return lerp(from, 1, k);
  }

  // ================================================================== 1. ХУК
  const hook = {};
  (function buildHook() {
    const r = SC.hook;
    const w = makeWindow(r, 'Фильм онлайн', 'kinoteatr.example/film/1234');
    hook.w = w;
    const pg = h('div', 'page', w.body);
    hook.pl = makePlayer(pg, 820, 461);
    hook.pl.badge.textContent = 'Реклама · 0:15';
    hook.pl.skip.className = 'skip wait';
    hook.pl.skip.textContent = 'Пропустить через 5';
    hook.pl.prog.classList.add('ad');
    hook.pl.big.style.display = 'none'; hook.pl.ok.style.display = 'none'; hook.pl.dim.style.display = 'none';
    const vt = h('div', 'vt', pg, 'Фильм: Закат над горами');
    h('div', 'vmeta', pg, '<b></b>Кинотеатр онлайн · 2 ч 04 мин');
    hook.vt = vt;
    const ads = [
      { t: 0.10, x: 110, y: 560, r: -4, html: '<div class="ad ad-prize"><div class="t">ВЫ ВЫИГРАЛИ ПРИЗ!</div><div class="b">Нажмите, чтобы забрать подарок<br><span class="btn">ЗАБРАТЬ</span></div></div>' },
      { t: 0.26, x: 500, y: 1010, r: 5, html: '<div class="ad ad-sale">−90%<small>СКИДКА</small></div>' },
      { t: 0.42, x: 170, y: 1140, r: -2, html: `<div class="ad ad-watch">${I.play}СМОТРЕТЬ</div>` },
      { t: 0.58, x: 540, y: 600, r: 6, html: '<div class="ad ad-tab"><div class="pt"><i></i><i></i><i></i>&nbsp;Новая вкладка</div><div class="pb">ГОРЯЧИЕ ПРЕДЛОЖЕНИЯ</div></div>' },
      { t: 0.74, x: 80, y: 870, r: -3, html: '<div class="ad ad-notif">Сайт хочет показывать уведомления<div class="row"><span>Разрешить</span><span>Блокировать</span></div></div>' },
      { t: 0.90, x: 450, y: 780, r: 3, html: '<div class="ad ad-teaser"><div class="im"></div><div>Шок! Вы не поверите, что было дальше…</div></div>' },
      { t: 1.04, x: 520, y: 1170, r: -6, html: `<div class="ad ad-dl">${I.dl}СКАЧАТЬ</div>` },
      { t: 1.18, x: 130, y: 690, r: 2, html: '<div class="ad ad-upd">Ваш браузер устарел!<br><span class="btn">Обновить</span></div>' }
    ];
    hook.ads = ads.map((a) => {
      const holder = h('div', 'abs', r, a.html);
      const el = holder.firstChild;
      holder.remove();
      r.appendChild(el);
      el.style.left = a.x + 'px'; el.style.top = a.y + 'px';
      cue(a.t, 'ping', 0.8);
      return { ...a, el };
    });
    hook.scrim = h('div', 'scrim', r);
    // настоящий переключатель из шапки popup, ×6
    const sw = h('div', 'bigswitch', r);
    const host = h('div', 'pp pp-power', sw);
    host.style.width = 'auto'; host.style.background = 'none';
    const tmp = document.createElement('div'); tmp.innerHTML = window.POPUP_HTML;
    host.appendChild(tmp.querySelector('.power'));
    hook.sw = sw; hook.swHost = host;
    hook.track = host.querySelector('.power-track'); hook.knob = host.querySelector('.power-knob');
    // логотип
    const lw = h('div', 'logo-wrap', r);
    hook.logo = h('img', 'abs', lw); hook.logo.src = 'vendor/icon.svg';
    Object.assign(hook.logo.style, { left: CX - 130 + 'px', top: '640px', width: '260px', height: '260px' });
    hook.word = h('div', 'wordmark', lw); hook.word.textContent = window.BRAND; hook.word.style.top = '935px';
    hook.word.style.fontSize = '124px'; hook.word.style.whiteSpace = 'nowrap';
    hook.tag = h('div', 'tagline', lw, 'блокировщик рекламы для Firefox'); hook.tag.style.top = '1075px';
    hook.lw = lw;
    cue(0, 'riser', 1); cue(1.62, 'click', 1.2); cue(1.72, 'whoosh', 1); cue(2.2, 'boom', 1);
  })();
  function updHook(t) {
    const shake = P(t, 0.1, 1.4, E.in) * (1 - P(t, 1.45, 1.6));
    const sx = noise(t, 1) * 12 * shake, sy = noise(t, 2) * 10 * shake;
    // окно с фильмом
    const suck = P(t, 1.72, 2.05, E.in);
    hook.w.el.style.transform = T(sx * 0.5, sy * 0.5 + suck * 120, 1 - 0.4 * suck);
    hook.w.el.style.opacity = 1 - suck;
    const pl = hook.pl;
    pl.fill.style.width = (8 + t * 9) + '%';
    pl.film.set(t);
    hook.ads.forEach((a, i) => {
      const k = popIn(a.el, t, a.t, 0.26, 0.4);
      const ts = 1.72 + i * 0.035;
      const q = P(t, ts, ts + 0.32, E.in);
      const rect = { w: a.el.offsetWidth, h: a.el.offsetHeight };
      const dx = (CX - (a.x + rect.w / 2)) * q, dy = (900 - (a.y + rect.h / 2)) * q;
      a.el.style.transform = T(sx + dx, sy + dy, k * (1 - q), a.r + q * 160);
      if (q > 0) a.el.style.opacity = 1 - q;
      show(a.el, t >= a.t && q < 1);
    });
    hook.scrim.style.opacity = 0.55 * P(t, 1.42, 1.6) * (1 - P(t, 2.0, 2.3));
    // переключатель
    const swIn = P(t, 1.38, 1.56, E.back), swOut = P(t, 2.0, 2.22, E.in);
    show(hook.sw, t >= 1.38 && t < 2.25);
    hook.swHost.style.transform = `scale(${6 * swIn * (1 - swOut)})`;
    hook.swHost.style.opacity = 1 - swOut;
    const on = P(t, 1.62, 1.74, E.out);
    hook.knob.style.transform = `translateX(${18 * on}px)`;
    hook.track.style.background = `color-mix(in srgb, #b0213a ${on * 100}%, #d3d7e0)`;
    cursor(t, [[1.42, 760, 1250], [1.6, CX + 52, 905]], [1.62]);
    if (t > 1.9) CUR = null;
    // логотип
    const li = P(t, 2.2, 2.5, E.back), lo = P(t, 2.74, 2.98, E.in);
    show(hook.lw, t >= 2.2);
    hook.logo.style.transform = T(0, -40 * lo, (0.5 + 0.5 * li) * (1 - 0.3 * lo));
    hook.logo.style.opacity = clamp((t - 2.2) / 0.12) * (1 - lo);
    const wr = P(t, 2.34, 2.62, E.out);
    hook.word.style.clipPath = `inset(0 ${(1 - wr) * 100}% 0 0)`;
    hook.word.style.transform = T(0, -60 * lo, 1); hook.word.style.opacity = 1 - lo;
    const tg = P(t, 2.5, 2.72, E.out);
    hook.tag.style.opacity = tg * (1 - lo); hook.tag.style.transform = T(0, 16 * (1 - tg) - 60 * lo);
  }

  // ================================================================== 2. YOUTUBE
  const yt = {};
  (function buildYT() {
    const r = SC.yt;
    const w = makeWindow(r, 'Видео — YouTube', 'youtube.com/watch?v=k3Fm9Q');
    yt.w = w;
    // страница просмотра
    yt.watch = h('div', 'page', w.body);
    yt.pl = makePlayer(yt.watch, 820, 461);
    yt.strip = h('div', 'abs', yt.pl.el); // лента из 3 видео для переходов
    Object.assign(yt.strip.style, { left: 0, top: 0, width: '2460px', height: '461px', display: 'flex' });
    yt.stripFilms = ['f2', 'f3', 'f4'].map((c) => { const box = h('div', '', yt.strip); Object.assign(box.style, { position: 'relative', width: '820px', height: '461px', flex: 'none' }); return makeFilm(box, c); });
    yt.pl.el.insertBefore(yt.strip, yt.pl.ad);
    h('div', 'vt', yt.watch, 'Как снимают закаты: 10 приёмов');
    h('div', 'vmeta', yt.watch, '<b></b>Канал о съёмке · 1,2 млн просмотров');
    // модальное окно анти-адблока
    yt.modal = h('div', 'abs', yt.watch);
    Object.assign(yt.modal.style, { left: '110px', top: '120px', width: '640px', padding: '34px 36px', borderRadius: '22px', background: '#24252f', boxShadow: '0 30px 70px rgba(0,0,0,.6)', color: '#f1f1f4' });
    yt.modal.innerHTML = '<div style="font:800 40px/1.1 \'Roboto Condensed\'">Блокировщики рекламы запрещены</div><div style="margin-top:14px;font:500 26px/1.35 Inter;color:#b7b9c8">Отключите блокировщик или разрешите рекламу на этом сайте.</div><div style="display:flex;gap:14px;margin-top:24px"><span style="font:700 26px/1 Inter;background:#f1f1f4;color:#111;padding:14px 22px;border-radius:24px">Разрешить</span><span style="font:600 26px/1 Inter;color:#9ea0b2;padding:14px 10px">Подробнее</span></div>';
    yt.modalDim = h('div', 'dim', yt.watch); yt.watch.insertBefore(yt.modalDim, yt.modal);
    yt.modalDim.style.borderRadius = '0';
    // лента
    yt.feed = h('div', 'feed', w.body);
    yt.mast = h('div', 'mast coll', yt.feed, '<i>Реклама</i>Тариф «Безлимит» — первый месяц бесплатно');
    const row = h('div', 'frow', yt.feed);
    const fl = h('div', 'fl', row), fr = h('div', 'fr', row);
    const mini = h('div', 'mini', fl); yt.miniFilm = makeFilm(mini, 'f3');
    h('div', 'vt', fl, 'Горы на рассвете — 4K').style.fontSize = '28px';
    yt.shelf = h('div', 'shelf coll', fl, '<div class="pi"><span class="adtag">Промо</span></div><div class="pi"></div><div class="pi"></div>');
    yt.recs = [];
    for (let i = 0; i < 5; i++) {
      const ad = i === 1 || i === 3;
      const rec = h('div', 'rec coll' + (ad ? ' adr' : ''), fr);
      const th = h('div', 'th', rec);
      if (ad) h('span', 'adtag', th, i === 1 ? 'Реклама' : 'Спонсор'); else makeFilm(th, ['f2', 'f3', 'f4', '', 'f2'][i]);
      h('div', 'tx', rec, '<i style="width:90%"></i><i style="width:70%"></i><i style="width:45%"></i>');
      yt.recs.push(rec);
    }
    // код ответа плеера
    yt.code = h('div', 'code', r);
    yt.code.innerHTML = '<div class="ch">POST /youtubei/v1/player → ответ</div><div class="cb"></div>';
    const cb = yt.code.querySelector('.cb');
    const lines = [
      ['{', ''], ['  <span class="k">"videoDetails"</span>: { … },', ''], ['  <span class="k">"streamingData"</span>: { … },', ''],
      ['  "adPlacements": [ … ],', 'ad'], ['  "playerAds": [ … ],', 'ad'], ['  "adSlots": [ … ],', 'ad'],
      ['  <span class="k">"captions"</span>: { … }', ''], ['}', '']
    ];
    yt.codeLines = lines.map(([html, c]) => { const ln = h('div', 'ln ' + c, cb, html); if (c) { const s = h('s', '', ln); s.style.width = '0'; } return ln; });
    yt.adLines = yt.codeLines.filter((l) => l.classList.contains('ad'));
    // таймкоды звуков
    cue(3.82, 'click'); cue(4.5, 'whoosh', 0.6); cue(4.8, 'zip'); cue(5.35, 'pop', 0.8);
    [6.45, 6.7, 6.95].forEach((s) => cue(s, 'click', 0.9));
    cue(5.95, 'whoosh', 0.7); cue(7.3, 'whoosh', 0.7);
    [7.75, 8.1, 8.45, 8.8].forEach((s) => cue(s, 'click', 0.9));
    cue(9.32, 'pop', 0.8); cue(9.86, 'click'); cue(10.02, 'pop', 0.6);
    [10.55, 10.9, 11.25].forEach((s) => cue(s, 'swish', 0.7));
    cue(11.38, 'whoosh', 1);
  })();
  function updYT(t) {
    const w = yt.w, pl = yt.pl;
    // вход и выход окна
    const enter = P(t, 2.98, 3.3, E.out);
    const exit = P(t, 11.35, 11.62, E.in);
    const back = P(t, 5.95, 6.25) * (1 - P(t, 7.25, 7.55));
    w.el.style.transform = T(-1100 * exit, 260 * (1 - enter), (0.9 + 0.1 * enter) * (1 - 0.1 * back));
    w.el.style.opacity = enter * (1 - 0.65 * back);
    w.el.style.filter = back > 0 ? `blur(${4 * back}px)` : 'none';

    const onFeed = win(t, 7.35, 9.18);
    show(yt.feed, onFeed); show(yt.watch, !onFeed);
    // адрес
    let url = 'youtube.com/watch?v=k3Fm9Q';
    if (onFeed) url = 'youtube.com';
    if (t >= 10.55) url = 'youtube.com/watch?v=Zp41aT';
    if (t >= 10.9) url = 'youtube.com/watch?v=b7QwX2';
    if (t >= 11.25) url = 'youtube.com/watch?v=Lm0c8R';
    w.url.textContent = url;

    // ---- плеер: 3.0–6.0 реклама
    pl.film.set(t);
    const ad1 = t < 3.84, ad2 = win(t, 4.55, 5.36);
    show(pl.ad, ad1 || ad2);
    pl.ad.className = 'adv' + (ad2 ? ' a2' : '');
    pl.ad.innerHTML = ad2 ? 'НОВЫЙ<br>СМАРТФОН<small>ЗАКАЖИ СЕЙЧАС</small>' : 'МЕГА<br>РАСПРОДАЖА<small>−70% ТОЛЬКО СЕГОДНЯ</small>';
    show(pl.badge, ad1 || ad2);
    pl.badge.textContent = ad2 ? 'Реклама · 0:30' : 'Реклама · 0:15';
    show(pl.skip, ad1 && t >= 3.3);
    if (ad1 && t >= 3.3) pl.skip.style.transform = `translateX(${(1 - P(t, 3.3, 3.5, E.out)) * 300}px)`;
    pl.prog.className = 'prog' + (ad1 || ad2 ? ' ad' : '');
    let pr;
    if (ad1) pr = 4 + (t - 3) * 6;
    else if (ad2) pr = t < 4.8 ? 3 : 3 + 97 * P(t, 4.8, 5.3, E.in);
    else pr = 12 + (t - 3.84) * 2.2;
    pl.fill.style.width = pr + '%';
    // чипы звука и скорости
    let chips = '';
    if (ad2 && t >= 4.62) chips = `<span class="pchip">${I.mute}без звука</span>` + (t >= 4.8 ? `<span class="pchip">${I.ff}перемотка</span>` : '');
    if (win(t, 5.36, 6.0)) chips = `<span class="pchip">${I.vol}100%</span><span class="pchip">1×</span>`;
    if (pl.chips.innerHTML !== chips) pl.chips.innerHTML = chips;
    pl.chips.style.transform = `scale(${win(t, 5.36, 6) ? popIn(pl.chips, t, 5.36, 0.3, 0.6) : 1})`;
    if (!win(t, 5.36, 6)) pl.chips.style.opacity = 1;
    // флэш при клике по «Пропустить»
    pl.dim.style.display = 'none';
    // модалка 9.2–10.4
    const mIn = P(t, 9.3, 9.5, E.back), mOut = P(t, 9.86, 10.02, E.in);
    const modalOn = win(t, 9.28, 10.05);
    show(yt.modal, modalOn); show(yt.modalDim, modalOn);
    yt.modal.style.transform = `scale(${(0.7 + 0.3 * mIn) * (1 - 0.15 * mOut)})`;
    yt.modal.style.opacity = clamp((t - 9.3) / 0.1) * (1 - mOut);
    yt.modalDim.style.opacity = clamp((t - 9.28) / 0.1) * (1 - mOut);
    const paused = win(t, 9.28, 10.02);
    const playFlash = win(t, 10.02, 10.35);
    show(pl.big, paused || playFlash);
    pl.big.innerHTML = paused ? I.pause : I.play;
    pl.big.style.transform = playFlash ? `scale(${1 + 0.5 * P(t, 10.02, 10.35, E.out)})` : 'none';
    pl.big.style.opacity = playFlash ? 1 - P(t, 10.02, 10.35) : 1;
    if (paused) pl.fill.style.width = (12 + (9.28 - 3.84) * 2.2) + '%';
    // переходы между видео 10.4–11.5
    const sw = P(t, 10.5, 10.62) + P(t, 10.85, 10.97) + P(t, 11.2, 11.32);
    yt.strip.style.display = t >= 10.45 ? 'flex' : 'none';
    yt.strip.style.transform = `translateX(${820 - 820 * sw}px)`;
    yt.stripFilms.forEach((f) => f.set(t));
    if (t >= 10.45) pl.fill.style.width = (2 + ((t - 10.5) % 0.35) * 10) + '%';
    const okOn = t >= 10.62;
    show(pl.ok, okOn);
    if (okOn) {
      const last = t >= 11.32 ? 11.32 : t >= 10.97 ? 10.97 : 10.62;
      pl.ok.style.transform = `scale(${popIn(pl.ok, t, last, 0.25, 0.5)})`;
    }
    // курсор «Пропустить»
    if (t < 4.2) cursor(t, [[3.42, 700, 1250], [3.78, cx(pl.skip, -20), cy(pl.skip)]], [3.82]);
    else if (win(t, 9.5, 10.3)) cursor(t, [[9.55, 820, 1200], [9.82, () => center(yt.modal)[0] + 270, () => center(yt.modal)[1] - 110]], [9.86]);

    // ---- код 6.0–7.4
    const cIn = P(t, 5.95, 6.3, E.out), cOut = P(t, 7.2, 7.45, E.in);
    show(yt.code, win(t, 5.9, 7.5));
    yt.code.style.transform = T(0, 300 * (1 - cIn) + 400 * cOut, 0.94 + 0.06 * cIn);
    yt.code.style.opacity = cIn * (1 - cOut);
    yt.adLines.forEach((ln, i) => {
      const t0 = 6.45 + i * 0.25;
      ln.querySelector('s').style.width = (P(t, t0 - 0.12, t0, E.out) * 92) + '%';
      const k = P(t, t0 + 0.12, t0 + 0.36, E.io);
      ln.style.height = 48 * (1 - k) + 'px';
      ln.style.opacity = 1 - k;
    });

    // ---- лента 7.4–9.2
    yt.miniFilm.set(t);
    collapse(yt.mast, t, 7.75, 104, 16);
    collapse(yt.recs[1], t, 8.1, 112, 12);
    collapse(yt.shelf, t, 8.45, 150, 14, 'marginTop');
    collapse(yt.recs[3], t, 8.8, 0 + 112, 12);
  }

  // ================================================================== 3. КИНОСАЙТЫ
  const mv = {};
  (function buildMV() {
    const r = SC.mv;
    const w = makeWindow(r, 'Фильм онлайн — Кинотеатр', 'kinoteatr.example/film/zakat');
    mv.w = w;
    mv.site = h('div', 'ksite', w.body);
    h('div', 'khead', mv.site, '<span class="klogo">КИНОТЕАТР</span><span class="knav"><i></i><i></i><i></i></span>');
    mv.teaser = h('div', 'teaser coll', mv.site, '<div>Тизер: похудей за неделю</div><div>Новые игры — играть сейчас</div>');
    mv.pl = makePlayer(mv.site, 820, 380);
    mv.pl.badge.style.display = 'none'; mv.pl.skip.style.display = 'none'; mv.pl.ok.style.display = 'none';
    mv.pl.ad.style.display = 'none';
    mv.marks = [h('em', '', mv.pl.prog), h('em', '', mv.pl.prog)];
    mv.marks[0].style.left = '0.8%'; mv.marks[1].style.left = '48%';
    mv.glass = h('div', 'glass', mv.pl.el, '<span>прозрачный слой · ссылка на рекламу</span>');
    const fakes = h('div', 'fakes', mv.site);
    mv.fakes = [
      h('div', 'fake g coll', fakes, I.play + 'Смотреть'),
      h('div', 'fake o coll', fakes, I.dl + 'Скачать'),
      h('div', 'fake b coll', fakes, I.play + 'Play')
    ];
    mv.fakesRow = fakes;
    // страница блокировки — настоящая разметка pages/blocked.html
    mv.bwrap = h('div', 'bpwrap', w.body);
    mv.bp = h('div', 'bp', mv.bwrap, window.BLOCKED_HTML);
    const S = 1.34;
    Object.assign(mv.bp.style, { width: 860 / S + 'px', height: 642 / S + 'px', transform: `scale(${S})` });
    mv.bp.querySelector('#url').textContent = 'https://ad-network.example/click?zone=7731&cp.domain=kinoteatr.example';
    mv.bpBack = mv.bp.querySelector('#back');
    mv.bp.querySelector('.kind').textContent = window.BRAND;
    // конфиг плеера
    mv.code = h('div', 'code', r);
    mv.code.style.top = '880px';
    mv.code.innerHTML = '<div class="ch">настройки плеера (iframe)</div><div class="cb"></div>';
    const cb = mv.code.querySelector('.cb');
    const L = [
      ['player.init({', ''], ['  file: <span class="str">"film-1080.m3u8"</span>,', ''],
      ['  preroll: "ads…/vast.xml",', 'ad'], ['  midroll: [{ time: "45:00" }],', 'ad'],
      ['  subtitle: <span class="str">"ru.vtt"</span>', ''], ['})', '']
    ];
    mv.codeLines = L.map(([html, c]) => { const ln = h('div', 'ln ' + c, cb, html); if (c) { const s = h('s', '', ln); s.style.width = '0'; } return ln; });
    mv.adLines = mv.codeLines.filter((l) => l.classList.contains('ad'));
    // всплывающие окна
    const pw = [
      { x: 70, y: 560, r: -6, c: 'linear-gradient(135deg,#f43f5e,#f59e0b)', tx: 'ВЫИГРЫШ ЖДЁТ!' },
      { x: 600, y: 600, r: 5, c: 'linear-gradient(135deg,#8b5cf6,#06b6d4)', tx: 'СУПЕР-ПРЕДЛОЖЕНИЕ' },
      { x: 560, y: 1020, r: -3, c: 'linear-gradient(135deg,#22c55e,#0ea5e9)', tx: 'ЛУЧШИЕ ЦЕНЫ' }
    ];
    mv.pops = pw.map((p) => {
      const el = h('div', 'popwin', r, `<div class="pt"><i></i><i></i><i></i>&nbsp;новое окно</div><div class="pb" style="background:${p.c}">${p.tx}</div><div class="stamp">${I.x}</div>`);
      el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
      return { ...p, el, stamp: el.querySelector('.stamp') };
    });
    mv.badTab = h('div', 'tab bad', w.top, '<b></b><span>Реклама…</span>');
    // элементы управления плеером
    mv.pctl = h('div', 'pctl', r);
    ['Озвучка: дубляж', 'Сезон 2 · Серия 5', '1080p', 'Субтитры', 'Перемотка ±10 с'].forEach((s) => h('span', '', mv.pctl, `<b style="color:#1f7a4a;display:flex">${I.check}</b>${s}`));
    mv.ctlItems = [...mv.pctl.children];
    // список сайтов
    mv.dom = h('div', 'domains', r);
    mv.dom.style.top = '560px';
    mv.dom.innerHTML = '<div class="dom-main">uakinogo.io</div><div class="dom-tag">отдельный профиль</div>';
    mv.grid = h('div', 'dom-grid', r);
    ['uakino', 'kinogo', 'rezka', 'eneyida', 'uaserials', 'kinoukr', 'anitube', 'и другие'].forEach((d) => h('span', '', mv.grid, `<i></i>${d}`));
    mv.gridItems = [...mv.grid.children];
    mv.auto = h('div', 'dom-auto', r, '<b>+ любой киносайт</b> — расширение находит его само по встроенному видеоплееру');
    // звуки
    cue(11.95, 'click', 0.9); cue(12.25, 'click', 0.9); cue(13.1, 'click');
    [13.14, 13.24, 13.34].forEach((s) => cue(s, 'swish', 0.6));
    cue(13.48, 'thud'); cue(13.64, 'thud'); cue(13.75, 'pop', 0.6); cue(14.05, 'click');
    cue(14.4, 'pop', 0.6); cue(14.86, 'whoosh', 0.8); cue(15.2, 'click');
    [15.85, 16.05, 16.22, 16.39].forEach((s) => cue(s, 'click', 0.9));
    cue(16.9, 'glitch'); cue(17.08, 'thud', 1.2); cue(18.2, 'click'); cue(18.62, 'thud', 0.7); cue(18.8, 'pop', 0.8);
    [19.5, 19.62, 19.74, 19.86, 19.98].forEach((s) => cue(s, 'tick', 0.9));
    cue(20.45, 'whoosh', 0.8);
    [20.72, 20.95, 21.03, 21.11, 21.19, 21.27, 21.35, 21.43, 21.51].forEach((s, i) => cue(s, i === 0 ? 'pop' : 'tick', i === 0 ? 0.9 : 0.5));
  })();
  function updMV(t) {
    const w = mv.w, pl = mv.pl;
    const enter = P(t, 11.42, 11.72, E.out);
    const exit = P(t, 20.42, 20.75, E.in);
    const blocked = win(t, 17.08, 18.3);
    const zoomB = blocked ? 0.05 * P(t, 17.08, 17.6, E.out) : 0;
    w.el.style.transform = T(1100 * (1 - enter), 120 * exit, (1 + zoomB) * (1 - 0.2 * exit));
    w.el.style.opacity = 1 - exit;
    show(w.el, t < 20.8);

    // плеер
    const playing = (t >= 15.2 && !win(t, 18.62, 18.8)) || t < 13.1;
    pl.film.set(playing ? t : 13.1);
    show(pl.big, !playing || win(t, 15.2, 15.5) || win(t, 18.8, 19.1));
    pl.big.innerHTML = win(t, 18.62, 18.8) ? I.pause : I.play;
    const fl = win(t, 15.2, 15.5) ? P(t, 15.2, 15.5) : win(t, 18.8, 19.1) ? P(t, 18.8, 19.1) : 0;
    pl.big.style.transform = `scale(${1 + 0.5 * fl})`; pl.big.style.opacity = 1 - fl;
    if (t < 13.1) show(pl.big, false);
    show(pl.dim, win(t, 18.62, 18.8));
    pl.dim.style.opacity = 0.8;
    pl.fill.style.width = (t < 15.2 ? 1 : 1 + (t - 15.2) * 1.4) + '%';
    const mk = P(t, 11.95, 12.3);
    mv.marks[0].style.opacity = 1 - P(t, 11.95, 12.1);
    mv.marks[1].style.opacity = 1 - P(t, 12.25, 12.4);
    mv.marks.forEach((m) => { m.style.transform = `scaleY(${1 + 0.8 * (1 - mk)})`; });
    // резерв: «реклама не ставит паузу»
    let chips = '';
    if (win(t, 18.8, 19.4)) chips = `<span class="pchip">${I.play}фильм продолжается</span>`;
    if (pl.chips.innerHTML !== chips) pl.chips.innerHTML = chips;
    if (chips) pl.chips.style.transform = `scale(${popIn(pl.chips, t, 18.8, 0.25, 0.6)})`;
    // стекло
    const gIn = P(t, 14.38, 14.55, E.out), gOff = P(t, 14.86, 15.1, E.in);
    show(mv.glass, win(t, 14.38, 15.12));
    mv.glass.style.opacity = gIn * (1 - gOff);
    mv.glass.style.transform = `translateY(${-60 * gOff}px) rotate(${-4 * gOff}deg)`;

    // конфиг
    const cIn = P(t, 11.6, 11.85, E.out), cOut = P(t, 12.75, 12.95, E.in);
    show(mv.code, win(t, 11.55, 13.0));
    mv.code.style.transform = T(0, 260 * (1 - cIn) + 400 * cOut, 1);
    mv.code.style.opacity = cIn * (1 - cOut);
    mv.adLines.forEach((ln, i) => {
      const t0 = 11.95 + i * 0.3;
      ln.querySelector('s').style.width = P(t, t0 - 0.12, t0, E.out) * 92 + '%';
      const k = P(t, t0 + 0.12, t0 + 0.34);
      ln.style.height = 48 * (1 - k) + 'px'; ln.style.opacity = 1 - k;
    });

    // попапы
    mv.pops.forEach((p, i) => {
      const t0 = 13.14 + i * 0.1;
      const k = P(t, t0, t0 + 0.24, E.back);
      const [px, py] = [CX, 760];
      const fx = lerp(px - (p.x + 160), 0, k), fy = lerp(py - (p.y + 100), 0, k);
      let s = 0.2 + 0.8 * k, op = clamp((t - t0) / 0.06), extra = '';
      if (i < 2) {
        const ts = 13.48 + i * 0.16;
        const sk = P(t, ts, ts + 0.14, E.back);
        p.stamp.style.transform = `scale(${0.4 + 0.6 * sk}) rotate(${-12 + 12 * sk}deg)`;
        p.stamp.style.opacity = clamp((t - ts) / 0.05);
        const out = P(t, ts + 0.12, ts + 0.3, E.in);
        s *= 1 - out * 0.9; op *= 1 - out;
      } else {
        p.stamp.style.opacity = 0;
        // превращается во вкладку
        const tk = P(t, 13.6, 13.8, E.in);
        s *= 1 - 0.85 * tk; op *= 1 - tk;
        extra = ` translate(${tk * 60}px,${-tk * 640}px)`;
      }
      p.el.style.transform = `translate(${fx}px,${fy}px) scale(${s}) rotate(${p.r * k}deg)` + extra;
      p.el.style.opacity = op;
      show(p.el, t >= t0 && t < 14.0);
    });
    const tabIn = P(t, 13.74, 13.86, E.out), tabOut = P(t, 14.05, 14.22, E.in);
    show(mv.badTab, win(t, 13.74, 14.24));
    mv.badTab.style.maxWidth = 230 * tabIn * (1 - tabOut) + 'px';
    mv.badTab.style.padding = `0 ${20 * tabIn * (1 - tabOut)}px`;
    mv.badTab.style.opacity = 1 - tabOut;

    // фейковые кнопки и тизеры
    collapse(mv.teaser, t, 15.85, 78, 12);
    mv.fakes.forEach((f, i) => {
      const t0 = 16.05 + i * 0.17;
      const k = P(t, t0, t0 + 0.26);
      const fl2 = clamp(1 - Math.abs(t - (t0 - 0.06)) / 0.14);
      f.style.flex = `${1 - k} 1 0px`; f.style.opacity = 1 - k;
      f.style.transform = `scale(${1 - 0.3 * k})`;
      f.style.boxShadow = fl2 > 0 ? `0 0 0 5px rgba(224,74,96,${fl2.toFixed(3)})` : 'none';
    });
    mv.fakesRow.style.gap = 14 * (1 - P(t, 16.3, 16.6)) + 'px';

    // редирект
    const glitch = win(t, 16.88, 17.08);
    w.url.classList.toggle('bad', glitch);
    let url = 'kinoteatr.example/film/zakat';
    if (glitch) url = 'ad-network.example/click?zone=7731';
    if (blocked) url = 'moz-extension://…/pages/blocked.html';
    w.url.textContent = url;
    w.tab.querySelector('span').textContent = blocked ? 'Переход заблокирован' : 'Фильм онлайн — Кинотеатр';
    show(mv.bwrap, blocked);
    mv.site.style.filter = glitch ? `blur(${3 + 3 * Math.abs(noise(t, 5))}px)` : 'none';
    mv.site.style.transform = glitch ? `translateX(${noise(t, 7) * 16}px)` : 'none';
    if (blocked) {
      const k = P(t, 17.08, 17.3, E.out);
      mv.bwrap.style.opacity = k;
      mv.bp.querySelector('.screen').style.transform = `translateY(${20 * (1 - k)}px)`;
    }
    if (win(t, 17.6, 18.5)) cursor(t, [[17.7, 800, 1240], [18.14, cx(mv.bpBack), cy(mv.bpBack)]], [18.2]);
    else if (win(t, 12.8, 13.5)) cursor(t, [[12.86, 760, 1240], [13.06, CX + 20, 770]], [13.1]);
    else if (win(t, 14.6, 15.6)) cursor(t, [[14.66, 780, 1230], [15.16, CX + 10, 790]], [15.2]);
    // управление плеером
    show(mv.pctl, win(t, 19.4, 20.5));
    mv.ctlItems.forEach((c, i) => { const s = popIn(c, t, 19.5 + i * 0.12, 0.28, 0.5); c.style.transform = `scale(${s})`; });
    mv.pctl.style.opacity = 1 - P(t, 20.3, 20.45);
    // список сайтов
    const dIn = P(t, 20.7, 21.0, E.back), dOut = P(t, 21.7, 21.94, E.in);
    show(mv.dom, t >= 20.65); show(mv.grid, t >= 20.65); show(mv.auto, t >= 20.65);
    mv.dom.style.transform = T(0, -40 * dOut, (0.7 + 0.3 * dIn));
    mv.dom.style.opacity = clamp((t - 20.7) / 0.1) * (1 - dOut);
    mv.gridItems.forEach((g, i) => {
      const t0 = 20.95 + i * 0.08;
      const k = P(t, t0, t0 + 0.24, E.out);
      g.style.opacity = k * (1 - dOut); g.style.transform = `translateY(${30 * (1 - k)}px)`;
    });
    const aIn = P(t, 21.5, 21.75, E.out);
    mv.auto.style.opacity = aIn * (1 - dOut); mv.auto.style.transform = `translateY(${20 * (1 - aIn)}px)`;
  }

  // ================================================================== 4. POPUP
  const pp = {};
  const fmt = (n) => (n >= 100000 ? Math.round(n / 1000) + 'k' : n.toLocaleString('ru-RU'));
  const KINDS = ['requests', 'elements', 'popups', 'ads'];
  (function buildPP() {
    const r = SC.pp;
    pp.view = h('div', 'ppview', r);
    pp.cam = h('div', 'ppcam', pp.view);
    const mk = (cls) => {
      const fr = h('div', 'ppframe', pp.cam);
      const root = h('div', 'pp ' + cls, fr, window.POPUP_HTML);
      return { fr, root };
    };
    pp.L = mk('');
    pp.D = mk('dark');
    // телефон
    pp.phone = h('div', 'phone', r);
    const scr = h('div', 'scr', pp.phone);
    h('div', 'notch', scr);
    const bar = h('div', 'ffbar', scr, '<span style="flex:1"></span><span>✕</span>');
    bar.firstChild.textContent = window.BRAND;
    bar.querySelector('span:last-child').textContent = '×';
    pp.mWrap = h('div', 'abs', scr);
    Object.assign(pp.mWrap.style, { left: 0, top: '120px', transformOrigin: '0 0' });
    pp.M = { root: h('div', 'pp dark mobile', pp.mWrap, window.POPUP_HTML) };
    Object.assign(pp.M.root.style, { width: '390px', minHeight: '900px', padding: '0' });
    pp.mWrap.style.transform = 'scale(1.338)';
    cue(21.95, 'whoosh', 0.8); cue(22.62, 'click'); cue(22.72, 'hum', 0.8);
    cue(24.82, 'click'); cue(25.22, 'click'); cue(25.72, 'click');
    cue(26.82, 'click', 0.8); cue(27.35, 'click', 0.8); cue(27.62, 'click', 0.8);
    cue(28.42, 'click', 0.7); cue(29.68, 'click'); cue(29.72, 'swish', 1);
    cue(31.0, 'whoosh', 0.8);
  })();
  function setPopup(r, S, mobile) {
    const q = (s) => r.querySelector(s);
    r.classList.toggle('disabled', !S.enabled);
    q('#opt-enabled').checked = S.power > 0.5;
    q('.power-track').style.background = `color-mix(in srgb, var(--curtain) ${(S.power * 100).toFixed(1)}%, var(--rule))`;
    q('.power-knob').style.transform = `translateX(${(mobile ? 20 : 18) * S.power}px)`;
    const sc = q('#screen');
    sc.dataset.state = S.state;
    q('.screen-light').style.opacity = S.light;
    q('#site-kind').textContent = 'Киносайт';
    const host = q('#site-host');
    host.textContent = 'uakinogo.io';
    host.className = 'screen-host';
    q('#site-state').textContent = S.stateText;
    r.querySelectorAll('#site-mode button').forEach((b) => {
      b.disabled = !S.enabled;
      b.setAttribute('aria-checked', String(b.dataset.mode === S.mode));
    });
    q('#reload-hint').hidden = !S.reload;
    r.querySelectorAll('#stats-scope button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.scope === S.scope)));
    const total = KINDS.reduce((s, k) => s + S.c[k], 0);
    for (const k of KINDS) {
      const n = Math.round(S.c[k]);
      q('#st-' + k).textContent = fmt(n);
      q('#st-' + k).parentElement.classList.toggle('zero', n === 0);
      q('#mix [data-k="' + k + '"]').style.width = total ? (S.c[k] / total) * 100 + '%' : '0';
    }
    const rb = q('#reset-btn');
    rb.disabled = S.scope === 'session';
    rb.textContent = S.scope === 'session' ? 'Сессия сбросится при перезапуске Firefox' : 'Сбросить счётчики сайта';
    for (const k of ['youtube', 'movies', 'ytStripPlayerAds', 'generalNetwork', 'autoDetect', 'closePopunders', 'antiPause']) {
      const el = q('#opt-' + k); el.checked = true; el.disabled = !S.enabled;
    }
    q('details.more').open = S.open;
    q('#version').textContent = 'v' + window.EXT_VERSION;
    q('.bar-name').textContent = window.BRAND;
  }
  const TAB = { requests: 148, elements: 23, popups: 6, ads: 7 };
  const SITE = { requests: 1204, elements: 187, popups: 41, ads: 39 };
  const SESS = { requests: 3871, elements: 512, popups: 96, ads: 118 };
  function popupState(t) {
    const S = { enabled: true, power: 1, state: 'on', light: 1, stateText: 'Защищено профилем UAKinoGo', mode: 'auto', reload: false, scope: 'tab', c: { ...TAB }, open: false };
    // включение
    S.power = P(t, 22.62, 22.76, E.out);
    S.enabled = t >= 22.68;
    if (!S.enabled) { S.state = 'off'; S.stateText = 'Расширение выключено'; }
    S.light = P(t, 22.7, 23.2, (x) => x); // как transition: opacity .5s
    // режимы
    if (t >= 24.82) { S.mode = 'movie'; S.reload = true; }
    if (t >= 25.22) { S.mode = 'off'; S.state = 'paused'; S.stateText = 'Выключено на этом сайте'; }
    if (t >= 25.72) { S.mode = 'auto'; S.state = 'on'; S.stateText = 'Защищено профилем UAKinoGo'; }
    if (t >= 25.22) S.light = 1 - P(t, 25.22, 25.72, (x) => x) + P(t, 25.72, 26.22, (x) => x);
    // счётчики
    const g = P(t, 26.0, 26.6, E.out);
    if (t < 26.0) for (const k of KINDS) S.c[k] = Math.round(TAB[k] * 0.62);
    else for (const k of KINDS) S.c[k] = lerp(TAB[k] * 0.62, TAB[k], g);
    if (t >= 26.82) { S.scope = 'domain'; const k2 = P(t, 26.82, 27.15, E.out); for (const k of KINDS) S.c[k] = lerp(TAB[k], SITE[k], k2); }
    if (t >= 27.35) for (const k of KINDS) S.c[k] = 0;
    if (t >= 27.62) { S.scope = 'session'; const k3 = P(t, 27.62, 27.95, E.out); for (const k of KINDS) S.c[k] = lerp(0, SESS[k], k3); }
    if (t >= 27.95) { S.scope = 'session'; Object.assign(S.c, SESS); }
    S.open = win(t, 28.42, 29.42);
    return S;
  }
  function off(el, root) { let x = 0, y = 0; while (el && el !== root) { x += el.offsetLeft; y += el.offsetTop; el = el.offsetParent; } return [x, y]; }
  function focusOf(root, sel, dy = 0) { const el = root.querySelector(sel); const [x, y] = off(el, root); return [x + el.offsetWidth / 2, y + el.offsetHeight / 2 + dy]; }
  function updPP(t) {
    const S = popupState(t);
    setPopup(pp.L.root, S, false);
    setPopup(pp.D.root, S, false);
    const R = pp.L.root;
    const Hh = R.offsetHeight;
    // камера: [время, [fx, fy], масштаб]
    const full = [180, Hh / 2];
    const sf = Math.min(1.4, 790 / Hh);
    const keys = [
      [22.0, [180, 405 / 1.75], 1.75],
      [23.25, [180, 405 / 1.75], 1.75],
      [23.6, focusOf(R, '#screen', -10), 2.45],
      [24.6, focusOf(R, '#screen', 10), 2.4],
      [26.0, focusOf(R, '#screen', 10), 2.4],
      [26.35, focusOf(R, '.tally'), 2.3],
      [28.0, focusOf(R, '.tally'), 2.3],
      [28.4, focusOf(R, '.prefs', -20), 1.9],
      [29.0, focusOf(R, '.more', 0), 1.95],
      [29.42, focusOf(R, '.more', 0), 1.95],
      [29.75, [180, 405 / 1.3], 1.3],
      [31.0, [180, 405 / 1.3], 1.3]
    ];
    let f = keys[0][1], s = keys[0][2];
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i], b = keys[i + 1];
      if (t >= a[0] && t <= b[0]) { const k = P(t, a[0], b[0], E.io); f = [lerp(a[1][0], b[1][0], k), lerp(a[1][1], b[1][1], k)]; s = lerp(a[2], b[2], k); break; }
      if (t > b[0]) { f = b[1]; s = b[2]; }
    }
    const enter = P(t, 21.97, 22.4, E.out);
    const out = P(t, 30.95, 31.3, E.in);
    const VX = 430, VY = 405; // центр окна просмотра
    pp.cam.style.transform = `translate(${VX - f[0] * s}px,${VY - f[1] * s}px) scale(${s})`;
    pp.view.style.transform = T(0, 700 * (1 - enter) - 160 * out, 1 - 0.2 * out);
    pp.view.style.opacity = enter * (1 - out);
    show(pp.view, t < 31.35);
    // тёмная тема: круговая шторка от главного переключателя
    const [px, py] = focusOf(R, '.power');
    const rad = 1200 * P(t, 29.7, 30.35, E.io);
    pp.D.fr.style.clipPath = `circle(${rad}px at ${px}px ${py}px)`;
    show(pp.D.fr, t >= 29.7);
    // курсор
    const Lr = t >= 29.7 ? pp.D.root : pp.L.root;
    const q = (s2) => Lr.querySelector(s2);
    if (t < 23.2) cursor(t, [[22.3, 820, 1200], [22.58, cx(q('.power-track')), cy(q('.power-track'))]], [22.62]);
    else if (win(t, 24.4, 26.0)) cursor(t, [[24.5, 800, 1250], [24.78, cx(q('[data-mode="movie"]')), cy(q('[data-mode="movie"]'))], [25.18, cx(q('[data-mode="off"]')), cy(q('[data-mode="off"]'))], [25.68, cx(q('[data-mode="auto"]')), cy(q('[data-mode="auto"]'))]], [24.82, 25.22, 25.72]);
    else if (win(t, 26.5, 28.0)) cursor(t, [[26.55, 820, 1250], [26.78, cx(q('[data-scope="domain"]')), cy(q('[data-scope="domain"]'))], [27.3, cx(q('#reset-btn')), cy(q('#reset-btn'))], [27.58, cx(q('[data-scope="session"]')), cy(q('[data-scope="session"]'))]], [26.82, 27.35, 27.62]);
    else if (win(t, 28.1, 28.9)) cursor(t, [[28.12, 820, 1250], [28.38, () => center(q('.more summary'))[0] - 60, cy(q('.more summary'))]], [28.42]);
    else if (win(t, 29.3, 30.2)) cursor(t, [[29.35, 820, 1250], [29.64, cx(q('.power-track')), cy(q('.power-track'))]], [29.68]);
    // телефон
    const ph = P(t, 31.0, 31.4, E.out);
    show(pp.phone, t >= 31.0);
    pp.phone.style.transform = T(0, 500 * (1 - ph) - 40 * P(t, 32.2, 32.5, E.in), 0.85 + 0.15 * ph);
    pp.phone.style.opacity = ph * (1 - P(t, 32.25, 32.5, E.in));
    if (t >= 31.0) {
      const SM = { ...popupState(30.9), power: 1, enabled: true, reload: false, scope: 'tab', c: { ...TAB }, open: false };
      setPopup(pp.M.root, SM, true);
      pp.mWrap.style.transform = `translateY(${-260 * P(t, 31.6, 32.3, E.io)}px) scale(1.338)`;
    }
  }

  // ================================================================== 5. ПРИВАТНОСТЬ
  const pv = {};
  (function buildPV() {
    const r = SC.pv;
    const items = [['server', 'Без серверов'], ['user', 'Без аккаунтов'], ['tele', 'Без телеметрии']];
    pv.rows = items.map(([ic, tx], i) => {
      const row = h('div', 'prow', r, `<div class="ic">${I[ic]}</div><span>${tx}</span><div class="cut"></div>`);
      row.style.top = 600 + i * 160 + 'px';
      return { row, cut: row.querySelector('.cut'), ic: row.querySelector('.ic') };
    });
    pv.note = h('div', 'pnote', r, 'Все правила — внутри расширения.<br>Данные никуда не отправляются.');
    [33.7, 34.05, 34.4].forEach((s) => { cue(s, 'swish', 0.7); cue(s + 0.12, 'click', 0.9); });
    cue(32.5, 'whoosh', 0.6);
  })();
  function updPV(t) {
    pv.rows.forEach((o, i) => {
      const t0 = 32.75 + i * 0.12;
      const k = P(t, t0, t0 + 0.35, E.out);
      const out = P(t, 35.1, 35.38, E.in);
      o.row.style.opacity = k * (1 - out);
      o.row.style.transform = T(-60 * (1 - k), -30 * out);
      // это не «зачёркивание пользы», а отсутствие: иконка пульсирует, полоса — красная черта как на логотипе
      const c = P(t, 33.7 + i * 0.35, 33.95 + i * 0.35, E.out);
      o.cut.style.width = '0';
      o.ic.style.boxShadow = c > 0 ? `inset 0 0 0 2px rgba(255,255,255,.12), 0 0 0 ${6 * c}px rgba(176,33,58,${0.5 * c})` : '';
      o.ic.style.background = c > 0 ? `rgba(176,33,58,${0.35 * c})` : '';
      const ic = o.ic.querySelector('svg');
      ic.style.opacity = 1 - 0.45 * c;
      let slash = o.ic.querySelector('.sl');
      if (!slash) { slash = h('div', 'sl', o.ic); Object.assign(slash.style, { position: 'absolute', width: '12px', height: '96px', borderRadius: '6px', background: '#e04a60', transformOrigin: '50% 50%' }); o.ic.style.position = 'relative'; }
      slash.style.transform = `rotate(45deg) scaleY(${c})`;
    });
    const n = P(t, 34.7, 34.95, E.out), out2 = P(t, 35.1, 35.38, E.in);
    pv.note.style.opacity = n * (1 - out2);
    pv.note.style.transform = `translateY(${20 * (1 - n)}px)`;
  }

  // ================================================================== 6. УСТАНОВКА
  const inst = {};
  const CMD = 'curl -fsSL https://raw.githubusercontent.com/sasaistomin/Ad_blocker/main/install.sh | sh';
  (function buildInst() {
    const r = SC.inst;
    inst.term = h('div', 'term', r, '<div class="th"><i></i><i></i><i></i><span>Терминал — zsh</span></div><div class="tb"><span class="pr">$ </span><span class="cmd"></span><span class="cur"></span><div class="out"></div></div>');
    inst.cmd = inst.term.querySelector('.cmd');
    inst.cur = inst.term.querySelector('.cur');
    inst.out = inst.term.querySelector('.out');
    inst.t0 = 35.85; inst.t1 = 38.05;
    for (let i = 0; i < CMD.length; i += 2) cue(inst.t0 + (inst.t1 - inst.t0) * (i / CMD.length), 'key', 0.55 + 0.2 * ((i * 7) % 3) / 2);
    cue(38.3, 'enter', 1); cue(38.55, 'tick', 0.6); cue(38.95, 'tick', 0.6); cue(39.4, 'ding', 0.9);
    cue(35.45, 'whoosh', 0.7);
  })();
  function updInst(t) {
    const k = P(t, 35.45, 35.85, E.out), out = P(t, 40.3, 40.6, E.in);
    inst.term.style.transform = T(0, 120 * (1 - k) - 80 * out, (0.92 + 0.08 * k) * (1 - 0.06 * out));
    inst.term.style.opacity = k * (1 - out);
    const n = Math.floor(CMD.length * clamp((t - inst.t0) / (inst.t1 - inst.t0)));
    inst.cmd.textContent = CMD.slice(0, n);
    const typing = t < inst.t1 + 0.05;
    inst.cur.style.opacity = typing || Math.floor(t * 2.5) % 2 === 0 ? 1 : 0;
    let o = '';
    if (t >= 38.55) o += '<b>==&gt;</b> Скачиваю исходники (main)…\n';
    if (t >= 38.95) o += `<b>==&gt;</b> ${window.BRAND} ${window.EXT_VERSION} скачан в ~/.ad-blocker\n`;
    if (t >= 39.4) o += '\nКак подключить в Firefox:\n  1. Откройте about:debugging…';
    if (inst.out.innerHTML !== o) inst.out.innerHTML = o;
    if (t >= 38.3) inst.cur.style.display = 'none'; else inst.cur.style.display = '';
  }

  // ================================================================== 7. ФИНАЛ
  const cta = {};
  (function buildCTA() {
    const r = SC.cta;
    cta.logo = h('img', 'cta-logo', r); cta.logo.src = 'vendor/icon.svg';
    cta.title = h('div', 'cta-t cond', r, '<div></div><div class="acc" style="font-size:62px;margin-top:6px">для Firefox</div>');
    cta.title.firstChild.textContent = window.BRAND;
    Object.assign(cta.title.style, { top: '720px', font: '700 104px/1.0 "Roboto Condensed"', whiteSpace: 'nowrap' });
    cta.free = h('div', 'cta-t', r, 'Бесплатно · Открытый код');
    Object.assign(cta.free.style, { top: '905px', font: '600 52px/1.1 Inter', color: '#f2b33d' });
    cta.url = h('div', 'cta-t', r, '<span class="pill-url">github.com/sasaistomin/Ad_blocker</span>');
    cta.url.style.top = '1005px';
    cta.btn = h('div', 'cta-t', r, `<span class="pill-cta">${I.link}Ссылка в профиле</span>`);
    cta.btn.style.top = '1125px';
    cue(40.5, 'boom', 0.9); cue(41.2, 'pop', 0.7); cue(41.45, 'pop', 0.7); cue(41.75, 'click', 1);
  })();
  function updCTA(t) {
    const l = P(t, 40.5, 40.85, E.back);
    cta.logo.style.transform = `scale(${0.4 + 0.6 * l})`;
    cta.logo.style.opacity = clamp((t - 40.5) / 0.12);
    const parts = [[cta.title, 40.8], [cta.free, 41.2], [cta.url, 41.45], [cta.btn, 41.75]];
    for (const [el, t0] of parts) {
      const k = P(t, t0, t0 + 0.35, E.out);
      el.style.opacity = k;
      el.style.transform = `translateY(${30 * (1 - k)}px)`;
    }
    const pulse = t < 43.2 ? 1 + 0.035 * Math.max(0, Math.sin((t - 42.1) * 6.5)) * P(t, 42.1, 42.3) : 1;
    cta.btn.firstChild.style.transform = `scale(${pulse * P(t, 41.75, 42.1, E.back)})`;
  }

  // ================================================================== метка, заголовок, субтитры
  let chipCur = null;
  function renderChip(t) {
    const it = CHIPS.find((c) => t >= c.a && t < c.b);
    if (!it) { show(chipEl, false); return; }
    show(chipEl, true);
    if (chipCur !== it) { chipEl.innerHTML = '<span><i></i></span>'; chipEl.firstChild.append(it.text); chipCur = it; }
    const k = P(t, it.a, it.a + 0.3, E.back), o = P(t, it.b - 0.2, it.b, E.in);
    chipEl.style.opacity = clamp((t - it.a) / 0.12) * (1 - o);
    chipEl.style.transform = `translateY(${-20 * (1 - k) - 10 * o}px)`;
  }
  let hlCur = null;
  function renderHL(t) {
    const it = HL.find((x) => t >= x.a && t < x.b);
    if (!it) { show(hlEl, false); return; }
    show(hlEl, true);
    if (hlCur !== it) {
      hlCur = it;
      hlEl.innerHTML = '';
      const h1 = h('h1', '', hlEl);
      const size = it.size || 68;
      h1.style.fontSize = size + 'px';
      tokens(it.h).forEach((tk, i) => { if (i) h1.append(' '); const s = h('span', 'w' + (tk.acc ? ' acc' : ''), h1); s.textContent = tk.w; });
      if (h1.offsetWidth > 860) {
        const ns = Math.max(64, Math.floor(size * 850 / h1.offsetWidth));
        h1.style.fontSize = ns + 'px';
        if (h1.offsetWidth > 860) h1.style.whiteSpace = 'normal';
      }
      if (it.sub) h('p', '', hlEl).textContent = it.sub;
      hlEl.style.top = it.size ? '300px' : '304px';
    }
    const ws = hlEl.querySelectorAll('h1 .w');
    ws.forEach((w, i) => {
      const t0 = it.a + i * 0.05;
      const k = P(t, t0, t0 + 0.34, E.back);
      w.style.opacity = clamp((t - t0) / 0.12);
      w.style.transform = `translateY(${36 * (1 - k)}px) scale(${0.92 + 0.08 * k})`;
    });
    const p = hlEl.querySelector('p');
    if (p) { const k = P(t, it.a + 0.2, it.a + 0.45, E.out); p.style.opacity = k; p.style.transform = `translateY(${14 * (1 - k)}px)`; }
    const o = P(t, it.b - 0.16, it.b, E.in);
    hlEl.style.opacity = 1 - o;
    hlEl.style.transform = `translateY(${-18 * o}px)`;
  }
  let subCur = null, subWords = [];
  function renderSubs(t) {
    const it = SUBS.find((x) => t >= x.a && t < x.b);
    if (!it) { show(subsEl, false); return; }
    show(subsEl, true);
    if (subCur !== it) {
      subCur = it;
      subsEl.innerHTML = '';
      const box = h('div', 'box', subsEl);
      const tk = tokens(it.text);
      const weight = tk.map((x) => x.w.length + 2);
      const tot = weight.reduce((a, b) => a + b, 0);
      // если записан голос — слова подсвечиваются в темпе речи, иначе равномерно по окну
      const span = it.v ? Math.max(0.3, it.v - 0.04) : Math.max(0.3, it.b - it.a - 0.3);
      let acc = it.a + (it.v ? 0.02 : 0.05);
      subWords = tk.map((x, i) => {
        if (i) box.append(' ');
        const s = h('span', 'w', box);
        s.append(x.w);
        const u = x.acc ? h('u', '', s) : null;
        const start = acc; acc += span * weight[i] / tot;
        return { s, u, start, end: acc };
      });
    }
    const box = subsEl.firstChild;
    const kin = P(t, it.a, it.a + 0.16, E.back), kout = P(t, it.b - 0.1, it.b, E.in);
    box.style.transform = `scale(${(0.9 + 0.1 * kin) * (1 - 0.04 * kout)})`;
    box.style.opacity = clamp((t - it.a) / 0.08) * (1 - kout);
    subWords.forEach((w, i) => {
      const e0 = it.a + i * 0.025;
      const ke = P(t, e0, e0 + 0.18, E.out);
      const cur = t >= w.start && t < w.end;
      const past = t >= w.end;
      const pop = cur ? Math.sin(Math.PI * clamp((t - w.start) / 0.2)) : 0;
      w.s.style.transform = `translateY(${14 * (1 - ke)}px) scale(${1 + 0.035 * pop})`;
      w.s.style.color = cur ? '#f2b33d' : '#f3f1ea';
      w.s.style.opacity = (cur || past ? 1 : 0.5) * clamp(ke * 1.4);
      if (w.u) w.u.style.transform = `scaleX(${P(t, w.start, w.start + 0.25, E.out)})`;
    });
  }

  // ================================================================== фон
  function renderBg(t) {
    let b = 0.3;
    if (t < 1.8) b = 0;
    else if (t < 3.2) b = P(t, 1.8, 2.3, E.out) * (1 - 0.6 * P(t, 2.9, 3.3));
    else if (t < 22) b = 0.4;
    else if (t < 32.5) b = 0.4 + 0.4 * P(t, 22.7, 23.2);
    else if (t < 35.5) b = 0.9;
    else if (t < 40.5) b = 0.45;
    else b = P(t, 40.4, 40.9) * 1;
    beam.style.opacity = b;
    beamRed.style.opacity = win(t, 16.8, 18.4) ? 0.8 * P(t, 17.0, 17.3) * (1 - P(t, 18.2, 18.4)) : 0;
  }

  // ================================================================== кадр
  const SCENES = [
    ['hook', 0, 3.25, updHook], ['yt', 2.85, 11.8, updYT], ['mv', 11.3, 22.3, updMV], ['pp', 21.85, 32.6, updPP],
    ['pv', 32.35, 35.7, updPV], ['inst', 35.35, 40.75, updInst], ['cta', 40.35, 44.1, updCTA]
  ];
  function render(tOut) {
    const t = tOut / window.K; // реальное время ролика → базовая шкала сцен
    CUR = null;
    for (const [k, a, b, fn] of SCENES) {
      const on = t >= a && t < b;
      SC[k].style.display = on ? 'block' : 'none';
      if (on) fn(t);
    }
    renderBg(t); renderChip(t); renderHL(t); renderSubs(t); renderCursor(t);
  }

  window.render = render;
  window.CUES = CUES.sort((a, b) => a.t - b.t).map((c) => ({ ...c, t: +(c.t * window.K).toFixed(3) }));
  window.SUBS_OUT = SUBS.map((x) => ({ ...x, a: +(x.a * window.K).toFixed(3), b: +(x.b * window.K).toFixed(3) }));
  window.BOUNDS = [0, 3, 11.5, 22, 32.5, 35.5, 40.5, 44].map((x) => x * window.K);
  window.ready = (async () => {
    const fams = ['Roboto Condensed', 'Inter', 'JetBrains Mono'];
    const loads = [];
    for (const f of fams) for (const w of [400, 500, 600, 700, 800, 900]) loads.push(document.fonts.load(`${w} 40px "${f}"`, 'Аa'));
    await Promise.all(loads);
    await document.fonts.ready;
    await Promise.all([...document.images].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; }))));
    // позиции для заголовков считаются после загрузки шрифтов
    hlCur = null; subCur = null; chipCur = null;
    render(0);
    return true;
  })();
})();
