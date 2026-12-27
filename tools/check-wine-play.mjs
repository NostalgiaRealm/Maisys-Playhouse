#!/usr/bin/env node
// Drives the desktop app over CDP (launched with --remote-debugging-port) for tools/check-wine.sh:
//   play:   Play, house, Foyer, Panda → level 3, quit → yes; reports sound buffers and MAISY1.SAV
//   verify: reports the stored save and level after a relaunch
//   node tools/check-wine-play.mjs PORT play|verify OUT_PNG
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR || path.resolve(ROOT, '../A2 Racer 4/node_modules'), 'x.js'));
const { chromium } = require('playwright');
const [port, mode, png] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// a connection made while the app is still starting can miss the page for good: then connect again
let browser, page;
for (let i = 0; i < 60 && !page; i++) {
  try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch { await sleep(1000); continue; }
  page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('maisy://'));
  if (!page) { await browser.close(); await sleep(1000); }
}
if (!page) { console.log('wine-play: no game page over CDP'); process.exit(1); }
await page.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 90000 });
const store = () => page.evaluate(() => ({ isolated: self.crossOriginIsolated, keys: Object.keys(localStorage).filter((k) => /SAV|ui/.test(k)) }));
if (mode === 'verify') { console.log('wine-play verify:', JSON.stringify(await store())); await browser.close(); process.exit(0); }
const click = async (x, y, wait) => {
  const [px, py] = await page.evaluate(([sx, sy]) => { const c = document.getElementById('screen').getBoundingClientRect(); const i = window.__perf.info(); const k = c.width / i.canvas[0]; return [c.left + (i.scene.x + (sx + 0.5) * i.scene.w / 640) * k, c.top + (i.scene.y + (sy + 0.5) * i.scene.h / 480) * k]; }, [x, y]);
  await page.mouse.move(px, py); await sleep(80); await page.mouse.down(); await sleep(90); await page.mouse.up(); if (wait) await sleep(wait);
};
await page.click('#play');
await page.waitForFunction(() => window.__game.state().running, null, { timeout: 90000 });
await sleep(20000);
await click(320, 330, 13000);
await page.screenshot({ path: png });
// The title ignores input while a line is spoken (the Foyer's greeting), and under Wine the app is
// slower. The Panda menu is recognised by its cream panel in the middle of the yellow Foyer (a
// changed picture alone is not enough: the doors light up under the pointer).
const menuOpen = async () => { const [r, g, b] = await page.evaluate(() => window.__game.pixel(320, 240)); return b > 150 && r > 200 && g > 200; };
const panda = async () => {
  for (let k = 0; k < 12; k++) { await click(592, 45, 4000); if (await menuOpen()) return; if (k) await sleep(3000); }
  await page.screenshot({ path: png.replace(/\.png$/, '-stuck.png') }); throw new Error('the Panda menu did not open');
};
await panda();
for (let k = 0; k < 8 && (await menuOpen()); k++) await click(383, 330, 6000);   // level 3: the menu closes
if (await menuOpen()) { await page.screenshot({ path: png.replace(/\.png$/, '-stuck.png') }); throw new Error('level 3 was not taken'); }
await sleep(4000);
await panda();
await click(265, 300, 4000);                    // quit
// under Wine the quit question can take a while to appear: repeat "yes" until the game has ended
const ended = () => page.evaluate(() => document.getElementById('play').textContent === 'Play again');
for (let k = 0; k < 10 && !(await ended()); k++) { await click(230, 337, 0); await page.waitForFunction(() => document.getElementById('play').textContent === 'Play again', null, { timeout: 12000 }).catch(() => {}); }
if (!(await ended())) { await page.screenshot({ path: png.replace(/\.png$/, '-stuck.png') }); throw new Error('the game did not end after quit/yes'); }
const s = await page.evaluate(() => ({ ...window.__game.state(), crash: window.__crash ? window.__crash.message : null }));
console.log('wine-play play:', JSON.stringify({ frame: s.frame, audio: s.audio, crash: s.crash, ...(await store()) }));
await browser.close();
