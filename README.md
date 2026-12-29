# Godot Studio

Build, inspect and play Godot games inside Pi Roam. The **real Godot engine** renders the game. The scene tree, Inspector and project conversation sit beside it.

**Alpha · Godot 4.7.2 · Pi Roam 1.12 · No MCP server required**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/gallery/inspect-dark.png">
  <img alt="Relay Point in Inspect mode: scene tree, selected crystal, 3D viewport and quote preview" src="docs/gallery/inspect.png">
</picture>

*Select a node to inspect it locally. Preview a quote before adding it to a Pi draft. Selecting an object never sends a message.*

## Try it

If the plugin is installed and enabled, open **Godot Studio** from Pi Home. Building from source does not install it. Studio uses **English or Turkish** automatically. It follows Pi’s language setting, including the default **Browser language**. Other Pi languages use English in Studio. The standalone demo follows the browser’s preferred languages. See the [user guide](roam/README.md) for exact labels, controls and permission boundaries.

| English | Türkçe |
| --- | --- |
| ![New game in English](docs/gallery/projects-en.png) | ![The same new game form in Turkish, with the name preserved](docs/gallery/projects.png) |

Changing language does not restart the game or rewrite project names, scripts, game text, captured quotes or unsent messages.

- **Explore a 3D scene.** Open the Relay Point demo. Orbit with the middle mouse button, pan with Shift + middle mouse, or fly with right mouse + WASD. In Play, collect the crystal and press E at the gate. Return to Inspect without resetting the game.
- **Position an object.** In Inspect, drag the selected object’s center square or a colored axis. Hold Ctrl/⌘ to snap, Shift for fine movement, or press Escape to cancel. Double-click a tree entry to frame it. Undo and Redo work on temporary moves; they don’t write to disk.
- **Open a project.** Choose a trusted local Godot 4 folder or `project.godot`. Inspect 2D and 3D scenes, including HUD elements above a 3D world. Open a scripted node or a reusable scene and follow its dependencies.
- **Adjust appearance.** Select an object to edit its local rotation and scale or toggle its visibility. Select a supported drawing or mesh for a tint picker. Edits are temporary: inspecting a color neither updates the project nor shares it with the agent.
- **Review visual changes.** Open **Changes** in Inspect. Revert one property without rewinding other edits, or select the rows you want and preview them as one text quote. Only you can insert and send that draft. To persist an edit, ask for a proposal and review the actual diff before applying.
- **Build a game.** Start with a blank 2D or 3D project. Create a project conversation, enable Project Review and describe the game. The agent can stage multiple scripts and scenes in memory. Inspect the proposed files before applying them.
- **Test before writing.** Separately authorize a bounded playtest. A fresh Godot Web instance runs the draft, receives player inputs and reports observed values. A passing test is not approval to write files.
- **Play a route.** The agent can hold simultaneous movement keys until the game reaches an observable goal, release them and check what happened. Try the [Night Ferry example](docs/player-routes.md): collect a pass, open the barrier, sail home and restart.
- **Follow a longer task.** Open **Manage permission → Task progress** to see actual edits, changed files and tests by draft revision. Before time runs out, [renew source sharing](docs/task-runs.md) without discarding the draft. Testing and Auto must be off.
- **Let the agent apply one tested change.** Keep Review for manual approval, or separately enable [Tested Auto](docs/tested-auto.md) for the active scene. Auto can write unreviewed scripts. Read the receipt before reopening the saved scene. Undo restores the original files if they still match.

| Review a proposal | Play the result |
| --- | --- |
| ![Review dialog with a scene diff and controls to reject or apply a six-file proposal](docs/gallery/review.png) | ![Orbit Post after a successful delivery, with 100 points and the Victory node](docs/gallery/play.png) |
| Compare the proposed source and the evidence for that revision. | Fly with the arrow keys, pick up the parcel, deliver it and press R to restart. |

**Sample:** [Orbit Post — Yörünge Postası](examples/orbit-post/project.godot) · [Download the Godot source ZIP](examples/orbit-post.zip). Three scenes, three scripts and a standard project file. No Studio bridge required to open it in Godot.

### Browse the current scene’s resources

![Temporary changes to a crystal: world position, local rotation and surface tint](docs/gallery/changes.png)

![The scene's six local resources, with game.gd selected and a preview of its color palette](docs/gallery/assets.png)

Open **Assets** (Varlıklar) in Inspect to explore the scene’s packaged resources. Search, filter by type and preview declared colors and dependencies. Quoting a card creates a local reference, not source access.

### Save and compare project versions

Select a project or open it in Inspect. Choose **Versions → Review new version** to see which files on disk will be saved. Name it and confirm **Save version**. Compare versions by path and content hash. You can recover a saved ZIP from **Versions** on the project chooser even after moving the folder. Extract it into a **new, empty directory** before opening it in Godot.

[What a version contains](roam/README.md#versions--sürümler) · A version is a private copy on your Pi server, not an autosave. Temporary Inspector changes and unapproved drafts are not included.

![Two named versions compared by file, showing a changed main scene. The local folder is masked.](docs/gallery/versions.png)

### Open in Godot and check saved changes

In Inspect, use **Open in Godot or reload from disk** next to Versions. Open the same project manually, or confirm a recovery-mode launch if the Pi host has a [trusted editor configured](roam/README.md#open-in-godot). The desktop editor runs on the **Pi host**, not necessarily on your browser’s computer.

Save in Godot, then check the active scene in Studio. You can opt into a notification when you return to the window. **Reload from disk** requires confirmation: it runs the saved game again and clears temporary edits. Studio never merges unsaved work.

![A native save changed the scene and settings. Studio offers a separate reload; both local paths are masked.](docs/gallery/native.png)

### Place a PNG in a 2D or 3D scene

Choose **Import asset** in Inspect and pick a PNG. Set the sprite’s local position, then review the image, filename and scene text. **Apply to both files** creates one PNG and edits the scene. Reload the preview separately to run the result. [Supported media, Undo and permissions](roam/README.md#import-asset--varlık-ekle).

![Reviewing a new local sprite and the two files to be written; the example folder is masked](docs/gallery/png-review.png)

### Place a short sound effect

Choose a PCM16 WAV instead of an image. Review the waveform and stream details. **Listen** is optional and plays once at reduced volume. Apply creates a positioned `AudioStreamPlayer2D` or `AudioStreamPlayer3D` with autoplay off. Call its `play()` method from the game. Studio previews and trials mix silently; use the native editor to judge the sound.

![A two-second synthetic test effect under review, with local folder masked](docs/gallery/wav-review.png)

### Add a static 3D mesh

In a supported 3D scene, choose **Import asset** and select a small, triangulated OBJ. Drag the preview or use the arrow keys to examine its shape. Apply adds a `MeshInstance3D` at the reviewed local coordinates. The [supported OBJ subset](roam/README.md#static-obj-files) excludes textures, materials, animation and external files.

![Reviewing an original faceted crystal before placing it in a 3D scene, with the local path masked](docs/gallery/obj-review.png)

### Reuse an asset in the scene

Drag a PNG, WAV or OBJ card from **Assets** onto the Inspect viewport. The position comes from the game camera and canvas in 2D or the local ground plane in 3D. Prefer the keyboard? Select the card and choose **Place in scene**. Adjust the coordinates and review the new node. **Apply to scene** writes just the scene, without copying the asset. [Placement limits and Undo](roam/README.md#place-in-scene--sahneye-yerleştir).

![Dragging an existing crystal from the shelf to the 3D viewport, with the local ground plane indicated](docs/gallery/scene-drop.png)

### Combine references in one task

Drag a card onto the agent panel or use **Quote** (Alıntıla). Add a second asset and quote a node in the Inspector. **Edit** (Düzenle) lets you check the destination and the exact text, reorder references or remove them. **Add to draft** (Taslağa ekle) inserts one unsent draft, not a file attachment or permission. See the [developer walkthrough and regression checks](docs/developer-pass.md).

![Two asset paths and two scene nodes in one local quote preview, with reorder and remove buttons](docs/gallery/references.png)

### Compare real playtest frames

![Orbit Post before delivery, at the station and after restart, from one isolated Godot playtest](docs/gallery/compare.png)

Image sharing is a separate, optional permission. Pick up to three checks per run and inspect the actual game viewport beside the agent. No desktop capture. A passing check does not mean the layout looks right.

### Lamp Route · a visual regression case

![Keeper at the locked gate in Lamp Route](docs/lamp-route/after-gate.png)

[Download Lamp Route](examples/lamp-route.zip) or open [its Godot project](examples/lamp-route/project.godot). Find the key, unlock the gate and light the lighthouse. [See how an invisible character passed every gameplay assertion](docs/lamp-route.md) and what the visual test caught.

## Run the standalone demo

Use Godot **4.7.2 stable**, Node.js **26.15.1** and npm. Set `GODOT_BIN` if the engine is not at the expected path. Set `CHROMIUM_BIN` for browser checks if necessary.

```sh
npm ci --ignore-scripts
npm run build
npm start
```

Open [localhost:4378](http://127.0.0.1:4378/). The standalone demo supports selection, temporary transforms and copying quotes. For the project library and native agent sessions, install the built [`roam/` plugin](roam/README.md) as a local plugin in Pi Roam, enable it and apply the changes. Check that Godot Studio appears on Home.

The build exports a temporary copy of the demo. It downloads only the matching single-threaded Web template via an HTTP range request and checks its SHA-256 digest. If your network does not support ranges, place the official `templates/web_nothreads_release.zip` from the 4.7.2 export TPZ in `.cache/`. Generated engine files are not tracked.

## Trust and limits

Use trusted projects only. Opening a scene runs project code, including `_ready()`. An isolated browser frame reduces exposure but cannot make untrusted code safe. Sharing scene metadata, sharing a script, sharing the project, running drafts, sharing game images and approving disk edits are separate actions. Review constrains new tool calls in the protected session, not other sessions or external editors. Undo receipts are kept in server memory.

The current scope is small Godot 4 text projects with static PNGs, short PCM16 WAV effects and small static OBJ meshes. The Web target uses WebGL 2, not the desktop Forward+ renderer. C#, native extensions, general asset import, full editor synchronization and general-purpose automation are not supported. Windows browser tests do not establish macOS compatibility. Player tests check specific outcomes, not overall game quality.

## Engineering notes

- [Development workflow, test commands and gallery refresh](CONTRIBUTING.md) · [Decision log](docs/decisions.md)
- [Projects](docs/projects.md) · [Scene tree and performance](docs/scene-engine.md) · [Rendering experiments](lab/README.md)
- [Frame sharing](docs/agent-frame.md) · [Script access](docs/source-review.md) · [Single-file Review](docs/review-editing.md)
- [Multi-file projects](docs/project-review.md) · [Agent playtests](docs/playtest.md) · [Visual evidence](docs/visual-tests.md)
- [Initial code review](docs/review-0.2.md) · [Regression fixes R01–R12](docs/review-4.3.md)

Built with [Godot Engine](https://godotengine.org/). See [Godot’s MIT license and third-party notices](https://godotengine.org/license/) for the engine included in generated builds.
