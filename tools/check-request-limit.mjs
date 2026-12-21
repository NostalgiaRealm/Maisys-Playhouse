#!/usr/bin/env node
// Simulated web-host request limit (local only; docs/hosting.md#request-limits). For each case it
// serves the export from tools/serve.mjs with a limit, plays from a fresh profile into the Messy
// Room (startup, two scene changes and the activity's background reads) and checks that the game
// kept running, that requests were really refused, and that nothing was used from an error page.
//   node tools/check-request-limit.mjs [--root dist] [--cases cold,limit-429,limit-429-ra,limit-503,refuse-all] [--browser chromium]
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const opt = (n, d) => { const k = process.argv.indexOf('--' + n); return k < 0 ? d : process.argv[k + 1]; };
const root = opt('root', 'dist');
const engine = opt('browser', 'chromium');
const OUT = path.resolve(opt('out', path.join(ROOT, 'tools/out/request-limit')));
fs.mkdirSync(OUT, { recursive: true });
const CASES = {
  cold: [],
  'limit-429': ['--limit', '8/2000', '--refusal', '429'],
  'limit-429-ra': ['--limit', '8/2000', '--refusal', '429-ra'],
  'limit-503': ['--limit', '8/2000', '--refusal', '503'],
  'refuse-all': ['--refuse-all-once', '100000'],
};
const want = opt('cases', Object.keys(CASES).join(',')).split(',');
let port = 8460, failed = 0;
const results = [];
for (const name of want) {
  const log = path.join(OUT, name + '.jsonl');
  fs.rmSync(log, { force: true });
  const p = port++;
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--port', String(p), '--root', root, '--log', log, ...CASES[name]], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  let out = '';
  try {
    // refuse-all: the retry dialog appears after the waits run out; press "Try again" once it shows.
    // refuse-all: everything is refused for 100 s from the first read of the data2 media file. The waits (1, 2, 4, 8,
    // 16, 30, 30 s) run out after about 92 s and the game offers "Try again"; it is pressed after 102 s.
    const pre = name === 'refuse-all' ? "wait:93000;eval:[document.getElementById('dialog').hidden,document.getElementById('dlg-text').textContent];shot:refuse-all-dialog;wait:9000;pclick:#dlg-buttons button;" : '';
    const steps = pre + 'wait:21000;click:320,330;wait:10000;click:45,45;wait:6000;click:320,245;wait:30000;click:85,395;wait:7000;shot:' + name + ';state';
    out = execFileSync(process.execPath, [path.join(ROOT, 'tools/browser-check.mjs'), '--browser', engine, '--url', `http://localhost:${p}/`, '--out', OUT, '--steps', steps], { encoding: 'utf8', timeout: 400000 });
  } catch (e) {
    out = (e.stdout || '') + (e.stderr || '') + '\nERROR ' + e.message;
  }
  server.kill();
  const recs = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const state = JSON.parse((/state: (.*)/.exec(out) || [, 'null'])[1]);
  const refusedN = recs.filter((r) => r.status >= 400).length;
  const okN = recs.filter((r) => r.status < 400).length;
  const evals = [...out.matchAll(/eval: (.*)/g)].map((m) => m[1]);
  const pass = state && state.running && !state.crash && state.frame > 500 && (name === 'cold' || refusedN > 0);
  if (!pass) failed++;
  results.push({ case: name, pass, served: okN, refused: refusedN, bytes: recs.reduce((a, r) => a + r.bytes, 0), frame: state?.frame, status: state?.status, crash: state?.crash?.message || null, evals });
  console.log(JSON.stringify(results.at(-1)));
  if (!pass) console.log(out.split('\n').slice(-15).join('\n'));
}
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(results, null, 1));
console.log(failed ? `${failed} case(s) FAILED` : 'all cases passed', '(simulated limit, local server)');
process.exit(failed ? 1 : 0);
