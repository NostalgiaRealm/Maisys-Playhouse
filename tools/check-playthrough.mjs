#!/usr/bin/env node
// The played-through check (AGENTS.md, Testing scope) in a real browser, from a fresh persistent
// profile, with real pointer input. The Messy Room arranges its toys at random, so the toys are found
// on the stage (window.__game.snapshot()) instead of at fixed places.
//   run 1: intro → house → Foyer → Easel → Messy Room level 1: a click on the empty wall, every toy
//          put away until the congratulation and the next room; help from the Panda menu; back to
//          the House; level 3: toys carried with click-and-stick, a wrong container (the toy comes
//          back) and a right one; a setting changed; quit → yes → credits → "Play again".
//   run 2: a new browser process on the same profile: MAISY1.SAV and the setting are kept, and the
//          Messy Room opens at level 3 without a level being chosen.
//   node tools/check-playthrough.mjs [--url http://localhost:8377/] [--browser chromium|firefox|webkit]
//        [--out tools/out/playthrough] [--size 1024x768]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR || path.resolve(ROOT, '../A2 Racer 4/node_modules'), 'x.js'));
const playwright = require('playwright');
const opt = (n, d) => { const k = process.argv.indexOf('--' + n); return k < 0 ? d : process.argv[k + 1]; };
const url = opt('url', 'http://localhost:8377/');
const engine = opt('browser', 'chromium');
const OUT = path.resolve(opt('out', path.join(ROOT, 'tools/out/playthrough-' + engine)));
const [vw, vh] = opt('size', '1024x768').split('x').map(Number);
fs.mkdirSync(OUT, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maisy-play-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [], fails = [];
const say = (...a) => { const l = a.join(' '); console.log(l); lines.push(l); };
const check = (ok, what) => { say(ok ? '  ok  ' : '  FAIL', what); if (!ok) fails.push(what); };
const launchArgs = engine === 'chromium' ? { args: ['--autoplay-policy=no-user-gesture-required'] } : engine === 'firefox' ? { firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 } } : {};
const open = async () => {
  const ctx = await playwright[engine].launchPersistentContext(profile, { headless: true, viewport: { width: vw, height: vh }, ...launchArgs });
  const p = ctx.pages()[0] || await ctx.newPage();
  p.on('pageerror', (e) => say('  [pageerror]', e.message));
  p.on('console', (m) => { if (m.type() === 'error') say('  [console]', m.text().slice(0, 200)); });
  return [ctx, p];
};
let shotN = 0;
const shot = (p, name) => p.screenshot({ path: path.join(OUT, String(++shotN).padStart(2, '0') + '-' + name + '.png') });
const state = (p) => p.evaluate(() => ({ ...window.__game.state(), crash: window.__crash ? window.__crash.message : null }));
const audio = async (p) => (await state(p)).audio.submits;
async function click(p, x, y, wait = 0) {
  const [px, py] = await scenePoint(p, x, y);
  await p.mouse.move(px, py, { steps: 4 }); await sleep(80); await p.mouse.down(); await sleep(90); await p.mouse.up();
  if (wait) await sleep(wait);
}
async function move(p, x, y) { const [px, py] = await scenePoint(p, x, y); await p.mouse.move(px, py, { steps: 10 }); }
const scenePoint = (p, x, y) => p.evaluate(([sx, sy]) => {
  const c = document.getElementById('screen').getBoundingClientRect();
  const i = window.__perf.info();
  const k = c.width / i.canvas[0];
  return [c.left + (i.scene.x + (sx + 0.5) * i.scene.w / 640) * k, c.top + (i.scene.y + (sy + 0.5) * i.scene.h / 480) * k];
}, [x, y]);

// --- finding toys: stage pixels below the shelf that are not the wall/floor colour and not the
// toy box or hamper (same place in every playroom arrangement). 4-pixel cells, connected blobs.
const FURNITURE = [[70, 282, 240, 380], [390, 228, 500, 376]];
async function look(p) {
  const s = await p.evaluate(() => window.__game.snapshot());
  const hist = new Map();
  for (let y = 150; y < 480; y += 2) for (let x = 0; x < 640; x += 2) { const v = s.pixels[y * 640 + x]; hist.set(v, (hist.get(v) || 0) + 1); }
  const bg = [...hist.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const C = 4, cw = 160, ch = 120, cell = new Uint8Array(cw * ch);
  for (let cy = 38; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    const x0 = cx * C, y0 = cy * C;
    if (FURNITURE.some(([a, b, c, d]) => x0 >= a && x0 < c && y0 >= b && y0 < d)) continue;
    let n = 0;
    for (let y = y0; y < y0 + C; y++) for (let x = x0; x < x0 + C; x++) if (s.pixels[y * 640 + x] !== bg) n++;
    if (n >= 8) cell[cy * cw + cx] = 1;
  }
  const seen = new Uint8Array(cw * ch), blobs = [];
  for (let i = 0; i < cell.length; i++) {
    if (!cell[i] || seen[i]) continue;
    const q = [i], pts = []; seen[i] = 1;
    while (q.length) {
      const j = q.pop(); pts.push(j);
      const x = j % cw, y = (j / cw) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, k = ny * cw + nx;
        if (nx >= 0 && ny >= 0 && nx < cw && ny < ch && cell[k] && !seen[k]) { seen[k] = 1; q.push(k); }
      }
    }
    if (pts.length < 10) continue;
    const mx = pts.reduce((a, j) => a + (j % cw), 0) / pts.length, my = pts.reduce((a, j) => a + ((j / cw) | 0), 0) / pts.length;
    let best = pts[0], bd = Infinity;
    for (const j of pts) { const d = (j % cw - mx) ** 2 + (((j / cw) | 0) - my) ** 2; if (d < bd) { bd = d; best = j; } }
    blobs.push({ x: (best % cw) * C + 2, y: ((best / cw) | 0) * C + 2, size: pts.length });
  }
  blobs.sort((a, b) => b.size - a.size);
  return { bg, blobs };
}
const near = (blobs, t) => blobs.some((b) => Math.abs(b.x - t.x) < 30 && Math.abs(b.y - t.y) < 30);

const toFoyer = async (p) => { await sleep(19000); await shot(p, 'house'); await click(p, 320, 330, 12000); await shot(p, 'foyer'); };
const toMessy = async (p, ms) => { await click(p, 45, 45, 7000); await shot(p, 'easel'); await click(p, 320, 245, ms); };
async function startGame(p) {
  await p.goto(url);
  await p.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 60000 });
  await p.click('#play');
  await p.waitForFunction(() => window.__game.state().running, null, { timeout: 90000 });
}

say(`== ${engine} ${vw}x${vh}, fresh profile, ${url}`);
let [ctx, p] = await open();
await startGame(p);
say('isolated:', await p.evaluate(() => self.crossOriginIsolated), 'build:', await p.evaluate(() => document.querySelector('meta[name=maisy-build]')?.content || 'checkout'));
await toFoyer(p);
await toMessy(p, 52000);
let v = await look(p);
await shot(p, 'messy-lv1');
say(`Messy Room level 1: ${v.blobs.length} toys found at`, v.blobs.map((b) => `${b.x},${b.y}`).join(' '));
check(v.blobs.length >= 4 && v.blobs.length <= 8, 'level 1: the playroom has its toys (expected 6)');
const room = v.bg;
// a click on the empty wall: nothing should go away
await click(p, 300, 190, 4000);
const afterWrong = await look(p);
check(afterWrong.blobs.length === v.blobs.length, 'level 1: a click on the empty wall changes nothing');
let a0 = await audio(p), put = 0;
for (let i = 0; i < 14; i++) {
  v = await look(p);
  if (v.bg !== room || !v.blobs.length) break;
  const t = v.blobs[0];
  await click(p, t.x, t.y, 7500);
  const after = await look(p);
  if (after.bg !== room || !near(after.blobs, t)) put++;
}
await shot(p, 'messy-lv1-tidied');
for (let i = 0; i < 20 && (await look(p)).bg === room; i++) await sleep(1000);
v = await look(p);
await shot(p, 'messy-lv1-next-room');
check(v.bg !== room, `level 1: ${put} toys put away, then the congratulation and the next room (audio ${a0}→${await audio(p)})`);
// help from the Panda menu
await click(p, 592, 45, 4000);
await shot(p, 'panda-menu');
a0 = await audio(p);
await click(p, 265, 195, 10000);
const a1 = await audio(p);
await shot(p, 'after-help');
check(a1 > a0, `help (?) plays the spoken help (audio ${a0}→${a1})`);
await click(p, 592, 45, 3000);        // Panda again closes the menu
await shot(p, 'menu-closed');
// level 3
await click(p, 45, 45, 12000);
await shot(p, 'back-in-foyer');
await click(p, 592, 45, 5000); await click(p, 383, 330, 9000);
await toMessy(p, 95000);
v = await look(p);
await shot(p, 'messy-lv3');
say(`Messy Room level 3: ${v.blobs.length} toys found`);
check(v.blobs.length >= 8, 'level 3: the room has more toys than level 1');
const lv3Room = v.bg;
const CONTAINERS = [['hamper', 445, 300], ['toy box', 155, 320], ['shelf', 350, 120]];
let wrong = 0, right = 0;
for (let k = 0; k < 3 && right < 2; k++) {
  const t = (await look(p)).blobs[k] || (await look(p)).blobs[0];
  for (const [name, x, y] of CONTAINERS) {
    await click(p, t.x, t.y, 1200);
    await move(p, (t.x + x) / 2, (t.y + y) / 2); await sleep(400); await move(p, x, y); await sleep(800);
    if (wrong === 0) await shot(p, 'lv3-carried');
    await click(p, x, y, 5000);
    const after = await look(p);
    if (after.bg !== lv3Room) { right++; break; }
    if (near(after.blobs, t)) { wrong++; if (wrong === 1) await shot(p, 'lv3-came-back'); say(`  toy at ${t.x},${t.y}: ${name} refused, the toy came back`); }
    else { right++; say(`  toy at ${t.x},${t.y}: ${name} accepted`); await shot(p, 'lv3-put-away'); break; }
  }
}
check(wrong >= 1 && right >= 1, `level 3: click-and-stick carries toys; wrong containers ${wrong}, right ${right}`);
// a setting
await p.click('#b-settings'); await p.selectOption('#s-smooth', 'smooth'); await p.click('#s-close');
// quit through the credits
await click(p, 45, 45, 12000);
await click(p, 592, 45, 5000); await click(p, 265, 300, 4000);
await shot(p, 'quit-question');
await click(p, 230, 337, 9000);
await shot(p, 'credits');
await p.waitForFunction(() => document.getElementById('play').textContent === 'Play again', null, { timeout: 120000 });
await shot(p, 'ended');
const saved = await p.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k).length])));
say('storage after quitting:', JSON.stringify(saved));
check(Object.keys(saved).some((k) => /MAISY1\.SAV/i.test(k)), 'quit: MAISY1.SAV stored');
await p.click('#play');
await sleep(20000);
const s1 = await state(p);
await shot(p, 'play-again');
check(s1.running && !s1.crash && s1.frame > 50, `"Play again" starts the game again (frame ${s1.frame})`);
await ctx.close();

say('== relaunch: new browser process, same profile');
[ctx, p] = await open();
await p.goto(url);
await p.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 60000 });
const kept = await p.evaluate(() => ({ save: Object.keys(localStorage).filter((k) => /SAV/i.test(k)), smooth: JSON.parse(localStorage.getItem('maisy.ui') || '{}').smooth }));
check(kept.save.length > 0 && kept.smooth === 'smooth', `relaunch: save ${kept.save.join(',')} and setting (smooth=${kept.smooth}) kept`);
await p.click('#play');
await p.waitForFunction(() => window.__game.state().running, null, { timeout: 90000 });
await toFoyer(p);
await toMessy(p, 95000);
v = await look(p);
await shot(p, 'relaunch-messy');
check(v.blobs.length >= 8, `relaunch: the Messy Room opens at level 3 without choosing a level (${v.blobs.length} toys)`);
const s2 = await state(p);
check(s2.running && !s2.crash && s2.audio.submits > 0, `relaunch: runs with sound (frame ${s2.frame}, audio ${s2.audio.submits})`);
await ctx.close();
fs.rmSync(profile, { recursive: true, force: true });
fs.writeFileSync(path.join(OUT, 'report.txt'), lines.join('\n') + '\n');
say(fails.length ? `${fails.length} check(s) FAILED` : 'play-through passed', `(${engine}; screenshots in ${OUT})`);
process.exit(fails.length ? 1 : 0);
