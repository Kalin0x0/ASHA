/**
 * Starts the packed app on a Mac against a stand-in for the server and goes
 * through what only a Mac can show: links, shortcuts, the menu, quitting.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = path.join(root, 'out/mac-universal/ASHA.app');
const image = path.join(root, 'out/ASHA.dmg');
const shots = path.join(root, 'out/check');
const DEBUG_PORT = 9333;

const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const press = (key, modifier = 'command') =>
  run('osascript', '-e', `tell application "System Events" to keystroke "${key}" using ${modifier} down`);
// Asked of macOS: the pages count as visible all the time, so that they keep running.
const windows = () =>
  Number(run('osascript', '-e', 'tell application "System Events" to count windows of process "ASHA"'));

// ── The server ───────────────────────────────────────────────────────────────

const PORTAL = `<!doctype html><title>Portal</title><h1>Portal</h1><script>
  ashaDesktop.setDesktops([{ id: 'one', name: 'Desktop one' }]);
  ashaDesktop.onLaunch((id) => window.open('/connect/' + id, '_blank', 'noopener'));
</script>`;

// Takes every key the way the viewer does; only a paste is left to the browser.
const VIEWER = `<!doctype html><title>Desktop one</title><textarea autofocus></textarea><script>
  window.keys = []; window.pasted = null;
  addEventListener('keydown', (e) => {
    keys.push((e.metaKey ? 'cmd+' : '') + e.key);
    if (!(e.metaKey && e.key === 'v')) e.preventDefault();
  }, true);
  addEventListener('paste', (e) => { pasted = e.clipboardData.getData('text/plain'); e.preventDefault(); });
</script>`;

const server = http.createServer((req, res) => {
  if (req.url === '/api/v1/health/live') {
    res.setHeader('content-type', 'application/json');
    res.end('{"status":"ok","service":"asha-api"}');
  } else {
    res.setHeader('content-type', 'text/html');
    res.end(req.url.startsWith('/connect/') ? VIEWER : PORTAL);
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

// ── The app, seen through its debugging port ─────────────────────────────────

async function page(part) {
  const list = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`).then((r) => r.json(), () => []);
  return list.find((t) => t.type === 'page' && t.url.includes(part));
}

async function ask(part, method, params) {
  const target = await until(`a window with ${part}`, () => page(part));
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  const answer = await new Promise((resolve) => {
    ws.onmessage = (e) => resolve(JSON.parse(e.data));
    ws.send(JSON.stringify({ id: 1, method, params }));
  });
  ws.close();
  return answer.result;
}

const read = async (part, expression) =>
  (await ask(part, 'Runtime.evaluate', { expression, returnByValue: true })).result.value;

async function until(what, probe, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Waited in vain for ${what}`);
    await sleep(200);
  }
}

async function shot(name, part) {
  const { data } = await ask(part, 'Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(shots, `${name}.png`), Buffer.from(data, 'base64'));
  run('screencapture', '-x', path.join(shots, `${name}-screen.png`));
}

const failed = [];

async function step(what, check) {
  try {
    await check();
    console.log(`ok      ${what}`);
  } catch (e) {
    failed.push(what);
    console.log(`FAILED  ${what}: ${e.message}`);
    run('screencapture', '-x', path.join(shots, `failed-${failed.length}.png`));
  }
}

// ── The round ────────────────────────────────────────────────────────────────

mkdirSync(shots, { recursive: true });
run('defaults', 'write', 'com.asha.desktop', 'Server', origin);
const app = spawn('open', ['-W', '-n', bundle, '--args', `--remote-debugging-port=${DEBUG_PORT}`], { stdio: 'inherit' });
let over = false;
app.on('exit', () => {
  over = true;
});

try {
  await step('signature', () => run('codesign', '--verify', '--deep', '--strict', bundle));

  await step('may ask for the microphone', () => {
    const rights = run('codesign', '--display', '--entitlements', '-', '--xml', bundle);
    if (!rights.includes('com.apple.security.device.audio-input')) throw new Error(rights);
  });

  // What a browser's download goes through on any other Mac.
  if (process.env.SIGNED === 'true') {
    await step('macOS opens the downloaded app without a warning about its origin', () => {
      const mount = mkdtempSync(path.join(tmpdir(), 'asha-'));
      run('hdiutil', 'attach', image, '-nobrowse', '-readonly', '-mountpoint', mount);
      try {
        const installed = path.join(mount, 'ASHA.app');
        run('xcrun', 'stapler', 'validate', installed);
        const verdict = run('sh', '-c', 'spctl --assess --type execute --verbose=2 "$1" 2>&1', 'sh', installed);
        if (!verdict.includes('source=Notarized Developer ID')) throw new Error(verdict);
      } finally {
        run('hdiutil', 'detach', mount);
      }
    });
  }

  await step('starts with the address from the preferences', async () => {
    await until('the portal', () => page(`${origin}/`));
    await until('the bridge', () => read(`${origin}/`, 'Boolean(window.ashaDesktop)'));
  });

  await step('does not offer the Remote Desktop client of Windows', async () => {
    const features = await read(`${origin}/`, 'ashaDesktop.features.join()');
    if (features !== 'windows,quick-launch') throw new Error(features);
  });

  await step('⌘, opens the settings', async () => {
    press(',');
    await until('the settings', () => page('#settings'));
    await sleep(500);
    await shot('settings', '#settings');
    press('w');
    await until('the settings to close', async () => !(await page('#settings')));
  });

  await step('closing the main window hides it, and the Dock brings it back', async () => {
    await until('it alone', () => windows() === 1);
    press('w');
    await until('it to hide', () => windows() === 0);
    run('open', bundle);
    await until('it to return', () => windows() === 1);
  });

  await step('a link opens its desktop', async () => {
    run('open', 'asha://open/one');
    await until('the desktop', () => page('/connect/one'));
    await until('its keyboard', () => read('/connect/one', 'document.hasFocus()'));
    await shot('desktop', '/connect/one');
  });

  await step('⌘V pastes into the desktop', async () => {
    execFileSync('pbcopy', { input: 'from the Mac' });
    press('v');
    await until('the paste', async () => (await read('/connect/one', 'pasted')) === 'from the Mac');
  });

  await step('⌘C and ⌘W belong to the desktop', async () => {
    press('c');
    press('w');
    await until('the keys', async () => {
      const keys = await read('/connect/one', 'keys.join(" ")');
      return keys.includes('cmd+c') && keys.includes('cmd+w');
    });
  });

  await step('⌘Q quits, even from a desktop', async () => {
    press('q');
    await until('the end', () => over);
  });

  await step('leaves nothing in the keychain', () => {
    try {
      run('security', 'find-generic-password', '-s', 'ASHA Safe Storage');
    } catch {
      return;
    }
    throw new Error('There is a key');
  });
} finally {
  if (!over) run('osascript', '-e', 'quit app "ASHA"');
  server.close();
}
process.exit(failed.length ? 1 : 0);
