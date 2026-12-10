# Hosting

Target: <https://games.nostalgiarealm.com/maisysplayhouse/> (the host name has no `www.` record).

The site is static. The game runs in the visitor's browser; the server only hands out files.

## What the server must do

- Serve `data/data2.mxx` with **byte ranges** (HTTP 206). The game reads it in pieces.
- `application/wasm` for `game/maisy.wasm`.
- Keep gzip off `application/octet-stream` (the data files).
- HTTPS.
- Preferably send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Without them the page installs `coi-sw.js`, a service worker that adds them, and reloads once. Both ways were tried locally (`tools/serve.mjs` with and without `--no-coi`).

## First publication (needs root on the server once)

```bash
MAISY_DEPLOY_PATH=/home/rick/maisy-upload/maisysplayhouse MAISY_DEPLOY_URL= tools/deploy-website.sh
```

```bash
scp tools/server-setup-website.sh Debian:maisy-upload/
```

```bash
ssh -t Debian 'sudo bash /home/rick/maisy-upload/server-setup-website.sh --from /home/rick/maisy-upload/maisysplayhouse'
```

`tools/server-setup-website.sh` creates `/var/www/games.nostalgiarealm.com/maisysplayhouse` (owned by `rick`), moves the staged build into it and adds the `/maisysplayhouse/` locations (with the isolation headers) to `/etc/nginx/sites-available/games.nostalgiarealm.com`, with a backup; if `nginx -t` refuses the result it restores the backup and does not reload.

## Updates

```bash
tools/deploy-website.sh --dry-run
```

```bash
tools/deploy-website.sh
```

It builds `dist/`, mirrors it with rsync (about 300 MB the first time) and checks the result: `index.html` on the server against the build (Nginx adds the site's Open Graph/Twitter share tags to the served page, so the served copy differs by design), `src/web/main.js`, `game/maisy.wasm` and `data/data.mfx` as served, and a range request on `data2.mxx` (206).

## Status

Published 2026-11-11 at <https://games.nostalgiarealm.com/maisysplayhouse/>. Checked from outside right after: the page and its files match the build by SHA-256, the isolation and `Cache-Control: no-cache` headers are sent, `/maisysplayhouse` redirects to the folder, a range request on `data2.mxx` answers 206 with the right bytes, the wasm goes out gzip-compressed as `application/wasm`, and headless Chromium played from the live URL into the Messy Room and put the horse away. SSH for deploys uses the key in the plain agent (`SSH_AUTH_SOCK=/run/user/1000/ssh-agent.socket`); the desktop keyring agent refused to sign.

The site distributes the original disc's data file. Whether that may be published is the owner's decision.
