# Maisy's Playhouse (1999) in the browser

**Tested (1.0.0):** the Messy Room played through at levels 1 and 3, with help, quit through the credits, save and relaunch; the other six activities and the three rooms load, play sound and take input; one page printed to file. Chromium, Firefox, WebKit, Android Chrome (emulator), the Linux app and AppImage, and the Windows installer and zip under Wine. Also: request limits, the website upgrade from 0.1.0 across the live switch, and a copy hosted on a separate nginx server. The macOS apps were built but not run. Not every activity and level was played through, and nothing was compared side by side with the original on Windows. Details: [the testing record](docs/functional-parity.md).

The original Windows program of the 1999 CD-ROM, recompiled from x86 machine code to WebAssembly, running the original game data unmodified.

- Runtime approach: **static x86-to-Wasm recompilation of the original mTropolis 2.0 player `Maisy.exe` and its six plug-ins** (`docs/recompiler.md`). No interpreter fallback, no hand-made activities.
- Status: released as 1.0.0 for the browser, Windows, Linux and macOS. Earlier runs played every activity, level and room with scripted random input without a stop and exercised printing, saving, dialogs and exceptions (`docs/validation.md`, `docs/feature-parity.md`).
- Source: <https://github.com/NostalgiaRealm/Maisys-Playhouse> and <https://gitlab.com/Nostalgia_Realm/Maisys-Playhouse>. Live at <https://games.nostalgiarealm.com/maisysplayhouse/> (`docs/hosting.md`).

## Play

- **In the browser:** <https://games.nostalgiarealm.com/maisysplayhouse/>.
- **Desktop app:** download it from the [GitHub releases](https://github.com/NostalgiaRealm/Maisys-Playhouse/releases) or [GitLab releases](https://gitlab.com/Nostalgia_Realm/Maisys-Playhouse/-/releases). It is the same game in a small Electron wrapper and works offline:
  - Windows x64: installer `.exe` or portable `.zip`.
  - Linux x64: `.AppImage` or `.tar.gz`.
  - macOS Intel and Apple Silicon: `.zip`. It is not signed or notarized; see [macOS](#macos).
- **On your own website:** see [docs/hosting.md](docs/hosting.md#host-your-own-copy).

## Build from source

Everything the build needs is in the repository, including the original program, plug-ins and data. `data2.mxx` is stored in parts and checked by SHA-256. No disc, private folder or account is needed.

Prerequisites: git, Node.js 20+ (24 used) with npm, and Python 3.10+ with `capstone` 5.0.x.

```bash
git clone --branch v1.0.0 https://github.com/NostalgiaRealm/Maisys-Playhouse.git
```

```bash
cd Maisys-Playhouse
```

```bash
npm ci
```

`npm ci` installs the build tools and restores `data2.mxx` from `large-files/`, checking its hash. The repository already contains the recompiled player (`public/game/`). To recompile it from the original x86 code (about 10 s):

```bash
python3 -m venv .venv && .venv/bin/pip install capstone==5.0.7
```

```bash
MAISY_PYTHON=.venv/bin/python npm run recompile
```

### Browser version

```bash
npm run export
```

This writes the complete website to `dist/`. Serve it locally (byte ranges and isolation headers included) and open <http://localhost:8377/>:

```bash
node tools/serve.mjs --port 8377
```

It does not run from `file://`. For hosting it on a website, see [docs/hosting.md](docs/hosting.md).

### Desktop packages

| Target | Command | Output in `release/` |
|---|---|---|
| Linux x64 | `npm run desktop:linux` | `Maisys-Playhouse-<version>-linux-x86_64.AppImage`, `-linux-x64.tar.gz` |
| Windows x64 | `npm run desktop:win` | `Maisys-Playhouse-<version>-win-x64.exe` (installer), `-win-x64.zip` |
| macOS x64 and arm64 | `npm run desktop:mac` | `Maisys-Playhouse-<version>-mac-x64.zip`, `-mac-arm64.zip` |

The Windows and macOS packages can be built on Linux. electron-builder downloads Electron 44.9.2 the first time. For macOS it leaves the apps as folders, and `tools/zip-mac.mjs` zips them with the framework's symbolic links kept (electron-builder's own zip on Linux turns them into copies). If the checkout's path contains an apostrophe or parentheses, electron-builder refuses macOS output there: build with `npm run desktop:prepare && npx electron-builder --mac --publish never -c.directories.output=/other/dir && node tools/zip-mac.mjs /other/dir`. `npm run desktop` runs the game from the checkout without packaging. Saves and settings live in the app's profile folder: `%APPDATA%\Maisy's Playhouse` on Windows, `~/.config/Maisy's Playhouse` on Linux, `~/Library/Application Support/Maisy's Playhouse` on macOS. `MAISY_USER_DATA=/absolute/path` selects another folder.

Your own builds are unsigned, like the published downloads: nothing is signed with a maintainer certificate. On Windows, SmartScreen may ask for confirmation.

### macOS

The macOS zips are built on Linux, so they are not signed or notarized, and Gatekeeper refuses them at first. After unpacking, run once in Terminal:

```bash
xattr -cr "Maisy's Playhouse.app" && codesign --force --deep --sign - "Maisy's Playhouse.app"
```

Then open the app. On a Mac, the packaging configuration can also be changed to a `.dmg` target. The macOS packages have not been tested on a Mac.

## Development

Headless, without a browser (virtual clock, scripted clicks, screenshots in `tools/out/`):

```bash
node tools/run-headless.mjs --seconds 95 --clicks "22000,320,330;33000,45,45;41000,320,245;86000,85,395" --shots 30,50,94
```

Checks (Playwright from `../A2 Racer 4/node_modules` or `PLAYWRIGHT_DIR`):

| Command | What |
|---|---|
| `node tools/browser-check.mjs [--browser firefox\|webkit] [--mobile --size 800x360 --dpr 2]` | house and Messy Room smoke check |
| `node tools/check-playthrough.mjs [--browser …]` | the played-through path: Messy Room levels 1 and 3, help, quit, Play again, relaunch with the save |
| `node tools/check-smoke.mjs [--browser …]` | the other activities and rooms load, draw, play sound and take a tap; Coloring prints to file |
| `node tools/check-ui.mjs [--browser …]` | Settings pauses, fullscreen, resize, a click skips the intro |
| `node tools/check-android.mjs --serial emulator-NNNN` | Android Chrome on an emulator: real touch, both orientations, toolbar size, sound, save |
| `node tools/measure.mjs --process-throttle [--net KBIT]` | slow phone: renderer at 1/8 CPU (CDP throttling misses the game worker), 800×360 at DPR 2; frame rate, game speed, Messy Room load time |
| `node tools/check-request-limit.mjs` | simulated host request limits (429, Retry-After, 503, refuse everything once) |
| `node tools/check-upgrade.mjs --old DIR` | upgrade rehearsal from the previous release on local staging |
| `node tools/check-desktop.mjs [--exe PATH]` | desktop build launch, isolation, sound, profile kept |
| `tools/check-wine.sh release/ OUT` | Windows installer and zip in fresh Wine prefixes: visible first screen, play, save, restart |

`npm run build` is the local variant of the export: it links the packed media file instead of copying it. The build packs `data.mfx` and `data2.mxx` once into `build-cache/` and checks the pack against the originals ([hosting.md, Packed data](docs/hosting.md#packed-data)).

The original disc image (`Original/maisycd/MAISY_CD.iso`, never modified, not in the repository) is only needed to repeat the research. The decompilation package (`original-game-decompiled/`) is complete and checked in; to rebuild it see its own `README.md`, which needs Ghidra 12.1.4 with a JDK 21+ and Python with `pefile`.

## Controls

Mouse or touch as in the original. A click or tap skips the opening splash screens and the title, as on the CD; the spoken lines in the activities cannot be skipped, as in the original (the title has no skip key). Toolbar: ☝ touch hover mode, 🔊 mute, ⛶ full screen, ⚙ settings (resolution, render scale 25-200 %, sharp/smooth scaling, volume, controller speed, help, erase saved game). Controller: stick or d-pad moves a pointer, A clicks, Start opens the settings. Opening the settings or help pauses the game.

## Documentation

| File | Content |
|---|---|
| `PLAN.md` | progress, blockers, next actions |
| `docs/LLM_GUIDE.md` | folder map, architecture, how to continue |
| `docs/recompiler.md` | translation pipeline, module layout, replacements, unsupported paths |
| `docs/original-behavior.md` | evidence-linked findings about the original |
| `docs/feature-parity.md` | full content and feature inventory, implemented vs verified |
| `docs/validation.md` | the one checked activity and what was and was not checked |
| `docs/intentional-differences.md` | browser and mobile adaptations |
| `docs/hosting.md` | the export, server requirements, hosting your own copy, request limits, publishing |
| `docs/functional-parity.md` | the release test record: play-through, browsers, devices, packages, request limits, upgrade |
| `docs/releases/` | release notes |
| `original-game-decompiled/README.md` | the decompilation package |

## Rights

The disc's programs and data belong to their publishers (Sound Source Interactive, Simon & Schuster Interactive, mFactory/Quark for the player). This repository's own code is the recompiler and host layer; the recompiler core derives from the A2 Racer 4 project. ScummVM's mTropolis source (`reference/`) was read for file-format knowledge by the data dumper only.
