# Hosting

Live copy: <https://games.nostalgiarealm.com/maisysplayhouse/> (the host name has no `www.` record).

The site is static. The game runs in the visitor's browser, and the server only sends files. Anyone can host a copy. See [Host your own copy](#host-your-own-copy).

## The export

`node tools/build.mjs --out DIR` writes the complete browser export (about 130 MB) to `DIR` (default `dist/`). Use a fresh directory and check that the files in `data/` are regular files. `--link` links the large one instead; it is only for local work.

| Path | What | Cache |
|---|---|---|
| `index.html` | the page; names its build in `<meta name="maisy-build">` | revalidate on every visit |
| `coi-sw.js` | adds the isolation headers where the server does not send them | revalidate |
| `v/<build>/src/web/main.js`, `worker.js`, `style.css` | page and game-thread code, one bundle each | never changes in place |
| `v/<build>/game/maisy.wasm`, `maisy.meta.json`, `maisy.codemap.bin`, `files.json`, `help.txt` | the recompiled player, its metadata, the file manifest and the help text | never changes in place |
| `data/data.<hash>.mfz` (0.7 MB) | the original project file `data.mfx` (4.6 MB), packed; read whole | never changes in place |
| `data/data2.<hash>.mxz` (126 MB) | the original media file `data2.mxx` (295 MB), packed in 256 KiB blocks; read in byte ranges | never changes in place |

`<build>` is a hash of the code; `<hash>` is a hash of the packed bytes. A tab left open during an update keeps loading its own `v/<build>/` files and the data files its `files.json` names. Every path is relative to the page, so the export works at a domain root and in a subdirectory.

### Packed data

The two original data files are packed at build time (`tools/build.mjs`), and the worker unpacks them. The original files stay unchanged in the repository.

- `data.mfx` is one raw-deflate stream (level 9): 4,588,716 → 710,322 bytes.
- `data2.mxx` is cut into 256 KiB blocks. Each block is raw deflate (level 9), or kept as-is where that is smaller (none in this release): 294,743,286 → 126,200,836 bytes (43 %). The block index is in `files.json`. One range request covers the packed bytes of the blocks the player asks for, so the request count is the same as unpacked.
- The build unpacks every block again and compares the result with the original's SHA-256 before using the pack.
- `node tools/build.mjs --plain` writes the unpacked originals instead, for comparisons.

Measured on 2026-12-21 (Chromium, cold cache, local server without compression, into the Messy Room): 22 requests in both cases; 24,411,624 bytes unpacked, 13,980,880 bytes packed. With the wasm gzip-compressed by the server, as on the live site, that is about 17.8 MB and 7.4 MB. Unpacking costs the game thread a few milliseconds per 1 MB read on a desktop; the slow-device measurement is in [functional parity](functional-parity.md#speed-on-a-slow-device).

## What the server must do

- **HTTPS**, or `http://localhost` for testing. The game thread needs `SharedArrayBuffer`, and browsers only allow it in a secure context.
- **Cross-origin isolation**, preferably as headers on every response: `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin`. Without them the page installs `coi-sw.js`, which adds them, and reloads once. Both ways were tested.
- **Byte ranges** on `data/data2.<hash>.mxz` (`Accept-Ranges: bytes`, exact `206` answers). The game asks for the packed bytes of 256 KiB to 1 MiB of the original. A server without range support also works, but the first read of a new piece then downloads the whole 126 MB file.
- **MIME types**: `application/wasm` for `.wasm`, `text/javascript` for `.js`, `application/json` for `.json`, `text/css` and `text/html`. The `.mfz` and `.mxz` files can be `application/octet-stream`.
- **Compression**: gzip or brotli is worth it for `.wasm` (7.9 MB → about 1.3 MB), `.js`, `.json` and `.css`. Keep it off `data/`: those files are already packed, and on-the-fly compression breaks ranges on some servers.
- **Caching**: `Cache-Control: no-cache` everywhere is safe. Files under `v/` and `data/` never change in place, so they may also be cached as immutable. Keep their `ETag` and `Last-Modified` unchanged: copy them with their modification time (`rsync -a`, `cp -p`), or a returning player's browser may download them again.

### Nginx example

The live server uses this, from `tools/server-setup-website.sh`:

```nginx
location = /maisysplayhouse {
    return 301 /maisysplayhouse/$is_args$args;
}
location ~ ^/maisysplayhouse/(?:\.|.*/\.) {
    return 404;
}
location /maisysplayhouse/ {
    add_header Cache-Control "no-cache" always;
    add_header Cross-Origin-Opener-Policy same-origin always;
    add_header Cross-Origin-Embedder-Policy require-corp always;
    add_header Cross-Origin-Resource-Policy same-origin always;
    gzip on;
    gzip_vary on;
    gzip_types application/json application/javascript text/javascript text/css application/wasm;
    root /var/www/games.nostalgiarealm.com;
    index index.html;
    try_files $uri $uri/ =404;
}
```

Nginx's default `mime.types` already maps `.wasm` to `application/wasm`.

### Apache (`.htaccess` next to `index.html`)

```apache
AddType application/wasm .wasm
AddType text/javascript .js
<IfModule mod_headers.c>
  Header always set Cross-Origin-Opener-Policy "same-origin"
  Header always set Cross-Origin-Embedder-Policy "require-corp"
  Header always set Cross-Origin-Resource-Policy "same-origin"
  Header set Cache-Control "no-cache"
</IfModule>
<IfModule mod_deflate.c>
  SetEnvIfNoCase Request_URI "\.(mxz|mfz)$" no-gzip
</IfModule>
```

Without `mod_headers` the service worker takes over (one extra reload on the first visit).

## Host your own copy

1. Build the export from the release tag ([README, Build from source](../README.md#build-from-source)), or download `Maisys-Playhouse-<version>-web.zip` from the release and unpack it.
2. Upload the complete export folder, keeping its structure, to the web root or a subdirectory (for example `https://example.org/maisy/`). Open the folder URL **with the trailing slash**, or redirect the bare path to it.
3. Configure the server as above, then open the page in a private window: **Play** should start the intro with sound.

Each copy keeps its own saves and settings, in the visitor's browser storage for that site. Nothing is loaded from `nostalgiarealm.com` or anywhere else, and no account, token or service is needed. The export contains the original disc's data files. Whether you may publish them depends on your rights to the game.

To replace a copy with a newer release, upload the new `v/<build>/` folder and `data/` first and `index.html` and `coi-sw.js` last. Keep the previous `v/<build>/` folder and data files for a few days, for tabs that are still open (`tools/deploy-website.sh` does this).

## Request limits

Shared hosting often answers HTTP 429 when one visitor sends many requests in a short time. From an empty cache, the game reaches the house, the first point where the player can act, in **12 requests**:

- the page, its stylesheet and script;
- the manifest and the worker;
- the three player files;
- the packed `data.mfx`;
- three pieces of the packed `data2.mxx`.

Walking through the Foyer into the Messy Room adds 10 range requests (22 in total). A new activity adds roughly 5 to 20. Measured with `tools/check-request-limit.mjs`; the numbers per release are in [functional parity](functional-parity.md#request-limits).

Every game download, including the worker's synchronous range reads, goes through one gate (`source/web/net.js`). A 429 or 503 pauses all downloads together. The gate honours `Retry-After`, or else waits 1, 2, 4, 8, 16 and 30 seconds. It checks status, `Content-Range` and length before using an answer. The player sees "Waiting for the server…". After seven refusals in a row the game shows which file failed and offers **Try again** without losing progress.

Three files cannot wait like this: `index.html`, `style.css` and `main.js`, the files that load before the gate exists. With `coi-sw.js` (no isolation headers) there is a fourth. A low limit therefore makes loading slow but does not break it. If your host allows it, raise the limit for the game's folder.

## The live site

### First publication (needs root on the server once)

```bash
MAISY_DEPLOY_PATH=/home/rick/maisy-upload/maisysplayhouse MAISY_DEPLOY_URL= tools/deploy-website.sh
```

```bash
scp tools/server-setup-website.sh Debian:maisy-upload/
```

```bash
ssh -t Debian 'sudo bash /home/rick/maisy-upload/server-setup-website.sh --from /home/rick/maisy-upload/maisysplayhouse'
```

`tools/server-setup-website.sh` creates `/var/www/games.nostalgiarealm.com/maisysplayhouse` (owned by `rick`), moves the staged build into it and adds the `/maisysplayhouse/` locations to `/etc/nginx/sites-available/games.nostalgiarealm.com`, with a backup. If `nginx -t` refuses the result, it restores the backup and does not reload.

### Updates

```bash
export SSH_AUTH_SOCK=/run/user/1000/ssh-agent.socket
```

```bash
tools/deploy-website.sh --dry-run
```

```bash
tools/deploy-website.sh
```

The script builds `dist/` and uploads it with rsync in two steps:

1. The new `v/<build>/` and `data/`. Earlier `v/` folders, the `src/` and `game/` folders of 0.1.0 and data files that the new build no longer reads (the unpacked `data.mfx` and `data2.mxx` of 0.1.0) are kept for open tabs. `v/` folders older than 30 days are pruned; a data file is removed 30 days after the first deploy that no longer names it (marker `data/.retired-<name>`).
2. `index.html` and `coi-sw.js`.

Unchanged data is skipped and keeps its modification time, so its validators stay the same. After the upload the script checks:

- `index.html` on the server against the build. Nginx adds the site's Open Graph/Twitter share tags to the served page, so the served copy differs by design.
- The served page names the new build.
- The bundles, `maisy.wasm` and the packed `data.mfx` as served.
- A range request on the packed `data2.mxx`: 206, with the right bytes.

`MAISY_DEPLOY_HOST=local` copies to a local folder in the same way; the upgrade rehearsal uses that.

### Status

Published 2026-11-11. Checked from outside right after the upload:
- The files match the build by SHA-256.
- The isolation and `Cache-Control: no-cache` headers are sent.
- `/maisysplayhouse` redirects to the folder.
- A range request on `data2.mxx` answers 206 with the right bytes.
- The wasm is sent gzip-compressed as `application/wasm`.
- Headless Chromium played from the live URL into the Messy Room.

For deploys, SSH uses the key in the plain agent (`SSH_AUTH_SOCK=/run/user/1000/ssh-agent.socket`); the desktop keyring agent refused to sign.

The site distributes the original disc's data file. Whether that may be published is the owner's decision.
