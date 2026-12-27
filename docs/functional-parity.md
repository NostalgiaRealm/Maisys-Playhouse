# Testing record

Scope: the [shared port testing scope](/home/rick/Documents/Work/Ports/preferences/functional-parity.md) of 2026-12-20. The port must pass these:
- the shared layers;
- one activity played for real, with save and relaunch;
- a smoke test of the rest;
- the configurations;
- the website upgrade and request-limit tests;
- memory and speed.

Full functional parity is not required and was not tested. Untested rows are not open work. Earlier results remain in [validation.md](validation.md) (headless play of every activity and level, printing, dialogs, exceptions, the 12-hour memory soak) and [feature-parity.md](feature-parity.md) (content inventory).

Release under test: **1.0.0**. The build id is in `<meta name="maisy-build">`. Dates are 2026-12-21, Europe/Amsterdam (UTC+01:00). The host was shared with other port projects; runs were coordinated ([AGENTS.md, Shared machine](../AGENTS.md#shared-machine)).

## Summary

| Area | Result |
|---|---|
| Shared layers (loading, range reads, drawing, sound, input, saves) | pass: headless trace and browser checks |
| Played through: Messy Room levels 1 and 3, help, quit, relaunch | pass in Chromium, Firefox and WebKit (release build 090d5c3facd9) |
| Smoke: six other activities, three rooms, one print to file | pass in Chromium, Firefox and WebKit |
| Page controls: intro click-skip, Settings pause, fullscreen, resize | pass in Chromium, Firefox and WebKit (`tools/check-ui.mjs`) |
| Self-hosted copy (nginx, other origin, subdirectory) | pass: full play-through ([below](#self-hosted-copy)) |
| Configurations | see the table below |
| Request limits (simulated, local) | pass; 0.1.0 fails the same test |
| Upgrade 0.1.0 → 1.0.0 | pass on local staging and across the live switch (2026-12-21) |
| Memory | 12-hour soak: heap in use ≤ 11 MB, top 16 MB ([validation.md](validation.md#memory)) |
| Slow CPU | Messy Room at 1/8 of a core keeps its frame rate and sound ([below](#speed-on-a-slow-device)) |

## How to reach the content

See [AGENTS.md, Testing record](../AGENTS.md#testing-record-and-how-to-reach-the-content) for the scene coordinates:
- **Activities:** from the Foyer's Easel menu.
- **Levels and help:** the Panda menu.
- **Rooms:** the Foyer's doors.

The level is stored in `MAISY1.SAV` at quit. In the browser the Messy Room arranges its toys at random each time, so `tools/check-playthrough.mjs` finds them on the stage.

## Played through

`node tools/check-playthrough.mjs --browser <engine>`, against the export served by `tools/serve.mjs`. Each run uses a fresh persistent profile and real pointer input, at 1024×768.

Release build 090d5c3facd9, 2026-12-21.

| Step | Chromium 145 | Firefox 146 | WebKit 26 |
|---|---|---|---|
| Intro, house, Foyer, Easel, Messy Room level 1 | pass | pass | pass |
| Click on the empty wall changes nothing | pass | pass | pass |
| Every toy put away (6), congratulation voice-over, next room (bedroom) | pass | pass | pass |
| Panda → `?` plays the spoken help | pass | pass | pass |
| House → Foyer, Panda → level 3, Messy Room level 3 (14 toys) | pass | pass | pass |
| Click-and-stick: a toy follows the pointer; wrong container → it comes back; right container → put away | pass (2 refused, 2 accepted) | pass (1 refused, 2 accepted) | pass (2 refused, 2 accepted) |
| Setting changed (Scaling: Smooth) | pass | pass | pass |
| Quit → yes → credits → `MAISY1.SAV` stored → "Play again" starts again | pass | pass | pass |
| New browser process, same profile: save and setting kept | pass | pass | pass |
| Messy Room opens at level 3 without choosing a level; sound | pass (14 toys) | pass (15 toys) | pass (14 toys) |

Screenshots and logs are in `tools/out/playthrough-<engine>/` when the command is rerun.

## Smoke-loaded

`node tools/check-smoke.mjs --browser <engine>`, release build 090d5c3facd9. Each activity is entered from the Easel menu and each room through a Foyer door. The check needs the stage to change, sound to be produced and a tap to be taken, without a crash.

| Content | Chromium 145 | Firefox 146 | WebKit 26 |
|---|---|---|---|
| Gingerbread, Dressing Up, Hide and Seek, Train Station, Painting Pictures, Coloring | pass | pass | pass |
| Coloring → Print: the printed page (2400×3150 PNG, picture centred); Chromium also printed it to PDF | pass | pass | pass |
| The three rooms behind the Foyer doors | pass | pass (second run; see below) | pass |

The rooms come in three variants, picked at random. Firefox's first run got a bathroom where the fixed tap point (320,300) hits nothing, so the stage did not change: a gap in the test, not in the game. The room drew and played sound. The check now tries several spots; the rerun passed.

## Configurations

| Configuration | Result |
|---|---|
| Playwright Chromium 145 (headless shell) | play-through, smoke, page controls, request limits, upgrade, slow CPU |
| Playwright Firefox 146 | play-through, smoke, page controls |
| Playwright WebKit 26 (Linux) | play-through, smoke, page controls (after the pause fix, see Differences found) |
| Android Chrome (emulator) | [below](#android-chrome) |
| Linux, Electron 44.9.2: `linux-unpacked` and the AppImage (extract-and-run) | `tools/check-desktop.mjs` under Xvfb: `maisy://game/`, cross-origin isolated, build 090d5c3facd9, title with sound, profile kept across relaunch |
| Windows installer and portable zip under Wine | [below](#windows-under-wine) |
| macOS zips (x64, arm64) | built on Linux, unsigned, symbolic links kept (see Differences found); same game files as the other packages (tree SHA-256 c32a8461…); **not run**: no Mac available |
| All desktop packages | `tools/verify-desktop-package.mjs`: the packaged game is `dist/` byte for byte, 12 files, tree SHA-256 c32a8461fab46f8b1293cd0f1fa53b7e3275934f782f548fdde744ca2ae90994 |

## Request limits

`node tools/check-request-limit.mjs` runs only against a local server with a simulated limit. Cases:
- 8 requests per 2 s, answered with 429, 429 with `Retry-After: 2`, or 503;
- everything refused for 100 s from the first read of the big data file.

Each case plays from a fresh profile into the Messy Room.

| Case | 1.0.0 (release build 090d5c3facd9, packed data) | 0.1.0 (previous release) |
|---|---|---|
| cold start, no limit | 22 requests, 13,981,977 bytes, Messy Room reached (unpacked data, earlier build: 24,411,624 bytes) | |
| 429 | pass: 2 refused, same 22 good answers and bytes | **fails**: 5 of its 14 ES modules refused, the game never starts |
| 429 + Retry-After | pass: 1 refused | |
| 503 | pass: 2 refused | **fails** as with 429 |
| refuse everything once | pass: the "Waiting for the server…" notice, then after 7 refusals the dialog "data/data2.59dd80e1ff02.mxz could not be loaded (HTTP 429). Your game is kept; try again in a moment."; **Try again** continues to the Messy Room | |

Requests of a cold start, from an empty cache to the house: 12. Into the Messy Room: 22 in total. All good answers carried exactly the bytes of an unlimited run, so no error page was used.

Fix in 1.0.0:
- `source/web/net.js` is one shared gate for page and worker.
- The page and worker code are bundled (from 14 modules to 2 files).
- The worker bundle loads through the gate.

Routes that cannot wait: `index.html`, `style.css`, `main.js`, and `coi-sw.js` where the server does not send the isolation headers.

## Windows under Wine

`tools/check-wine.sh release <out> 1.0.0`, Wine 11.23 (Staging) on the Fedora host, each case in a fresh prefix on its own Xvfb display. Packages: installer SHA-256 857a0eb2…, portable zip dd6fab0c…, 2026-12-21.

| Step | Installer (`/S`, per user) | Portable zip |
|---|---|---|
| Install | 20 s, into `AppData\Local\Programs\MaisysPlayhouse` (after the installer fix, see Differences found) | unpacked |
| First screen without input (screenshots at 3/6/10/15/25/40 s) | the Play card from 3 s | the Play card from 3 s |
| Play over CDP: house, Foyer, Panda → level 3, quit → yes | pass: cross-origin isolated, 153 sound writes, no crash, `MAISY1.SAV` stored | pass: the same |
| Relaunch in the same prefix | `MAISY1.SAV` kept | `MAISY1.SAV` kept |

Under Wine the app is slower, and the first click on the Panda button can fall during the Foyer's greeting, when the title takes no clicks. The play script now waits for the Panda menu (its cream panel) and repeats the level and "yes" clicks until they take effect.

## Self-hosted copy

The export (`npm run export`, build 090d5c3facd9) copied unchanged into a stock nginx 1.22.1 (Debian package `nginx-light`). The configuration is the nginx example in [hosting.md](hosting.md) with the path changed to `/maisy/`. Run unprivileged on `http://127.0.0.1:8490`: a different origin and a subdirectory, with nothing from the maintainer's site or the CD.

| Check | Result |
|---|---|
| `/maisy/`: COOP, COEP, CORP and `Cache-Control: no-cache` | present |
| Range `bytes=1000-1099` on `data/data2.59dd80e1ff02.mxz` | `206`, 100 bytes, `Content-Range: bytes 1000-1099/126200836` |
| `maisy.wasm` | `application/wasm`; gzip-compressed on request |
| `/maisy/.htaccess` (hidden file) | `404` |
| `tools/check-playthrough.mjs --url http://127.0.0.1:8490/maisy/` (Chromium, fresh profile) | pass: all 11 steps, with sound, `MAISY1.SAV` and the setting kept after relaunch |
| Server log | 25 range answers (`206`) on the packed data; no failed request apart from the `.htaccess` probe |

Not tested here: HTTPS (127.0.0.1 counts as a secure context; a real host needs HTTPS, see hosting.md) and Apache or Caddy.

## Website upgrade 0.1.0 → 1.0.0

`node tools/check-upgrade.mjs --old <0.1.0 export>` rehearses the upgrade on local staging:
- **Old build:** 0.1.0, rebuilt from commit `c1893118`. Its code is byte-identical to the live site (checked by SHA-256); only the build time in `files.json` differs.
- **Server:** `tools/serve.mjs` with Nginx-style `ETag`/`Last-Modified`, 304 and `If-Range` at `http://localhost:8480/maisysplayhouse/`, a subdirectory as on the live site.
- **Browsers:** persistent Playwright Chromium profiles with their real disk cache.
- **The switch:** `tools/deploy-website.sh` with `MAISY_DEPLOY_HOST=local`.

Staging uses HTTP on localhost, a secure context, instead of HTTPS: Chromium does not keep a disk cache for a site whose certificate it has to ignore.

Run of 2026-12-21, 01:23–01:37 (new build `9f2265e846dc`, packed data; the same code as the release apart from the toolbar size and pause changes made after it):

| Path | Result |
|---|---|
| Returning profile on 0.1.0: Panda → level 3, Messy Room, setting changed, quit | `MAISY1.SAV` stored; 18 requests, among them 14 ranges of `data2.mxx` (11.5 MB) |
| Open tab on 0.1.0, left in the Foyer | 4 ranges of `data2.mxx` read before the switch |
| **Switch** (`deploy-website.sh`, local) | new `v/9f2265e846dc/` and packed data uploaded; 0.1.0's `src/`, `game/`, `data/data.mfx` and `data/data2.mxx` kept |
| Open tab continues after the switch: Train Station (not visited before), level 2, quit | runs with sound; 9 new ranges of the old `data2.mxx`, all 206; no failed request; no file of the new build loaded; `MAISY1.SAV` saved by the old code |
| Same tab reloaded | the new build; `MAISY1.SAV` kept; Messy Room runs; packed data 12 ranges, 4.6 MB |
| Returning profile reopened after the switch | the new build; save and setting kept; Messy Room at level 3 and Hide and Seek (new) with sound; 21 ranges of the packed file plus one 304, no full download |
| Control: clean profile on the new build | plays; 13 ranges, 4.7 MB |
| Validators changed on the same bytes (packed file touched) | the returning profile plays the cached Messy Room; everything else answered 304; the packed file's ranges fetched again (13 × 206, 4.6 MB), no full `200` |

The first rehearsal run found a deploy bug: rsync's `protect /data/` filter protected only the folder, so the switch deleted 0.1.0's `data2.mxx` while an open tab still needed it (the same applied to old `v/` folders). Fixed with `protect /data/*` and `protect /v/*`. The rehearsal now checks that the old data files are kept, and the rerun above passed.

### Across the live switch

`node tools/check-upgrade.mjs --live https://games.nostalgiarealm.com/maisysplayhouse/`, 2026-12-21 05:12–05:24 CET, Chromium with persistent profiles and their disk cache, over HTTPS. The site served 0.1.0 until the switch. The switch was the real `tools/deploy-website.sh` to the server. Requests were recorded in the browser (page and worker); there was no validator step on the live files.

| Path | Result |
|---|---|
| Returning profile on live 0.1.0: level 3, Messy Room, setting changed, quit | `MAISY1.SAV` stored; 14 ranges of `data2.mxx` (11.5 MB) |
| Open tab on live 0.1.0, left in the Foyer through the switch | kept open, not reloaded |
| **Switch** (`deploy-website.sh`, live) | build 090d5c3facd9 uploaded and verified by the script (page, code, wasm, packed data whole or by range); 0.1.0's `src/web/main.js`, `worker.js`, `game/files.json`, `maisy.wasm`, `data/data.mfx` and `data/data2.mxx` still served |
| Open tab continues: Train Station (not visited before), quit | runs with sound; saved by the old code; no failed request; no file of the new build loaded |
| Same tab reloaded | the new build; `MAISY1.SAV` kept; Messy Room runs; packed data 11 ranges, 4.2 MB |
| Returning profile reopened | the new build; save and setting kept; Messy Room and Hide and Seek with sound; 22 ranges of the packed file (6.6 MB), no full download |
| Control: clean profile | plays; 12 ranges, 4.5 MB |

Evidence: the run log and request lists in the scratch run folder (not committed); the deploy script's own live checks are in its output.

## Data packing (asset compression)

Measured 2026-12-21, before and after packing ([hosting.md, Packed data](hosting.md#packed-data)):

| | 0.1.0 / unpacked | 1.0.0 packed |
|---|---|---|
| `data.mfx` | 4,588,716 bytes | 710,322 bytes (15 %) |
| `data2.mxx` | 294,743,286 bytes | 126,200,836 bytes (43 %): 1,125 blocks of 256 KiB, none stored raw |
| Export size | about 313 MB | about 133 MB |
| Cold start into the Messy Room, Chromium, local server without compression | 22 requests, 24,411,624 bytes | 22 requests, 13,980,880 bytes |
| Same with the wasm gzip-compressed by the server (as live) | about 17.8 MB | about 7.4 MB |

gzip -6 of the whole `data2.mxx` gives 124,695,711 bytes, so per-block packing loses about 1 %. The wasm is left to the server's gzip (live: 7.9 MB → 1.3 MB): packing it as well would add work in the worker and save nothing live. The cost of unpacking on a slow device is below.

## Android Chrome

`node tools/check-android.mjs --serial emulator-5580 --port 8378` on the project's own AVD `Maisy_Phone` (Android 15, x86_64, 4 GB, Chrome 124.0.6367.219), 2026-12-21 01:49–01:52, packed build:

| Check | Result |
|---|---|
| A real screen tap (`adb shell input tap`) reaches the page as touch; Play started by it | pass |
| Portrait 412×811 CSS px: isolated, running, scene 4:3 across the width | pass |
| Toolbar buttons at least 44×44 CSS px | pass after the fix below |
| Rotation to landscape resizes the page (915×308); Messy Room with sound; taps on toys change the room | pass |
| Back to portrait while playing; quit; `MAISY1.SAV` stored | pass |

Fix found here: the toolbar buttons were 36×36 CSS px, under a comfortable touch size. They are now 44×44, and the floating toolbar is no longer scaled down on touch screens (`source/web/style.css`).

Notes on the runs:
- The first run lost Chrome a minute after the emulator booted. The emulator's low-memory killer stopped Chrome together with Google services. In the rerun with memory logged, at least 2.17 GB stayed free.
- During one run another adb client on this machine probed the emulator, and its "Allow USB debugging?" dialog covered Chrome. It was cancelled, not allowed. The check now closes such a window with Back and repeats the quit dialog's "yes" until the game has ended: on the slower emulator the dialog takes input only after its spoken question.

## Speed on a slow device

`tools/measure.mjs`, Chromium 145, 800×360 at DPR 2, 2026-12-21 02:55-03:11 CET in a reserved quiet window (two single-core jobs of other projects still ran; load average 3-5 on 32 threads). Builds: packed 08a975896aec on port 8378, unpacked 91122be7ee2a on 8379, local server without compression.

**Chrome's CPU throttling does not reach the game.** `Emulation.setCPUThrottlingRate` slows only the page's main thread: a test loop in a Web Worker took 526 ms with and without 8×, and the call is refused on the worker target ("only supported for pages"). The game runs in a worker, so the first two runs below (CDP 8×) measured the game at full speed. `--process-throttle` stops and continues the whole renderer process instead (2.5 ms of every 20 ms): the same loops took 10× (worker 489 → 5,107 ms, page 278 → 2,890 ms). Those are the figures that count.

| Run | Messy Room load: game frames/s | Toys tapped: game frames/s | Presents (median / p95) | Room picture after the tap | Sound |
|---|---|---|---|---|---|
| CDP 8× (worker unthrottled), packed | 28.1 | 7.3 | 16.7 / 16.7 ms | 0.92 s | kept up |
| CDP 8× (worker unthrottled), unpacked | 31.3 | 7.3 | 16.7 / 16.7 ms | 0.83 s | kept up |
| **process 1/8, packed** | 23.0 | 7.3 | 16.7 / 16.7 ms | **1.74 s** | kept up |
| process 1/8, unpacked | 23.4 | 7.3 | 16.7 / 16.7 ms | 1.40 s | kept up |
| **process 1/8 + 10 Mbit/s (40 ms), packed** | 21.8 | 7.3 | 16.7 / 16.7 ms | **3.58 s** | kept up |
| process 1/8 + 10 Mbit/s (40 ms), unpacked | 21.7 | 7.3 | 16.7 / 16.7 ms | 5.77 s | fell behind during the load (0.96) |

- The game's own frame rate in the Messy Room is set by the content (7.3 frames/s, the same unthrottled), and it held at a tenth of the CPU. The page kept presenting at the display rate.
- "Sound kept up" means the player wrote at least one second of sound per second (game-time rate ≥ 1.0; it reads above 1 because the player queues 2-3 s ahead).
- Unpacking costs CPU: on a fast connection the packed build shows the room 0.3 s later. On a 10 Mbit/s connection it is 2.2 s sooner, and the unpacked build's sound briefly fell behind while it loaded. Packing stays.
- Raw results: `measure-8x*.json` in the run folder; not committed.

## Differences found

| Difference | Edition / platform | Player impact | Status |
|---|---|---|---|
| **Bug (port, fixed in 1.0.0): sound stopped in WebKit after a pause.** Repro: WebKit (Playwright 1.58 WebKit 26 on Linux), start, open Settings (or hide the tab), close it. The page suspended its AudioContext on pause and resumed it afterwards; WebKit then reported the context as "running", but its clock stood still (12.2 → 12.3 s over 15 s), so no sound played after the first pause, and Playwright's click on Close never completed. Intended: sound continues where it stopped. Fix: the pause no longer suspends the AudioContext. It stops the queued sounds, keeps the part not yet heard, and plays it on from there when the game continues (`holdAudio`/`releaseAudio` in `source/web/main.js`). Verified: after closing Settings in WebKit the audio clock advances 3 s in 3 s and the player writes sound again. Regression check: `tools/check-ui.mjs` (all three engines) checks that no sound plays and nothing is written while paused, and that the clock and writing continue after. The play-through, which changes a setting mid-game and then quits, saves and relaunches, passes in WebKit. | WebKit; Safari on a Mac not tested | was: silence for the rest of the session after the first pause | fixed, retested in Chromium, Firefox and WebKit |
| **Bug (packaging, fixed in 1.0.0): the Windows installer did not install under Wine.** Repro: fresh Wine 11.23 prefix, `Maisys-Playhouse-1.0.0-win-x64.exe /S`: exit code 2 after 8-11 s, nothing in `AppData\Local\Programs`. Interactively the installer stops at "Maisy's Playhouse is running. Click OK to close it" while nothing runs. Cause: electron-builder's check for a running app asks PowerShell, and Wine's PowerShell stub answers yes to every query. Intended: the installer installs. Fix: `desktop/installer.nsh` (the same fix as the A2 Racer 4 and A2 Racer III ports): under Wine (ntdll exports `wine_get_version`) nsProcess looks for `MaisysPlayhouse.exe` itself, and on Windows the normal check stays. Regression check: `tools/check-wine.sh` installs with `/S` into a fresh prefix and fails if the app is not found. | Windows installer under Wine; Windows itself not affected | was: no install under Wine | fixed, retested ([Windows under Wine](#windows-under-wine)) |
| **Bug (packaging, fixed in 1.0.0): the macOS zips stored the Electron framework three times.** Repro: `npm run desktop:mac` on Linux. electron-builder's zip turns the 14 symbolic links in `Electron Framework.framework` into copies: 500 MB zips, 999 MB unpacked. Intended: links kept, as in a macOS-built zip. Fix: the mac target is now `dir`, and `tools/zip-mac.mjs` zips each `.app` with Info-ZIP `-y`. Verified: 248 MB (x64) and 244 MB (arm64), 14 links in each zip, 416 MB unpacked. Not run on a Mac. | macOS packages built on Linux | was: double-size downloads; a framework without its links may not pass macOS's bundle checks | fixed; **not run on a Mac** |
| The Messy Room toys are put away by click-and-stick (click, move, click). Press-drag-release onto a container does not put a toy away. | all | none: the authored interaction (`items (click-and-stick)` in the project data) | as authored; not compared with the original on Windows |
| Clicks during an activity's introduction are ignored, including the House button (Messy Room level 3: about 90 s) | all | the player waits for the introduction | as authored (documented in [original-behavior.md](original-behavior.md)) |
| A room's door does not lead back to the Foyer; the way out is the Easel | all | none | as authored |
| No skip for spoken lines: the shared port rule asks that E, Square/X or one tap skips a spoken line or intro. The title skips its splash screens and title on a click or tap (as authored), but its activities take no input while a line is spoken, and it has no skip key (Space only toggles a debug button). | all | the player waits for each spoken instruction | **not planned** (Rick, 2026-12-21: keep the authored behavior): the player mixes all sounds into one `waveOut` stream ([original-behavior.md, Sound](original-behavior.md#sound)), so the host cannot end one spoken line on its own. A skip has to end the line inside the player: stop the playing sound element and deliver its end message and media cues, then let the activity continue. That needs tracing the mTropolis sound element in the recompiled code and was not done for 1.0.0. The E/Space mapping tried first did nothing and was removed. |
| Waiting notice and retry dialog when the web server refuses requests | browser | addition | intentional |
| The printed page's document title is "MTropolis" (the player's print job name) | browser, desktop | cosmetic, in the print dialog only | as the original passes it |
| The 1.0.0 desktop app is a wrapper around the browser version; the original Windows player is not used | desktop | none | intentional |

Other editions: only the English 1999 CD exists locally. A search found no other language edition. *Happy Birthday Maisy!* (2000) is a separate title. ScummVM does not support the game; its ticket [#15010](https://bugs.scummvm.org/ticket/15010) was closed because the game is mTropolis, not Director.

## Downloads that end early (26 December 2026)

- Symptom: A download that ended early (a 200 or 206 with too few bytes, or a broken connection) was not asked for again by itself. The port stopped with an error, asked the player or used the short data. Servers that limit requests cause this: Chromium joins a cached piece with a refused one and reports no error.
- Correction: Too few bytes now count as a refusal: all downloads wait 1, 2, 4, 8, 16 and 30 seconds (or as long as Retry-After asks) and the file is asked for again, past the browser's cache. The player is asked only after the last attempt. Synchronous reads add `retry=...` to the address, because they cannot pass the cache in every browser.
- Check: `node tools/check-short-answers.mjs [chromium|firefox|webkit]` runs the port's own download functions against a local server that cuts the first one or three answers. Passed in Playwright Chromium, Firefox and WebKit.
- In the game: The `cold` case of `tools/check-request-limit.mjs` passed with four data answers cut in half (local server, Chromium).
- Second round, start-up files: The first check used one data file only and missed this. Files shorter than announced and an unreadable file list are asked for again. Check: the first answer of every whole data file was cut half-way without a length, or refused with 429 or 503 (Chromium), or the connection was broken (Chromium and Firefox). The port asked for each again by itself and started. Cut answers were tested in Playwright Chromium, Firefox and WebKit. Local server. Android was not tested.
- Released in 1.0.1 on 27 December 2026.
- Desktop packages of 1.0.1: The Linux app started and played under Xvfb. The Windows installer and zip started, played and kept the save after a restart (Wine 11.23, fresh prefixes, first screen photographed without input). Native Windows and the macOS packages were not started by hand.
- Website update to 1.0.1, on a local copy of the live site in Chromium: Passed.
- Two checks were corrected. `tools/check-upgrade.mjs` still looked for file names of 0.1.0, and `tools/check-wine-play.mjs` could connect too early and then never find the game.
