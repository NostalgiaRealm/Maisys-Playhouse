#!/usr/bin/env node
// Android Chrome check on an emulator or device (adb): the local export through `adb reverse`, real
// touch (adb input tap) for the first taps and CDP touch events for the rest, both orientations, a
// window resize (split screen is not scriptable; the orientation change resizes the page), the
// toolbar's touch targets, sound and a save. Screenshots via adb screencap.
//   node tools/check-android.mjs [--serial emulator-5556] [--port 8377] [--out tools/out/android]
// Needs: a running emulator/device with Chrome, the export served on the port (tools/serve.mjs).
// Chrome's first-run screen is skipped with the command-line flag file (debug app), not accepted.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR || path.resolve(ROOT, '../A2 Racer 4/node_modules'), 'x.js'));
const { chromium } = require('playwright');
const opt = (n, d) => { const k = process.argv.indexOf('--' + n); return k < 0 ? d : process.argv[k + 1]; };
const serial = opt('serial', '');
const port = opt('port', '8377');
const OUT = path.resolve(opt('out', path.join(ROOT, 'tools/out/android')));
fs.mkdirSync(OUT, { recursive: true });
const ADB = process.env.ADB || path.join(process.env.HOME, 'Android/Sdk/platform-tools/adb');
const adb = (...a) => execFileSync(ADB, [...(serial ? ['-s', serial] : []), ...a], { encoding: 'utf8', maxBuffer: 64 << 20 });
const adbBin = (...a) => execFileSync(ADB, [...(serial ? ['-s', serial] : []), ...a], { maxBuffer: 64 << 20 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [], fails = [];
const say = (...a) => { const l = a.join(' '); console.log(l); lines.push(l); };
const check = (ok, what) => { say(ok ? '  ok  ' : '  FAIL', what); if (!ok) fails.push(what); };
let n = 0;
const screencap = (name) => fs.writeFileSync(path.join(OUT, String(++n).padStart(2, '0') + '-' + name + '.png'), adbBin('exec-out', 'screencap', '-p'));

say('device:', adb('shell', 'getprop', 'ro.product.model').trim(), 'Android', adb('shell', 'getprop', 'ro.build.version.release').trim());
say('chrome:', (/versionName=(\S+)/.exec(adb('shell', 'dumpsys', 'package', 'com.android.chrome')) || [])[1]);
adb('reverse', `tcp:${port}`, `tcp:${port}`);
adb('shell', 'am', 'set-debug-app', '--persistent', 'com.android.chrome');
adb('shell', 'echo "_ --disable-fre --no-default-browser-check --no-first-run --autoplay-policy=no-user-gesture-required" > /data/local/tmp/chrome-command-line');
adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
adb('shell', 'settings', 'put', 'system', 'user_rotation', '0');
adb('shell', 'am', 'force-stop', 'com.android.chrome');
adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `http://localhost:${port}/`, 'com.android.chrome');
await sleep(8000);
adb('forward', 'tcp:9333', 'localabstract:chrome_devtools_remote');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
const page = browser.contexts()[0].pages().find((p) => p.url().includes(`localhost:${port}`));
if (!page) throw new Error('game tab not found');
page.on('pageerror', (e) => say('  [pageerror]', e.message));
const cdp = await page.context().newCDPSession(page);
const tapPage = async (x, y) => {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await sleep(90);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const scenePoint = (x, y) => page.evaluate(([sx, sy]) => {
  const c = document.getElementById('screen').getBoundingClientRect();
  const i = window.__perf.info();
  const k = c.width / i.canvas[0];
  return [c.left + (i.scene.x + (sx + 0.5) * i.scene.w / 640) * k, c.top + (i.scene.y + (sy + 0.5) * i.scene.h / 480) * k];
}, [x, y]);
// A system dialog over Chrome (for example "Allow USB debugging?" when another adb client probes the
// emulator) would swallow the taps: Back closes it, and the check reports it.
function chromeOnTop() {
  for (let k = 0; k < 3; k++) {
    const focus = /mCurrentFocus=.*/.exec(adb('shell', 'dumpsys', 'window'))?.[0] || '';
    if (!focus || /com\.android\.chrome|mCurrentFocus=null/.test(focus)) return;
    say('  (a system window covered Chrome, closed with Back:', focus.slice(0, 120) + ')');
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    execFileSync('sleep', ['1']);
  }
}
const tap = async (x, y, wait) => { chromeOnTop(); const [px, py] = await scenePoint(x, y); await tapPage(px, py); if (wait) await sleep(wait); };
// adb input tap needs device pixels: page CSS px × DPR + the top of the page on screen
const geometry = () => page.evaluate(() => ({ dpr: devicePixelRatio, iw: innerWidth, ih: innerHeight, ow: outerWidth, oh: outerHeight, sw: screen.width, sh: screen.height }));
// Calibration: one real tap in the middle of the screen, read where the page saw it.
let calib = null;
async function calibrate() {
  await page.evaluate(() => { window.__tapSeen = null; addEventListener('pointerdown', (e) => { window.__tapSeen = [e.clientX, e.clientY, e.pointerType]; }, { once: true, capture: true }); });
  const size = /Physical size: (\d+)x(\d+)/.exec(adb('shell', 'wm', 'size'));
  const rot = Number(adb('shell', 'settings', 'get', 'system', 'user_rotation').trim());
  let [W, H] = [Number(size[1]), Number(size[2])];
  if (rot % 2) [W, H] = [H, W];
  const g = await geometry();
  const dx = Math.round(W / 2), dy = Math.round(H / 2);
  adb('shell', 'input', 'tap', String(dx), String(dy));
  await sleep(800);
  const seen = await page.evaluate(() => window.__tapSeen);
  calib = seen ? { ox: dx / g.dpr - seen[0], oy: dy / g.dpr - seen[1], dpr: g.dpr, type: seen[2] } : null;
  return calib;
}
const realTap = async (cssX, cssY) => {
  adb('shell', 'input', 'tap', String(Math.round((cssX + calib.ox) * calib.dpr)), String(Math.round((cssY + calib.oy) * calib.dpr)));
};
const info = () => page.evaluate(() => ({ isolated: self.crossOriginIsolated, ...window.__game.state(), crash: window.__crash ? window.__crash.message : null, canvas: window.__perf.info(), bar: [...document.querySelectorAll('#bar button')].map((b) => { const r = b.getBoundingClientRect(); return [b.id, Math.round(r.width), Math.round(r.height)]; }) }));

await page.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 60000 });
const g0 = await geometry();
say('portrait geometry:', JSON.stringify(g0));
screencap('portrait-start');
// a real tap on Play (device input), the rest through CDP touch
const playBox = await page.evaluate(() => { const r = document.getElementById('play').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
const c = await calibrate();
say('calibration (real tap):', JSON.stringify(c));
check(c && c.type === 'touch', 'a real screen tap reaches the page as touch');
await realTap(...playBox);
await sleep(3000);
if (!(await page.evaluate(() => window.__game.state().running))) { say('  real tap missed Play; tapping through CDP'); await tapPage(...playBox); }
await page.waitForFunction(() => window.__game.state().running, null, { timeout: 90000 });
await sleep(19000);
screencap('portrait-house');
const i1 = await info();
say('portrait:', JSON.stringify({ canvas: i1.canvas.canvas, scene: i1.canvas.scene, bar: i1.bar }));
check(i1.isolated && i1.running && !i1.crash, 'portrait: isolated, running');
check(i1.bar.every(([, w, h]) => w >= 44 && h >= 44), 'toolbar buttons are at least 44×44 CSS px');
await tap(320, 330, 12000);
screencap('portrait-foyer');
// landscape: the page resizes while the game runs
adb('shell', 'settings', 'put', 'system', 'user_rotation', '1');
await sleep(4000);
const g1 = await geometry();
say('landscape geometry:', JSON.stringify(g1));
check(g1.iw > g1.ih && g1.iw !== g0.iw, 'rotation resizes the page to landscape');
await tap(45, 45, 7000);
await tap(320, 245, 55000);
screencap('landscape-messy');
const i2 = await info();
say('landscape:', JSON.stringify({ canvas: i2.canvas.canvas, scene: i2.canvas.scene, frame: i2.frame, audio: i2.audio }));
check(i2.running && !i2.crash && i2.audio.submits > 0 && i2.audio.context === 'running', `landscape: Messy Room with sound (audio ${i2.audio.submits}, context ${i2.audio.context})`);
const s0 = await page.evaluate(() => window.__game.snapshot().pixels.reduce((a, v, k) => (k % 997 ? a : a + v), 0));
await tap(85, 395, 4000); await tap(350, 372, 4000); await tap(205, 400, 4000);
const s1 = await page.evaluate(() => window.__game.snapshot().pixels.reduce((a, v, k) => (k % 997 ? a : a + v), 0));
screencap('landscape-after-taps');
check(s0 !== s1, 'landscape: taps on toys change the room');
adb('shell', 'settings', 'put', 'system', 'user_rotation', '0');
await sleep(4000);
screencap('portrait-again');
const i3 = await info();
check(i3.running && !i3.crash, 'back to portrait: still running');
// quit and save
await tap(45, 45, 12000); await tap(592, 45, 5000); await tap(265, 300, 4000);
// the quit dialog takes input only after its spoken question: repeat "yes" until the game has ended
const ended = () => page.evaluate(() => document.getElementById('play').textContent === 'Play again');
for (let k = 0; k < 8 && !(await ended()); k++) { await tap(230, 337, 0); await sleep(10000); }
await page.waitForFunction(() => document.getElementById('play').textContent === 'Play again', null, { timeout: 120000 });
const saved = await page.evaluate(() => Object.keys(localStorage).filter((k) => /SAV/i.test(k)));
check(saved.length > 0, 'quit: MAISY1.SAV stored in Chrome on Android');
screencap('ended');
await browser.close();
adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1');
fs.writeFileSync(path.join(OUT, 'report.txt'), lines.join('\n') + '\n');
say(fails.length ? `${fails.length} check(s) FAILED` : 'android check passed', `(screenshots in ${OUT})`);
process.exit(fails.length ? 1 : 0);
