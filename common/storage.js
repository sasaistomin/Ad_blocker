/*
 * BolerForAd — обёртка над browser.storage.local.
 * Нормализует настройки, подставляет значения по умолчанию и не падает,
 * если хранилище недоступно (например, приватное окно с ограничениями).
 */
(function (root) {
  'use strict';

  const api = root.browser;

  const DEFAULTS = Object.freeze({
    enabled: true, // главный переключатель
    youtube: true, // «Защита YouTube»
    movies: true, // «Защита сайтов с фильмами»
    generalNetwork: true, // блокировать рекламные сети на остальных сайтах
    ytStripPlayerAds: true, // вырезать рекламу из ответов плеера YouTube
    autoDetect: true, // автоопределение киносайтов по плееру
    closePopunders: true, // закрывать вкладки-попандеры
    antiPause: true, // защита плеера от принудительной паузы
    siteModes: {} // { 'uakinogo.io': 'off' | 'movie' }
  });

  function normalize(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    for (const k of Object.keys(DEFAULTS)) {
      if (k === 'siteModes') continue;
      out[k] = typeof src[k] === 'boolean' ? src[k] : DEFAULTS[k];
    }
    out.siteModes = {};
    if (src.siteModes && typeof src.siteModes === 'object') {
      for (const [host, mode] of Object.entries(src.siteModes)) {
        if (mode === 'off' || mode === 'movie') out.siteModes[String(host).toLowerCase()] = mode;
      }
    }
    return out;
  }

  async function safeGet(key) {
    try {
      const res = await api.storage.local.get(key);
      return res ? res[key] : undefined;
    } catch (e) {
      console.warn('[BolerForAd] storage.get failed', e);
      return undefined;
    }
  }

  async function safeSet(obj) {
    try {
      await api.storage.local.set(obj);
      return true;
    } catch (e) {
      console.warn('[BolerForAd] storage.set failed', e);
      return false;
    }
  }

  async function getSettings() {
    return normalize(await safeGet('settings'));
  }

  async function setSettings(patch) {
    const cur = await getSettings();
    const next = normalize({ ...cur, ...patch, siteModes: patch && patch.siteModes ? patch.siteModes : cur.siteModes });
    await safeSet({ settings: next });
    return next;
  }

  /** mode: 'auto' (удалить запись) | 'off' (белый список) | 'movie' (усиленная защита). */
  async function setSiteMode(key, mode) {
    if (!key) return getSettings();
    const cur = await getSettings();
    const siteModes = { ...cur.siteModes };
    if (mode === 'off' || mode === 'movie') siteModes[key] = mode;
    else delete siteModes[key];
    return setSettings({ siteModes });
  }

  function emptyCounts() {
    return { requests: 0, elements: 0, popups: 0, ads: 0 };
  }

  async function getStats() {
    const s = await safeGet('stats');
    return s && typeof s === 'object' && s.domains && typeof s.domains === 'object' ? s : { domains: {} };
  }

  function saveStats(stats) {
    return safeSet({ stats });
  }

  function onSettingsChanged(cb) {
    api.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.settings) cb(normalize(changes.settings.newValue));
    });
  }

  root.BFAStorage = {
    DEFAULTS,
    normalize,
    getSettings,
    setSettings,
    setSiteMode,
    getStats,
    saveStats,
    emptyCounts,
    onSettingsChanged
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
