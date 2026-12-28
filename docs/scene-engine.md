# Phase 3.2 · Godot Studio scene tree

This change affects how data flows between Inspect and the running scene, not how Godot renders it. Relay Point still uses its small, fixed demo protocol. Project previews use Godot 4.7.2 Web / WebGL 2, a sandboxed iframe, and a `MessagePort`. There's no external agent service or MCP.

## What changed?

- **Initial response:** Godot returns the root, the first page, and details for the selected target, if any. Trees with 64 nodes or fewer can fit in one response. A click no longer triggers a full scan of a large tree. Production code doesn't call `Probe.snapshot`. The old 2,000-node limit applies only to the legacy benchmark and fixture code.
- **Paging:** [`bridge/outline.gd`](../bridge/outline.gd) returns pages of 48 nodes, each with its sibling index and actual child count. IDs are strings. Selecting a node fetches its ancestors, the page containing it, and its first page of children.
- **Search:** Godot tracks scene instance roots and builds the search order independently of the visible branch, with a budget of about 1 ms or 240 records per frame. The first search also requests batches of up to 128 records. Godot budgets about 1.1 ms to generate each batch, excluding JSON, transport, and JavaScript. The index holds up to 20,000 entries. The UI waits for the search to finish before reporting no matches (**Bu aramayla eşleşen düğüm yok.**). For larger trees, it explicitly says that only the first 20,000 nodes were searched (**İlk 20.000 düğüm arandı.**). Frequent structural changes can restart the scan.
- **Updates:** Godot flags additions, removals, renames, and changes to child order in watched branches. It batches changes for redraw and limits background refreshes to 4 Hz. When a branch revision changes, the cache drops its stale descendants. If the root changes, a path is unknown, several branches are invalidated, or a packet is missing, Studio requests only the minimal initial state again. Transform changes alone don't rebuild the tree. In Inspect, if the selected node's details change, Godot sends just that record at up to 4 Hz.
- **Cache:** [`roam/outline.ts`](../roam/outline.ts) maintains a separate stream per iframe. It checks packet order, run, revision, ID, path, and record format, and discards stale packets. When the browsing cache exceeds 1,536 rows, it evicts older entries while keeping the most recent 960 rows, the selected node, and the necessary ancestors. The search index stays separate from the normal row layout. Studio doesn't create a DOM element for every cached node.
- **Tree view:** [`roam/node-tree.tsx`](../roam/node-tree.tsx) renders at most 48 rows, with spacers above and below and placeholders for missing ranges. Scrolling, keyboard navigation, selection, and the ancestor path all use the same order. The child menu is paginated too.
- **Quotes:** The Quote action (**Alıntıla**) captures data from Godot, not from the visible rows. In the frame that handles the request, Godot reads the target, its ancestors, its first 12 children, and up to 4 corresponding nodes in other instances of the same scene. It checks at most 64 instance roots and flags partial results when necessary. Sharing this subset with an agent requires separate permission and is limited to 18 records and 48,000 characters. Nothing is sent to chat or shared automatically.
- **Physics timing:** While the game is paused in Inspect, Studio temporarily raises the default physics rate from 60 Hz to 120 Hz. This shortens the wait for selection while keeping physics queries within a safe physics tick. Studio restores the rate before Play and preserves custom rates and changes made by scripts. Scripts that run while paused may notice the difference. Scene loading and resource type restrictions still apply. Paths are limited to 128 levels and 1,024 characters.

## Measurements in Pi

Run `npm run build`, then `npm run test:tree` with Pi's Node 26. Optionally append `-- <candidate-plugin-directory>`. The test used a temporary project copy, a real Pi test server, and headless Chrome with a 1496 × 950 viewport and ANGLE D3D11 on an RTX 3060 Ti. The scene mixed `Node` and `Node2D` nodes, with a branch 30 levels deep and two collision targets at the end of the list.

Playwright alternated mouse clicks between the two targets. Each tree size had two independent runs of 50 measured clicks, with two warm-up clicks per run. Timing started at `pointerdown` in the iframe and ended when a `MutationObserver` in the main document saw that **both the selected row and the Inspector path** matched the target. We accounted for the two documents' different time origins. Each click also had separate checks for row visibility, ID, path, X coordinate, and two children. Percentiles use the nearest-rank method. [Raw data](scene-engine.json)

| Nodes | Clicks | p50 | p95 | Maximum | Wrong targets |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2,000 | 100 | 11.2 ms | 17.3 ms | 25.3 ms | 0 |
| 10,000 | 100 | 10.7 ms | 16.9 ms | 24.5 ms | 0 |

With the same new architecture but before the Inspect physics rate change, a single run of 50 clicks per size gave p50 / p95 values of 14.2 / 27.4 ms at 2,000 nodes and 16.5 / 25.2 ms at 10,000. The [earlier lab study](tree-study.md) reported a 136 ms median for the old full-scene approach, but timing stopped at the tree row alone. The experiments aren't directly comparable. The original Lens, tree, styles, and row layout are preserved in [`lab/tree-study/reference/`](../lab/tree-study/reference/). We reran `native`, `web`, and `clicks` with fewer repetitions.

In the candidate runs, p95 `requestAnimationFrame` intervals in the iframe ranged from 10.2 to 12.6 ms. Jumping to row 900 in the UI and locating it took 44–119 ms. A first search before the index was ready, a Turkish case-matching check, and a deep path lookup together took 165–257 ms at 2,000 nodes and 906–923 ms at 10,000. Both the row jump and search timings include Playwright waits.

Opening the first scene from a cold start and getting the total node count took 6.2–7.5 s. Switching to the next scene on the same Pi instance took 1.7–1.9 s. These figures don't support a load-time comparison between tree sizes. We didn't measure sustained FPS while scrolling or physical input-to-display latency. We didn't test a demanding real game, a 100,000-node tree, or macOS.

## Regression checks

`npm run test:scenes` exercises Lens in headless Godot with 2D and 3D scenes. It covers refreshes, reordering, reparenting, renaming, a new ID at the same path, undo, stale paths and revisions, physics timing, an off-screen counterpart in another instance, and quote limits. TypeScript tests cover packet loss, row ranges, selection, and caching.

Other checks: `test:projects`, `test:agent`, `test:page`, `test:viewport`, `test:library`, `test:display`, `check`, `lint`. No tests ran on users' games.
