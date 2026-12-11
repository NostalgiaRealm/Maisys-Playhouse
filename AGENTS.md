# Working on Maisy's Playhouse

The 1999 CD stores its activities in an mTropolis project. This port statically recompiles the original Windows player, `Maisy.exe`, and six plug-ins into a single Wasm module. The player interprets the shipped `data.mfx` and `data2.mxx`. For an activity question, first trace the scene and modifier in the recovered project data. For an execution, drawing or sound problem, follow the corresponding player call into the host.

## Source and data map

| Location | Role |
|---|---|
| [original-game-decompiled/](original-game-decompiled/README.md) | Decompiled modules, Ghidra function lists, recovered authored content and the extracted disc used by the build. Its [LLM guide](original-game-decompiled/LLM_GUIDE.md) maps original functions and scenes. Preserve `Original/` and the extracted inputs. |
| [tools/recomp/build.py](tools/recomp/build.py) | Reads the native modules and function lists and emits `public/game/maisy.wasm`, metadata and the native-address map. [Recompiler notes](docs/recompiler.md) describe plug-in calls and replacements. |
| [source/host/runtime.js](source/host/runtime.js) | Connects the Wasm to the Windows services shared by the browser and Node harness. `vfs.js` serves the small project file whole and reads the large media file in ranges. `user32.js`, `gdi32.js` and `winmm.js` implement windows/input, indexed graphics and wave audio. Verify calling conventions against the original before changing an import binding. |
| [source/web/worker.js](source/web/worker.js) and [source/web/main.js](source/web/main.js) | The worker runs the original message loop. The page renders the shared 640×480 indexed stage, plays PCM, delivers input and handles saved state. Edit the page structure in `public/index.html`. |
| [tools/build.mjs](tools/build.mjs) and [tools/serve.mjs](tools/serve.mjs) | Assemble and serve the site with isolation headers and HTTP range requests. Regenerate `public/game/` and `dist/` after changes to their inputs. [Hosting](docs/hosting.md) describes the published environment. |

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
