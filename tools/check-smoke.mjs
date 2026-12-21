#!/usr/bin/env node
// Smoke test of the content not played through (AGENTS.md, Testing scope): each activity from the
// Easel menu and each room behind the Foyer's doors is entered in a real browser. Each must draw (the
// stage changes), play sound and react to a tap without a crash. Coloring's Print button is pressed
// once; the printed page is saved to a file (print to file).
//   node tools/check-smoke.mjs [--url http://localhost:8377/] [--browser chromium] [--out tools/out/smoke]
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
const OUT = path.resolve(opt('out', path.join(ROOT, 'tools/out/smoke-' + engine)));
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
const printed = [];
await page.exposeFunction('__printed', (src) => printed.push(src));
await page.addInitScript(() => {
  // print to file: keep the picture the page hands to its print frame (the system dialog is skipped)
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.tagName === 'IFRAME') {
    n.addEventListener('load', async () => {
      try {
        const img = n.contentDocument.querySelector('img');
        const b = new Uint8Array(await (await fetch(img.src)).arrayBuffer());
        let bin = ''; for (let i = 0; i < b.length; i += 32768) bin += String.fromCharCode(...b.subarray(i, i + 32768));
        window.__printed(n.contentDocument.title + '|' + btoa(bin));
      } catch (e) { window.__printed('error|' + e.message); }
    });
  } }).observe(document, { childList: true, subtree: true });
  window.print = () => {};
  HTMLIFrameElement.prototype.__noPrint = true;
});
const scenePoint = (x, y) => page.evaluate(([sx, sy]) => {
  const c = document.getElementById('screen').getBoundingClientRect();
  const i = window.__perf.info();
  const k = c.width / i.canvas[0];
  return [c.left + (i.scene.x + (sx + 0.5) * i.scene.w / 640) * k, c.top + (i.scene.y + (sy + 0.5) * i.scene.h / 480) * k];
}, [x, y]);
const click = async (x, y, wait) => { const [px, py] = await scenePoint(x, y); await page.mouse.move(px, py, { steps: 3 }); await sleep(80); await page.mouse.down(); await sleep(90); await page.mouse.up(); if (wait) await sleep(wait); };
const state = () => page.evaluate(() => ({ ...window.__game.state(), crash: window.__crash ? window.__crash.message : null }));
const hash = () => page.evaluate(() => { const s = window.__game.snapshot(); let h = 0; for (let i = 0; i < s.pixels.length; i += 7) h = (h * 31 + s.pixels[i]) | 0; return h; });
async function start() {
  await page.goto(url);
  await page.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 60000 });
  await page.click('#play');
  await page.waitForFunction(() => window.__game.state().running, null, { timeout: 90000 });
  await sleep(19000);
  await click(320, 330, 12000);
}
async function probe(name, tapAt, settle) {
  const h0 = await hash(), a0 = (await state()).audio.submits;
  await sleep(settle);
  const h1 = await hash(), a1 = (await state()).audio.submits;
  // the rooms come in three variants with different things in them: try a few spots
  const taps = typeof tapAt[0] === 'number' ? [tapAt] : tapAt;
  let h2 = h1;
  for (const t of taps) { await click(...t, 5000); h2 = await hash(); if (h2 !== h1) { tapAt = t; break; } }
  const s = await state();
  await page.screenshot({ path: path.join(OUT, name.replace(/\W+/g, '-') + '.png') });
  check(s.running && !s.crash && (h0 !== h1 || h1 !== h2) && a1 > a0, `${name}: draws (stage changed), sound (${a0}→${a1}), tap at ${tapAt} ${h1 !== h2 ? 'changed the stage' : 'no visible change'}${s.crash ? ', crash ' + s.crash : ''}`);
}
const ACTIVITIES = [['Gingerbread', 225, 160, [320, 300]], ['Dressing Up', 415, 160, [320, 400]], ['Hide and Seek', 225, 245, [320, 300]], ['Train Station', 415, 245, [320, 360]], ['Painting Pictures', 225, 330, [320, 300]], ['Coloring', 415, 330, [320, 200]]];
say(`== ${engine}: activities from the Easel menu`);
await start();
for (const [name, x, y, tapAt] of ACTIVITIES) {
  await click(45, 45, 7000);
  await click(x, y, 3000);
  await probe(name, tapAt, 40000);
  if (name === 'Coloring') {
    await click(110, 45, 8000);           // the activity's Print button
    const [title, b64] = (printed[0] || '|').split('|');
    if (b64) {
      const png = path.join(OUT, 'printed-page.png');
      fs.writeFileSync(png, Buffer.from(b64, 'base64'));
      if (engine === 'chromium') {
        const pp = await context.newPage();
        await pp.setContent(`<!doctype html><title>${title}</title><style>@page{margin:10mm}html,body{margin:0}img{width:100%;height:auto}</style><img src="data:image/png;base64,${b64}">`);
        await pp.pdf({ path: path.join(OUT, 'printed-page.pdf'), format: 'A4' });
        await pp.close();
      }
    }
    check(!!b64, `Coloring: Print produced a page "${title}" (${b64 ? Math.round(b64.length * 0.75 / 1024) + ' KB PNG' : 'none'}), saved as printed-page.png${engine === 'chromium' ? ' and printed to printed-page.pdf' : ''}`);
  }
  await click(45, 45, 12000);             // House: back to the Foyer
}
say(`== ${engine}: rooms behind the Foyer's doors (each from a fresh start)`);
for (const [name, x, y] of [['left door room', 100, 250], ['middle door room', 320, 245], ['right door room', 545, 250]]) {
  await start();
  await click(x, y, 3000);
  await probe(name, [[320, 300], [240, 225], [580, 280], [80, 380], [460, 120]], 15000);
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'report.txt'), lines.join('\n') + '\n');
say(fails.length ? `${fails.length} check(s) FAILED` : 'smoke test passed', `(${engine}; screenshots in ${OUT})`);
process.exit(fails.length ? 1 : 0);
