/*
 * BolerForAd — «движок» правил: чистые функции без обращения к WebExtension API.
 * Используется в background, content scripts и popup; тестируется в Node (tools/test.js).
 */
(function (root) {
  'use strict';

  const R = root.BFA_RULES;
  if (!R) throw new Error('BFA_RULES не загружены: подключите common/rules.js раньше engine.js');

  const toSet = (list) => new Set(list.map((d) => String(d).toLowerCase()));

  const sets = {
    youtube: toSet(R.youtubeHosts),
    movie: toSet(R.movieSites),
    player: toSet(R.playerHosts),
    ad: toSet(R.adDomains),
    secondLevel: toSet(R.secondLevelSuffixes)
  };

  const profiles = R.profiles.map((p) => ({
    ...p,
    hostSet: toSet(p.hosts),
    adSet: toSet(p.adDomains || [])
  }));
  const profileById = new Map(profiles.map((p) => [p.id, p]));

  const compile = (list) => list.map((src) => new RegExp(src, 'i'));
  const patterns = {
    youtube: compile([...R.commonPatterns, ...R.youtube.blockPatterns]),
    movies: compile([...R.commonPatterns, ...R.moviePatterns])
  };
  const ytNeverBlock = compile(R.youtube.neverBlock || []);
  const movieKeywordRe =new RegExp(R.movieKeywords.join('|'), 'i');

  /** Хост URL в нижнем регистре без «www.»; '' если URL не http(s)/ws(s). */
  function hostOf(url) {
    if (!url || typeof url !== 'string') return '';
    try {
      const u = new URL(url);
      if (!/^(https?|wss?):$/.test(u.protocol)) return '';
      return u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    } catch (_) {
      return '';
    }
  }

  /** Возвращает совпавший домен из set, если host равен ему или является поддоменом. */
  function matchDomain(host, set) {
    if (!host || !set || set.size === 0) return null;
    let h = host;
    for (;;) {
      if (set.has(h)) return h;
      const i = h.indexOf('.');
      if (i < 0) return null;
      h = h.slice(i + 1);
    }
  }

  /** Упрощённый «зарегистрированный домен» (eTLD+1) без Public Suffix List. */
  function siteKey(host) {
    if (!host) return '';
    if (/^\d+(\.\d+){3}$/.test(host) || host.includes(':')) return host; // IP-адреса
    const labels = host.split('.');
    if (labels.length <= 2) return host;
    const last2 = labels.slice(-2).join('.');
    const n = sets.secondLevel.has(last2) ? 3 : 2;
    return labels.slice(-n).join('.');
  }

  function sameSite(a, b) {
    return !!a && !!b && siteKey(a) === siteKey(b);
  }

  function findProfile(host) {
    if (!host) return null;
    for (const p of profiles) if (matchDomain(host, p.hostSet)) return p;
    return null;
  }

  function getProfile(id) {
    return (id && profileById.get(id)) || null;
  }

  /** Режим сайта из настроек ('off' | 'movie'), ищется по хосту и родительским доменам. */
  function siteModeFor(host, siteModes) {
    if (!host || !siteModes) return null;
    let h = host;
    for (;;) {
      const m = siteModes[h];
      if (m === 'off' || m === 'movie') return m;
      const i = h.indexOf('.');
      if (i < 0) return null;
      h = h.slice(i + 1);
    }
  }

  function isYouTubeHost(host) {
    return !!matchDomain(host, sets.youtube);
  }

  function isPlayerHost(host) {
    return !!matchDomain(host, sets.player);
  }

  function isAdHost(host, profileId) {
    if (!host) return null;
    const hit = matchDomain(host, sets.ad);
    if (hit) return hit;
    const p = getProfile(profileId);
    return p ? matchDomain(host, p.adSet) : null;
  }

  function isAdUrl(url, kind) {
    const list = kind === 'youtube' ? patterns.youtube : patterns.movies;
    for (const re of list) if (re.test(url)) return re.source;
    return null;
  }

  function looksLikeMovieHost(host) {
    return !!host && movieKeywordRe.test(host);
  }

  /**
   * Классификация сайта верхнего уровня.
   * @returns {{kind:'youtube'|'movies'|'general'|'none', whitelisted:boolean, mode:string,
   *            profileId:string|null, known:boolean, detected:boolean, key:string}}
   */
  function classifyTop(host, settings, detected) {
    const key = siteKey(host);
    const mode = siteModeFor(host, settings && settings.siteModes);
    const profile = findProfile(host);
    const known = !!(profile || matchDomain(host, sets.movie));
    const isDetected = !!(detected && key && detected.has(key));
    let kind = 'general';
    if (!host) kind = 'none';
    else if (isYouTubeHost(host)) kind = 'youtube';
    else if (known || mode === 'movie' || isDetected) kind = 'movies';
    return {
      kind,
      whitelisted: mode === 'off',
      mode: mode || 'auto',
      profileId: profile ? profile.id : null,
      known,
      detected: isDetected,
      key
    };
  }

  /**
   * Нужно ли включать защиту для контент-скрипта.
   * scope: 'youtube' (скрипт на домене YouTube) | 'movies' (скрипт киносайтов/плееров).
   */
  function protectionFor(scope, topHost, frameHost, settings, detected) {
    if (!settings || !settings.enabled) return { active: false, reason: 'disabled', kind: 'none' };
    const top = classifyTop(topHost, settings, detected);
    const base = { kind: top.kind, profileId: top.profileId, topKey: top.key };
    if (top.whitelisted) return { ...base, active: false, reason: 'whitelist' };

    if (scope === 'youtube') {
      const isYt = isYouTubeHost(frameHost || topHost);
      return { ...base, kind: 'youtube', active: isYt && !!settings.youtube, reason: settings.youtube ? '' : 'youtube-off' };
    }
    if (top.kind === 'youtube') return { ...base, active: false, reason: 'youtube-page' };
    if (top.kind === 'movies') {
      return { ...base, active: !!settings.movies, reason: settings.movies ? '' : 'movies-off' };
    }
    return {
      ...base,
      active: false,
      reason: 'general',
      canDetect: !!(settings.movies && settings.autoDetect)
    };
  }

  /**
   * Решение по сетевому запросу (кроме main_frame).
   * @returns {null | {rule:string, match:string}}
   */
  function checkRequest(req, settings, detected) {
    if (!settings || !settings.enabled) return null;
    // req.top / req.host можно передать заранее (кэш в background) — экономит разбор на каждом запросе.
    const top = req.top || classifyTop(req.topHost, settings, detected);
    if (top.whitelisted) return null;
    const host = req.host !== undefined ? req.host : hostOf(req.url);
    if (!host) return null;
    if (isPlayerHost(host)) return null; // плееры не трогаем никогда

    let on;
    if (top.kind === 'youtube') on = settings.youtube;
    else if (top.kind === 'movies') on = settings.movies;
    else on = settings.generalNetwork;
    if (!on) return null;

    const ad = isAdHost(host, top.profileId);
    if (ad) return { rule: 'domain', match: ad };

    // YouTube: собственные запросы плеера (fetch/XHR к youtube.com, видеосегменты) не трогаем —
    // отменённый запрос плеер считает обрывом связи («Нет подключения к Интернету»).
    if (isYouTubeHost(host) || /(^|\.)googlevideo\.com$/.test(host)) {
      if (req.type === 'xmlhttprequest' || req.type === 'media') return null;
      for (const re of ytNeverBlock) if (re.test(req.url)) return null;
    }

    // URL-шаблоны применяем только на YouTube и киносайтах, чтобы не ломать остальной веб.
    if (top.kind === 'youtube' || top.kind === 'movies') {
      const p = isAdUrl(req.url, top.kind);
      if (p) return { rule: 'pattern', match: p };
    }
    return null;
  }

  /**
   * Удаляет рекламные ключи из ответа плеера YouTube (мутирует объект).
   * Работает и с обычными объектами, и с «waived» объектами страницы в Firefox.
   * @returns {number} количество удалённых ключей
   */
  function pruneAds(obj, keys, depth) {
    depth = depth || 0;
    if (!obj || typeof obj !== 'object' || depth > 4) return 0;
    let n = 0;
    if (Array.isArray(obj)) {
      const len = Math.min(obj.length >>> 0, 50);
      for (let i = 0; i < len; i++) n += pruneAds(obj[i], keys, depth + 1);
      return n;
    }
    for (const k of keys) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) {
        try {
          delete obj[k];
          n++;
        } catch (_) { /* свойство может быть неконфигурируемым */ }
      }
    }
    for (const k of ['playerResponse', 'response', 'playerResponseJson']) {
      const v = obj[k];
      if (v && typeof v === 'object') n += pruneAds(v, keys, depth + 1);
    }
    return n;
  }

  /**
   * Находит конец JS/JSON-литерала ("…", '…', […], {…}), начинающегося с позиции i.
   * Учитывает строки и экранирование, поэтому скобки внутри строк
   * (например "[adera11350]https://…") не сбивают подсчёт. Возвращает -1, если литерал не закрыт.
   */
  function scanLiteral(s, i) {
    const ch = s[i];
    if (ch === '"' || ch === "'") {
      for (let j = i + 1; j < s.length; j++) {
        const c = s[j];
        if (c === '\\') j++;
        else if (c === ch) return j + 1;
        else if (c === '\n' && ch === "'") return -1;
      }
      return -1;
    }
    if (ch === '[' || ch === '{') {
      let depth = 0;
      for (let j = i; j < s.length; j++) {
        const c = s[j];
        if (c === '"' || c === "'") {
          const e = scanLiteral(s, j);
          if (e < 0) return -1;
          j = e - 1;
        } else if (c === '[' || c === '{') {
          depth++;
        } else if (c === ']' || c === '}') {
          depth--;
          if (depth === 0) return j + 1;
        }
      }
    }
    return -1;
  }

  /**
   * Вырезает рекламные ключи (preroll/midroll/…) из конфига плеера в тексте HTML/JS.
   * Поддерживает "preroll":[…] (JSON) и preroll:"…" (JS-объект PlayerJS).
   * @returns {{text:string, n:number}}
   */
  function stripPlayerConfigAds(text, keys) {
    if (!text || !keys || !keys.length) return { text, n: 0 };
    const re = new RegExp('([{,\\s])(["\']?)(' + keys.join('|') + ')\\2\\s*:\\s*', 'g');
    let out = '';
    let last = 0;
    let n = 0;
    let m;
    while ((m = re.exec(text))) {
      const start = m.index + m[0].length;
      const first = text[start];
      if (first !== '[' && first !== '{' && first !== '"' && first !== "'") continue;
      const end = scanLiteral(text, start);
      if (end < 0) {
        // Незакрытый массив/объект тянется до конца текста — все следующие совпадения
        // внутри него. Прерываемся, иначе на «[[[[…» сложность становится O(n²) (DoS).
        if (first === '[' || first === '{') break;
        continue;
      }
      const empty = first === '[' ? '[]' : first === '{' ? '{}' : first + first;
      if (text.slice(start, end) === empty) continue;
      out += text.slice(last, start) + empty;
      last = end;
      re.lastIndex = end;
      n++;
    }
    return n ? { text: out + text.slice(last), n } : { text, n: 0 };
  }

  /** CSS для скрытия элементов: каждый селектор — отдельное правило. */
  function buildCss(scope, profileId, isTop) {
    let selectors;
    let extra = '';
    if (scope === 'youtube') {
      selectors = R.youtube.hideSelectors;
    } else {
      const p = getProfile(profileId);
      selectors = [...R.movies.hideSelectors, ...((p && p.hideSelectors) || [])];
      if (p && p.topCss && isTop) extra = '\n' + p.topCss;
    }
    const uniq = Array.from(new Set(selectors));
    return uniq.map((s) => `${s} { display: none !important; }`).join('\n') + extra;
  }

  function hideSelectorsFor(scope, profileId) {
    if (scope === 'youtube') return R.youtube.hideSelectors.slice();
    const p = getProfile(profileId);
    return Array.from(new Set([...R.movies.hideSelectors, ...((p && p.hideSelectors) || [])]));
  }

  root.BFAEngine = {
    rules: R,
    sets,
    hostOf,
    matchDomain,
    siteKey,
    sameSite,
    findProfile,
    getProfile,
    siteModeFor,
    isYouTubeHost,
    isPlayerHost,
    isAdHost,
    isAdUrl,
    looksLikeMovieHost,
    classifyTop,
    protectionFor,
    checkRequest,
    pruneAds,
    stripPlayerConfigAds,
    buildCss,
    hideSelectorsFor
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
