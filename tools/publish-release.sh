#!/usr/bin/env bash
# Publish release/<version>/ to GitHub and GitLab (adapted from the A2 Racer III port).
#
#   tools/publish-release.sh VERSION            GitHub, then GitLab
#   tools/publish-release.sh VERSION --gitlab   only the GitLab part
#
# Needs the tag vVERSION pushed to both hosts and release/VERSION/ holding the downloads. Writes
# SHA256SUMS.txt there, creates (or reuses) the GitHub release, uploads every file and publishes it
# with docs/releases/VERSION.md as notes (relative links made absolute). GitLab: the files go to the
# project's generic package registry and a release links them (an existing GitLab release is kept).
# Then every file is downloaded from both hosts without signing in and compared with SHA256SUMS.txt.
set -euo pipefail

version="${1:?version, e.g. 1.0.0}"
gitlab_only=
case "${2:-}" in
  "") ;;
  --gitlab) gitlab_only=1 ;;
  *) echo "Usage: $0 VERSION [--gitlab]" >&2; exit 2 ;;
esac
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dir="$root/release/$version"
notes="$root/docs/releases/$version.md"
repo=NostalgiaRealm/Maisys-Playhouse
project=Nostalgia_Realm%2FMaisys-Playhouse
pkg=maisys-playhouse
api="https://gitlab.com/api/v4/projects/$project"
[ -d "$dir" ] && [ -f "$notes" ] || { echo "Missing $dir or $notes" >&2; exit 1; }
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cd "$dir"
if [ -z "$gitlab_only" ]; then
  ls -1 | grep -v -e '^SHA256SUMS.txt$' | LC_ALL=C sort | xargs -d '\n' sha256sum > SHA256SUMS.txt
  echo "$version: $(wc -l < SHA256SUMS.txt) files"
fi

python3 -I - "$notes" "$work" "$version" <<'PY'
import re, sys
src, work, v = sys.argv[1:4]
s = open(src).read()
hosts = {
    'gh': 'https://github.com/NostalgiaRealm/Maisys-Playhouse/blob/v%s/' % v,
    'gl': 'https://gitlab.com/Nostalgia_Realm/Maisys-Playhouse/-/blob/v%s/' % v,
}
for host, base in hosts.items():
    t = re.sub(r'\]\(\.\./([A-Za-z0-9_.-]+\.md)(#[^)]*)?\)', lambda m: '](%sdocs/%s%s)' % (base, m.group(1), m.group(2) or ''), s)
    t = re.sub(r'\]\(\.\./\.\./([A-Za-z0-9_.-]+\.md)(#[^)]*)?\)', lambda m: '](%s%s%s)' % (base, m.group(1), m.group(2) or ''), t)
    assert '](../' not in t, 'relative link left in the notes'
    open('%s/notes-%s.md' % (work, host), 'w').write(t)
PY

if [ -z "$gitlab_only" ]; then
  gh release view "v$version" --repo "$repo" >/dev/null 2>&1 || gh release create "v$version" --repo "$repo" --verify-tag --draft --title "Maisy's Playhouse v$version" --notes-file "$work/notes-gh.md" >/dev/null
  gh release upload "v$version" ./* --repo "$repo" --clobber
  gh release edit "v$version" --repo "$repo" --draft=false --latest --title "Maisy's Playhouse v$version" --notes-file "$work/notes-gh.md" >/dev/null
  echo "GitHub: published, checking the files signed out"
  failed=
  while read -r sum name; do
    got=$(curl -sfL "https://github.com/$repo/releases/download/v$version/$name" | sha256sum | cut -d' ' -f1) || got=unreachable
    if [ "$got" = "$sum" ]; then echo "   $name: matches"; else echo "   $name: differs or missing on GitHub" >&2; failed=1; fi
  done < SHA256SUMS.txt
  [ -z "$failed" ] || exit 1
fi

gl_release="$api/releases/v$version"
upload_gitlab() {
  token=$(glab config get token --host gitlab.com 2>/dev/null || "$HOME/.local/bin/glab" config get token --host gitlab.com)
  for f in *; do
    code=$(curl -sS -o /dev/null -w '%{http_code}' -H "PRIVATE-TOKEN: $token" --upload-file "$f" "$api/packages/generic/$pkg/v$version/$f")
    [ "$code" = 201 ] || { echo "GitLab upload $f: $code" >&2; exit 1; }
    echo "   uploaded $f"
  done
  python3 -I - "$work/notes-gl.md" "$version" "$project" "$pkg" > "$work/release.json" <<'PY'
import json, os, sys
notes, v, project, pkg = sys.argv[1:5]
base = 'https://gitlab.com/api/v4/projects/%s/packages/generic/%s/v%s/' % (project, pkg, v)
files = sorted(f for f in os.listdir('.') if os.path.isfile(f))
print(json.dumps({'name': "Maisy's Playhouse v" + v, 'tag_name': 'v' + v, 'description': open(notes).read(),
                  'assets': {'links': [{'name': f, 'url': base + f, 'direct_asset_path': '/' + f, 'link_type': 'package' if f.endswith(('.exe', '.zip', '.AppImage', '.tar.gz')) else 'other'} for f in files]}}))
PY
  curl -sS -H "PRIVATE-TOKEN: $token" -H 'Content-Type: application/json' -X POST --data @"$work/release.json" "$api/releases" \
    | python3 -I -c "import json,sys; d=json.load(sys.stdin); print('GitLab', d.get('message') or (d['tag_name'], d['commit']['id'][:12], len(d['assets']['links'])))"
}
if curl -sSf "$gl_release" >/dev/null 2>&1; then echo "GitLab: release exists, checking it"; else echo "GitLab: uploading"; upload_gitlab; fi

# Every file listed there has to match SHA256SUMS.txt, downloaded without signing in.
want=$(($(wc -l < SHA256SUMS.txt) + 1))
for _ in $(seq 60); do
  curl -sS "$gl_release" | python3 -I -c "
import json, sys
for l in json.load(sys.stdin).get('assets', {}).get('links', []): print(l['name'], l['direct_asset_url'])" > "$work/links" || : > "$work/links"
  [ "$(wc -l < "$work/links")" -ge "$want" ] && break
  sleep 15
done
failed=
while read -r sum name; do
  url=$(awk -v n="$name" '$1 == n { print $2 }' "$work/links")
  got=$([ -n "$url" ] && curl -sfL "$url" | sha256sum | cut -d' ' -f1) || got=unreachable
  if [ "$got" = "$sum" ]; then echo "   $name: matches"
  else echo "   $name: differs or missing on GitLab" >&2; failed=1; fi
done < <(cat SHA256SUMS.txt; sha256sum SHA256SUMS.txt)
[ -z "$failed" ] || exit 1
echo "GitLab: all $want files match."
