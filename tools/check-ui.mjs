#!/usr/bin/env node
// Player-facing checks of the page around the game (shared release rule): Settings pauses the game
// and closing it continues; fullscreen on and off; resizing keeps the scene whole and the toolbar
// usable; a tap on the opening splash screens skips to the house, as authored (the title has no skip
// key). Screenshots before and after each transition.
//   node tools/check-ui.mjs [--url http://localhost:8377/] [--browser chromium] [--out tools/out/ui]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR || path.resolve(ROOT, '../A2 Racer 4/node_modules'), 'x.js'));
const playwright = require('playwright');
const opt = (n, d) => { const k = process.argv.indexOf('--' + n); return k < 0 ? d : process.argv[k + 1]; };
const url = opt('url', 'http://localhost:8377/');
const engine = opt('browser', 'chromium');
const OUT = path.resolve(opt('out', path.join(ROOT, 'tools/out/ui-' + engine)));
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [], fails = [];
const say = (...a) => { const l = a.join(' '); console.log(l); lines.push(l); };
const check = (ok, what) => { say(ok ? '  ok  ' : '  FAIL', what); if (!ok) fails.push(what); };
const launchArgs = engine === 'chromium' ? { args: ['--autoplay-policy=no-user-gesture-required'] } : engine === 'firefox' ? { firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 } } : {};
const browser = await playwright[engine].launch({ headless: true, ...launchArgs });
const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
const page = await context.newPage();
page.on('pageerror', (e) => say('  [pageerror]', e.message));
const state = () => page.evaluate(() => ({ ...window.__game.state(), crash: window.__crash ? window.__crash.message : null }));
const hash = () => page.evaluate(() => { const s = window.__game.snapshot(); let h = 0; for (let i = 0; i < s.pixels.length; i += 5) h = (h * 31 + s.pixels[i]) | 0; return h; });
const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') });
const scenePoint = (x, y) => page.evaluate(([sx, sy]) => {
  const c = document.getElementById('screen').getBoundingClientRect(); const i = window.__perf.info(); const k = c.width / i.canvas[0];
  return [c.left + (i.scene.x + (sx + 0.5) * i.scene.w / 640) * k, c.top + (i.scene.y + (sy + 0.5) * i.scene.h / 480) * k];
}, [x, y]);
const click = async (x, y, wait) => { const [px, py] = await scenePoint(x, y); await page.mouse.move(px, py); await sleep(80); await page.mouse.down(); await sleep(90); await page.mouse.up(); if (wait) await sleep(wait); };
async function start() {
  await page.goto(url);
  await page.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 60000 });
  await page.click('#play');
  await page.waitForFunction(() => window.__game.state().running, null, { timeout: 90000 });
}

// --- a click on a splash screen skips the introduction (Intro Scene 1-4: 3 s timer or click)
say(`== ${engine}: a click skips the introduction`);
// Each splash shows for about 4 s; clicks during the transitions between them are swallowed by the
// authored "Scene Transition Mouse Stopper", so the click goes in the middle of the second splash.
await start();
const t0 = Date.now();
const unskipped = new Set();
let houseAt = null;
while (Date.now() - t0 < 22000) { await sleep(250); const h = await hash(); if (Date.now() - t0 > 18000) unskipped.add(h); }
await shot('1-house-after-intro');
await start();
const t1 = Date.now();
await sleep(5500);
await click(320, 240, 0);
while (Date.now() - t1 < 16000 && houseAt === null) { await sleep(250); if (unskipped.has(await hash())) houseAt = (Date.now() - t1) / 1000; }
await shot('2-after-click');
check(houseAt !== null && houseAt < 12, `a click at 5.5 s: the house after ${houseAt === null ? 'more than 16' : houseAt.toFixed(1)} s (unskipped: about 16 s)`);
await sleep(Math.max(0, 19000 - (Date.now() - t1)));

// --- Settings pauses and closing continues
say(`== ${engine}: Settings pauses the game`);
await click(320, 330, 12000);                       // into the Foyer
const a0 = await state();
await shot('3-foyer');
await page.click('#b-settings');
await sleep(500);
const p1 = await state();
const f1 = p1.frame;
await sleep(4000);
const p2 = await state();
await shot('4-settings-open');
check(p1.paused && p2.paused && p2.frame === f1 && p2.audio.queued === 0 && p2.audio.submits === p1.audio.submits, `settings open: paused (frame ${f1}→${p2.frame}, sounds playing ${p2.audio.queued}, held for later ${p2.audio.held}, writes ${p1.audio.submits}→${p2.audio.submits})`);
const coverage = await page.evaluate(() => { const c = document.getElementById('screen').getBoundingClientRect(); return [c.width, c.height]; });
// (in WebKit this click never completed while the pause still suspended the AudioContext)
await page.click('#s-close', { timeout: 10000 });
await page.waitForFunction(() => document.getElementById('settings').hidden, null, { timeout: 10000 });
const t3 = await state();
await sleep(3000);
const p3 = await state();
await shot('5-settings-closed');
check(!p3.paused && p3.audio.context === 'running' && p3.audio.time - t3.audio.time > 2 && p3.audio.submits > p2.audio.submits && p3.frame > f1, `settings closed: running again (audio clock ${t3.audio.time.toFixed(1)}→${p3.audio.time.toFixed(1)} s in 3 s, writes ${p2.audio.submits}→${p3.audio.submits}, frame ${f1}→${p3.frame})`);
const c2 = await page.evaluate(() => { const c = document.getElementById('screen').getBoundingClientRect(); return [c.width, c.height]; });
check(coverage[0] === c2[0] && coverage[1] === c2[1], `the stage keeps its size with settings open and closed (${coverage.join('×')})`);
const h0 = await hash();
await click(45, 45, 6000);                          // the Easel still answers
check((await hash()) !== h0, 'after settings: a click on the Easel opens the activity menu');
await click(45, 45, 4000);                          // close the menu again (Easel button)
void a0;

// --- fullscreen
say(`== ${engine}: fullscreen`);
await page.click('#b-full');
await sleep(1500);
const fs1 = await page.evaluate(() => !!document.fullscreenElement);
await shot('6-fullscreen');
await page.click('#b-full').catch(() => {});
if (fs1) await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()).catch(() => {});
await sleep(1500);
const fs2 = await page.evaluate(() => !!document.fullscreenElement);
check(fs1 && !fs2, `the Fullscreen button enters (${fs1}) and leaves (${!fs2}) fullscreen`);
const sAfter = await state();
check(sAfter.running && !sAfter.paused && !sAfter.crash, 'after fullscreen: still running');

// --- resize
say(`== ${engine}: resize`);
for (const [w, h] of [[1280, 720], [800, 360], [412, 811], [1024, 768]]) {
  await page.setViewportSize({ width: w, height: h });
  await sleep(1500);
  const i = await page.evaluate(() => { const c = document.getElementById('screen').getBoundingClientRect(); const p = window.__perf.info(); const k = c.width / p.canvas[0]; const b = [...document.querySelectorAll('#bar button')].filter((x) => x.offsetParent).map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }); return { css: [p.scene.x * k, p.scene.y * k, p.scene.w * k, p.scene.h * k], vw: innerWidth, vh: innerHeight, mode: document.getElementById('bar').dataset.mode, b }; });
  const [sx, sy, sw, sh] = i.css;
  const inside = sx >= -0.5 && sy >= -0.5 && sx + sw <= i.vw + 0.5 && sy + sh <= i.vh + 0.5;
  const ratio = Math.abs(sw / sh - 4 / 3) < 0.01;
  const barIn = i.b.every(([l, t, r, b]) => l >= 0 && t >= 0 && r <= i.vw && b <= i.vh);
  await shot(`7-resize-${w}x${h}`);
  const hA = await hash();
  await click(45, 45, 5000);
  const answered = (await hash()) !== hA;
  await click(45, 45, 4000);
  check(inside && ratio && barIn && answered, `${w}×${h}: scene ${sw.toFixed(0)}×${sh.toFixed(0)} inside the window at 4:3, toolbar "${i.mode}" inside, a click answers (${answered})`);
}
const end = await state();
check(end.running && !end.crash, `still running at the end (frame ${end.frame})`);
await browser.close();
fs.writeFileSync(path.join(OUT, 'report.txt'), lines.join('\n') + '\n');
say(fails.length ? `${fails.length} check(s) FAILED` : 'page checks passed', `(${engine}; screenshots in ${OUT})`);
process.exit(fails.length ? 1 : 0);
