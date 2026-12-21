# Plan and status

Updated 2026-12-21.

## Done

1. **Decompilation phase** (`original-game-decompiled/`): 17 unique code-bearing files inventoried; all analysed with Ghidra (15,140 real functions, 15,138 with pseudocode, 2 heuristic fragments assembly-only and explained); `data.mfx` and `data2.mxx` parsed byte for byte (32,925 objects, 4,507 Miniscript programs disassembled, all media extracted); README, LLM_GUIDE, COVERAGE_REPORT written. Completed before any port work.
2. **Recompiler** (`tools/recomp/`): A2's recompiler adapted to seven modules in one relocated address space; 9,943 of 10,031 functions lifted (the count includes the C++ exception funclets and continuation entries added in the second pass); the 88 others are unreachable CRT math internals.
3. **Host layer** (`source/host/`): KERNEL32, USER32 (windows, MDI, hooks, messages, input), GDI32 (8-bit palette display, DIB blits, regions, text), WINMM (waveOut, mmio), profile/registry, virtual drives with range reads, C++ exception unwinding (`eh.js`). All 486 imports bound, plus 87 exception guards.
4. **Viability proof**, in the Messy Room activity: original data loaded through the recompiled player, plug-ins initialised, scene shown, real clicks processed by original logic, PCM sound produced, worker yields and resumes in Chromium.
5. **Browser page** (`source/web/`): worker game thread, canvas presenter, pointer/touch/keyboard/controller input, Web Audio, settings (resolution, render scale, smoothing, volume, hover mode), pause on hidden tab, persistence, print hand-off, service-worker isolation fallback.
6. **Documentation**: this file, README, `docs/*`.
7. **Source published** (2026-11-11, commit `57b2f13`): <https://github.com/NostalgiaRealm/Maisys-Playhouse> and <https://gitlab.com/Nostalgia_Realm/Maisys-Playhouse>, both public, same commit verified on each host. `data2.mxx` is stored in three pieces (`large-files/`).
8. **Website published** (2026-11-11): <https://games.nostalgiarealm.com/maisysplayhouse/>, verified live (`docs/hosting.md`). Updates: `tools/deploy-website.sh`.
9. **Second pass published** (2026-11-11, commit `b1a51c5`): pushed to both hosts and deployed; Coloring and its print hand-off checked on the live site.
10. **Housekeeping** (2026-12-04): the 900 MB of scratch runs in `tools/out/` deleted; the screenshots the docs cite kept in `docs/evidence/validation/`.
12. **Release 1.0.0** (2026-12-21): desktop apps (Electron) for Windows, Linux and macOS; packed data (download about 58 % smaller); one download gate for request limits; versioned website layout for updates; 44 px toolbar; Settings pauses. Tested to the shared testing scope: [docs/functional-parity.md](docs/functional-parity.md); notes: [docs/releases/1.0.0.md](docs/releases/1.0.0.md).
11. **Memory check** (2026-12-10): 3 h and 12 h soak tours through every activity; heap use stays under 11 MB of 168 MB; one host-side leak (a default bitmap per memory DC) fixed. `docs/validation.md`, Memory.

## Dropped by the owner

- Optimising to 30 FPS under mobile emulation (cancelled 2026-11-11: "it won't need optimization"). The slow-CPU measurement itself is part of the 2026-12-20 testing scope again; results in `docs/functional-parity.md`.

## Second pass (2026-11-11): parity gaps and play-through

- **C++ exceptions**: implemented with the original frames, tables and funclets (`docs/recompiler.md`); tested with a real MFC throw.
- **Dialogs**: implemented (real windows, page overlay); tested with the original "insert the disk" prompt.
- **Printing**: was broken (the Bitmap plug-in needs the default printer's DEVMODE from `PrintDlgA`); fixed; a printed page was produced from Gingerbread and from Coloring.
- **Threads**: nothing to fix; no code path creates one (evidence in `docs/recompiler.md`).
- **Fonts**: no text is visible in normal play (the only non-debug text labels hide themselves on Scene Started; 4 text calls in a whole session, all in the black-covered start-up scene). Left as browser-font approximations.
- **Play-through**: all 7 activities at all 3 levels and the three rooms, two seeds, 5-7 minutes each of scripted random clicks and drags (`tools/play-all.sh`), plus targeted runs: Gingerbread puzzle completed to the decorating stage and printed, Coloring printed, level change, quit with save, restore of level 3 on the next start. No crash, stop or unimplemented call.

## Not verified

Not required by the testing scope (2026-12-20) and not done: completing every activity to its reward at every level (the Messy Room at levels 1 and 3, Gingerbread's puzzle, Dressing Up level 1 and several Hide and Seek rounds were seen through); audio by ear; text appearance; controller; hover mode; a real phone; the macOS apps on a Mac; comparison with the original on Windows.

## Known gaps in the host

- Structured exceptions (SEH) and worker threads are not supported; neither is used.
- Fonts are browser approximations.
- Edit/list/combo controls in dialogs are not shown.

## Not planned

- **No skip for spoken lines** (shared port rule: E, Square/X or a tap skips a line). The title has no skip key and its activities take no input while a line plays, as authored. A skip would have to end the line inside the recompiled player (`docs/functional-parity.md`, Differences found). Rick decided on 2026-12-21 to leave it as authored.

## Next actions

1. If wanted: listen to the audio and compare timing and look with the original under Windows 95 (86Box or the Win98 VM).
