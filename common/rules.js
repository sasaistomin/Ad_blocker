/*
 * BolerForAd — списки правил и профили сайтов.
 *
 * Файл подключается и в background, и в content scripts, и в popup.
 * Здесь только данные (никакой логики), чтобы правила было легко дополнять.
 */
(function (root) {
  'use strict';

  const RULES = {
    // ---------------------------------------------------------------------
    // YouTube
    // ---------------------------------------------------------------------
    youtubeHosts: ['youtube.com', 'youtube-nocookie.com', 'youtu.be'],

    youtube: {
      // Элементы интерфейса, которые скрываются CSS-ом (cssOrigin: user) и
      // дополнительно помечаются/считаются content-скриптом.
      // Каждый селектор вставляется отдельным правилом, поэтому неподдерживаемый
      // селектор (например :has в старом Firefox) не ломает остальные.
      hideSelectors: [
        '#masthead-ad',
        '#player-ads',
        'ytd-ad-slot-renderer',
        'ytd-in-feed-ad-layout-renderer',
        'ytd-display-ad-renderer',
        'ytd-promoted-sparkles-web-renderer',
        'ytd-promoted-sparkles-text-search-renderer',
        'ytd-promoted-video-renderer',
        'ytd-compact-promoted-video-renderer',
        'ytd-search-pyv-renderer',
        'ytd-banner-promo-renderer',
        'ytd-statement-banner-renderer',
        'ytd-primetime-promo-renderer',
        'ytd-brand-video-singleton-renderer',
        'ytd-brand-video-shelf-renderer',
        'ytd-companion-slot-renderer',
        'ytd-action-companion-ad-renderer',
        'ytd-player-legacy-desktop-watch-ads-renderer',
        'ytd-ads-engagement-panel-content-renderer',
        'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"]',
        'ytd-merch-shelf-renderer',
        'ytd-movie-offer-module-renderer',
        'ytd-mealbar-promo-renderer',
        'yt-mealbar-promo-renderer',
        'ytd-rich-item-renderer:has(> #content > ytd-ad-slot-renderer)',
        'ytd-rich-section-renderer:has(ytd-statement-banner-renderer)',
        'ytd-reel-video-renderer:has(ytd-ad-slot-renderer)',
        '.ytp-ad-overlay-container',
        '.ytp-ad-image-overlay',
        '.ytp-ad-text-overlay',
        '.ytp-featured-product',
        // мобильная версия m.youtube.com
        'ytm-promoted-sparkles-web-renderer',
        'ytm-promoted-video-renderer',
        'ytm-companion-ad-renderer',
        'ytm-rich-item-renderer:has(> ad-slot-renderer)',
        'ad-slot-renderer'
      ],

      // Кнопки «Пропустить» (разные версии плеера).
      skipButtons: [
        '.ytp-skip-ad-button',
        '.ytp-ad-skip-button',
        '.ytp-ad-skip-button-modern',
        '.ytp-ad-skip-button-slot button',
        'button.ytp-ad-skip-button-container',
        '.videoAdUiSkipButton',
        '[id^="skip-button"] button'
      ],

      overlayCloseButtons: ['.ytp-ad-overlay-close-button', '.ytp-ad-overlay-close-container button'],

      // Ключи рекламы в ответах плеера (ytInitialPlayerResponse, /youtubei/v1/player).
      playerAdKeys: ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'],

      // Запросы, ответ которых фильтруется через webRequest.filterResponseData.
      responseFilterUrls: [
        '*://www.youtube.com/youtubei/v1/player*',
        '*://m.youtube.com/youtubei/v1/player*',
        '*://music.youtube.com/youtubei/v1/player*',
        '*://www.youtube.com/youtubei/v1/get_watch*',
        '*://m.youtube.com/youtubei/v1/get_watch*',
        '*://youtubei.googleapis.com/youtubei/v1/player*'
      ],

      // Сетевые шаблоны, специфичные для YouTube (регулярные выражения по полному URL).
      // Здесь только «пинги» статистики рекламы: их отмена плееру безразлична.
      // ВАЖНО: /youtubei/v1/player/ad_break и /get_midroll_info блокировать НЕЛЬЗЯ —
      // плеер ждёт их ответа и при ошибке показывает «Нет подключения к Интернету».
      // Такую рекламу пропускает content-скрипт (перемотка/ускорение).
      blockPatterns: [
        '/api/stats/ads',
        '/pagead/',
        '/ptracking\\?',
        '/pcs/activeview',
        '[?&]ad_type=',
        '/el/adview\\?'
      ],

      // Запросы плеера, которые никогда не отменяются (даже если совпали с шаблоном выше).
      neverBlock: [
        '/youtubei/',
        '/videoplayback',
        '/get_midroll_',
        '/s/player/',
        '/generate_204'
      ],

      // Признаки экрана «Нет подключения к Интернету» в плеере.
      offlineSelectors: ['.ytp-offline-slate', '.ytp-error', 'yt-player-error-message-renderer'],
      offlineText: 'интернет|internet|offline|подключени|connection|з\'єднання|мережі'
    },

    // ---------------------------------------------------------------------
    // Киносайты
    // ---------------------------------------------------------------------

    // Известные онлайн-кинотеатры (совпадение по домену и его поддоменам).
    movieSites: [
      'uakinogo.io',
      'uakino.me',
      'uakino.club',
      'uakino.best',
      'kinogo.ec',
      'kinogo.biz',
      'kinogo.luxury',
      'rezka.ag',
      'hdrezka.ag',
      'hdrezka.me',
      'eneyida.tv',
      'uaserials.pro',
      'uaserial.tv',
      'kinoukr.com',
      'anitube.in.ua',
      'filmix.ac',
      'kinokrad.cc',
      'lordfilm.lu'
    ],

    // Ключевые слова в домене для автоопределения киносайта (вместе с наличием плеера).
    movieKeywords: ['kino', 'film', 'serial', 'rezka', 'anime', 'movie', 'cinema', 'hdrezka', 'lordfilm', 'kinogo', 'multfilm'],

    // Домены видеоплееров. Их запросы никогда не блокируются, чтобы не сломать
    // выбор озвучки/сезонов/качества, субтитры и перемотку.
    playerHosts: [
      'cinemar.cc',
      'cinemap.cc',
      'datavex.ws',
      'ashdi.vip',
      'tortuga.wtf',
      'tortuga.tw',
      'hdvbua.pro',
      'kodik.info',
      'kodik.biz',
      'kodik.cc',
      'alloha.tv',
      'videocdn.tv',
      'collaps.org',
      'voidboost.net',
      'voidboost.cc',
      'zetvideo.net'
    ],

    // Рекламные сети, попандеры/кликандеры и трекеры. Совпадение по домену и поддоменам.
    adDomains: [
      // Google Ads / трекинг
      'doubleclick.net',
      'googlesyndication.com',
      'googleadservices.com',
      'googletagservices.com',
      'adservice.google.com',
      'imasdk.googleapis.com',
      'google-analytics.com',
      'googletagmanager.com',
      '2mdn.net',
      // Попандеры, кликандеры, пуш-сети
      'popads.net',
      'popcash.net',
      'propellerads.com',
      'propellerclick.com',
      'onclickads.net',
      'onclkds.com',
      'adsterra.com',
      'adsterratech.com',
      'exoclick.com',
      'exosrv.com',
      'juicyads.com',
      'trafficjunky.net',
      'adcash.com',
      'hilltopads.net',
      'hilltopads.com',
      'clickadu.com',
      'clickaine.com',
      'galaksion.com',
      'ad-maven.com',
      'admaven.com',
      'monetag.com',
      'tsyndicate.com',
      'realsrv.com',
      'a-ads.com',
      'bidvertiser.com',
      'adspyglass.com',
      // Тизерные сети
      'mgid.com',
      'marketgid.com',
      'taboola.com',
      'outbrain.com',
      'revcontent.com',
      // RTB / баннерные сети
      'adnxs.com',
      'criteo.com',
      'criteo.net',
      'adform.net',
      'smartadserver.com',
      'rubiconproject.com',
      'pubmatic.com',
      'openx.net',
      'casalemedia.com',
      'moatads.com',
      'scorecardresearch.com',
      'admixer.net',
      'adtelligent.com',
      'betweendigital.com',
      'otm-r.com',
      'buzzoola.com',
      'adfox.ru',
      'an.yandex.ru',
      'yandexadexchange.net',
      'mc.yandex.ru',
      'adriver.ru',
      'soloway.ru',
      'top-fwz1.mail.ru',
      'counter.yadro.ru',
      'tns-counter.ru',
      'hotjar.com',
      // Сети, найденные на uakinogo.io и в его плеере cinemar.cc (VAST-преролы)
      'srv224.com',
      's2517.com',
      'aj2517.bid',
      'deltarockme.com',
      'agl007.site',
      'agl008.shop',
      'adstag0102.xyz',
      'bidster.net',
      'bracdn.online',
      'temptcdn.com'
    ],

    // Общие шаблоны рекламных URL (YouTube + киносайты).
    commonPatterns: [
      '/pagead/',
      '/api/stats/ads',
      '/pcs/activeview',
      'popunder',
      'pop-under',
      'clickunder'
    ],

    // Дополнительные шаблоны только для киносайтов (VAST/VPAID-преролы и загрузчики).
    moviePatterns: [
      '[/?&=._-]vast[/?&=._-]',
      '[/?&=._-]vpaid[/?&=._-]',
      '/js/customs/e\\d+\\.js',
      '/services/\\?ns=\\d+&rt=',
      '[?&]zoneid=\\d+',
      // ротация доменов VAST-сетей: cvt-s2.agl007.site, agl008.shop, r51.adstag0102.xyz …
      '^[a-z]+://[^/]*\\bagl\\d{2,}\\.[a-z]+/',
      '^[a-z]+://[^/]*\\badstag\\d+\\.[a-z]+/',
      // рекламный SDK / adfox Яндекса внутри плееров
      '^[a-z]+://(www\\.)?yandex\\.[a-z]+/ads/',
      // типичные параметры VAST-тегов (adera / angel)
      '[?&]cp\\.(pub)?domain='
    ],

    // Конфиг плееров (PlayerJS и его форки, например cinemar.cc): эти ключи
    // вырезаются из HTML iframe плеера, и реклама даже не запрашивается.
    // Для плеера пустой массив/строка = «реклама выключена» (isEmpty → true).
    playerConfigAdKeys: ['preroll', 'midroll', 'postroll', 'pauseroll'],

    movies: {
      // Типовые рекламные контейнеры на киносайтах (в т.ч. внутри iframe плееров).
      hideSelectors: [
        'ins.adsbygoogle',
        '[id^="div-gpt-ad"]',
        '[id^="google_ads_iframe"]',
        'iframe[src*="googlesyndication.com"]',
        'iframe[src*="doubleclick.net"]',
        '[id^="yandex_rtb"]',
        '[id^="adfox_"]',
        '[id^="MarketGid"]',
        '[id^="ScriptRoot"]',
        '.mgbox',
        'div[id^="eas-"][id$="-container"]',
        '[id^="adangle-"]',
        'ins[data-key]',
        // только div — чтобы случайно не скрыть <body>/<main> с таким классом
        'div[class*="reklama"]',
        'div[id*="reklama"]'
      ],
      // Текст фейковых кнопок поверх/рядом с плеером.
      fakeButtonText: '^\\s*(?:[▶►]\\s*)?(смотреть|дивитися|дивитись|скачать|скачати|завантажити|play|watch|download|torrent|торрент)',
      // Минимальный размер, с которого iframe/video считается плеером.
      minPlayerWidth: 320,
      minPlayerHeight: 180
    },

    // Профили конкретных сайтов. hosts — домены (с поддоменами).
    profiles: [
      {
        id: 'uakinogo',
        name: 'UAKinoGo',
        hosts: ['uakinogo.io'],
        adDomains: ['srv224.com', 's2517.com', 'aj2517.bid', 'deltarockme.com'],
        hideSelectors: [
          '.ad-branding',
          '.kng-rekl',
          '.kinogo-short',
          'div[id^="eas-"][id$="-container"]',
          '[id^="adangle-"]',
          'ins[data-key]'
        ],
        // Только для верхнего документа: убираем отступ под «брендирование».
        topCss: 'body, body.branded, body.userLogged { margin-top: 0 !important; }'
      }
    ],

    // Домены второго уровня, для которых «сайт» = три последних метки.
    secondLevelSuffixes: [
      'com.ua', 'in.ua', 'org.ua', 'net.ua', 'kiev.ua', 'kyiv.ua', 'co.ua',
      'co.uk', 'org.uk', 'com.ru', 'com.br', 'co.jp', 'com.au', 'com.tr', 'com.pl'
    ]
  };

  root.BFA_RULES = RULES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
