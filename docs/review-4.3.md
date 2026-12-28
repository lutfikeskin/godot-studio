# Godot Studio · Fixes after Phase 4.3

**R01–R12: All 12 issues were fixed and passed regression testing.** This report records the failures observed in the earlier version and the results after each fix. Tests ran on Windows with Godot 4.7.2, Pi’s bundled Node.js 26.15.1, temporary Pi servers, and headless Chrome. No tests wrote to real user projects.

## Opening the exported game in Godot

In the earlier version, a single `ext_resource` line could pair the path to `pilot.tscn` with the UID of `original.tscn`. The Web draft loaded the moving Pilot, but a clean Godot import loaded the old, stationary object. The new check rejected the mismatch before either a playtest or a bundle submission, leaving all three attempts available. Correcting the UID was a separate, visible draft edit in the test. The server does not rewrite UIDs automatically.

| Right Arrow held for 2.15 seconds | Studio | Clean Godot import from the downloaded ZIP |
|---|---|---|
| Before the fix, conflicting reference | x=600, `Victory` | x=96, no `Victory` |
| After the fix, same conflict | Playtest and submission rejected | Not applied |
| After correcting the reference | x=600, `Victory`, “Signal found!” | `pilot.tscn`, x=600, `Victory`, “Signal found!” |

A separate scenario specified the main scene by UID. The test went through Review → Apply → export source ZIP → extract to an empty folder → run Godot with `--headless --import` → resolve the main UID → instantiate. The test checked more than the import exit code: it verified that `z_main.tscn` instantiated `b.tscn` at x=9.

[Draft playtest](review-4.3-passed.png) · [Preview still open after selecting a SpinBox](review-4.3-spin.png)

## Acceptance criteria

| Finding | Fix and retest |
|---|---|
| R01 | Studio validates UIDs and paths together for text scenes and resources. A dependency query no longer marks a conflicting target as `resolved`. The check runs before draft playtests, `submit`, source ZIP export, and packaging the selected scene. `test/uid.test.mjs` and `test/review-play.mjs`. |
| R02 | The main UID must resolve to exactly one scene and stay with that scene. Tests rejected missing or changed headers, duplicate UIDs, and false matches in comments. A main scene specified by path still passed. `test/uid.test.mjs`. |
| R03 | Studio records the project directory’s device and file IDs in the initial snapshot and uses them for conflict checks and Undo. It refused to write even a creation-only bundle to a byte-identical copy. Tests also covered moving the directory during Apply and replacing the root while keeping the same file. `test/commit-review.test.mjs`. |
| R04 | Clicking the internal text field or arrows of a `SpinBox` selects the public `SpinBox` control. The scene stays open and the next selection works. Verified in Godot and in Pi’s browser UI. `test/scene.test.mjs` and `scripts/project-test.mjs`. |
| R05 | When local transform edits overlap, the last setting wins. Godot previously read a rotation of +57.29578° and Y=50. After the fix it read −45°, Y=−4, and a Y scale of 3. Line comments and script order were preserved. `test/scene-build.test.mjs`. |
| R06 | Studio checks engine diagnostics for an error prefix rather than the substring `error`. `WARNING: No errors detected` did not interrupt the test. A real parse error on line 2 produced `error`, zero speed at x=96 produced `failed`, and the fixed game produced `passed`. `test/trial.test.mjs` and browser tests. |
| R07 | Apply and Undo invalidate the proof of write access tied to the previous file identity. The approved snapshot remains readable, but the agent cannot use it for a second proposal. A new preview and approval are required. `test/review-desk.test.mjs`. |
| R08 | The Review lock is separate from eligibility to propose a single-script edit. Analysis remains available during Project Review, while a proposal or Undo record exists, and for read-only sources. The server and UI use the same eligibility information. `test/review-desk.test.mjs`. |
| R09 | Matching Windows path strings alone do not grant access. Studio verifies the local device and physical folder, then uses the canonical path recorded at launch for disk operations. Session access is tied to the session’s actual path. Tests covered case differences through the Pi worker and path separators and trailing slashes at the server layer where Pi’s contract permits them. `test/review-desk.test.mjs`. |
| R10 | When instances of the same `PackedScene` are nested, Studio no longer sends a child or parent a second time as a peer. Quotes and shared data contain no duplicates in either direction. `test/scene.test.mjs`. |
| R11 | Script changes that leave the tree’s structural revision unchanged now reach both the active index and any index being built. Switching from Play to Inspect discards the old index when needed. A subsequent search also verified the update for an off-screen node. Ordinary selections do not transfer the full tree. `test/outline.test.mjs` and `test/scene.test.mjs`. |
| R12 | The second scan in a single-script transaction excludes its own temporary directory and rechecks the previously verified target’s bytes and file identity. Undo succeeded with 2,048 entries. `test/commit-review.test.mjs`. |

## Rerun results

- `npm run lint` and `npm run check` passed. Test counts: `npm run test:library` 12, `test:transactions` 6, `test:workbench` 36, `test:playtest` 23, `test:scenes` 39, `test:display` 2, `test:agent` 7, `test:page` 1. **126 passed, 0 failed, 0 skipped.**
- In a separate 121-second Pi worker rerun, the pending proposal was canceled, but the session lock stayed in effect until the user exited Review. This run is not included in the total.
- Git Bash: `STUDIO_TRIAL=1 npm run test:projects` · `STUDIO_REVIEW_FIXES=1 STUDIO_TRIAL=1 ONLY_WORKBENCH=1 npm run test:projects` · `STUDIO_ORBIT=1 STUDIO_TRIAL=1 ONLY_WORKBENCH=1 npm run test:projects`. The additional delivery/restart scenario, navigation between screens, Apply, and Undo passed.
- `npm run test:viewport` and `test:tree` passed. On an RTX 3060 Ti, with 50 selections per tree size, p50/p95 was 10.5/14.7 ms for 2,000 nodes and 10.5/14.6 ms for 10,000 nodes. The DOM contained at most 48 rows. These times measure when the selected row and Inspector updated in the DOM, not physical input latency.

## Limits

UID checks cover supported plain-text `.tscn` and `.tres` headers and static paths. Studio does not scan `.uid` sidecar files for scripts or shaders. The Web instance lacks the editor’s UID cache, so Godot may warn even when it opens the correct scene by path. That’s why the tests also include a clean local import.

Studio checks for concurrent external changes at several points during file operations, but the operations are not atomic at the OS level. If the project root moves during an operation, Studio reports recovery information rather than attempting cleanup through the replacement folder. Neither macOS nor real users’ games were tested.
