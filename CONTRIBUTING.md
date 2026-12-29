# Development workflow

This repository is public. Use disposable examples in issues, screenshots and test logs. Check for credentials, personal paths and private project data before publishing. Use English for changesets, documentation, internal comments and review notes. Keep Studio controls and accessibility text in both English and Turkish. Preserve real game text, identifiers, code, engine output and frozen quotes. Use `useLanguage()` for display, not as an effect dependency or a React key for a game, grant or playtest. No worker or global language state. Work on one independently verifiable increment at a time.

## The phase loop

1. **Define the outcome.** Write a player-visible acceptance scenario, including a failure case. Record significant choices, rationale, scope and alternatives in [the decision log](docs/decisions.md). Prefer a reversible default when the tradeoff is unclear.
2. **Implement.** Keep the engine authoritative. Use public Pi plugin contracts. Never add a dependency on an MCP server. Separate observation, sharing, execution and file approval. A playtest must not write gameplay state or use test-only shortcuts.
3. **Test.** For bugs, first demonstrate failure on the previous version. Run focused tests, then the affected integration suites with disposable projects, a separate Pi test server and headless Chrome or Godot. Never use a person's real game as a fixture. Do not run the native window lab unattended.
4. **Review the diff independently.** Ask a fresh reviewer to inspect correctness, permissions, stale state, lifecycle, cleanup, performance and test coverage. Include evidence and file/line references. Verify findings against the code.
5. **Fix and recheck.** Add regression cases for confirmed issues. Rerun failed and affected checks; compare the new behavior with the original acceptance scenario. Performance changes need measurements. Do not skip a failed gate or claim a visual check based solely on node values.
6. **Refresh the gallery** for a visible milestone. Keep dated or phase-specific test evidence separate from the current gallery. Update the scope and limits in the docs.
7. **Open a pull request.** Use a feature branch, never a direct push to main. Inspect `git diff --check`, the staged file list and the diff. No secrets, local configuration, downloaded engines or caches. Commit a coherent change; when authorized, push without force and verify the remote hash. Wait for CI and independent review on that exact head; a missing check or review is not a pass. Address findings, rerun checks and wait for review of the new head. An installation is a separate operation: stage a candidate, verify its file list and hashes, back up the prior release, reload only Studio, then verify health. Never interrupt unrelated sessions.
8. **Continue or stop.** Record the revision, checks, known gaps and next step. Respect the active goal's time/turn limits. Do not expand permissions, change repository visibility, purchase anything or silently discard uncommitted work.

## Test matrix

After [building](README.md#get-started), run the applicable commands from the root:

| Command | Coverage |
| --- | --- |
| `npm run lint` · `npm run check` | Biome, TypeScript and Pi plugin validation |
| `npm run test:library` · `npm run test:transactions` | Source packaging, file identity and single-file rollback |
| `npm run test:workbench` · `npm run test:playtest` | Scene composition, UID resolution, clean import, draft tests and input |
| `npm run test:scenes` · `npm run test:tree` | Native selection, hierarchy, search, end-to-end selection timing and [Inspector feasibility checks](lab/README.md#smart-inspector-feasibility) |
| `npm run test:visual` | WebGL: precise post-draw observation and idle/physics input edges after readback |
| `npm run test:agent` | Native Pi worker, scripted model, real permission and session checks |
| `npm run test:page` · `npm run test:projects` | Pi Home, project lifecycle, composer, review, export and undo |
| `npm run test:relay-boot` | Real Relay Point startup after a 31-second response delay and streaming rejection, plus simulated WebGL, download and WebAssembly failures. Requires a fresh Web build. |
| `npm run test:language` | Bilingual Pi and standalone browser journeys, preference changes, preserved grants, quotes and drafts |
| `npm run test:png-files` · `npm run test:png` | PNG format, native texture and placement, two-file transactions, quota and permission checks; WebGL pixels, explicit reload, ZIP, Undo and a real draft trial |
| `npm run test:wav-files` | PCM validation, stream remaps, static dependency discovery, native players, import, Undo and mixed-media scope checks |
| `npm run test:wav-web` · `npm run test:wav` | Offline mixer in 2D/3D, input and completion, explicit Sample rejection; owner review, muted audition and cancellation, trial consent, ZIP and Undo |
| `npm run test:route` | Night Ferry in real WebGL: blocked route, 21-step playthrough, same route on an edited draft, three verified game images, Auto and file Undo. Use `STUDIO_ROUTE_GALLERY=1` for the final game-frame capture. |
| `npm run test:task-files` | Deterministic renewal deadlines, activity, races and private metadata. `test:auto-worker` also checks task renewal and expiry using isolated Pi. |
| `npm run test:task` | Real WebGL failure → edit → owner renewal → fresh opt-ins → pass → Undo. Set `STUDIO_TASK_GALLERY=1` to capture only the task details panel. |
| `npm run test:auto-desk` | Real disposable bundle transactions: arming, cancellation, exact receipt and Undo, peer saves during installation and scanner capacity. |
| `npm run test:auto-worker` | Real isolated Pi server with scripted worker, synthetic trial messages, multiple sign-ins and grant loss. This checks protocol, **not** gameplay. See the CI job for the source-only bridge fixture. |
| `npm run test:auto` | Real Godot WebGL game with player input, private quote, bilingual consent, failed and passing observations, automatic write, explicit reopen and disk Undo. Use `STUDIO_AUTO_GALLERY=1` to refresh the masked receipt capture. |
| `npm run test:native-files` | Fake process launcher, reviewed disk identities, concurrent confirmation and real headless native editor import + ResourceSaver round trip |
| `npm run test:native` · `npm run test:native-gate` | Invalid editor pin refusal with an inert four-byte fixture, held Enter, isolated WebGL preview, manual editor path, notification, stale refresh refusal, compact bilingual confirmation and scene list update |
| `npm run test:version-files` | Disk snapshot scope, portable paths, complete manifests, review races, change lists and digest-checked ZIP download |
| `npm run test:version-vault` · `npm run test:version-store` | Private Chord tables, quotas, simultaneous writes, Pi owner admission, restart and guarded deletion without the browser |
| `npm run test:versions` | Save from a scanned folder and from Inspect, compare versions, move the project, recover a byte-exact ZIP in a fresh directory and import and run it in native headless Godot |
| `npm run test:drop-files` · `npm run test:drop` | Camera and root projection, exact launch shelf, resource reuse, scene-only transactions; trusted drags, keyboard alternative, reload and Undo in both dimensions |
| `npm run test:obj-files` | Static mesh grammar and quotas, native import and placement, private ArrayMesh data, references, mixed trial consent, rollback and Undo |
| `npm run test:obj-web` · `npm run test:obj` | Compare native-imported and regenerated mesh renders, then review and rotate a crystal, place it and collect it through real player input |
| `npm run test:changes` | Local net changes, guarded revert, stale rows, selected-only frozen text and untouched drafts in isolated Pi |
| `npm run test:properties` | Local rotation, scale, visibility, rendered tint, shared undo and source preservation in both real starter games |
| `npm run test:move` | Real Inspect gestures on disposable 2D/3D starters, shortcuts, Play isolation, byte-identical sources |
| `npm run test:viewport` · `npm run test:display` | Standalone demo interaction and display selection logic |

Additional integration runs (POSIX shell or Git Bash):

```sh
STUDIO_TRIAL=1 npm run test:projects
STUDIO_LAMP=1 ONLY_WORKBENCH=1 npm run test:projects
STUDIO_ASSET_TOUR=1 npm run test:projects
STUDIO_UX=1 npm run test:projects
STUDIO_THEME=1 npm run test:projects
STUDIO_VISUALS=1 STUDIO_ORBIT=1 STUDIO_APPROVAL=1 ONLY_WORKBENCH=1 npm run test:projects
STUDIO_REVIEW_FIXES=1 STUDIO_TRIAL=1 ONLY_WORKBENCH=1 npm run test:projects
STUDIO_ORBIT=1 STUDIO_TRIAL=1 ONLY_WORKBENCH=1 npm run test:projects
STUDIO_VISUALS=1 ONLY_WORKBENCH=1 npm run test:projects
STUDIO_VISUALS=1 STUDIO_ORBIT=1 ONLY_WORKBENCH=1 npm run test:projects
STUDIO_VISUALS=1 STUDIO_ORBIT=1 STUDIO_LEAVE=1 ONLY_WORKBENCH=1 npm run test:projects
```

Use the theme and UX recipes separately; they start from different fixtures. The theme probe switches Pi's scheme attribute and temporarily remaps three semantic colors in a disposable browser page. It checks the selected node, focused text range, compact layout and actual Godot pixels. The approval probe exercises held Enter during permission revocation, a compact visual test behind an unsent quote and the separate confirmation for discarding Undo. Neither probe changes Pi preferences.

The test helper for Windows directory junctions is process-local. It does not patch the Pi installation. For a headless Pi benchmark only, use `npm run bench -- pi`. The full benchmark also opens native windows. See the [benchmark notes](docs/benchmark.md). Frame counters measure engine callbacks, not physical display latency.

## Updating the README screenshots

```sh
npm run gallery
# Inspect .cache/gallery/ locally.
npm run gallery -- --publish
git status --short --untracked-files=all -- docs/gallery
git diff --stat -- docs/gallery
```

The public README and all 18 current gallery captures use English. Check the entire image, including the game HUD, user-entered names, quotes, proposal summaries and file paths. Keep historical evidence outside this gallery.

- Run against a temporary Pi and disposable games only. The harness uses the real browser language listener, not a change to a user's Pi preferences. It creates quotes in English before they freeze and restores the test locale after capture. The application still supports both languages.
- Night Ferry supplies the light and dark Inspector views and the in-game arrival frame. Orbit Post uses an English HUD in the temporary draft. The drag fixture sets its own level caption. Leave the original example projects, regression data and production UI unchanged.
- Review the masks on the project folder, import previews, versions, editor dialog and Auto receipt. Never capture the desktop. Use only generated, nonmusical PCM signals for the sound-effect preview.
- The publish command checks the successful run's manifest and copies the exact PNGs you inspected. Check the diff again. Refresh for changes to the featured workflow or layout, not differences in timing or FPS.
