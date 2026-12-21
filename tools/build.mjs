#!/usr/bin/env node
// Assembles the complete browser export: the page, the host code, the recompiled module and the
// original data files.
//   node tools/build.mjs [--link] [--out DIR]
//     --link  symlinks the 295 MB data file into the export instead of copying it (local use only)
//     --out   destination (default dist/)
// Run `npm run recompile` first if public/game/maisy.wasm is missing or the recompiler changed.
//
// Layout of the export (docs/hosting.md):
//   index.html, coi-sw.js        the page and its isolation helper (revalidated on every visit)
//   v/<build>/src/, v/<build>/game/   code, Wasm and metadata of this build, never changed in place
//   data/data.<hash>.mfz             the original project file data.mfx (4.6 MB), raw deflate, read
//                                    whole and unpacked in the worker
//   data/data2.<hash>.mxz            the original 295 MB media file packed in 256 KiB blocks (raw
//                                    deflate, a block stored as-is where that is smaller); read in
//                                    byte ranges and unpacked in the worker. The block index is in
//                                    files.json; the name carries a hash of the packed bytes.
// A tab left open across an update keeps loading its own v/<build>/ files and the data they name.
//   --plain  serves the original data2.mxx unpacked instead (for comparisons)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DISC = path.join(ROOT, 'original-game-decompiled/original/disc');
const args = process.argv.slice(2);
const link = args.includes('--link');
const plain = args.includes('--plain');
const outArg = args.indexOf('--out');
const DIST = path.resolve(outArg >= 0 ? args[outArg + 1] : path.join(ROOT, 'dist'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const cp = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; };
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

for (const f of ['maisy.wasm', 'maisy.meta.json', 'maisy.codemap.bin']) {
  if (!fs.existsSync(path.join(ROOT, 'public/game', f))) { console.error(`public/game/${f} is missing: run "npm run recompile" first`); process.exit(1); }
}
const big = path.join(DISC, 'data2.mxx');
if (!fs.existsSync(big)) { console.error('original-game-decompiled/original/disc/data2.mxx is missing: run "npm run restore-data" first'); process.exit(1); }

// The runtime files of this build, and the build id: a hash over their contents.
const help = path.join(ROOT, 'original-game-decompiled/docs/original-documentation/MaisyPH.hlp.txt');
const helpText = fs.existsSync(help) ? fs.readFileSync(help, 'utf8').split('\n').filter((l) => !l.startsWith(';')).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n' : 'Help text is not available.\n';
const runtime = [];
// Page and worker code are bundled into one file each (fewer requests before the download gate
// exists; docs/hosting.md#request-limits). Same paths as the checkout, so relative URLs hold.
const bundle = (entry) => esbuild.buildSync({ entryPoints: [path.join(ROOT, 'source/web', entry)], bundle: true, format: 'esm', target: 'es2022', write: false, legalComments: 'inline', define: { __MAISY_BUNDLED__: 'true' } }).outputFiles[0].contents;
const bundled = { 'src/web/main.js': bundle('main.js'), 'src/web/worker.js': bundle('worker.js') };
runtime.push([path.join(ROOT, 'source/web/style.css'), 'src/web/style.css']);
for (const f of ['maisy.wasm', 'maisy.meta.json', 'maisy.codemap.bin']) runtime.push([path.join(ROOT, 'public/game', f), 'game/' + f]);
const h = crypto.createHash('sha256');
for (const [from, rel] of runtime.sort((a, b) => a[1].localeCompare(b[1]))) h.update(rel).update(fs.readFileSync(from));
for (const rel of Object.keys(bundled).sort()) h.update(rel).update(bundled[rel]);
fs.mkdirSync(DIST, { recursive: true });
// Original data. data.mfx is read whole. data2.mxx is packed once into build-cache/ (keyed by the
// original's SHA-256 and the packing settings) and every block is unpacked again and compared
// before the pack is used.
const small = path.join(DISC, 'z_data/data.mfx');
function packSmall() {
  const src = fs.readFileSync(small);
  const packed = zlib.deflateRawSync(src, { level: 9 });
  if (!zlib.inflateRawSync(packed).equals(src)) throw new Error('data.mfx pack does not unpack to the original');
  const packedSha = crypto.createHash('sha256').update(packed).digest('hex');
  const rel = `data/data.${packedSha.slice(0, 12)}.mfz`;
  fs.mkdirSync(path.join(DIST, 'data'), { recursive: true });
  fs.writeFileSync(path.join(DIST, rel), packed);
  return { url: rel, size: packed.length, sha256: packedSha };
}
const smallPack = plain ? null : packSmall();
if (plain) cp(small, path.join(DIST, 'data/data.mfx'));
const BLOCK = 1 << 18;
function packBig() {
  const srcSha = sha(big);
  const cacheDir = path.join(ROOT, 'build-cache');
  const metaPath = path.join(cacheDir, 'data2.pack.json');
  const key = `${srcSha} raw-deflate-9 block ${BLOCK}`;
  if (fs.existsSync(metaPath)) {
    const m = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const p = path.join(cacheDir, m.name);
    if (m.key === key && fs.existsSync(p) && fs.statSync(p).size === m.size) return { ...m, file: p };
  }
  console.log('packing data2.mxx (once; cached in build-cache/)…');
  const src = fs.readFileSync(big);
  const parts = [], offsets = [0];
  let stored = 0;
  for (let at = 0; at < src.length; at += BLOCK) {
    const raw = src.subarray(at, Math.min(at + BLOCK, src.length));
    const c = zlib.deflateRawSync(raw, { level: 9 });
    const piece = c.length < raw.length ? c : raw;
    if (piece === raw) stored++;
    parts.push(piece);
    offsets.push(offsets[offsets.length - 1] + piece.length);
  }
  const packed = Buffer.concat(parts);
  // round trip: every block unpacks to the original bytes
  const check = crypto.createHash('sha256');
  for (let k = 0; k + 1 < offsets.length; k++) {
    const rawLen = Math.min(BLOCK, src.length - k * BLOCK);
    const piece = packed.subarray(offsets[k], offsets[k + 1]);
    check.update(piece.length === rawLen ? piece : zlib.inflateRawSync(piece));
  }
  if (check.digest('hex') !== srcSha) throw new Error('data2 pack does not unpack to the original');
  const packedSha = crypto.createHash('sha256').update(packed).digest('hex');
  const name = `data2.${packedSha.slice(0, 12)}.mxz`;
  fs.mkdirSync(cacheDir, { recursive: true });
  for (const old of fs.readdirSync(cacheDir)) if (old.endsWith('.mxz')) fs.rmSync(path.join(cacheDir, old));
  fs.writeFileSync(path.join(cacheDir, name), packed);
  const m = { key, name, size: packed.length, sha256: packedSha, sourceSize: src.length, sourceSha256: srcSha, block: BLOCK, stored, offsets: Buffer.from(new Uint32Array(offsets).buffer).toString('base64') };
  fs.writeFileSync(metaPath, JSON.stringify(m));
  return { ...m, file: path.join(cacheDir, name) };
}
const placeData = (from, rel) => {
  const to = path.join(DIST, rel);
  const st = fs.existsSync(to) ? fs.lstatSync(to) : null;
  if (!st || (link !== st.isSymbolicLink()) || fs.statSync(to).size !== fs.statSync(from).size) {
    fs.rmSync(to, { force: true });
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (link) fs.symlinkSync(from, to); else fs.copyFileSync(from, to);
  }
};
const pack = plain ? null : packBig();
const bigRel = plain ? 'data/data2.mxx' : 'data/' + pack.name;
placeData(plain ? big : pack.file, bigRel);
// a local export holds only the data this build reads (the server keeps older files for open tabs)
const smallRel = plain ? 'data/data.mfx' : smallPack.url;
for (const f of fs.readdirSync(path.join(DIST, 'data'))) if ('data/' + f !== smallRel && 'data/' + f !== bigRel) fs.rmSync(path.join(DIST, 'data', f), { force: true });
// the data this build reads is part of its identity: files.json names it
h.update(JSON.stringify(plain ? [smallRel, bigRel] : [smallPack, bigRel, pack.offsets]));
h.update(helpText).update(fs.readFileSync(path.join(ROOT, 'public/index.html')));
const build = h.digest('hex').slice(0, 12);
const V = `v/${build}`;

fs.mkdirSync(DIST, { recursive: true });
// keep only this build's versioned folder in a local export (the server keeps older ones, see deploy)
if (fs.existsSync(path.join(DIST, 'v'))) for (const d of fs.readdirSync(path.join(DIST, 'v'))) if (d !== build) fs.rmSync(path.join(DIST, 'v', d), { recursive: true, force: true });
for (const old of ['src', 'game']) fs.rmSync(path.join(DIST, old), { recursive: true, force: true });   // pre-versioning layout

for (const [from, rel] of runtime) cp(from, path.join(DIST, V, rel));
for (const [rel, code] of Object.entries(bundled)) { fs.mkdirSync(path.dirname(path.join(DIST, V, rel)), { recursive: true }); fs.writeFileSync(path.join(DIST, V, rel), code); }
fs.writeFileSync(path.join(DIST, V, 'game/help.txt'), helpText);
const page = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8')
  .replace('href="src/web/style.css"', `href="${V}/src/web/style.css"`)
  .replace('src="src/web/main.js"', `src="${V}/src/web/main.js"`);
if (!page.includes(V + '/src/web/main.js')) { console.error('public/index.html: script path not found'); process.exit(1); }
fs.writeFileSync(path.join(DIST, 'index.html'), page.replace('<meta name="theme-color"', `<meta name="maisy-build" content="${pkg.version} ${build}">\n<meta name="theme-color"`));
cp(path.join(ROOT, 'public/coi-sw.js'), path.join(DIST, 'coi-sw.js'));


const size = (p) => fs.statSync(p).size;
const files = [
  plain ? { path: 'C:\\MAISY1\\Data.mfx', mode: 'whole', url: smallRel, size: size(small) }
    : { path: 'C:\\MAISY1\\Data.mfx', mode: 'whole', size: size(small), pack: smallPack },
  plain ? { path: 'D:\\data2.mxx', mode: 'range', url: bigRel, size: size(big) }
    : { path: 'D:\\data2.mxx', mode: 'range', size: size(big), pack: { url: bigRel, size: pack.size, sha256: pack.sha256, block: pack.block, offsets: pack.offsets } },
  // listed by name and size only: the player enumerates mPlugins and "loads" them; their code is in maisy.wasm
  { path: 'C:\\MAISY1\\Maisy.exe', mode: 'listed', size: size(path.join(DISC, 'z_data/Maisy.exe')) },
];
for (const f of fs.readdirSync(path.join(DISC, 'z_data/mPlugins')).sort()) files.push({ path: 'C:\\MAISY1\\mPlugins\\' + f, mode: 'listed', size: size(path.join(DISC, 'z_data/mPlugins', f)) });
const runtimeSizes = {};
for (const rel of ['game/maisy.wasm', 'game/maisy.meta.json', 'game/maisy.codemap.bin', 'game/help.txt']) runtimeSizes[rel] = size(path.join(DIST, V, rel));
fs.writeFileSync(path.join(DIST, V, 'game/files.json'), JSON.stringify({ version: pkg.version, build, files, runtime: runtimeSizes, wasmSha256: sha(path.join(DIST, V, 'game/maisy.wasm')) }, null, 1));

let total = 0;
for (const f of walk(DIST)) total += fs.statSync(f).size;
console.log(`${path.relative(ROOT, DIST) || DIST}/ ready: version ${pkg.version}, build ${build}, ${(total / 1048576).toFixed(1)} MB${link ? ' (data linked)' : ''}${pack ? `; data.mfx packed ${(size(small) / 1048576).toFixed(1)} → ${(smallPack.size / 1048576).toFixed(2)} MB, data2.mxx packed ${(pack.sourceSize / 1048576).toFixed(1)} → ${(pack.size / 1048576).toFixed(1)} MB as ${pack.name}` : ''}`);
