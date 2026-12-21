#!/usr/bin/env bash
# Publish the browser version to the Nginx webserver.
#
#   tools/deploy-website.sh            build, upload and verify
#   tools/deploy-website.sh --dry-run  build and show what would change on the server
#
# Settings, from the environment:
#   MAISY_DEPLOY_HOST  SSH target (default Debian); "local" copies to a local folder (staging rehearsals)
#   MAISY_DEPLOY_PATH  web folder on the server, must end in /maisysplayhouse
#   MAISY_DEPLOY_URL   public address checked after the upload ("" skips the check)
#
# The upload mirrors dist/ with rsync over SSH (about 125 MB the first time: the packed data2), in two
# steps: first the versioned code (v/<build>/) and the data, then the page (index.html, coi-sw.js), so
# a page never names files that are not there yet. Code and data of earlier builds are kept for tabs
# that are still open (v/<older>/, src/ and game/ of 0.1.0, and data/ files no longer named by the
# current build). v/ folders older than 30 days are pruned; a data file is removed 30 days after it was
# last named by a build (a marker data/.retired-<name> records when).
# Unchanged data keeps its modification time (rsync --checksum skips it), so its validators stay.
# First publication also needs tools/server-setup-website.sh once, as root on the server: docs/hosting.md.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
host="${MAISY_DEPLOY_HOST:-Debian}"
dest="${MAISY_DEPLOY_PATH:-/var/www/games.nostalgiarealm.com/maisysplayhouse}"
url="${MAISY_DEPLOY_URL-https://games.nostalgiarealm.com/maisysplayhouse/}"
dry=
case "${1:-}" in
  -n|--dry-run) dry=--dry-run ;;
  "") ;;
  *) echo "Usage: $0 [--dry-run]" >&2; exit 2 ;;
esac

dest="${dest%/}"
case "$dest" in
  /*/maisysplayhouse) ;;
  *) echo "Refusing to deploy to '$dest': expected an absolute path ending in /maisysplayhouse" >&2; exit 1 ;;
esac

cd "$root"
echo "== Building the website in dist/"
node tools/build.mjs --link
build=$(sed -n 's/.*name="maisy-build" content="[^ ]* \([0-9a-f]*\)".*/\1/p' dist/index.html)
[ -n "$build" ] || { echo "Build incomplete: no build id in dist/index.html" >&2; exit 1; }
# the data files this build reads (their names carry a hash of their bytes): files.json
data=$(node -e 'const m=require(process.argv[1]); for (const f of m.files) { const u=f.pack?f.pack.url:f.url; if (u) console.log(u); }' "$root/dist/v/$build/game/files.json")
small=$(echo "$data" | grep -m1 '\.mf[xz]$'); big=$(echo "$data" | grep -m1 '/data2\.')
[ -n "$small" ] && [ -n "$big" ] || { echo "Build incomplete: data files not named in files.json" >&2; exit 1; }
for file in index.html coi-sw.js v/$build/src/web/main.js v/$build/src/web/worker.js v/$build/src/web/style.css v/$build/game/maisy.wasm v/$build/game/maisy.meta.json v/$build/game/maisy.codemap.bin v/$build/game/files.json v/$build/game/help.txt $data; do
  [ -s "dist/$file" ] || { echo "Build incomplete: dist/$file is missing" >&2; exit 1; }
done
echo "   build $build"
du -shL dist | cut -f1 | sed 's/^/   size: /'

echo "== Uploading to $host:$dest/${dry:+ (dry run)}"
if [ -n "$dry" ]; then report=(--dry-run --itemize-changes --info=stats1)
else report=(--info=progress2,stats1); fi
if [ "$host" = local ]; then target="$dest/"; remote() { bash -c "$1"; }
else target="$host:$dest/"; remote() { ssh -o BatchMode=yes "$host" "$1"; }; fi
# -L: the big data file in dist/ is a link to the build cache; upload the file itself.
sync=(rsync -azL --checksum --no-owner --no-group --chmod=D755,F644 --mkpath --skip-compress=mxx/mxz/mfz "${report[@]}")
# protect /v/* and /data/*: the entries inside, which rsync would otherwise delete as extraneous
keep=(--filter='protect /v/*' --filter='protect /src/' --filter='protect /game/' --filter='protect /data/*')
"${sync[@]}" --delete-delay --delay-updates "${keep[@]}" --exclude=/index.html --exclude=/coi-sw.js dist/ "$target"
"${sync[@]}" dist/index.html dist/coi-sw.js "$target"
if [ -z "$dry" ]; then
  remote "find '$dest/v' -mindepth 1 -maxdepth 1 -type d -mtime +30 ! -name '$build' -exec rm -rf {} +" || echo "   Warning: could not prune old builds" >&2
  current=$(echo "$data" | sed 's|^data/||' | tr '\n' ' ')
  remote "cd '$dest/data' && for f in *; do [ -f \"\$f\" ] || continue; case ' $current' in *\" \$f \"*) rm -f \".retired-\$f\"; continue ;; esac; [ -e \".retired-\$f\" ] || touch \".retired-\$f\"; if [ -n \"\$(find \".retired-\$f\" -mtime +30)\" ]; then rm -f \"\$f\" \".retired-\$f\"; echo \"   removed retired data/\$f\"; else echo \"   kept for open tabs: data/\$f\"; fi; done" || echo "   Warning: could not check retired data" >&2
fi

if [ -n "$dry" ] || [ -z "$url" ]; then exit 0; fi
echo "== Checking $url"
failed=
# index.html: Nginx adds the site's share tags (Open Graph/Twitter) to the served page, so compare the
# file on the server and only check that the served page is ours.
want=$(sha256sum < dist/index.html | cut -d' ' -f1)
onserver=$(remote "sha256sum '$dest/index.html'" | cut -d' ' -f1) || onserver=unreachable
if [ "$onserver" = "$want" ]; then echo "   index.html: server copy matches"
else echo "   Warning: index.html on the server differs from the upload ($onserver)" >&2; failed=1; fi
if curl -fsSL --max-time 60 -H 'Cache-Control: no-cache' "${url%/}/" | grep -q "v/$build/src/web/main.js"; then echo "   index.html: served page loads build $build"
else echo "   Warning: the served page does not load v/$build/src/web/main.js" >&2; failed=1; fi
for file in v/$build/src/web/main.js v/$build/src/web/worker.js v/$build/game/maisy.wasm $small; do
  want=$(sha256sum < "dist/$file" | cut -d' ' -f1)
  live=$(curl -fsSL --max-time 180 -H 'Cache-Control: no-cache' "${url%/}/$file" | sha256sum | cut -d' ' -f1) || live=unreachable
  if [ "$live" = "$want" ]; then echo "   $file: live copy matches"
  else echo "   Warning: the live $file differs from the upload ($live)" >&2; failed=1; fi
done
# the big data file is read in byte ranges: the server must answer 206
want=$(head -c 1000100 "dist/$big" | tail -c 100 | sha256sum | cut -d' ' -f1)
live=$(curl -fsS --max-time 60 -r 1000000-1000099 -o >(sha256sum | cut -d' ' -f1 > "$root/dist/.range-check") -w '%{http_code}' "${url%/}/$big") || live=000
sleep 1
if [ "$live" = 206 ] && [ "$(cat "$root/dist/.range-check")" = "$want" ]; then echo "   $big: byte ranges work and match"
else echo "   Warning: range request on $big returned $live or other bytes" >&2; failed=1; fi
rm -f "$root/dist/.range-check"
[ -z "$failed" ] || exit 1
echo "   The live site serves the new build."
