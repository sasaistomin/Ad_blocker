'use strict';
/*
 * Smoke — «дымовые» тесты: расширение собрано целиком и запускается.
 * Быстрые и поверхностные: если они падают, остальные наборы гонять бессмысленно.
 * Запуск: npm run test:smoke
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT, read, manifest, extensionJsFiles, loadEngine } = require('./helpers/env');
const { createBackground } = require('./helpers/background');

const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

test('SMK-01 manifest.json — валидный JSON с обязательными полями Firefox', () => {
  const m = manifest();
  assert.equal(m.manifest_version, 2);
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  assert.ok(m.name && m.description);
  assert.ok(m.browser_specific_settings.gecko.id, 'нужен gecko.id');
  assert.match(m.browser_specific_settings.gecko.strict_min_version, /^\d+\.\d+$/);
});

test('SMK-02 версии в manifest.json и package.json совпадают', () => {
  assert.equal(JSON.parse(read('package.json')).version, manifest().version);
});

test('SMK-03 все файлы из manifest.json существуют', () => {
  const m = manifest();
  const files = [
    ...m.background.scripts,
    ...m.content_scripts.flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    m.browser_action.default_popup,
    ...Object.values(m.icons),
    ...Object.values(m.browser_action.default_icon),
    ...m.web_accessible_resources
  ];
  for (const f of files) assert.ok(exists(f), 'нет файла ' + f);
});

test('SMK-04 все ресурсы, подключённые в HTML-страницах, существуют', () => {
  for (const page of ['popup/popup.html', 'pages/blocked.html']) {
    const html = read(page);
    for (const [, ref] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
      if (/^[a-z]+:/.test(ref)) continue;
      const rel = path.normalize(path.join(path.dirname(page), ref));
      assert.ok(exists(rel), `${page}: нет ${ref}`);
    }
  }
});

test('SMK-05 все JS-файлы расширения компилируются', () => {
  for (const f of extensionJsFiles()) {
    assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), f);
  }
});

test('SMK-06 движок правил загружается и отвечает', () => {
  const { E } = loadEngine();
  assert.equal(typeof E.checkRequest, 'function');
  assert.equal(E.hostOf('https://uakinogo.io/'), 'uakinogo.io');
});

test('SMK-07 background запускается и регистрирует обработчики', async () => {
  const bg = createBackground();
  await bg.flush();
  assert.ok(bg.listeners.request.length >= 3, 'webRequest: сеть, YouTube, плееры');
  assert.equal(bg.listeners.message.length, 1);
  assert.ok(bg.listeners.created.length && bg.listeners.updated.length && bg.listeners.removed.length);
  assert.ok(bg.listeners.request.every((l) => l.extra && l.extra.includes('blocking')));
});

test('SMK-08 background блокирует рекламу uakinogo «из коробки»', async () => {
  const bg = createBackground();
  await bg.flush();
  assert.deepEqual({ ...bg.subresource('https://cdn77.srv224.com/ee314b03.js', 'https://uakinogo.io/') }, { cancel: true });
});

test('SMK-09 content scripts и popup не падают при загрузке без DOM-событий', () => {
  // Проверяем только верхний уровень модулей: ничего не исполняется до DOMContentLoaded.
  const ctx = vm.createContext({ URL, console, setTimeout, clearTimeout });
  for (const f of ['common/rules.js', 'common/engine.js', 'content/common.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  assert.ok(ctx.BFAContent && ctx.BFAEngine && ctx.BFA_RULES);
});

test('SMK-10 RTM полна и актуальна: каждый тест привязан к требованию', () => {
  const rtm = require('../tools/rtm');
  assert.deepEqual(rtm.validate(), [], 'проблемы трассируемости');
  assert.equal(read('tests/RTM.csv'), rtm.buildCsv(), 'tests/RTM.csv устарел — выполните npm run rtm');
  const readme = read('tests/README.md');
  assert.equal(readme, rtm.injectReadme(readme, rtm.buildMarkdown()), 'таблица RTM в tests/README.md устарела — выполните npm run rtm');
});
