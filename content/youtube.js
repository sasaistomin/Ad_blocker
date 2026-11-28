/*
 * BolerForAd — content script для YouTube (www/m/music, embed-плееры в iframe).
 *
 *  1. Хуки в контексте страницы (Firefox Xray: wrappedJSObject + exportFunction):
 *     вырезают рекламные ключи из ytInitialPlayerResponse и результатов JSON.parse.
 *  2. Скрытие рекламных элементов DOM (CSS от background + пометка/подсчёт здесь).
 *  3. Видеореклама в плеере: клик «Пропустить», перемотка в конец, ускорение,
 *     mute с восстановлением громкости/скорости/воспроизведения.
 *  4. SPA-навигация: события yt-navigate-finish / yt-page-data-updated.
 *  5. Закрытие диалога «Блокировщики рекламы запрещены» без зависания плеера.
 */
(function () {
  'use strict';

  const C = globalThis.BFAContent;
  const E = globalThis.BFAEngine;
  if (!C || !E || globalThis.__bfaYouTubeLoaded) return;
  globalThis.__bfaYouTubeLoaded = true;

  const R = E.rules.youtube;

  const state = { active: false, cssApplied: false, known: false };
  // До ответа background хуки включены (иначе первый ytInitialPlayerResponse
  // успел бы пройти без фильтрации). После ответа — по настройкам.
  let hooksOn = true;
  let lastGesture = 0;

  // -------------------------------------------------------------------------
  // 1. Хуки в контексте страницы
  // -------------------------------------------------------------------------
  function installPageHooks() {
    const page = window.wrappedJSObject;
    if (!page || typeof exportFunction !== 'function') return;
    const keys = R.playerAdKeys;

    const prune = (value) => {
      if (!hooksOn || !value || typeof value !== 'object') return;
      try {
        const n = E.pruneAds(value.wrappedJSObject || value, keys);
        if (n > 0) C.count('ads', 1);
      } catch (_) { /* объект страницы может быть недоступен */ }
    };

    // ytInitialPlayerResponse: перехватываем присваивание через accessor.
    try {
      let stored;
      Object.defineProperty(page, 'ytInitialPlayerResponse', {
        configurable: true,
        enumerable: true,
        get: exportFunction(function () {
          return stored;
        }, page),
        set: exportFunction(function (v) {
          prune(v);
          stored = v;
        }, page)
      });
    } catch (e) {
      console.debug('[BolerForAd] ytInitialPlayerResponse hook failed', e);
    }

    // JSON.parse: дешёвая проверка нескольких ключей верхнего уровня.
    try {
      const pageJSON = page.JSON;
      const origParse = pageJSON.parse;
      exportFunction(function (text, reviver) {
        const res = origParse.call(pageJSON, text, reviver);
        if (hooksOn && res && typeof res === 'object') prune(res);
        return res;
      }, pageJSON, { defineAs: 'parse' });
    } catch (e) {
      console.debug('[BolerForAd] JSON.parse hook failed', e);
    }
  }

  installPageHooks();

  // -------------------------------------------------------------------------
  // 2. Скрытие элементов
  // -------------------------------------------------------------------------
  let selectors = null;
  let domObserver = null;
  const scan = C.scheduler(runScan, 250, 1000);

  function runScan() {
    if (!state.active) return;
    if (!selectors) selectors = C.validSelectors(R.hideSelectors);
    C.hideBySelectors(selectors);
    closeOverlayAds();
    handleEnforcement();
    attachPlayer();
    checkAd();
  }

  function closeOverlayAds() {
    for (const sel of R.overlayCloseButtons) {
      const b = document.querySelector(sel);
      if (b && b.offsetParent !== null) {
        b.click();
        C.count('elements', 1);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 5. Диалог «Ad blockers are not allowed» / «Блокировщики рекламы запрещены»
  // -------------------------------------------------------------------------
  function handleEnforcement() {
    const msg = document.querySelector('ytd-enforcement-message-view-model');
    if (!msg) return;
    const dialog = msg.closest('tp-yt-paper-dialog') || msg.closest('ytd-popup-container > *') || msg;
    dialog.remove();
    for (const b of document.querySelectorAll('tp-yt-iron-overlay-backdrop')) b.remove();
    if (document.body) document.body.style.removeProperty('overflow');
    C.count('popups', 1);
    // Диалог ставит видео на паузу — возобновляем, если пауза не от пользователя.
    const v = mainVideo();
    if (v && v.paused && !v.ended && Date.now() - lastGesture > 2000) {
      v.play().catch(() => {});
    }
  }

  // -------------------------------------------------------------------------
  // 3. Видеореклама
  // -------------------------------------------------------------------------
  let player = null;
  let playerObserver = null;
  let adActive = false;
  let adStartedAt = 0;
  let saved = null;
  let adTimer = null;

  function mainVideo() {
    return (player && player.querySelector('video')) || document.querySelector('#movie_player video, video.html5-main-video');
  }

  function attachPlayer() {
    const p = document.querySelector('#movie_player') || document.querySelector('.html5-video-player');
    if (p === player && (!p || p.isConnected)) return;
    detachPlayer();
    player = p;
    if (!p) return;
    playerObserver = new MutationObserver(checkAd);
    playerObserver.observe(p, { attributes: true, attributeFilter: ['class'] });
    checkAd();
  }

  function detachPlayer() {
    if (playerObserver) playerObserver.disconnect();
    playerObserver = null;
    if (adActive) endAd();
    player = null;
  }

  function isAdShowing() {
    return !!player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'));
  }

  function checkAd() {
    if (!state.active || !player) return;
    if (isAdShowing()) {
      const v = mainVideo();
      if (!adActive) {
        adActive = true;
        adStartedAt = Date.now();
        saved = v ? {
          muted: v.muted,
          volume: v.volume,
          rate: v.playbackRate > 0 && v.playbackRate <= 4 ? v.playbackRate : 1
        } : null;
        C.count('ads', 1);
      }
      if (!adTimer) adTimer = setInterval(checkAd, 250);
      skipAd(v);
    } else if (adActive) {
      endAd();
    }
  }

  function skipAd(v) {
    for (const sel of R.skipButtons) {
      const b = player.querySelector(sel);
      if (b) {
        b.click();
        break;
      }
    }
    if (!v) return;
    try {
      v.muted = true;
      if (Number.isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.3) {
        v.currentTime = Math.max(0, v.duration - 0.1);
      }
    } catch (_) { /* MSE может не дать перемотать — остаётся ускорение */ }
    try {
      v.playbackRate = 16;
    } catch (_) {
      try {
        v.playbackRate = 4;
      } catch (__) { /* noop */ }
    }
    if (v.paused && !v.ended) v.play().catch(() => {});
  }

  function endAd() {
    adActive = false;
    if (adTimer) clearInterval(adTimer);
    adTimer = null;
    const v = mainVideo();
    const s = saved;
    saved = null;
    if (!v || !s) return;
    try {
      v.muted = s.muted;
      v.volume = s.volume;
      // YouTube сам выставляет выбранную скорость; трогаем только «нашу» 16x.
      if (v.playbackRate > 4) v.playbackRate = s.rate;
    } catch (_) { /* noop */ }
    const startedAt = adStartedAt;
    setTimeout(() => {
      const vv = mainVideo();
      if (!vv || adActive) return;
      if (vv.playbackRate > 4) vv.playbackRate = s.rate;
      // Если плеер «застыл» после рекламы — продолжаем, но не против воли пользователя.
      if (vv.paused && !vv.ended && lastGesture < startedAt && document.visibilityState === 'visible') {
        vv.play().catch(() => {});
      }
    }, 700);
  }

  // -------------------------------------------------------------------------
  // 6. Страховка от «Нет подключения к Интернету» во время рекламной паузы
  // -------------------------------------------------------------------------
  // Если плеер всё же решил, что сеть пропала (например, сломался рекламный
  // ответ), а интернет на самом деле есть — перезагружаем видео с того же места
  // через API плеера. Не чаще 2 раз в минуту, чтобы не уйти в цикл.
  const offlineRe = new RegExp(R.offlineText, 'i');
  let recoveries = [];
  let lastContent = { id: '', time: 0 };
  let healthTimer = null;

  function pageApi() {
    try {
      return player && player.wrappedJSObject;
    } catch (_) {
      return null;
    }
  }

  function currentVideoId(mp) {
    try {
      const d = mp && mp.getVideoData && mp.getVideoData();
      if (d && d.video_id) return String(d.video_id);
    } catch (_) { /* noop */ }
    return new URLSearchParams(location.search).get('v') || '';
  }

  function isVisible(el) {
    return !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none' &&
      getComputedStyle(el).visibility !== 'hidden';
  }

  function offlineShown() {
    if (!player) return false;
    for (const sel of R.offlineSelectors) {
      const el = player.querySelector(sel);
      if (!isVisible(el)) continue;
      if (sel === '.ytp-offline-slate' || offlineRe.test(el.textContent || '')) return true;
    }
    return false;
  }

  function healthCheck() {
    if (!state.active || !player) return;
    if (!player.isConnected) attachPlayer();
    const v = mainVideo();
    const mp = pageApi();
    // Запоминаем позицию основного видео (не рекламы).
    if (v && !adActive && !isAdShowing() && v.currentTime > 0) {
      lastContent = { id: currentVideoId(mp), time: v.currentTime };
    }
    if (!navigator.onLine || !offlineShown()) return;

    const now = Date.now();
    recoveries = recoveries.filter((t) => now - t < 60000);
    if (recoveries.length >= 2) return;
    recoveries.push(now);

    const id = currentVideoId(mp);
    if (!id || !mp || typeof mp.loadVideoById !== 'function') return;
    const at = lastContent.id === id ? Math.max(0, lastContent.time - 1) : 0;
    try {
      mp.loadVideoById(id, at);
      C.count('ads', 1);
      console.info('[BolerForAd] плеер показал «нет подключения» — видео перезапущено с', Math.round(at), 'с');
    } catch (e) {
      console.debug('[BolerForAd] recovery failed', e);
    }
  }

  // -------------------------------------------------------------------------
  // Включение / выключение
  // -------------------------------------------------------------------------
  function activate() {
    if (!healthTimer) healthTimer = setInterval(healthCheck, 2000);
    if (!domObserver) domObserver = C.observeAdded(scan);
    C.onReady(() => {
      attachPlayer();
      scan();
    });
  }

  function deactivate() {
    if (healthTimer) clearInterval(healthTimer);
    healthTimer = null;
    if (domObserver) domObserver.disconnect();
    domObserver = null;
    scan.cancel();
    detachPlayer();
    C.restoreAll();
    if (state.cssApplied) {
      C.send({ type: 'removeCSS', scope: 'youtube' });
      state.cssApplied = false;
    }
  }

  async function refresh() {
    const res = await C.send({ type: 'getState', scope: 'youtube', wantCSS: !state.cssApplied });
    if (!res) return;
    state.known = true;
    state.active = !!res.active;
    if (res.cssApplied) state.cssApplied = true;
    hooksOn = state.active && !!(res.options && res.options.strip);
    if (state.active) activate();
    else deactivate();
  }

  // Жесты пользователя — чтобы не возобновлять видео, которое он сам поставил на паузу.
  for (const t of ['pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(t, (e) => {
      if (e.isTrusted) lastGesture = Date.now();
    }, { capture: true, passive: true });
  }

  // 4. SPA-навигация YouTube.
  for (const ev of ['yt-navigate-finish', 'yt-page-data-updated', 'yt-player-updated']) {
    document.addEventListener(ev, () => {
      if (!state.active) return;
      attachPlayer();
      scan();
    });
  }
  window.addEventListener('popstate', () => state.active && scan());

  C.onSettingsChanged(refresh);
  refresh();
})();
