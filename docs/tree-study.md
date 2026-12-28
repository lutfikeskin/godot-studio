# Godot Studio · Scene tree and WebGPU study

**Recommendation: Keep React and the existing game viewer. Don't transfer the whole scene to inspect one node.** Treat rendering and object data transfer as separate decisions. This study used an isolated lab prototype. We didn't enable the new bridge in the installed plugin.

## What did we measure?

We ran the study on Windows with an RTX 3060 Ti, Godot 4.7.2 (`ed1daf0bf`), headless Chrome 159.0.8154.113, and Node 26.15.1. The web test used the existing single-threaded WASM template, an opaque-origin iframe with a Content Security Policy (CSP), a `MessagePort`, the production build of React, and Studio's `NodeTree` component. It excluded the Pi shell, chat, the Inspector form, and the rendering load of a real game. The temporary server listened only on `127.0.0.1`, and the browser used a temporary profile. No personal projects or live sessions were involved.

### 1. Browser click → selected row in the DOM

Playwright alternated clicks between two `Area2D` targets on the Godot canvas. Both were at the end of the tree. At 10,000 nodes, both fell beyond the product's 2,000-node limit at the time of the study. Godot received the input and ran the existing `Probe.pick` on the next physics tick. For every result, we checked the path, ID consistency, position, two children, and total sibling count.

The fast path reused the description returned by the hit test. The same packet included the target's two children and a 48-row window containing the target and its siblings. The reference implementation ran `Lens.publish`.

Each row below represents 50 clicks, with two warm-up clicks before each batch of 25. At 2,000 nodes, the order was full → fast → fast → full. Timing began when the iframe observed `pointerdown` and ended after a synchronous React update and layout read on the parent page. It excluded time in the browser's input queue before `pointerdown`, time for pixels to appear on the monitor, and Pi overhead outside the iframe. This wasn't a physical input-to-photon measurement.

| Total nodes | Method | DOM rows | Median | p95 | Maximum |
|---:|---|---:|---:|---:|---:|
| 2,000 | Full packet + existing tree | 2,000 | 136.0 ms | 154.2 ms | 183.1 ms |
| 2,000 | Target + window | 51 | 10.8 ms | 21.7 ms | 25.4 ms |
| 10,000 | Target + window | 51 | 10.8 ms | 20.2 ms | 23.9 ms |

At 2,000 nodes, the fast path cut median latency by a factor of 12.6. **The p95 still exceeded one frame at 60 Hz.** The UI alone didn't account for the improvement. Median time to reach React fell from 99.0 ms to 8.9 ms, while React and layout on the parent page went from 32.9 to 2.4 ms. Stage medians don't add up to the overall median.

In an earlier independent run, the last pages contained only 30 and 14 rows. At 2,000 nodes, the median fell from 145.1 to 10.2 ms. At 10,000, the fast path took 11.5 ms. For the results above, we deliberately filled the last window with 48 siblings. In the first pilot, the test harness mistook the return of focus for a command to create a scene. We fixed command parsing before recording data.

### 2. Separating data processing from UI work

This was **not a click test**. In a warmed-up browser, we measured from a request on the parent page to the tree's DOM update. We alternated between two objects and recorded 25 samples per method, excluding two initial warm-ups. The first page and, where applicable, the full tree were already loaded. On the fast path, we also verified that the details or rows belonged to the expected objects. The full and fast paths didn't return the same amount of data.

| Flat tree of 2,000 `Node2D` nodes | Median / p95 | Notes |
|---|---:|---|
| Full data, full tree | 133.4 / 164.6 ms | 628,880 ASCII bytes |
| Full data, render only 48 child rows + root | 104.3 / 119.6 ms | Read and validate all data before slicing |
| One node's details, redraw the cached full tree | 35.9 / 45.5 ms | 2,000 DOM rows |
| One node's details, use the cached window | 2.9 / 4.3 ms | 397 bytes, 49 rows |
| One node's details + 48 fresh rows in the same response | 3.3 / 4.8 ms | 3,417 bytes |
| Full data, JSON key sorting disabled | 131.0 / 151.4 ms | The underlying problem remained |

In a mixed scene of 2,000 nodes (2D, 3D, `Control`, scripts, and signals, with most branches collapsed), the first method took 121.7 ms. Limiting only the UI took 123.5 ms, and returning details plus 48 rows took 3.4 ms. Small differences don't establish a reliable ranking. At 10,000 nodes, the existing full path truncated the data, so a full-tree comparison wouldn't have been valid.

### 3. Where did the earlier 89 ms go?

We timed the existing `Lens.publish` and `Probe.snapshot` in the test package without changing production sources. In native headless Godot with 2,000 nodes in a flat tree, traversal and object descriptions took 31.45 ms, conversion to the bridge format 15.20 ms, JSON serialization 31.98 ms, and function return and cleanup of temporary data about 9.24 ms. The median total was **87.74 ms**, consistent with the earlier 88.87 ms. None of these stages involved React.

On the web, producing the same full packet and handing it to JavaScript took 99.4 ms. The stage timings were 31.5 ms for traversal, 14.7 ms for format conversion, 32.4 ms for JSON, 14.9 ms for handoff, and 6.6 ms for return. Handoff includes the `JSON.parse` and `postMessage` calls in JavaScript. Timer resolution makes web timings below 0.1 ms imprecise.

- With Godot's `var_to_bytes`, the full data set took a median of 65.0 ms on the web and occupied 1,076,356 bytes. This optimistic estimate **excludes binary transfer and decoding**. It's not an end-to-end transport comparison with JSON. In Godot 4.7.2, the `JavaScriptObject` call path doesn't convert a `PackedByteArray` directly to a JavaScript `ArrayBuffer`.
- Even a preorder array of the entire tree with only ID, name, type, and child count took 10.8 ms at 2,000 nodes and 42.4–45.0 ms at 10,000. Build it in chunks for initial load, search, and recovery, not on click.
- For 50 additions and 50 removals followed by one page read, median generation time on the web was 1.6 ms for a flat tree of 2,000 nodes and 2.0 ms for 10,000. This short synthetic burst left the final state unchanged. It doesn't predict performance under sustained changes.
- In the mixed scene, generating and delivering descriptions of a target, its parent, and its first 12 children took 1.0 ms at 2,000 nodes and 1.2 ms at 10,000. This excludes finding other scene instances, composing the text, and sending it to an agent.

## Technology choices

| Option | Assessment |
|---|---|
| Godot WebGL 2 + React + small, versioned responses | **First choice.** Reduces the work required. Keeps shared node data, the Inspector, and agent authorization separate. |
| Replace React with direct DOM updates, another UI library, or a custom WebGPU list | Could reduce UI time but wouldn't eliminate Godot's full packet. A GPU-rendered list would also need its own text, accessibility, focus, keyboard, and Pi theme support. |
| Render the Godot scene with WebGPU | Both the host page and the isolated iframe independently obtained a WebGPU adapter. But Godot 4.7.2's official web export uses Compatibility/WebGL 2. Switching to WebGPU isn't a settings change. This CPU bottleneck doesn't justify a separate renderer or fork. We didn't benchmark WebGPU. |
| Worker / `SharedArrayBuffer` | Could offload search or processing of static data later. It doesn't make it safe to traverse Godot's active `SceneTree` from a worker thread. The iframe's CSP specifies `worker-src 'none'`. Establish a need before changing security policies. |
| GDExtension, C++, or a custom WASM module | A strong candidate, but reduce the workload first. Web-specific builds, extra export settings, and isolation requirements weren't evaluated. |
| Native Godot + separate control channel | Keep this as an experimental option for compatibility needs such as Forward+. The same full scan still took 87.74 ms natively. The video path added latency in the [earlier 720p experiment](viewport-720p.md). |
| `.tscn` files alone or a static index | Useful for search and source matching, but can't replace the live engine for objects created or deleted at runtime. |

## Proposed design changes

1. **Keep Godot as the source of truth.** Return only the root, counts, and visible windows in the first response. Use `parentId` + `offset` + `limit` when expanding a branch or scrolling. On a mouse hit, reuse the description and a bounded path instead of rereading the whole scene or even the selected object. If the selection is in a collapsed branch, move the visible window to it.
2. **Separate the model from the view.** Keep a partial index keyed by ID in TypeScript. Render only visible rows plus a small buffer in React. Preserve row identity, keyboard navigation, focus, automatic expansion, and tree accessibility. Never identify a target by node name or row index. The prototype slices out a window but doesn't yet implement full virtual scrolling.
3. **Separate structure from live properties.** Flag affected branches on `node_added`, `node_removed`, and `node_renamed`. On expanded branches, also watch `child_order_changed`. Don't rescan inside a signal handler. Give Inspect and Play different update budgets. Use `tree_changed` only as a fallback: changing position alone didn't trigger it. Read the selection's position, visibility, and script information separately as needed. Godot rebuilds its child cache when necessary, so paging isn't guaranteed to take constant time.
4. **Recover safely.** Include the run, request sequence, and structure version in every response. Discard results from previous runs. On a sequence gap or version mismatch, fetch the affected branch again. Invalidate cached descendant paths after renames and moves. Before every write, recheck the current instance, path, and expected value. Keep IDs as strings. For long searches and matching instances of shared resources, build the index in chunks with a time budget. Distinguish “not found” from “not scanned yet.”
5. **Keep quotes separate and frozen.** Don't treat the visible page as the whole scene. When the user quotes a node, capture the target, its parent, and up to 12 children in one engine frame. Include up to 4 counterparts from the current index and flag incomplete results. Don't silently expand the preview later. Selecting a node must not expose data to the agent. Keep the existing explicit sharing permission.

## Limitations and next acceptance test

This experiment measured a proposed protocol. It didn't establish equivalent behavior for scrolling, search, very deep trees that change continuously, programmatic position changes, a large 3D game with raycasts, full Pi sessions, or macOS. Native and web builds both passed checks for renaming, reparenting, reordering, and deleting and recreating a node at the same path. The prototype didn't yet implement the full logic for applying incremental updates.

Before lifting the product's 2,000-node limit, repeat these measurements in Pi with a temporary project and pass the tests for incorrect selections and incomplete quotes. Proposed initial targets at both 2,000 and 10,000 nodes: click → selected row p95 < 25 ms and zero incorrect targets. Measure frame times and scrolling separately.

## Sources and reproduction

- [Godot 4.7 web export](https://docs.godotengine.org/en/4.7/tutorials/export/exporting_for_web.html#webgl-version) · [4.7.2 web display driver](https://github.com/godotengine/godot/blob/4.7.2-stable/platform/web/display_server_web.cpp#L1134-L1153) · [MDN WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API)
- [Godot debugger: separate requests for the scene tree and objects](https://github.com/godotengine/godot/blob/4.7.2-stable/scene/debugger/scene_debugger.cpp#L163-L184). Godot can also send its own tree in full. The distinction we adopted is that object details can be requested independently.
- [SceneTree events](https://github.com/godotengine/godot/blob/4.7.2-stable/scene/main/scene_tree.cpp#L151-L172) · [Child ordering](https://github.com/godotengine/godot/blob/4.7.2-stable/scene/main/node.cpp#L564-L583) · [Child cache](https://github.com/godotengine/godot/blob/4.7.2-stable/scene/main/node.cpp#L1786-L1817)
- [Active tree and thread safety](https://docs.godotengine.org/en/stable/tutorials/performance/thread_safe_apis.html#scene-tree) · [JavaScriptBridge argument conversion](https://github.com/godotengine/godot/blob/4.7.2-stable/platform/web/javascript_bridge_singleton.cpp#L212-L243) · [React: subscribing to an external store](https://react.dev/reference/react/useSyncExternalStore)
- From the repository root, with the existing 4.7.2 WASM build, run `node lab/tree-study/runner.mjs native web clicks`. Use Node 26, Godot 4.7.2, and Chrome. Set `GODOT_BIN`, `CHROMIUM_BIN`, and `REPS` as needed. Results go to `.cache/turn/`. The tests don't use the installed Pi instance or game projects.
- [Measurement summary and source hashes](tree-study.json). Microbenchmark arrays contain the median and p95. Click measurements also include the maximum. For the ASCII test packet, the character count equals the UTF-8 byte count.
