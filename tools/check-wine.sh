#!/usr/bin/env bash
# Visible Windows startup under Wine (shared rule wine-startup.md): the installer and the portable
# zip, each in its own fresh prefix, on an isolated virtual display. Desktop screenshots are taken at
# fixed times after launch, before any input. Then one click on Play, a check for sound output being
# opened, a clean exit and a relaunch in the same prefix (saved profile).
#   tools/check-wine.sh RELEASE_DIR OUT_DIR [VERSION]
# Needs: wine, Xvfb, ImageMagick import. Inside a distrobox the host's wine runs through
# distrobox-host-exec (W below); the display socket is shared through /tmp.
set -euo pipefail
rel=$(realpath "$1"); out=$(realpath -m "$2"); ver=${3:-$(node -p "require('./package.json').version")}
mkdir -p "$out"
setup="$rel/Maisys-Playhouse-$ver-win-x64.exe"
zip="$rel/Maisys-Playhouse-$ver-win-x64.zip"
disp=:91
Xvfb $disp -screen 0 1280x900x24 -nolisten tcp >/dev/null 2>&1 &
xvfb=$!
trap 'kill $xvfb 2>/dev/null || true' EXIT
sleep 2
export DISPLAY=$disp
if command -v distrobox-host-exec >/dev/null && [ -e /run/.containerenv ]; then
  W() { local pfx=$1; shift; distrobox-host-exec env PATH=/usr/local/bin:/usr/bin:/bin DISPLAY=$disp WINEPREFIX="$pfx" WINEDEBUG=-all "$@"; }
else
  W() { local pfx=$1; shift; env DISPLAY=$disp WINEPREFIX="$pfx" WINEDEBUG=-all "$@"; }
fi
log() { echo "$*" | tee -a "$out/wine.log"; }
log "wine: $(W /tmp wine --version 2>/dev/null)  date: $(date -Iseconds)"
log "setup: $(sha256sum "$setup")"
log "zip:   $(sha256sum "$zip")"

shots() { # name pid-pattern
  local name=$1 t0=$2
  for s in 3 6 10 15 25 40; do
    while [ $(( $(date +%s) - t0 )) -lt $s ]; do sleep 0.5; done
    import -display $disp -window root "$out/$name-${s}s.png" 2>/dev/null || true
  done
}
run_case() { # name prefix exe
  local name=$1 prefix=$2 exe=$3
  log "== $name: $exe"
  local t0; t0=$(date +%s)
  ( W "$prefix" wine "$exe" >"$out/$name.stdout" 2>&1 & )
  shots "$name" "$t0"
}
play_case() { # name prefix exe mode: one launch with a debugging port, driven over CDP
  local name=$1 prefix=$2 exe=$3 mode=$4
  log "== $name ($mode, --remote-debugging-port)"
  ( W "$prefix" wine "$exe" --remote-debugging-port=9250 >"$out/$name.stdout" 2>&1 & )
  timeout 400 node "$(dirname "$0")/check-wine-play.mjs" 9250 "$mode" "$out/$name.png" 2>&1 | tee -a "$out/wine.log" || log "   $name: FAILED"
}
stop_prefix() { W "$1" wineserver -k 2>/dev/null || true; sleep 3; }

# --- installer, in a fresh prefix, installed silently (/S) as a per-user install
p1="$out/prefix-setup"; rm -rf "$p1"
W "$p1" wine wineboot -i >/dev/null 2>&1 || true
t=$(date +%s); W "$p1" wine "$setup" /S >"$out/setup.stdout" 2>&1 || true
W "$p1" wineserver -w 2>/dev/null || true
log "installer finished in $(( $(date +%s) - t )) s"
inst=$(find "$p1/drive_c" -iname 'MaisysPlayhouse.exe' -path '*Programs*' | head -1)
log "installed: ${inst:-NOT FOUND}"
if [ -n "$inst" ]; then
  run_case setup-cold "$p1" "$inst"; stop_prefix "$p1"
  play_case setup-play "$p1" "$inst" play; stop_prefix "$p1"
  run_case setup-restart "$p1" "$inst"; stop_prefix "$p1"
  play_case setup-verify "$p1" "$inst" verify; stop_prefix "$p1"
fi

# --- portable zip, in another fresh prefix
p2="$out/prefix-zip"; rm -rf "$p2" "$out/portable"; mkdir -p "$out/portable"
(cd "$out/portable" && unzip -q "$zip")
W "$p2" wine wineboot -i >/dev/null 2>&1 || true
run_case zip-cold "$p2" "$out/portable/MaisysPlayhouse.exe"; stop_prefix "$p2"
play_case zip-play "$p2" "$out/portable/MaisysPlayhouse.exe" play; stop_prefix "$p2"
run_case zip-restart "$p2" "$out/portable/MaisysPlayhouse.exe"; stop_prefix "$p2"
play_case zip-verify "$p2" "$out/portable/MaisysPlayhouse.exe" verify; stop_prefix "$p2"
log "profiles: $(find "$p1/drive_c/users" "$p2/drive_c/users" -maxdepth 4 -type d -name "Maisy's Playhouse" 2>/dev/null | tr '\n' ' ')"
log "done: screenshots in $out"
