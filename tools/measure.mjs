#!/usr/bin/env node
// Low-end gameplay measurement (native-recompilation rule): Chromium as a phone, 800x360 CSS px at
// DPR 2 with touch, CPU throttled (default 8x), in the Messy Room's introduction animation and while
// toys are put away. Reports per window: distinct game frames per second (the player's presents),
// game time against wall time (seconds of sound the original produced per wall second: 1.0 means
// the title runs at its own speed), and the page's presentation frame times.
//   node tools/measure.mjs [--url http://localhost:8377/] [--throttle 8] [--size 800x360] [--dpr 2] [--seconds 30]
//                          [--net KBIT] [--label NAME] [--process-throttle]
// Chrome's CPU throttling (CDP) slows only the page's main thread, not workers: the game thread runs
// at full speed under it (checked 2026-12-21: a worker loop took 526 ms with and without 8×).
// --process-throttle instead stops and continues the renderer processes from outside (SIGSTOP and
// SIGCONT, 20 ms period), so the page and the game worker both get 1/throttle of a core's time.
// --net limits the network to KBIT kbit/s with 40 ms latency while throttled (slow loading test). The
// time from the Messy Room tap until its wall colour shows (scene 320,150) is reported as a load time.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR || path.resolve(ROOT, '../A2 Racer 4/node_modules'), 'x.js'));
const { chromium } = require('playwright');
const opt = (n, d) => { const k = process.argv.indexOf('--' + n); return k < 0 ? d : process.argv[k + 1]; };
const url = opt('url', 'http://localhost:8377/');
const throttle = Number(opt('throttle', 8));
const [w, h] = opt('size', '800x360').split('x').map(Number);
const dpr = Number(opt('dpr', 2));
const secs = Number(opt('seconds', 30));
const netKbit = Number(opt('net', 0));
const label = opt('label', '');
const processThrottle = process.argv.includes('--process-throttle');
const OUT = path.resolve(opt('out', path.join(ROOT, 'tools/out/measure')));
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await page.goto(url);
await page.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 60000 });
const tap = async (x, y, wait) => {
  const [px, py] = await page.evaluate(([sx, sy]) => {
    const c = document.getElementById('screen').getBoundingClientRect();
    const i = window.__perf.info();
    const k = c.width / i.canvas[0];
    return [c.left + (i.scene.x + (sx + 0.5) * i.scene.w / 640) * k, c.top + (i.scene.y + (sy + 0.5) * i.scene.h / 480) * k];
  }, [x, y]);
  await page.touchscreen.tap(px, py);
  if (wait) await sleep(wait);
};
const sample = () => page.evaluate(() => { const s = window.__game.state(); return { t: performance.now(), frame: s.frame, audio: s.audio.seconds }; });
async function measure(label, ms, during) {
  await page.evaluate(() => window.__perf.start());
  const a = await sample();
  if (during) await during(); else await sleep(ms);
  const b = await sample();
  const ft = (await page.evaluate(() => window.__perf.stop())).filter((x) => x > 0).sort((x, y) => x - y);
  const wall = (b.t - a.t) / 1000;
  const r = {
    label, throttle, viewport: `${w}x${h}@${dpr}`, wallSeconds: +wall.toFixed(1),
    gameFramesPerSecond: +((b.frame - a.frame) / wall).toFixed(1),
    gameTimeRate: +((b.audio - a.audio) / wall).toFixed(3),
    presentMs: ft.length ? { median: +ft[ft.length >> 1].toFixed(1), p95: +ft[Math.floor(ft.length * 0.95)].toFixed(1), n: ft.length } : null,
  };
  console.log(JSON.stringify(r));
  return r;
}

await page.click('#play');
await page.waitForFunction(() => window.__game.state().running, null, { timeout: 90000 });
const results = [];
results.push(await measure('intro and title (unthrottled)', 15000));
let dutyTimer = null;
if (processThrottle) {
  // the renderer processes of this browser (children with --type=renderer)
  const { execFileSync } = await import('node:child_process');
  const bpid = process.pid;   // everything this script started: the browser and its children
  const kids = (pid) => { try { return execFileSync('ps', ['-o', 'pid=,args=', '--ppid', String(pid)], { encoding: 'utf8' }).trim().split('\n').filter(Boolean).map((l) => l.trim().split(/\s+/)); } catch { return []; } };
  const all = []; const walk = (pid) => { for (const [k, ...a] of kids(pid)) { all.push([Number(k), a.join(' ')]); walk(k); } }; walk(bpid);
  const renderers = all.filter(([, a]) => a.includes('--type=renderer')).map(([k]) => k);
  console.log(JSON.stringify({ processThrottle: throttle, renderers }));
  const period = 20, run = period / throttle;
  let on = true;
  const tick = () => {
    for (const k of renderers) { try { process.kill(k, on ? 'SIGSTOP' : 'SIGCONT'); } catch { /* gone */ } }
    on = !on;
    dutyTimer = setTimeout(tick, on ? run : period - run);
  };
  dutyTimer = setTimeout(tick, run);
  process.on('exit', () => { for (const k of renderers) { try { process.kill(k, 'SIGCONT'); } catch { /* gone */ } } });
} else await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
if (netKbit) { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: netKbit * 125, uploadThroughput: netKbit * 125 }); }
await sleep(6000);
await tap(320, 330, 14000);
await tap(45, 45, 8000);
await tap(320, 245, 0);
const tapped = Date.now();
// the Messy Room's wall (scene 320,150) is cyan; the Easel menu there is not
const wallShows = () => page.evaluate(() => { const p = window.__game.pixel(320, 150); return !!p && p[0] < 110 && p[1] > 190 && p[2] > 190; });
let loadMs = null;
results.push(await measure('Messy Room load and introduction animation', 0, async () => {
  const t0 = Date.now();
  while (Date.now() - t0 < secs * 1000) { if (loadMs === null && await wallShows()) loadMs = Date.now() - tapped; await sleep(100); }
}));
console.log(JSON.stringify({ label, netKbit, messyRoomPictureAfterMs: loadMs }));
results.push({ label: 'Messy Room picture after the tap', ms: loadMs, net: netKbit ? `${netKbit} kbit/s, 40 ms` : 'unthrottled', build: label });
await sleep(30000);
results.push(await measure('Messy Room, toys tapped', 0, async () => { for (const [x, y] of [[85, 395], [350, 372], [205, 400], [310, 438], [575, 365], [488, 410]]) await tap(x, y, 4000); await sleep(6000); }));
await page.screenshot({ path: path.join(OUT, `messy-${throttle}x.png`) });
const st = await page.evaluate(() => ({ ...window.__game.state(), crash: window.__crash ? window.__crash.message : null }));
console.log('state', JSON.stringify(st));
clearTimeout(dutyTimer);
process.emit('exit');
fs.writeFileSync(path.join(OUT, `measure-${throttle}x${processThrottle ? '-process' : ''}${netKbit ? '-' + netKbit + 'k' : ''}${label ? '-' + label : ''}.json`), JSON.stringify(results, null, 1));
await browser.close();
