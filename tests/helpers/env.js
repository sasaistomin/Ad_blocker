'use strict';
/*
 * Загрузка «чистых» модулей расширения (rules/engine/storage) в изолированный vm-контекст.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function run(ctx, rel) {
  vm.runInContext(read(rel), ctx, { filename: rel });
}

/** Движок правил без браузера. */
function loadEngine() {
  const ctx = vm.createContext({ URL, console });
  run(ctx, 'common/rules.js');
  run(ctx, 'common/engine.js');
  ctx.browser = {
    storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }
  };
  run(ctx, 'common/storage.js');
  return { E: ctx.BFAEngine, S: ctx.BFAStorage, ctx };
}

/** Все JS-файлы самого расширения (без тестов и инструментов). */
function extensionJsFiles() {
  const out = [];
  for (const dir of ['background', 'common', 'content', 'popup', 'pages']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir))) {
      if (f.endsWith('.js')) out.push(`${dir}/${f}`);
    }
  }
  return out;
}

function manifest() {
  return JSON.parse(read('manifest.json'));
}

module.exports = { ROOT, read, run, loadEngine, extensionJsFiles, manifest };
