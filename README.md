# Godot Studio

Build, inspect and playtest Godot games inside **Pi Roam**. Work in a live scene with the **real Godot engine** in the center, the scene tree and Inspector on the left, and a coding agent on the right. The result is a regular Godot project you can open in the desktop editor.

**Alpha** · Godot 4.7.2 · Pi Roam 1.12 · WebAssembly + WebGL 2 · No MCP server required

[Get started](#get-started) · [Player routes](#watch-a-player-route) · [Review and Auto](#choose-what-gets-written) · [Assets](#place-assets-in-a-scene) · [Examples](#playable-examples)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/gallery/inspect-dark.png">
  <img src="docs/gallery/inspect.png" alt="Night Ferry in Inspect mode. The selected ferry has a move gizmo in the harbor, transform controls on the left and an unsent quote on the right.">
</picture>

*Night Ferry, a 3D scene with a 2D HUD. Selecting the boat is local. The quote on the right is a preview, not a sent message.*

## What's new

| Feature | What you can do |
| --- | --- |
| [Player routes](docs/player-routes.md) | Hold up to three keys together until the game reaches a target, then release them and verify the outcome. |
| [Task progress](docs/task-runs.md) | See which files changed, which draft was tested and how much sharing time remains. Keep the draft across an explicit renewal. |
| [Tested Auto](docs/tested-auto.md) | Optionally authorize one write after a fresh playtest of the exact draft. Inspect the receipt and undo the write. |
| [Project versions](#save-a-version-or-switch-to-godot) | Compare saved files, recover a ZIP and inspect changes made in the desktop editor before reloading. |
| [Asset placement](#place-assets-in-a-scene) | Preview and place PNG sprites, WAV effects and static OBJ meshes. Drag existing assets into a scene without copying them. |
| [Visual changes](#turn-a-visual-edit-into-a-code-change) | Adjust a running scene, revert individual properties and quote only the changes you want to keep. |

## Watch a player route

Open [Night Ferry](examples/night-ferry) and try this brief with the agent:

> First show that the ferry can't cross without a pass. Collect the gold pass, open the barrier, reach the teal dock and verify that restart restores the level. Make the ferry a little faster and repeat the same checks.

In the [browser test](test/route-probe.mjs), the first crossing **failed** at the locked barrier. A 21-step route then passed twice, first at the original speed and again after changing the speed from 4.2 to 5.3. The boat moved through normal Godot input events. A scripted worker drove the test; no model call or game-state shortcut was involved.

![Night Ferry after a successful crossing. The gate and pass are gone, the ferry is at the teal dock and the HUD reads Ferry home.](docs/gallery/route.png)

A route runs locally in a fresh Godot Web instance. The agent can check a node's position, visibility, existence or text. A failed check or timed-out movement stops the route. With separate image permission, you can also compare up to three game frames from explicit checks.

![Three real Godot frames from Orbit Post: before pickup, after delivery and after restart.](docs/gallery/compare.png)

*Orbit Post: the score goes from 0 to 100 and back to 0. A passing assertion alone would not tell you whether the ship was visible.*

## Turn a visual edit into a code change

1. In **Inspect**, select a node in the viewport or scene tree. Drag a handle to move it, or change position, rotation, scale, visibility or a supported tint in the Inspector.
2. Open **Changes**. Revert one property or select the edits you want to keep. Preview the quote, add it to a draft and send it when ready.
3. In a project conversation, share the relevant sources and ask the agent to stage a change. Inspect the proposed scene and script edits. Temporary adjustments do not write to disk.

| Inspect temporary edits | Preview a multi-file proposal |
| --- | --- |
| ![Visual changes for a crystal, with the original and current position, rotation and tint.](docs/gallery/changes.png) | ![A six-file Orbit Post proposal with a passing playtest and the main scene diff.](docs/gallery/review.png) |

<details>
<summary>Combine scene nodes and assets in one request</summary>

Drag a card to the agent panel or choose **Quote**. Add a node from the Inspector. Reorder or remove references before adding them to your draft. Quoting an asset path grants no access to the file contents.

![Two asset paths and two scene nodes in an editable quote preview.](docs/gallery/references.png)

</details>

## Choose what gets written

**Review is the default.** The agent stages changes in memory. You can reject the proposal, inspect the diff or apply the bundle. Authorizing a playtest lets project code run in your browser. It does not authorize a disk write.

| In the agent panel | Next step |
| --- | --- |
| Project access off | **Review access** previews the files. Share only what you trust. |
| No changes to apply | There is no submitted proposal. A draft or chat message is not approval. |
| Files to review | **Review changes** → check the diff → **Apply N files**. |
| Saved to disk | **Reload scene** to run the new startup code, or **Undo** to review recovery. |

**Tested Auto is optional.** It can write **one unreviewed bundle**. The latest test must start after authorization, pass on the active scene and cover the exact changed files. It must include player input followed by a separate check. The saved game does not run again until you reopen it.

| Follow the work | Check the receipt |
| --- | --- |
| ![Task progress distinguishes an earlier failed test from the edited draft.](docs/gallery/task.png) | ![Auto receipt for a change from x=320 to x=208, with controls to undo or reopen.](docs/gallery/auto.png) |
| Source sharing starts at 15 minutes. Renew explicitly for up to 45 minutes total. Testing and Auto do not carry over. | Undo checks that the written files still match. The Auto receipt is held in memory for the granting login. |

[Task limits and renewal](docs/task-runs.md) · [Auto eligibility and Undo](docs/tested-auto.md) · [Playtest permissions](docs/playtest.md)

## Place assets in a scene

Browse the active scene's dependencies in **Assets**. Drag an existing card into the viewport or choose **Place in scene**. Adjust the suggested coordinates, review the node and apply the scene change. Reusing an asset does not duplicate the file.

![Dragging Crystal.obj from the asset shelf onto a 3D ground plane.](docs/gallery/scene-drop.png)

<details>
<summary>Browse dependencies and review a new PNG, WAV or OBJ</summary>

![Resource browser with scenes, scripts and colors from the selected script.](docs/gallery/assets.png)

**Import asset** previews a new file and the scene edit together. Apply writes both files. Reload separately to run the result.

| PNG sprite | WAV sound effect | OBJ mesh |
| --- | --- | --- |
| ![Sprite preview, destination and local position.](docs/gallery/png-review.png) | ![PCM waveform, stream details and optional audition.](docs/gallery/wav-review.png) | ![Rotatable preview of a faceted crystal and its placement.](docs/gallery/obj-review.png) |
| A static image on a 2D or 3D sprite. | A short PCM16 effect, with autoplay off. | A triangulated static mesh without external materials. |

</details>

## Save a version or switch to Godot

| Versions | Open in Godot |
| --- | --- |
| ![Comparison of two versions showing a changed main scene.](docs/gallery/versions.png) | ![Saved scene and settings changes detected before an explicit reload.](docs/gallery/native.png) |
| Review the files on disk and save a private version on your Pi server. Compare versions or recover a ZIP into a **new, empty folder**. | Open the project manually or use an [administrator-configured editor](roam/README.md#open-in-godot) on the Pi host. Save there, check the changes in Studio and confirm a reload. |

Versions exclude temporary Inspector edits and in-memory drafts. Reloading discards temporary edits. Studio does not synchronize unsaved desktop work.

## Get started

**In Pi Roam:** With the plugin installed and enabled, open **Home → Godot Studio**. Try the Relay Point demo, choose a trusted local `project.godot` or create a blank 2D or 3D project. Open a project session to work with the agent.

<details>
<summary>New project and viewport controls</summary>

![New game form with 2D, 3D and blank templates.](docs/gallery/projects-en.png)

- Use **Controls** for shortcuts and performance readings. The chat bubble switches project sessions.
- Orbit with the middle mouse button. Hold Shift to pan or use right mouse + WASD to fly in 3D.
- Double-click a scene-tree entry to frame it. Hold Ctrl or Command to snap a move, Shift for fine movement and Escape to cancel.
- Switch to **Play** for game controls. Return to **Inspect** to pause and examine the running scene.

</details>

**From source:** Use Node.js 26.15.1, npm and Godot 4.7.2 stable. Set `GODOT_BIN` if needed.

```sh
npm ci --ignore-scripts
npm run build
npm start
```

Open [localhost:4378](http://127.0.0.1:4378/) for the standalone demo. Building does not install the plugin. For the project library and native Pi sessions, install the built [`roam/` plugin](roam/README.md) in Pi Roam, enable it and apply the changes.

The build verifies the matching single-threaded Web template by SHA-256. If your network blocks HTTP range requests, place the official `templates/web_nothreads_release.zip` from the 4.7.2 export TPZ in `.cache/`.

## Playable examples

Open each folder directly in Godot. No Studio bridge is required.

| Game | Try it |
| --- | --- |
| [Night Ferry](examples/night-ferry) | Steer with the arrow keys, collect the pass, press E at the barrier and sail home. R restarts. |
| [Orbit Post](examples/orbit-post) · [ZIP](examples/orbit-post.zip) | Fly with the arrow keys, pick up the parcel and deliver it. The gallery uses an English HUD in a disposable copy. |
| [Lamp Route](examples/lamp-route) · [ZIP](examples/lamp-route.zip) | Unlock the gate and light the lighthouse. See [why the gameplay checks missed an invisible player](docs/lamp-route.md). |

![Orbit Post in Play mode with the delivery complete and the Victory node in the scene tree.](docs/gallery/play.png)

## Trust and limits

Open only trusted projects. Loading a scene executes game code, including `_ready()`. Browser isolation reduces exposure but cannot make untrusted code safe. Project sharing, execution, media access, game images and disk writes have separate controls. Review applies to the protected session, not external editors or other sessions.

Studio targets small Godot 4 text projects and WebGL 2. It does not replace the desktop renderer or support C#, native extensions, general-purpose asset import or live editor synchronization. A playtest verifies specific outcomes, not code safety or overall game quality. Windows browser tests do not establish macOS compatibility.

## Engineering notes

[Contributing and test commands](CONTRIBUTING.md) · [Decision log](docs/decisions.md) · [Project format](docs/projects.md) · [Scene performance](docs/scene-engine.md) · [Rendering experiments](lab/README.md)

[Frame sharing](docs/agent-frame.md) · [Script access](docs/source-review.md) · [Single-file Review](docs/review-editing.md) · [Multi-file Review](docs/project-review.md) · [Visual evidence](docs/visual-tests.md)

Built with [Godot Engine](https://godotengine.org/). See [Godot's MIT license and third-party notices](https://godotengine.org/license/) for generated builds.
