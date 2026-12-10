/* BolerForAd — popup. */
'use strict';

(function () {
  const api = browser;
  const S = BFAStorage;
  const $ = (id) => document.getElementById(id);

  const OPTIONS = ['enabled', 'youtube', 'movies', 'ytStripPlayerAds', 'generalNetwork', 'autoDetect', 'closePopunders', 'antiPause'];
  const KINDS = ['requests', 'elements', 'popups', 'ads'];

  let tab = null;
  let settings = S.normalize(null);
  let info = null;
  let lastInfoJson = '';
  let scope = 'tab';
  try {
    scope = localStorage.getItem('bfa-scope') || 'tab';
  } catch (_) { /* noop */ }

  const fmt = (n) => (n >= 100000 ? Math.round(n / 1000) + 'k' : n.toLocaleString('ru-RU'));

  // ---------------------------------------------------------------- настройки
  function renderSettings() {
    for (const k of OPTIONS) {
      const el = $('opt-' + k);
      el.checked = !!settings[k];
      if (k !== 'enabled') el.disabled = !settings.enabled;
    }
    document.body.classList.toggle('disabled', !settings.enabled);
  }

  // ---------------------------------------------------------------- экран сайта
  /** Возвращает [состояние экрана, текст строки состояния]. */
  function describe(i) {
    if (!settings.enabled) return ['off', 'Расширение выключено'];
    if (i.whitelisted) return ['paused', 'Выключено на этом сайте'];
    if (i.kind === 'youtube') {
      return settings.youtube ? ['on', 'Реклама YouTube блокируется'] : ['paused', 'Защита YouTube выключена'];
    }
    if (i.kind === 'movies') {
      if (!settings.movies) return ['paused', 'Защита сайтов с фильмами выключена'];
      if (i.profileName) return ['on', 'Защищено профилем ' + i.profileName];
      if (i.mode === 'movie') return ['on', 'Защищено в режиме киносайта'];
      if (i.detected) return ['on', 'Защищено: найден видеоплеер'];
      return ['on', 'Защищено как киносайт'];
    }
    if (settings.generalNetwork) return ['net', 'Работает фильтр рекламных сетей'];
    return ['idle', 'Обычный сайт, страница не меняется'];
  }

  function renderSite() {
    const screen = $('screen');
    const hostEl = $('site-host');
    const modeBtns = $('site-mode').querySelectorAll('button');

    if (!info || !info.host) {
      screen.dataset.state = 'off';
      $('site-kind').textContent = 'Служебная страница';
      hostEl.textContent = 'Здесь не работает';
      hostEl.className = 'screen-host long';
      $('site-state').textContent = 'Откройте сайт, чтобы управлять защитой';
      modeBtns.forEach((b) => {
        b.disabled = true;
        b.setAttribute('aria-checked', 'false');
      });
      return;
    }

    const [state, text] = describe(info);
    screen.dataset.state = state;
    $('site-kind').textContent = info.kind === 'youtube' ? 'YouTube' : info.kind === 'movies' ? 'Киносайт' : 'Сайт';
    hostEl.textContent = info.host;
    hostEl.title = info.host;
    hostEl.className = 'screen-host' + (info.host.length > 26 ? ' xlong' : info.host.length > 19 ? ' long' : '');
    $('site-state').textContent = text;

    const mode = info.whitelisted ? 'off' : (info.mode === 'movie' ? 'movie' : 'auto');
    modeBtns.forEach((b) => {
      b.disabled = !settings.enabled || (b.dataset.mode === 'movie' && info.kind === 'youtube');
      b.setAttribute('aria-checked', String(b.dataset.mode === mode));
    });
  }

  // ---------------------------------------------------------------- статистика
  function renderStats() {
    for (const b of $('stats-scope').querySelectorAll('button')) {
      b.setAttribute('aria-selected', String(b.dataset.scope === scope));
    }
    const c = (info && info[scope]) || S.emptyCounts();
    const total = KINDS.reduce((sum, k) => sum + (c[k] || 0), 0);
    for (const k of KINDS) {
      const n = c[k] || 0;
      $('st-' + k).textContent = fmt(n);
      $('st-' + k).parentElement.classList.toggle('zero', n === 0);
      $('mix').querySelector('[data-k="' + k + '"]').style.width = total ? (n / total) * 100 + '%' : '0';
    }
    $('reset-btn').disabled = !(info && info.host) || scope === 'session';
    $('reset-btn').textContent = scope === 'session' ? 'Сессия сбросится при перезапуске Firefox' : 'Сбросить счётчики сайта';
  }

  async function loadInfo() {
    if (!tab) return;
    let next = null;
    try {
      next = await api.runtime.sendMessage({ type: 'popupInfo', tabId: tab.id });
    } catch (_) {
      next = null;
    }
    // Перерисовываем только если что-то изменилось.
    const json = JSON.stringify(next) + settings.enabled;
    if (json === lastInfoJson) return;
    lastInfoJson = json;
    info = next;
    renderSite();
    renderStats();
  }

  function forceRender() {
    lastInfoJson = '';
    return loadInfo();
  }

  function showReloadHint() {
    if (info && info.host) $('reload-hint').hidden = false;
  }

  // ---------------------------------------------------------------- события
  for (const k of OPTIONS) {
    $('opt-' + k).addEventListener('change', async (e) => {
      settings = await S.setSettings({ [k]: e.target.checked });
      renderSettings();
      await forceRender();
      if (k === 'enabled' || k === 'youtube' || k === 'movies' || k === 'ytStripPlayerAds') showReloadHint();
    });
  }

  $('site-mode').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b || b.disabled || !info || !info.key) return;
    settings = await S.setSiteMode(info.key, b.dataset.mode);
    await forceRender();
    showReloadHint();
  });

  $('stats-scope').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-scope]');
    if (!b) return;
    scope = b.dataset.scope;
    try {
      localStorage.setItem('bfa-scope', scope);
    } catch (_) { /* noop */ }
    renderStats();
  });

  $('reset-btn').addEventListener('click', async () => {
    if (!tab) return;
    await api.runtime.sendMessage({ type: 'resetStats', tabId: tab.id });
    await forceRender();
  });

  $('reset-all').addEventListener('click', async () => {
    await api.runtime.sendMessage({ type: 'resetStats', all: true });
    await forceRender();
  });

  $('reload-btn').addEventListener('click', () => {
    if (tab) api.tabs.reload(tab.id);
    window.close();
  });

  // ---------------------------------------------------------------- старт
  /** Firefox для Android: popup открывается на весь экран — включаем мобильную вёрстку. */
  async function detectMobile() {
    try {
      const info = api.runtime.getPlatformInfo ? await api.runtime.getPlatformInfo() : null;
      if (info && info.os === 'android') document.body.classList.add('mobile');
    } catch (_) { /* noop */ }
  }

  (async function init() {
    $('version').textContent = 'v' + api.runtime.getManifest().version;
    await detectMobile();
    try {
      [tab] = await api.tabs.query({ active: true, currentWindow: true });
    } catch (_) {
      tab = null;
    }
    settings = await S.getSettings();
    renderSettings();
    await loadInfo();
    if (!tab) renderSite();
    // Счётчики обновляются, пока popup открыт и виден.
    setInterval(() => {
      if (document.visibilityState === 'visible') loadInfo();
    }, 1000);
  })();
})();
