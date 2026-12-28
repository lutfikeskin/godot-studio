# Developer pass · from Home to a standalone Godot project

**Baseline:** `fdf6f1a` (Phase 6.1). We drove the UI before editing production code. These were interactive sessions in headless Chromium with the real Godot 4.7.2 WebGL runtime, an isolated Pi server, a fresh owner profile and disposable folders on Windows. Actions included pointer movement, keyboard navigation, camera use, reading screenshots, making decisions and trying recovery paths. This was not a survey of human developers, a test of every Pi preference or a macOS run.

## What we actually tried

1. **Home → Godot Studio → İlk Liman.** Try a missing project, invalid name, back navigation, Enter and explicit trust. Create a 2D Bay starter. Click Pilot in the game; edit X 320 → 390 with Enter and Y 180 → 135 with Tab. Undo twice. Pan, zoom, reset, select Sail, collapse the tree, search and return to Pilot.
2. **Work with a session.** Quote Pilot before creating a project session, bind the preview, inspect the asset shelf, try to add the script, approve and revoke a single frame and then source, arm and exit Review, switch sessions, move in Play and reopen the scene. The initial quote survived insertion as an unsent Pi draft and was still present in its session after returning to the project.
3. **Kutup, a blank 2D project.** Inspect the two starter files and export. Enable Project Review, playtesting and then visual access. A test adapter acting as the worker staged the existing six-file [Orbit Post example](../examples/orbit-post/), not a new model-generated game. All owner actions were real button presses. No chat was sent. Two five-step runs checked Victory absent → ArrowRight → Victory present → R → Victory absent. Compare the actual three game frames and inspect every proposed file.
4. **Reject, retry, approve.** Rejection left only `main.tscn` and `project.godot`. The next run was refused until test consent was renewed, then refused again until the separate frame permission was restored. Apply the retested package, reopen, follow links from the scene to the pilot script, download the source ZIP and play to 100 points. Extract into an empty directory; compare all six game files byte for byte, import and run 80 frames with native Godot headless. Undo while looking at the added Pilot scene, reopen the original main scene and confirm two files remain.
5. **Independent paths.** One pass used Plato on laptop-sized viewports, moved Block and checked quote, undo, keyboard and reopen behavior. Another played [Lamp Route](lamp-route.md) and Orbit Post, checked a blocked gate, early delivery, objectives, reset and scene transitions, and tried opening individual resources. We also tried the built-in Relay Point demo. No live installation or existing user project was used for these experiments.

## What changed

| Observed problem | Decision and regression coverage |
| --- | --- |
| Enter did not create a game. A generic error did not explain `Kutup?Yolu`. | Both fields follow the button path. Block repeated, composing and concurrent submissions. Explain reserved names, invalid characters, whitespace and collisions. [Create probe](../test/create-probe.mjs). |
| Identical session labels obscured the destination. | Disambiguate **display** names only, including whitespace variants and the new-session sentinel. Keep the same label in the preview. Do not rename sessions. |
| Tab entered the canvas but never reached the drawer. Hidden controls could receive keys under a compact overlay. | Use native Tab traversal in Inspect. Escape returns to the camera toolbar. Preserve actual game keys after a Play click. Move focus out of a covered canvas, including on resize. [Focus probe](../test/focus-probe.mjs). |
| R followed immediately by Inspect sometimes left the game running. | A first fix accepted the previous run for 150 ms. That failed under load and was removed. The browser can request pause once more against the next **fresh** run. The bridge still rejects **every** stale command. Exercise four immediate resets and a case delaying only delivery of actual game packets by about 500 ms. [Reset probe](../test/reset-probe.mjs). |
| Play kept a moved Gate but discarded Undo. Some node quotes ended with an empty signal destination. | Preserve the axis-specific history within a run. Check identity, path and the axis value before undoing. Skip unnameable callbacks while retaining named signal links. [Native checks](../test/scene.test.mjs). |
| The preview prevented a second reference. Add, Undo and permission controls could be buried in nested scroll regions. | Combine local snapshots, separate the full-text editor from the small preview, make short-screen controls more compact and pin the active frame stop control. The native Pi transcript can still need scrolling, especially on very short screens. [Reference probe](../test/assets-probe.mjs). |

## Two isolation findings from independent review

- Pi could keep a released frame view alive for about 30 seconds. The old worker could still read the frame and approved script after the UI left Inspect. Disable that cache for the frame remote and explicitly retire the owned grant on view teardown, including pending actions. [Worker probe](../test/grant-probe.mjs) keeps the original worker reference through Play and a session switch. Reads must close within the probe’s one-second round-trip allowance. Reopening does not restore either permission; Review stays locked until the owner exits.
- On the test Windows volume, `k` and `K` are distinct directories even though JavaScript lowercases them to the same string. Never fold path components when matching a canonical project to the active composer. A structured grant also needs the approved launch, owner sign-in, local machine and physical directory identity. [Grant tests](../test/review-desk.test.mjs) cover collisions, stale launches and in-flight cancellation. These protections cannot recall content already delivered to a model or inserted into a draft.

## Reproduce

Use the [setup and safety notes](../CONTRIBUTING.md). The following runs use isolated Pi and headless Chromium. They do not require a configured model or a desktop recording.

```sh
STUDIO_UX=1 npm run test:projects
STUDIO_ASSET_TOUR=1 npm run test:projects
STUDIO_VISUALS=1 STUDIO_ORBIT=1 ONLY_WORKBENCH=1 npm run test:projects
STUDIO_TRIAL=1 npm run test:projects
```

The [gallery](../README.md) uses separate clean captures. It does not publish the exploratory screenshots, which can contain absolute paths, identifiers and unsent drafts.
