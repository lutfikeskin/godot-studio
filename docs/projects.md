# Projects · 0.2 · Verification

![Project library](projects-home.png)
![Inspect after Play in a 2D scene](projects-2d.png)
![Selection in the 3D starter scene](projects-3d.png)
![Draft in a separate Pi project session](projects-session.png)

## How it works

1. `roam/project-view.tsx` reads the Pi projects the user can access and their fixed folder settings. It doesn’t search the disk for games unless the user selects a location. Browser history doesn’t grant access. Studio uses a visible Pi project that matches both the device and the folder. If none matches, Studio notifies the user and creates a private Pi project for that folder.
2. `roam/library.ts` checks folders and scenes for the signed-in Pi owner. It writes only when creating a new game. It never adds files to an existing project or runs commands. It reads local files without modifying them, skips hidden files, the import cache and nested projects, and packs resources into a ZIP in memory. See the [plugin guide](../roam/README.md) for supported files, limits and compatibility.
3. `roam/isolated.ts` and `frame/isolated.js` enforce sandboxing at both the iframe and HTTP levels. The HTML includes the fixed Godot JavaScript loader and startup code, but no project data. The parent page fetches the engine from Pi’s single-use URL. It transfers the WASM and temporary ZIP only through the expected iframe’s `MessagePort`. There’s no URL for the local project. A Content Security Policy (CSP) restricts network access. Open only projects you trust.
4. Studio attaches `bridge/scene_probe.gd` and `bridge/lens.gd` in memory, not in the game folder. Picking uses a 2D physics query, a ray from the 3D camera, or Godot GUI hit testing. The bridge reports a run ID and string IDs that preserve integer precision, along with the scene resource, instance root, scripts, signals, UI bounds, visibility and positions. The scene excludes the temporary camera and marker overlay. Edits apply only to the selected object in the current run. The Inspector doesn’t write during Play. A quote is a text snapshot, not a live reference.
5. The game and the Pi session have separate lifecycles. Switching sessions doesn’t restart the game. Studio uses Pi’s own message composer through `SessionFrame` and `StartComposer`.

## Scene tree

![Nested node and selection marker in the demo](tree-relay.png)
![Two consoles from the same resource, with the Shell node selected on the right console](tree-station.png)

- Studio builds the tree from each node’s runtime ID and its immediate parent’s path, not its name or scene owner. Selecting an object in the scene expands its ancestors in the tree. The arrow toggles a branch without changing the selection. Search shows matches with their ancestors. Clearing the search restores the previous view. Use the breadcrumbs to move up or the Inspector to select a direct child.
- In the sample projects, Studio batches Godot tree changes into at most four automatic refreshes per second. Selections and edits still get an immediate response. In the test, player input added `TideFlag` during Play and the node appeared in the tree. Removing it while it was selected also cleared the Inspector’s stale selection.
- Relay Point sends the actual node tree on first load. Later messages update only interactive objects and the selected node. You can also inspect nodes created by code, but the demo limits position edits to the main playable objects.
- A quote includes the direct child count, the names, types and scripts of up to 12 children, the nearest script up the parent chain, and paths to corresponding nodes in other instances. Studio builds the quote on demand. It doesn’t send it automatically or grant the agent ongoing access to live data.

## Isolated test results

These runs used Windows, Godot 4.7.2, Pi Roam 1.12.0 and a clean headless Chrome profile. No personal projects were opened and no requests were sent to a model.

| Command | What was verified |
| --- | --- |
| `npm run test:scenes` | 3 tests across two scenes running in Godot. After hiding the HUD, clicking the same spot selected the underlying 3D object. The tests also covered overlapping 2D objects and two instances of a shared resource. |
| `npm run test:library` | 7 tests covering hierarchy, instances and the child limit in quotes; creating games only in new folders without overwriting files; filesystem links and hidden paths; UIDs and Unicode; missing dependencies and size limits; sandboxing; invalid IDs and quotes. |
| `npm run test:projects` | Used a real temporary Pi instance and local project copies. No iframe appeared before consent. The sandbox had an opaque origin. Reusing a single-use URL or making an unsigned request returned HTTP 401 as expected. Checks covered 2D, 3D and HUD selection, quotes, two- and three-axis position edits, undo, switching views, adding a draft to a real Pi project session and restoring state after a refresh. Reopening a folder kept one history entry. Different folders with the same name had distinct IDs. The test created new 2D and 3D games and verified arrow-key movement and pausing. Source files were identical before and after. No page errors were captured. |
| `npm run test:page` / `npm run test:viewport` | Checked the Home card and the existing Relay Point workflow in Pi and in a standalone browser. |
| `npm run test:display` | 2 tests covering selection of the correct monitor for the visible Windows experiment and cancellation if it was missing. The checks for this release didn’t require a visible window. |
| `npm run build` / `npm run lint` / `npm run check` | Web build, Biome, TypeScript and Pi plugin validation. |

**Not verified:** macOS, large or asset-heavy games, reconnecting a moved project to its history at the new location, the first live model response in a session, persistent edits or editor synchronization. This phase didn’t cover autonomous playtesting by an agent. Use the Godot Editor instead of Studio if your project code has special requirements.
