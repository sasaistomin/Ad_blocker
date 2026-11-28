'use strict';
/*
 * Минимальный драйвер Firefox через WebDriver BiDi (без Selenium/Playwright).
 * Использует встроенный в Node.js 22+ WebSocket.
 *
 * Путь к Firefox можно задать переменной окружения FIREFOX_BIN.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

function findFirefox() {
  const candidates = [
    process.env.FIREFOX_BIN,
    '/Applications/Firefox.app/Contents/MacOS/firefox',
    '/Applications/Firefox Developer Edition.app/Contents/MacOS/firefox',
    '/Applications/Firefox Nightly.app/Contents/MacOS/firefox',
    'C:\\Program Files\\Mozilla Firefox\\firefox.exe'
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['firefox'], { encoding: 'utf8' });
  const found = which.status === 0 && which.stdout.split(/\r?\n/)[0].trim();
  return found || null;
}

const HAS_WEBSOCKET = typeof WebSocket === 'function';

/** Причина пропуска браузерных тестов или null, если всё есть. */
function skipReason() {
  if (!HAS_WEBSOCKET) return 'нужен Node.js 22+ (встроенный WebSocket)';
  if (!findFirefox()) return 'Firefox не найден (задайте FIREFOX_BIN)';
  return null;
}

async function launch({ dark = false, width = 1024, height = 800 } = {}) {
  const bin = findFirefox();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bfa-ff-'));
  fs.writeFileSync(path.join(profile, 'user.js'), [
    `user_pref("layout.css.prefers-color-scheme.content-override", ${dark ? 0 : 1});`,
    'user_pref("ui.systemUsesDarkTheme", ' + (dark ? 1 : 0) + ');',
    'user_pref("browser.shell.checkDefaultBrowser", false);',
    'user_pref("browser.aboutwelcome.enabled", false);',
    'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
    'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
    'user_pref("app.update.enabled", false);',
    // file:// страницы тестов грузят файлы проекта
    'user_pref("security.fileuri.strict_origin_policy", false);'
  ].join('\n'));

  const proc = spawn(bin, ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const wsUrl = await new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error('Firefox не запустил BiDi за 30 с:\n' + log)), 30000);
    const onData = (buf) => {
      log += buf.toString();
      const m = log.match(/WebDriver BiDi listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1].replace(/\/$/, '') + '/session');
      }
    };
    proc.stderr.on('data', onData);
    proc.stdout.on('data', onData);
    proc.on('exit', (code) => reject(new Error('Firefox завершился с кодом ' + code + '\n' + log)));
  });

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('не удалось подключиться к ' + wsUrl)), { once: true });
  });

  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id === undefined || !pending.has(msg.id)) return; // события
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.type === 'error') reject(new Error(`${msg.error}: ${msg.message}`));
    else resolve(msg.result);
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params }));
  });

  await send('session.new', { capabilities: {} });
  const { context } = await send('browsingContext.create', { type: 'tab' });
  await send('browsingContext.setViewport', { context, viewport: { width, height } });

  const page = {
    async goto(url) {
      await send('browsingContext.navigate', { context, url, wait: 'complete' });
    },
    /**
     * Выполняет тело async-функции на странице и возвращает результат (через JSON).
     * Пример: await page.run('return document.title')
     */
    async run(body) {
      const expression = `(async () => { ${body} })().then((v) => JSON.stringify(v === undefined ? null : v))`;
      const res = await send('script.evaluate', {
        expression,
        target: { context },
        awaitPromise: true,
        resultOwnership: 'none'
      });
      if (res.type === 'exception') {
        throw new Error('Ошибка на странице: ' + (res.exceptionDetails && res.exceptionDetails.text));
      }
      return JSON.parse(res.result.value);
    },
    async setViewport(w, h) {
      await send('browsingContext.setViewport', { context, viewport: { width: w, height: h } });
    },
    async close() {
      try {
        await Promise.race([send('session.end', {}), new Promise((r) => setTimeout(r, 2000))]);
      } catch (_) { /* noop */ }
      try { ws.close(); } catch (_) { /* noop */ }
      proc.kill();
      await new Promise((r) => setTimeout(r, 300));
      fs.rmSync(profile, { recursive: true, force: true });
    }
  };
  return page;
}

module.exports = { launch, findFirefox, skipReason };
