# Working on Maisy's Playhouse

The 1999 CD stores its activities in an mTropolis project. This port statically recompiles the original Windows player, `Maisy.exe`, and six plug-ins into a single Wasm module. The player interprets the shipped `data.mfx` and `data2.mxx`. For an activity question, first trace the scene and modifier in the recovered project data. For an execution, drawing or sound problem, follow the corresponding player call into the host.

## Public source builds and independent hosting

For each release, verify a fresh clone of the public GitHub tag can build a playable browser export and personal Windows, Linux and macOS packages using its documented public inputs. Keep the GitLab mirror equivalent. Include the required runtime assets, dependency locks, packaging configuration and restoration steps. Check large inputs by hash. Document any missing public inputs or unverified platforms. Keep personal packaging independent of maintainer credentials, signing and upload steps.

Document how to serve the complete browser export on a separate website. Record the output directory, base path and required MIME types, HTTPS, ranges, headers and cache settings. Test the export from a separate origin with a clean profile through a real gameplay action with sound and save/reopen where supported. Verify the same files are served without depending on the maintainer’s site or original CD. Link the build commands, hosting steps and evidence from README.md and the release notes. [Shared porting rule](/home/rick/Documents/Work/Ports/preferences/source-builds-and-self-hosting.md)

The build guide is [README, Build from source](README.md#build-from-source): `npm ci` restores `data2.mxx` from `large-files/` by hash, `npm run export` writes `dist/`, and `npm run desktop:linux|win|mac` builds the Electron packages into `release/`. Hosting: [docs/hosting.md](docs/hosting.md). Evidence: [docs/functional-parity.md](docs/functional-parity.md). electron-builder refuses macOS output under this folder's path (apostrophe, parentheses), so build macOS here with `-c.directories.output=<path without them>` and then `node tools/zip-mac.mjs <that path>` (it zips the apps with their symbolic links). A clone named `Maisys-Playhouse` is not affected.

## Standing rules for port changes

Fix every bug you find in the port, including defects inherited from the original game. Correct behavior takes priority over reproducing a native bug. Cover visual glitches, audio, video and synchronization problems, input, gameplay, saves, crashes, deadlocks and softlocks. Preserve intended mechanics and keep the original files unchanged.

Record every difference you find between the original and the port in the parity report, even outside planned tests. Describe both behaviors, the affected edition and platform, the player impact and the reason if known. Include intentional changes, additions, omissions, fixes to original bugs and unresolved discrepancies. Link existing evidence, flag uncertain comparisons and update the status after fixes and retests. For each bug, include reproduction steps, the intended outcome and the verified fix. Add a regression check and replay the failing path through the next milestone, including save and reload where applicable. Verify that play can continue. Keep unresolved defects open even when the original has the same problem.

### Testing scope

[The shared testing rule](/home/rick/Documents/Work/Ports/preferences/functional-parity.md) (Rick, 2026-12-20) sets the scope and overrides older parity requirements, including `docs/request.txt`. Full functional parity testing is no longer required or offered by default. Run it only when Rick asks.

* **Shared layers:** the headless trace and browser check under [Check a change](#check-a-change), covering loading, range reads, drawing, sound, input and saves.
* **Played through:** from a fresh profile with real clicks, the intro, a walk through the house and the Messy Room to completion, then quit through the credits, relaunch and confirm `MAISY1.SAV` and settings.
* **Smoke-loaded:** each other activity, level and room opens, renders, plays sound and takes input.
* **Configurations:** Playwright Chromium, Firefox and WebKit; Android Chrome with touch, both orientations and resize; fullscreen and resize; each desktop package, if offered, to a visible first screen (Windows in a fresh Wine prefix).
* **Website releases:** the upgrade below and the request-limit test. Heap headroom and the slow Android CPU check on the Messy Room.

Record differences you notice in [feature parity](docs/feature-parity.md) or [original behavior](docs/original-behavior.md). Untested rows are not open work. README and release notes state plainly what was tested and never claim full parity.

### Website upgrades for returning players and open tabs

Before publication, rehearse the upgrade from the previous release on the same HTTPS origin and release URLs. Simulate an update locally for a first release. Use separate disposable persistent browser profiles with real HTTP and disk caching. Protect real saves. Test three paths on staging and again across the authorized live switch. Prepare the returning profiles and open tabs before switching. Keep local-only tasks on staging.

1. Launch the new build in a clean profile as a control.
2. Play the old build, create a guest where supported, change settings, earn progress and save. Partially cache media through gameplay. Close the browser before the switch and reopen the same profile and URL afterwards.
3. Repeat the setup in another profile. Leave the old tab and its workers running through the switch. Continue without reloading. Clearing or disabling caches, injecting saves or mocking responses alone cannot prove an upgrade.

Enter previously unvisited content, read new ranges of partially cached archives where applicable, play media, advance, save, exit and restart on the new version. Verify settings and progress. Leave the house open and enter a new activity that reads an uncached part of data2.mxx. Check sound, level selection and MAISY1.SAV after quitting and reopening.

In staging, change validators on byte-identical media. Record `Range`, `If-Range`, `ETag`, `Last-Modified`, status, `Content-Range` and actual transferred bytes. Verify exact `206` ranges and lengths on range hosts. Handle legitimate full `200` responses safely without mixing versions. Fail stale or mixed code or media, worker crashes, stalls, lost state and unnecessary full downloads even when play continues.

Use versioned URLs or equivalent and retain assets needed by old tabs. Preserve validators only for verified byte-identical media on independent staging copies when needed. Never reuse validators for changed bytes. Record reproducible per-version evidence, gaps, fixes and retests in `docs/functional-parity.md`. Distinguish staged results from live verification.

## Testing record and how to reach the content

[docs/functional-parity.md](docs/functional-parity.md) is the testing record: what was played through, what was smoke-loaded, the configurations, the results, the request-limit and upgrade evidence and the differences found. Untested rows are not open work.

The title has the house (front door at scene point 320,330), the Foyer and its three doors (bedroom, bathroom, kitchen; each picks one of three room variants), and seven activities with three levels each. The Foyer's **Easel** button (45,45) opens the activity menu:
- Gingerbread 225,160 and Dressing Up 415,160
- Hide and Seek 225,245, Messy Room 320,245 and Train Station 415,245
- Painting Pictures 225,330 and Coloring 415,330

The **Panda** button (592,45) opens `?` (spoken help) 265,195, `quit` 265,300 (then yes 230,337), and level 1/2/3 at 383,160/245/330. An activity's House button (45,45) returns to the Foyer. The level is saved in `MAISY1.SAV` at quit. The Messy Room arranges its toys at random in the browser; the Node harness is deterministic (virtual clock). Coordinates are 640×480 scene points; `tools/browser-check.mjs`, `tools/run-headless.mjs --clicks/--drags/--moves` and `tools/check-playthrough.mjs` take them.

## Browser checks

Run the same focused checks in Playwright's Chromium, Firefox and WebKit, using `--browser` on `tools/browser-check.mjs`, `tools/check-playthrough.mjs` (Messy Room levels 1 and 3, help, quit, relaunch), `tools/check-smoke.mjs` (other activities, rooms, print to file) and `tools/check-ui.mjs` (Settings pause, fullscreen, resize, click-to-skip of the intro). Repeat them on the release build. Android Chrome: `tools/check-android.mjs` on an emulator. Desktop packages: `tools/check-desktop.mjs`, and `tools/check-wine.sh release/ <out>` for Windows: installer and portable zip, each in a fresh Wine prefix on its own virtual display ([shared Wine rule](/home/rick/Documents/Work/Ports/preferences/wine-startup.md)). Request limits: `tools/check-request-limit.mjs`. Upgrades: `tools/check-upgrade.mjs --old <previous export>`. Low-end speed: `tools/measure.mjs --process-throttle` (about 1/8 CPU for page and worker, 800×360 at DPR 2; Chrome's CDP throttling does not slow the worker), only in a quiet window. Results go in the testing record.

## Shared machine

Before starting or scheduling work, check for active or planned decompilation, porting and test runs on this host. Rick explicitly authorizes and directs you to coordinate scheduling with the other active game project chats, including each chat’s subagents. If runs overlap, agree who runs CPU-heavy work when, including parallel functional suites, builds and emulators. Reserve non-overlapping quiet benchmark windows with a date, start and end times and time zone. Wait for affected chats to confirm or reschedule before starting competing work. Protect uninterrupted live tests and continue lighter work while waiting. Leave other chats’ files and processes alone. Check actual resource contention before and during runs, release the slot promptly when finished and repeat measurements affected by overlap. [Rule](/home/rick/Documents/Work/Ports/preferences/test-coordination.md). Use an AVD of this project's own rather than other projects' emulators. The 1.0.0 tests used `Maisy_Phone` (Android 15, `system-images/android-35/google_apis_playstore/x86_64`, 4 GB); it was deleted on 2026-12-25, so create it again for the next Android check.

## Original native code

The [recompiler](docs/recompiler.md) is the A2 Racer 4 compiler adapted to a multi-module image. It translates 9,943 of the 10,031 functions of `Maisy.exe` and the six plug-ins, using the function lists in `original-game-decompiled/decompiled/*/functions.csv`; `maisy.meta.json` carries the module layout and thunks, `maisy.codemap.bin` the native-address map, and [docs/recompiler.md](docs/recompiler.md) the coverage (88 unlifted functions, all unreachable C-runtime math internals). There is no runtime x86 interpreter. Live play enters translated code by design: the worker calls the original entry point, and a trap's stack names original addresses (`docs/LLM_GUIDE.md`). The low-end gameplay measurement is in the testing record.

## Reusable tools archive

Game-specific tools are archived in `/mnt/Storage/Cloud/YouTube/Games/Maisy's Playhouse (1999, PC)/Tools/` (README, `manifest.json`, restored with the shared `Port tools/assemble.py`). [Rule](/home/rick/Documents/Work/Ports/preferences/archiving-tools.md). Update it when a reusable reader, converter or analysis script changes.

## Source and data map

| Location | Role |
|---|---|
| [original-game-decompiled/](original-game-decompiled/README.md) | Decompiled modules, Ghidra function lists, recovered authored content and the extracted disc used by the build. Its [LLM guide](original-game-decompiled/LLM_GUIDE.md) maps original functions and scenes. Preserve `Original/` and the extracted inputs. |
| [tools/recomp/build.py](tools/recomp/build.py) | Reads the native modules and function lists and emits `public/game/maisy.wasm`, metadata and the native-address map. [Recompiler notes](docs/recompiler.md) describe plug-in calls and replacements. |
| [source/host/runtime.js](source/host/runtime.js) | Connects the Wasm to the Windows services shared by the browser and Node harness. `vfs.js` serves the small project file whole and reads the large media file in ranges. `user32.js`, `gdi32.js` and `winmm.js` implement windows/input, indexed graphics and wave audio. Verify calling conventions against the original before changing an import binding. |
| [source/web/worker.js](source/web/worker.js) and [source/web/main.js](source/web/main.js) | The worker runs the original message loop. The page renders the shared 640×480 indexed stage, plays PCM, delivers input and handles saved state. Edit the page structure in `public/index.html`. |
| [source/web/net.js](source/web/net.js) | The one download gate for page and worker: response checks, 429/503 waits with `Retry-After`, the waiting notice and the retry dialog. Every game download goes through it. |
| [electron/](electron/main.mjs), [electron-builder.json](electron-builder.json), [desktop/icons/](desktop/icons/) | The desktop wrapper: serves the export at `maisy://game/` with the same headers. The icon is the original `Maisy.exe` icon (`tools/prepare-desktop-icons.mjs`). |
| [tools/build.mjs](tools/build.mjs) and [tools/serve.mjs](tools/serve.mjs) | Assemble the export (versioned `v/<build>/` code bundled with esbuild; `data/` with `data.mfx` and `data2.mxx` packed under names that carry a hash of their bytes, cached in `build-cache/`, unpacked by the worker with fflate) and serve it with isolation headers, ranges, validators and an optional simulated request limit. Regenerate `public/game/` and `dist/` after changes to their inputs. [Hosting](docs/hosting.md) describes the layout and the published environment. |

## Build and run

Use Node 20+ and a Python 3 environment with Capstone. From the project root, the following restores the split media from `large-files/`, recompiles the player and assembles the local site:

```sh
npm run restore-data
npm run recompile
npm run build
node tools/serve.mjs --port 8377
```

Open [localhost:8377](http://localhost:8377/). The npm compiler script uses a workstation-specific Python path. On another machine run `python3 tools/recomp/build.py --out public/game` using the Capstone environment. The local build links the large media file. For a self-contained export use `node tools/build.mjs` with a fresh `dist/` destination and check that the resulting media file is a regular file.

## Check a change

Run `node tools/run-headless.mjs --seconds 60 --shots 30,50 --trace win,files` to trace the player on a virtual clock. With the local server running, `node tools/browser-check.mjs` exercises the house and Messy Room using Playwright. [The continuation guide](docs/LLM_GUIDE.md) documents the Playwright location, mouse sequences, native-address lookup and a reproducible heap and handle soak.

[Validation](docs/validation.md) records the focused browser checks and results of long play in the Node harness. The 8× mobile FPS measurement was cancelled. The browser's JavaScript heap through a long session and human assessment of audiovisual sync remain open. Cross-check scene coverage in [feature parity](docs/feature-parity.md), and record any original behavior behind a host fix in [original behavior](docs/original-behavior.md).

Update this guide when the project layout, runtime or development workflow changes.
