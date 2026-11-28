/*
 * BolerForAd — content script для сайтов с фильмами (uakinogo.io и др.) и их плееров.
 * Запускается во всех фреймах (all_frames) на document_start, но включается только
 * если background подтвердил, что вкладка — киносайт (по списку, профилю, режиму
 * сайта или автоопределению).
 *
 *  - перехват window.open (popup / popunder) в контексте страницы;
 *  - блокировка кликов по рекламным/невидимым ссылкам и синтетических кликов;
 *  - снятие прозрачных кликабельных оверлеев поверх плеера;
 *  - скрытие баннеров, тизеров, фейковых кнопок «Смотреть/Скачать»;
 *  - защита плеера от принудительной паузы рекламным оверлеем.
 */
(function () {
  'use strict';

  const C = globalThis.BFAContent;
  const E = globalThis.BFAEngine;
  if (!C || !E || globalThis.__bfaMoviesLoaded) return;
  globalThis.__bfaMoviesLoaded = true;

  const M = E.rules.movies;
  const isTop = window === window.top;
  const myHost = E.hostOf(location.href) || hostFromAncestors();
  const fakeTextRe = new RegExp(M.fakeButtonText, 'i');

  const state = {
    active: false,
    cssApplied: false,
    profileId: null,
    topHost: isTop ? myHost : '',
    antiPause: true
  };

  let lastGesture = 0;
  let lastIntervention = 0;

  function hostFromAncestors() {
    // about:blank / srcdoc фреймы наследуют origin родителя.
    try {
      return E.hostOf(location.ancestorOrigins && location.ancestorOrigins[0]) || '';
    } catch (_) {
      return '';
    }
  }

  function intervention(kind) {
    lastIntervention = Date.now();
    C.count(kind, 1);
  }

  function isOwnHost(h) {
    return E.sameSite(h, myHost) || (!!state.topHost && E.sameSite(h, state.topHost));
  }

  function parseUrl(href) {
    try {
      return new URL(String(href), location.href);
    } catch (_) {
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // window.open — перехват в контексте страницы (Firefox Xray)
  // -------------------------------------------------------------------------
  let openHooked = false;

  function allowOpen(url) {
    // Пустой URL / about:blank — классический приём попандеров.
    if (url === undefined || url === null || String(url) === '' || String(url) === 'about:blank') return false;
    const u = parseUrl(url);
    if (!u || !/^https?:$/.test(u.protocol)) return false;
    const h = u.hostname.toLowerCase();
    if (E.isAdHost(h, state.profileId) || E.isAdUrl(u.href, 'movies')) return false;
    return isOwnHost(h);
  }

  function hookPage() {
    if (openHooked) return;
    const page = window.wrappedJSObject;
    if (!page || typeof exportFunction !== 'function') return;
    openHooked = true;
    try {
      const origOpen = page.open;
      exportFunction(function () {
        const args = Array.prototype.slice.call(arguments);
        if (state.active && !allowOpen(args[0])) {
          intervention('popups');
          return null;
        }
        return origOpen.apply(page, args);
      }, page, { defineAs: 'open' });
    } catch (e) {
      console.debug('[BolerForAd] window.open hook failed', e);
    }
    // Попандеры часто создают <a target=_blank> вне DOM и вызывают a.click():
    // такое событие не всплывает до window, поэтому перехватываем сам метод.
    try {
      const proto = page.HTMLAnchorElement.prototype;
      const origClick = proto.click;
      exportFunction(function () {
        if (state.active) {
          const u = parseUrl(this.href);
          const external = u && /^https?:$/.test(u.protocol) && !isOwnHost(u.hostname.toLowerCase());
          if (external && (!this.isConnected || this.target === '_blank' ||
              E.isAdHost(u.hostname.toLowerCase(), state.profileId))) {
            intervention('popups');
            return undefined;
          }
        }
        return origClick.call(this);
      }, proto, { defineAs: 'click' });
    } catch (e) {
      console.debug('[BolerForAd] anchor.click hook failed', e);
    }
  }

  // -------------------------------------------------------------------------
  // Плееры и оверлеи
  // -------------------------------------------------------------------------
  function isLoadedFrame(f) {
    const src = f.getAttribute('src') || '';
    return !!src && src !== 'about:blank' && !src.startsWith('javascript:');
  }

  function bigEnough(r) {
    return r.width >= M.minPlayerWidth && r.height >= M.minPlayerHeight;
  }

  // Один клик даёт pointerdown + mousedown + click: кэшируем список плееров на 250 мс,
  // чтобы не пересчитывать геометрию всех iframe трижды подряд.
  let playersCache = null;
  let playersCacheAt = 0;

  /** Элементы-плееры: в верхнем документе — iframe плееров и <video>, во фреймах — <video>. */
  function findPlayers() {
    const now = Date.now();
    if (playersCache && now - playersCacheAt < 250) return playersCache;
    playersCache = collectPlayers();
    playersCacheAt = now;
    return playersCache;
  }

  function collectPlayers() {
    const out = [];
    if (isTop) {
      for (const f of document.querySelectorAll('iframe')) {
        if (!isLoadedFrame(f)) continue;
        const h = E.hostOf(f.src);
        if (h && E.isAdHost(h, state.profileId)) continue;
        const r = f.getBoundingClientRect();
        if (!bigEnough(r)) continue;
        if (E.isPlayerHost(h) || f.hasAttribute('allowfullscreen') || r.width >= 480) out.push(f);
      }
    }
    for (const v of document.querySelectorAll('video')) {
      if (bigEnough(v.getBoundingClientRect())) out.push(v);
    }
    return out;
  }

  function isTransparent(el) {
    const cs = getComputedStyle(el);
    if (parseFloat(cs.opacity) < 0.15) return true;
    const bgNone = (cs.backgroundColor === 'transparent' || /rgba\(.*,\s*0\)$/.test(cs.backgroundColor)) &&
      cs.backgroundImage === 'none';
    return bgNone && !el.textContent.trim() && !el.querySelector('img, svg, video, canvas, picture, button, input, select, textarea');
  }

  function crossSiteLink(el) {
    const links = el.matches('a[href]') ? [el] : el.querySelectorAll('a[href]');
    for (const a of links) {
      const u = parseUrl(a.href);
      if (u && /^https?:$/.test(u.protocol) && !isOwnHost(u.hostname.toLowerCase())) return a;
    }
    return null;
  }

  function adFrameInside(el) {
    const frames = el.tagName === 'IFRAME' ? [el] : el.querySelectorAll('iframe');
    for (const f of frames) {
      const h = E.hostOf(f.src);
      if (h && !isOwnHost(h) && !E.isPlayerHost(h)) return f;
    }
    return null;
  }

  function intersectionRatio(a, b) {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w <= 0 || h <= 0) return 0;
    return (w * h) / Math.max(1, b.width * b.height);
  }

  /**
   * Определяет, является ли элемент `hit` (найденный над плеером) рекламным оверлеем.
   * Возвращает { el, action: 'hide' | 'disarm' } или null.
   *
   * Консервативные правила, чтобы не ломать интерфейс сайта/плеера:
   *  - элемент не содержит сам плеер;
   *  - позиционирован (fixed/absolute/sticky) и перекрывает ≥ 50% плеера,
   *    либо является внешней ссылкой;
   *  - прозрачный (только в верхнем документе) ИЛИ содержит внешнюю ссылку/рекламный iframe.
   *  Внутри фреймов плеера прозрачные слои не трогаем: это может быть «click-to-pause» плеера.
   */
  function overlayCandidate(hit, player, pr) {
    if (!hit || hit === player || player.contains(hit) || hit.contains(player)) return null;
    if (hit === document.body || hit === document.documentElement) return null;

    // Поднимаемся до самого внешнего предка, который ещё не содержит плеер.
    let outer = hit;
    while (outer.parentElement && outer.parentElement !== document.body &&
           outer.parentElement !== document.documentElement && !outer.parentElement.contains(player)) {
      outer = outer.parentElement;
    }
    // Ближайший позиционированный предок в этой цепочке.
    let el = hit;
    let positioned = null;
    for (;;) {
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed' || pos === 'absolute' || pos === 'sticky') positioned = el;
      if (el === outer || !el.parentElement) break;
      el = el.parentElement;
    }
    const cand = positioned || hit;
    const ratio = intersectionRatio(cand.getBoundingClientRect(), pr);
    const link = crossSiteLink(cand);
    const adFrame = adFrameInside(cand);

    if ((link || adFrame) && (ratio >= 0.2 || cand.tagName === 'A')) return { el: cand, action: 'hide' };
    if (isTop && positioned && ratio >= 0.5 && isTransparent(cand)) return { el: cand, action: 'disarm' };
    return null;
  }

  function neutralize(c) {
    const done = c.action === 'hide' ? C.hideElement(c.el) : C.disarmOverlay(c.el);
    if (done) intervention('elements');
    return done;
  }

  /** Проверяет несколько точек над каждым плеером. Возвращает число снятых оверлеев. */
  function scanOverlays() {
    let n = 0;
    for (const p of findPlayers()) {
      const r = p.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const pts = [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.25, 0.75], [0.75, 0.75]];
      for (const [fx, fy] of pts) {
        const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width * fx));
        const y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height * fy));
        const hit = document.elementFromPoint(x, y);
        const c = overlayCandidate(hit, p, r);
        if (c && neutralize(c)) n++;
      }
    }
    return n;
  }

  // -------------------------------------------------------------------------
  // Баннеры, рекламные iframe, фейковые кнопки
  // -------------------------------------------------------------------------
  let selectors = null;
  /** ссылка → href, с которым она уже проверена */
  let checkedLinks = new WeakMap();

  function scanBanners() {
    let n = 0;
    // Iframe рекламных сетей (сам запрос уже заблокирован — убираем пустую рамку).
    for (const f of document.querySelectorAll('iframe[src]')) {
      const h = E.hostOf(f.src);
      if (h && E.isAdHost(h, state.profileId) && C.hideElement(f)) n++;
    }
    if (!isTop) return n;

    for (const a of document.querySelectorAll('a[href]:not([' + C.HIDDEN_ATTR + '])')) {
      // Каждую ссылку проверяем один раз (на странице фильма их сотни).
      // Исключение — ссылка с ещё не загруженной картинкой: её размер пока неизвестен.
      if (checkedLinks.has(a) && checkedLinks.get(a) === a.href) continue;
      checkedLinks.set(a, a.href);
      const u = parseUrl(a.href);
      if (!u || !/^https?:$/.test(u.protocol)) continue;
      const h = u.hostname.toLowerCase();
      if (isOwnHost(h) || E.isPlayerHost(h)) continue;
      if (a.closest('nav, header, [role="navigation"], .topNav, .menu')) continue;

      let hide = !!(E.isAdHost(h, state.profileId) || E.isAdUrl(u.href, 'movies'));
      if (!hide && a.target === '_blank') {
        // Внешний баннер-картинка.
        const img = a.querySelector('img');
        if (img) {
          const r = img.getBoundingClientRect();
          if (r.width >= 250 && r.height >= 50) hide = true;
          else if (!img.complete || r.width === 0) checkedLinks.delete(a);
        }
        // Фейковая кнопка «Смотреть / Скачать / Play» на внешний сайт.
        const text = a.textContent.trim();
        if (!hide && text.length < 40 && fakeTextRe.test(text)) hide = true;
      }
      if (hide && C.hideElement(a)) n++;
    }
    return n;
  }

  function runScan() {
    if (!state.active) return;
    if (!selectors) selectors = C.validSelectors(E.hideSelectorsFor('movies', state.profileId));
    C.hideBySelectors(selectors); // считает сам
    const n = scanBanners();
    if (n) C.count('elements', n);
    scanOverlays(); // считает через neutralize()
  }

  const scan = isTop ? C.scheduler(runScan, 300, 1500) : C.scheduler(runScan, 600, 2500);
  let domObserver = null;

  // -------------------------------------------------------------------------
  // Перехват кликов (capture-фаза на window — раньше обработчиков страницы)
  // -------------------------------------------------------------------------
  /** 0 — не оверлей; 1 — оверлей, уже обезврежен ранее; 2 — обезврежен сейчас. */
  function overlayClick(e) {
    const x = e.clientX;
    const y = e.clientY;
    const t = e.target;
    if (t.closest('[' + C.OVERLAY_ATTR + '], [' + C.HIDDEN_ATTR + ']')) return 1;
    for (const p of findPlayers()) {
      const r = p.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const c = overlayCandidate(t, p, r);
      if (c) return neutralize(c) ? 2 : 1;
    }
    return 0;
  }

  function isInvisibleLink(a) {
    const cs = getComputedStyle(a);
    if (parseFloat(cs.opacity) < 0.1 || cs.visibility === 'hidden') return true;
    const r = a.getBoundingClientRect();
    return r.width >= innerWidth * 0.8 && r.height >= innerHeight * 0.5 && !a.textContent.trim() &&
      !a.querySelector('img, svg, video, picture');
  }

  function stop(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function onPointer(e) {
    if (e.isTrusted) lastGesture = Date.now();
    if (!state.active || !e.target || !e.target.closest) return;

    // 1) Клик по оверлею поверх плеера (повторные mousedown/click того же жеста тоже гасим).
    if (e.isTrusted && e.type !== 'contextmenu') {
      const o = overlayClick(e);
      if (o) {
        stop(e);
        if (o === 2) intervention('popups');
        return;
      }
    }

    // 2) Ссылки.
    const a = e.target.closest('a[href]');
    if (!a) return;
    const u = parseUrl(a.href);
    if (!u || !/^https?:$/.test(u.protocol)) return;
    const h = u.hostname.toLowerCase();
    if (isOwnHost(h)) return;

    const ad = !!(E.isAdHost(h, state.profileId) || E.isAdUrl(u.href, 'movies'));
    if (ad || !e.isTrusted || isInvisibleLink(a)) {
      stop(e);
      if (C.hideElement(a)) intervention('popups');
      return;
    }
    // Настоящий клик пользователя по внешней ссылке — сообщаем background,
    // чтобы новая вкладка не была закрыта как попандер.
    if (e.type === 'click' || e.type === 'auxclick' || e.type === 'contextmenu') {
      C.send({ type: 'userLink', href: u.href });
    }
  }

  for (const t of ['pointerdown', 'mousedown', 'click', 'auxclick', 'contextmenu']) {
    window.addEventListener(t, onPointer, true);
  }
  for (const t of ['keydown', 'touchstart']) {
    window.addEventListener(t, (e) => {
      if (e.isTrusted) lastGesture = Date.now();
    }, { capture: true, passive: true });
  }

  // -------------------------------------------------------------------------
  // Защита от принудительной паузы
  // -------------------------------------------------------------------------
  const resumeBudget = new WeakMap();

  function canResume(v) {
    const now = Date.now();
    let b = resumeBudget.get(v);
    if (!b || now - b.since > 60000) b = { since: now, n: 0 };
    if (b.n >= 3) return false;
    b.n++;
    resumeBudget.set(v, b);
    return true;
  }

  document.addEventListener('pause', (e) => {
    const v = e.target;
    if (!state.active || !state.antiPause || !v || v.tagName !== 'VIDEO') return;
    if (Date.now() - lastGesture < 1500 || v.ended || document.visibilityState !== 'visible') return;
    const src = v.currentSrc;
    setTimeout(() => {
      if (!v.paused || v.ended || v.currentSrc !== src || Date.now() - lastGesture < 1500) return;
      // Возобновляем только если паузу сопровождала рекламная активность.
      const removed = scanOverlays();
      if ((removed > 0 || Date.now() - lastIntervention < 5000) && canResume(v)) {
        v.play().catch(() => {});
        C.count('ads', 1);
      }
    }, 350);
  }, true);

  // -------------------------------------------------------------------------
  // Автоопределение киносайта (только верхний фрейм)
  // -------------------------------------------------------------------------
  let detectScheduled = false;

  function detectMovieSite() {
    let evidence = null;
    for (const f of document.querySelectorAll('iframe[src], iframe[data-src]')) {
      const h = E.hostOf(f.getAttribute('src') || f.getAttribute('data-src') || '');
      if (h && E.isPlayerHost(h)) {
        evidence = 'player:' + h;
        break;
      }
    }
    if (!evidence && E.looksLikeMovieHost(myHost) &&
        document.querySelector('video, iframe[allowfullscreen], iframe[data-src]')) {
      evidence = 'keyword';
    }
    if (!evidence) return;
    C.send({ type: 'detectMovie', evidence }).then((ok) => ok && refresh());
  }

  function scheduleDetect() {
    if (detectScheduled || !isTop) return;
    detectScheduled = true;
    C.onReady(() => setTimeout(detectMovieSite, 2000));
  }

  // -------------------------------------------------------------------------
  // Включение / выключение
  // -------------------------------------------------------------------------
  function activate() {
    hookPage();
    if (!domObserver) domObserver = C.observeAdded(scan);
    C.onReady(scan);
    window.addEventListener('load', scan, { once: true });
  }

  function deactivate() {
    if (domObserver) domObserver.disconnect();
    domObserver = null;
    scan.cancel();
    C.restoreAll();
    checkedLinks = new WeakMap(); // после повторного включения ссылки проверяются заново
    if (state.cssApplied) {
      C.send({ type: 'removeCSS', scope: 'movies' });
      state.cssApplied = false;
    }
  }

  async function refresh() {
    const res = await C.send({ type: 'getState', scope: 'movies', wantCSS: !state.cssApplied });
    if (!res) return;
    state.active = !!res.active;
    state.profileId = res.profileId || null;
    if (res.topHost) state.topHost = res.topHost;
    if (res.cssApplied) state.cssApplied = true;
    state.antiPause = !(res.options && res.options.antiPause === false);
    selectors = null;
    if (state.active) activate();
    else {
      deactivate();
      if (res.canDetect) scheduleDetect();
    }
  }

  C.onSettingsChanged(refresh);
  refresh();
})();
