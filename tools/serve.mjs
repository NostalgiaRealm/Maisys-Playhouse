#!/usr/bin/env node
// Static server for dist/ with byte ranges and cross-origin isolation headers.
//   node tools/serve.mjs [--port 8080] [--root dist] [--no-coi]   (--no-coi tests the service-worker fallback)
// Simulated web-host request limit (local testing only, docs/hosting.md#request-limits):
//   --limit N/MS        answer requests past N per MS milliseconds with a refusal
//   --refusal 429|429-ra|503   429 without Retry-After (default), 429 with "Retry-After: 2", or 503
//   --refuse-all-once MS       after the first request for the data2 media file, refuse everything for MS milliseconds
//   --log FILE                 one JSON line per request: time, path, range, status, bytes
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const k = args.indexOf('--' + n); return k >= 0 ? args[k + 1] : d; };
const port = Number(opt('port', 8080));
const root = path.resolve(ROOT, opt('root', 'dist'));
const coi = !args.includes('--no-coi');
const [limitN, limitMs] = (opt('limit', '') || '0/0').split('/').map(Number);
const refusal = opt('refusal', '429');
const refuseAllMs = Number(opt('refuse-all-once', 0));
let refuseAllUntil = -1;
const logFile = opt('log', '');
const recent = [];
let served = 0, refused = 0;
const note = (rec) => { if (logFile) fs.appendFileSync(logFile, JSON.stringify(rec) + '\n'); };
function refuse(req, res) {
  const now = Date.now();
  if (refuseAllMs && refuseAllUntil < 0 && /\/data\/data2\./.test(req.url)) refuseAllUntil = now + refuseAllMs;
  let no = refuseAllUntil > now;
  if (!no && limitN) {
    while (recent.length && recent[0] <= now - limitMs) recent.shift();
    if (recent.length >= limitN) no = true; else recent.push(now);
  }
  if (!no) return false;
  refused++;
  const status = refusal === '503' ? 503 : 429;
  const h = { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' };
  if (refusal === '429-ra') h['Retry-After'] = '2';
  if (coi) h['Cross-Origin-Resource-Policy'] = 'same-origin';
  res.writeHead(status, h);
  res.end(`<html><body><h1>${status} Too Many Requests</h1></body></html>`);
  note({ t: now, path: req.url, range: req.headers.range || null, status, bytes: 0 });
  return true;
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' };

http.createServer((req, res) => {
  if (req.url === '/__stats') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ served, refused })); return; }
  if (refuse(req, res)) return;
  served++;
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(root, p);
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
    // validators as Nginx makes them: ETag "<mtime hex>-<size hex>", Last-Modified
    const etag = `"${Math.floor(st.mtimeMs / 1000).toString(16)}-${st.size.toString(16)}"`;
    const lastModified = new Date(Math.floor(st.mtimeMs / 1000) * 1000).toUTCString();
    const headers = { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', ETag: etag, 'Last-Modified': lastModified };
    if (coi) { headers['Cross-Origin-Opener-Policy'] = 'same-origin'; headers['Cross-Origin-Embedder-Policy'] = 'require-corp'; headers['Cross-Origin-Resource-Policy'] = 'same-origin'; }
    const inm = req.headers['if-none-match'];
    if (inm && inm.split(',').map((x) => x.trim().replace(/^W\//, '')).includes(etag)) {
      if (coi) for (const k of ['Cross-Origin-Opener-Policy', 'Cross-Origin-Embedder-Policy', 'Cross-Origin-Resource-Policy']) res.setHeader(k, headers[k]);
      res.writeHead(304, { ETag: etag, 'Last-Modified': lastModified, 'Cache-Control': 'no-cache' });
      res.end();
      note({ t: Date.now(), path: req.url, range: req.headers.range || null, status: 304, bytes: 0, ifRange: req.headers['if-range'] || null });
      return;
    }
    // If-Range with a validator that no longer matches: the whole file (200), as Nginx does
    const ifRange = req.headers['if-range'];
    const rangeOk = !ifRange || ifRange === etag || ifRange === lastModified;
    const m = rangeOk ? /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '') : null;
    if (m) {
      const start = m[1] ? Number(m[1]) : st.size - Number(m[2]);
      const end = m[1] && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      note({ t: Date.now(), path: req.url, range: req.headers.range, status: 206, bytes: end - start + 1, ifRange: ifRange || null, inm: inm || null });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    note({ t: Date.now(), path: req.url, range: req.headers.range || null, status: 200, bytes: st.size, ifRange: ifRange || null, inm: inm || null });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
}).listen(port, () => console.log(`serving ${root} at http://localhost:${port}/ (cross-origin isolation headers: ${coi ? 'on' : 'off'}${limitN ? `, limit ${limitN}/${limitMs} ms → ${refusal}` : ''}${refuseAllMs ? `, refuse all once ${refuseAllMs} ms` : ''})`));
