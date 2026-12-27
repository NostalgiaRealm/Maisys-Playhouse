#!/usr/bin/env node
// Website upgrade rehearsal (AGENTS.md, Website upgrades), on a local staging copy with real HTTP
// and disk caching in separate persistent browser profiles. Never touches the live site or real saves.
//
//   node tools/check-upgrade.mjs --old DIR [--browser chromium] [--out tools/out/upgrade]
//     --old DIR   the previous release's export (e.g. built from its tag in a worktree)
//
// Staging: <out>/staging/maisysplayhouse/ served by tools/serve.mjs (validators as Nginx: ETag
// from mtime and size, 304, If-Range), at http://localhost:<port>/maisysplayhouse/. The switch
// uses tools/deploy-website.sh with MAISY_DEPLOY_HOST=local, the same rsync steps as the live deploy.
//   control:   a clean profile on the new build
//   returning: old build played, level 3 chosen, a setting changed, saved by quitting; browser
//              closed before the switch, the same profile reopened after it
//   open tab:  old build left running through the switch, continued without reloading into an
//              activity that reads new parts of data2.mxx, saved, then reloaded onto the new build
//   validators: the new build's media file touched (same bytes, new ETag/Last-Modified), returning
//               profile replayed
//
//   node tools/check-upgrade.mjs --live https://games.nostalgiarealm.com/maisysplayhouse/
//     the same paths across the real switch: the live site must still serve the previous release;
//     the switch is tools/deploy-website.sh to the live server (SSH agent required). Requests are
//     recorded in the browser; nothing on the server is touched apart from the deploy itself, and
//     there is no validator step.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR || path.resolve(ROOT, '../A2 Racer 4/node_modules'), 'x.js'));
const playwright = require('playwright');
const opt = (n, d) => { const k = process.argv.indexOf('--' + n); return k < 0 ? d : process.argv[k + 1]; };
const LIVE = opt('live', '');
const OLD = path.resolve(opt('old', ''));
const engine = opt('browser', 'chromium');
const OUT = path.resolve(opt('out', path.join(ROOT, 'tools/out/upgrade')));
const port = Number(opt('port', 8480));
if (!LIVE && !fs.existsSync(path.join(OLD, 'index.html'))) { console.error('--old DIR: the previous release export is required (or --live URL)'); process.exit(2); }
fs.rmSync(OUT, { recursive: true, force: true });
const SITE = path.join(OUT, 'staging/maisysplayhouse');
fs.mkdirSync(SITE, { recursive: true });
const LOG = path.join(OUT, 'requests.jsonl');
const URL0 = LIVE || `http://localhost:${port}/maisysplayhouse/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = [];
const fails = [];
const say = (...a) => { const l = a.join(' '); console.log(l); report.push(l); };
const check = (ok, what) => { say(ok ? '  ok  ' : '  FAIL', what); if (!ok) fails.push(what); };

// the old release, as the live site has it: regular files, data with its original mtime
let server = { kill() {} };
if (!LIVE) {
  execFileSync('cp', ['-rL', '--reflink=auto', '--preserve=timestamps', OLD + '/.', SITE]);
  server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--port', String(port), '--root', path.join(OUT, 'staging'), '--log', LOG], { stdio: 'ignore' });
  await sleep(800);
}
let phase = 'old';
// live: requests as the browsers saw them (page and worker), in the same form as the server log
const liveLog = [];
const record = (ctx) => ctx.on('requestfinished', async (rq) => {
  try {
    const u = new URL(rq.url()); if (!u.href.startsWith(URL0)) return;
    const rs = await rq.response(); const sz = await rq.sizes().catch(() => ({ responseBodySize: 0 }));
    liveLog.push({ t: Date.now(), path: u.pathname, range: rq.headers().range || null, status: rs ? rs.status() : 0, bytes: sz.responseBodySize, ifRange: rq.headers()['if-range'] || null });
  } catch { /* closed */ }
});
const reqs = () => LIVE ? liveLog : fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
let mark = 0;
const phaseRequests = () => { const r = reqs(); const out = r.slice(mark); mark = r.length; return out; };
const summarize = (rs) => {
  const by = {};
  for (const r of rs) { const k = r.path.replace(/\?.*/, '').replace(/^\/maisysplayhouse\//, '') + ' ' + r.status; by[k] = by[k] || { n: 0, bytes: 0 }; by[k].n++; by[k].bytes += r.bytes; }
  return Object.entries(by).map(([k, v]) => `${k} ×${v.n} ${(v.bytes / 1048576).toFixed(2)} MB`).join('\n      ');
};

const ctxOpts = { viewport: { width: 1024, height: 768 } };
const launchArgs = engine === 'chromium' ? { args: ['--autoplay-policy=no-user-gesture-required'] } : engine === 'firefox' ? { firefoxUserPrefs: { 'media.autoplay.default': 0 } } : {};
const open = async (name) => { const ctx = await playwright[engine].launchPersistentContext(path.join(OUT, 'profile-' + name), { headless: true, ...launchArgs, ...ctxOpts }); if (LIVE) record(ctx); return ctx; };
async function page(ctx) {
  const p = ctx.pages()[0] || await ctx.newPage();
  p.on('pageerror', (e) => say('  [pageerror]', e.message));
  return p;
}
const click = async (p, x, y, wait) => {
  const [px, py] = await p.evaluate(([sx, sy]) => {
    const c = document.getElementById('screen').getBoundingClientRect();
    const i = window.__perf.info();
    const k = c.width / i.canvas[0];
    return [c.left + (i.scene.x + (sx + 0.5) * i.scene.w / 640) * k, c.top + (i.scene.y + (sy + 0.5) * i.scene.h / 480) * k];
  }, [x, y]);
  await p.mouse.move(px, py); await sleep(80); await p.mouse.down(); await sleep(90); await p.mouse.up();
  if (wait) await sleep(wait);
};
const info = (p) => p.evaluate(() => ({
  build: document.querySelector('meta[name=maisy-build]')?.content || 'old (0.1.0)',
  state: window.__game ? window.__game.state() : null,
  crash: window.__crash ? window.__crash.message : null,
  save: localStorage.getItem('maisy.file:MAISY1.SAV') || Object.keys(localStorage).filter((k) => /SAV/i.test(k)).map((k) => k + '=' + localStorage.getItem(k).length).join(',') || null,
  ui: localStorage.getItem('maisy.ui'),
  play: document.getElementById('play').textContent,
}));
const startGame = async (p) => {
  await p.goto(URL0);
  await p.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 60000 });
  await p.click('#play');
  await p.waitForFunction(() => window.__game.state().running, null, { timeout: 90000 });
};
// Scene changes are detected on the stage canvas itself (works for the old build, which has no test
// hook): a coarse grid of the picture before and after a click. A click that lands while the title is
// still busy (introductions ignore input) is repeated until the stage changes.
const grid = (p) => p.evaluate(() => {
  const c = document.getElementById('screen'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const out = [];
  for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) { const i = (Math.floor((y + 0.5) * c.height / 24) * c.width + Math.floor((x + 0.5) * c.width / 32)) * 4; out.push((d[i] >> 5) * 64 + (d[i + 1] >> 5) * 8 + (d[i + 2] >> 5)); }
  return out;
});
const changed = (a, b) => a.reduce((n, v, i) => n + (v !== b[i]), 0) / a.length;
// wait until the stage has not moved for 3 s (an introduction or transition has finished)
async function still(p, limit = 120000) {
  const t0 = Date.now();
  let g = await grid(p), quiet = 0;
  while (quiet < 3 && Date.now() - t0 < limit) { await sleep(1000); const n = await grid(p); quiet = changed(g, n) < 0.02 ? quiet + 1 : 0; g = n; }
}
async function clickUntil(p, x, y, { min = 0.12, every = 12000, total = 150000, settle = 4000, what = `${x},${y}` } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < total) {
    await still(p);
    const g0 = await grid(p);
    await click(p, x, y, 0);
    const t1 = Date.now();
    while (Date.now() - t1 < every) {
      await sleep(1000);
      if (changed(g0, await grid(p)) >= min) { await sleep(settle); return true; }
    }
  }
  throw new Error(`click at ${what} changed nothing for ${total / 1000} s`);
}
const toFoyer = async (p) => { await sleep(12000); await clickUntil(p, 320, 330, { what: 'front door', settle: 8000 }); };
// from the Foyer: Easel, then the activity. From inside an activity first leave() (House → Foyer).
const enter = async (p, x, y, ms) => { await clickUntil(p, 45, 45, { what: 'Easel', settle: 2500 }); await clickUntil(p, x, y, { what: `activity ${x},${y}`, settle: 1000 }); await sleep(ms); };
const leave = (p) => clickUntil(p, 45, 45, { what: 'House', every: 15000, total: 180000, settle: 8000 });
const LV3_INTRO = 20000;   // the Messy Room's introduction; leave() repeats the House click until it is over
const level = async (p, n) => { await clickUntil(p, 592, 45, { what: 'Panda', settle: 2500 }); await clickUntil(p, 383, [0, 160, 245, 330][n], { what: 'level ' + n, settle: 5000 }); };
const quitGame = async (p, inActivity = true) => {
  if (inActivity) await leave(p);      // House button: back to the Foyer
  await clickUntil(p, 592, 45, { what: 'Panda', settle: 2500 });
  await clickUntil(p, 265, 300, { what: 'quit', settle: 2500 });
  await click(p, 230, 337, 0);         // yes
  await p.waitForFunction(() => document.getElementById('play').textContent === 'Play again', null, { timeout: 120000 });
};
const shot = (p, n) => p.screenshot({ path: path.join(OUT, n + '.png') });
const audioNow = async (p) => (await info(p)).state.audio.submits;

// ---------------------------------------------------------------- before the switch
say(`== ${engine}: old build on ${LIVE ? 'the live site' : 'staging'} ${URL0}`);
const ctxA = await open('returning');
let pA = await page(ctxA);
await startGame(pA);
await toFoyer(pA);
await level(pA, 3);          // level 3
await enter(pA, 320, 245, LV3_INTRO);                                      // Messy Room (partly cached)
await shot(pA, 'A1-old-messy');
await pA.evaluate(() => { const u = JSON.parse(localStorage.getItem('maisy.ui') || '{}'); u.smooth = 'smooth'; localStorage.setItem('maisy.ui', JSON.stringify(u)); });
await quitGame(pA);
const a1 = await info(pA);
say('returning, before:', JSON.stringify(a1));
check(a1.save, 'returning: MAISY1.SAV stored by the old build');
await ctxA.close();
say('    requests:\n      ' + summarize(phaseRequests()));

const ctxB = await open('opentab');
const pB = await page(ctxB);
await startGame(pB);
await toFoyer(pB);
await shot(pB, 'B1-old-foyer');
const oldRequests = phaseRequests();
say('    open tab requests before switch:\n      ' + summarize(oldRequests));

// ---------------------------------------------------------------- the switch
say(`== switch: tools/deploy-website.sh to ${LIVE ? 'the live server' : 'the staging folder'}`);
const dep = execFileSync('bash', [path.join(ROOT, 'tools/deploy-website.sh')], { encoding: 'utf8', env: LIVE ? { ...process.env, SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK || `/run/user/${process.getuid()}/ssh-agent.socket` } : { ...process.env, MAISY_DEPLOY_HOST: 'local', MAISY_DEPLOY_PATH: SITE, MAISY_DEPLOY_URL: '' } });
fs.writeFileSync(path.join(OUT, 'deploy.log'), dep);
const newBuild = /build ([0-9a-f]{12})/.exec(dep)[1];
// the old build's own files, as its page requested them (v/<build>/… and data/…)
const OLDFILES = [...new Set(oldRequests.map((r) => r.path.replace(/\?.*/, '').replace(/^\/maisysplayhouse\//, '')))].filter(Boolean);
const kept = LIVE
  ? (await Promise.all(OLDFILES.map(async (f) => ((await fetch(URL0 + f, { method: 'HEAD' })).ok ? f : null)))).filter(Boolean)
  : OLDFILES.filter((f) => fs.existsSync(path.join(SITE, f)));
say('    deployed build', newBuild, '; kept for old tabs:', kept.join(', '));
check(OLDFILES.length > 5 && kept.length === OLDFILES.length, 'switch: the old build\'s code and data files are kept for open tabs');
phase = 'new';

// ---------------------------------------------------------------- open tab continues on the old code
const audB0 = await audioNow(pB);
await enter(pB, 415, 245, 40000);                                          // Train Station: not read before
await shot(pB, 'B2-old-tab-train');
const b2 = await info(pB);
check(b2.state.running && !b2.crash && b2.state.audio.submits > audB0, `open tab: Train Station after the switch runs with sound (frame ${b2.state.frame}, audio ${audB0}→${b2.state.audio.submits})`);
await leave(pB);
await level(pB, 2);          // level 2 from the Foyer's Panda menu
await quitGame(pB, false);
const b3 = await info(pB);
check(b3.save && !b3.crash, 'open tab: saved by quitting on the old code');
let rs = phaseRequests();
say('    open tab requests after switch:\n      ' + summarize(rs));
check(!rs.some((r) => r.status >= 400), 'open tab: no failed request after the switch');
check(!rs.some((r) => /\/v\//.test(r.path)), 'open tab: the old tab loaded no file of the new build');
await pB.reload();
await pB.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 60000 });
const b4 = await info(pB);
check(b4.build.includes(newBuild), `open tab reloaded: new build (${b4.build})`);
check(b4.save === b3.save, 'open tab reloaded: MAISY1.SAV kept');
await startGame(pB); await toFoyer(pB); await enter(pB, 320, 245, 70000);
await shot(pB, 'B5-new-messy-level2');
const b5 = await info(pB);
check(b5.state.running && !b5.crash, `open tab on the new build: Messy Room runs (frame ${b5.state.frame})`);
await ctxB.close();
say('    requests:\n      ' + summarize(phaseRequests()));

// ---------------------------------------------------------------- returning profile
const ctxA2 = await open('returning');
pA = await page(ctxA2);
await pA.goto(URL0);
await pA.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 60000 });
const a2 = await info(pA);
check(a2.build.includes(newBuild), `returning: the reopened page is the new build (${a2.build})`);
check(a2.save === a1.save, 'returning: MAISY1.SAV kept');
check(JSON.parse(a2.ui || '{}').smooth === 'smooth', 'returning: setting kept');
await pA.click('#play');
await pA.waitForFunction(() => window.__game.state().running, null, { timeout: 90000 });
await toFoyer(pA);
await enter(pA, 320, 245, LV3_INTRO);
await shot(pA, 'A3-new-messy-level3');
await leave(pA);
await enter(pA, 225, 245, 40000);                                          // Hide and Seek: new ranges
await shot(pA, 'A4-new-hide-and-seek');
const a4 = await info(pA);
check(a4.state.running && !a4.crash && a4.state.audio.submits > 0, `returning: Messy Room and Hide and Seek run with sound (frame ${a4.state.frame})`);
await quitGame(pA);
await ctxA2.close();
rs = phaseRequests();
say('    returning requests:\n      ' + summarize(rs));
check(!rs.some((r) => r.status === 200 && /data2/.test(r.path)), 'returning: no full download of data2.mxx');

// ---------------------------------------------------------------- control
const ctxC = await open('control');
const pC = await page(ctxC);
await startGame(pC); await toFoyer(pC); await enter(pC, 320, 245, 55000);
await shot(pC, 'C1-control-messy');
const c1 = await info(pC);
check(c1.build.includes(newBuild) && c1.state.running && !c1.crash, `control: clean profile on the new build plays (frame ${c1.state.frame})`);
await ctxC.close();
say('    control requests:\n      ' + summarize(phaseRequests()));

if (!LIVE) {
// ---------------------------------------------------------------- changed validators, same bytes
// the media file the new build reads (its name is in the build's files.json)
const nf = JSON.parse(fs.readFileSync(path.join(SITE, 'v', newBuild, 'game/files.json'), 'utf8')).files.find((f) => /data2/.test(f.path));
const bigRel = nf.pack ? nf.pack.url : nf.url;
const big = path.join(SITE, bigRel);
const t = new Date(Date.now() - 3600e3);
fs.utimesSync(big, t, t);
say(`== validators: ${bigRel} touched (same bytes, new ETag and Last-Modified)`);
const ctxA3 = await open('returning');
pA = await page(ctxA3);
await startGame(pA); await toFoyer(pA); await enter(pA, 320, 245, LV3_INTRO);
const a5 = await info(pA);
check(a5.state.running && !a5.crash, `validators: returning profile plays the cached Messy Room (frame ${a5.state.frame})`);
await ctxA3.close();
rs = phaseRequests();
say('    requests:\n      ' + summarize(rs));
for (const r of rs.filter((x) => /data2/.test(x.path)).slice(0, 6)) say('     ', JSON.stringify(r));
check(!rs.some((r) => r.status === 200 && /data2/.test(r.path)), 'validators: no full download of data2.mxx');

}
server.kill();
fs.writeFileSync(path.join(OUT, 'report.txt'), report.join('\n') + '\n');
say(fails.length ? `${fails.length} check(s) FAILED` : 'all upgrade checks passed', `(${LIVE ? 'live ' + LIVE : 'local staging'}, ${engine}; evidence in ${OUT})`);
process.exit(fails.length ? 1 : 0);
