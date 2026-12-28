# Godot Studio · 720p and scene discovery

## Rendering experiment

We ran Relay Point at 1280 × 720 on Windows with an RTX 3060 Ti, Godot 4.7.2, and a clean Chrome profile. For each rendering path, we warmed up for three measurement intervals, recorded about 8 seconds with a fixed camera, then made 30 selections alternating between the energy crystal (**Enerji kristali**) and the traveler (**Gezgin**). We used a separate Studio test page without updating the running Pi instance.

| Rendering path | Engine FPS | Video FPS decoded and drawn to canvas | Click → Inspector (median / p95) | Click → canvas marker (median / p95) |
| --- | ---: | ---: | ---: | ---: |
| Direct WebGL 2 | 154.1 | No video | 9.7 / 19.3 ms | 6.9 / 10.3 ms |
| Native GL Compatibility → H.264 | 120 (capped) | 72.2 | 14.4 / 19.3 ms | 29.4 / 34.7 ms |
| Native Forward+ / Vulkan → H.264 | 120 (capped) | 72.4 | 16.5 / 19.5 ms | 28.8 / 34.1 ms |

- **Run count:** The first GL run received game state, but video didn't start within 25 seconds. The same test passed when repeated with Pi's version of Node. We didn't establish the cause. The results exclude the failed attempt and include just one short successful run per path. They don't establish production reliability.
- **Timing:** The game draws a test square in a corner of the image. Its color depends on the selection. Timing started at `pointerdown` on the canvas and ended as soon as the target color could be read. We sampled a WebGL pixel for direct rendering and a 2D canvas pixel from the browser-decoded video for streaming. Pixel readback itself takes time. This doesn't measure latency to the physical display. We measured Inspector latency separately, stopping when its text appeared in the DOM.
- **Native capture:** The test used only the demo window after verifying its PID and HWND. Video followed this path: Windows Graphics Capture → D3D11 → NVIDIA H.264 Encoder MFT → local WebSocket → WebCodecs. Scene data and input used separate messages. A separate `--wid` experiment tested window ownership on Windows. It didn't embed a native GPU surface in the browser.
- **Reproduction:** See [`docs/viewport-720p.json`](viewport-720p.json) for raw samples and [`lab/README.md`](../lab/README.md) for environment requirements. Run `npm run lab:web -- --hd`, `npm run lab:gl -- --hd`, and `npm run lab:forward -- --hd` in order, not in parallel.

## Scene discovery

`npm run test:scenes` runs temporary copies of two independent test scenes in headless Godot. Instead of relying on a list of names, [`bridge/scene_probe.gd`](../bridge/scene_probe.gd) reads each node's ID, owner, instance source, script, local and world positions, and UI corner coordinates from the scene tree. These tests run independently of the Studio UI.

- **Harbor:** Checks the position and script of a 2D area, ambiguity when two candidates overlap, and a click in empty space.
- **Station:** At the same coordinates, selection picks the HUD panel first, then the left 3D console once the panel is hidden. The right console comes from the same source scene but has a different runtime ID and owner path.
- **Limits:** Picking a `Control` requires the most recent mouse event processed by the current viewport. Physics picking covers only collision shapes. This isn't a general solution for visuals without collision shapes, custom `CanvasLayer` transforms, subviewports, or objects outside the scene. Don't run code from other projects automatically.

## Next steps

1. Connect the same discovery and selection protocol to the Studio test page. Update the scene tree, Inspector, and frozen quote without relying on demo labels. Target only the selected instance of a pair and reject stale IDs when the run changes.
2. Verify that a trusted temporary project opens and links to the correct session. Test the proposed Review → Apply → Undo workflow (**Review → Uygula → Geri al**) on one object. Don't write to the original file without the user's permission.
3. Give a real Pi agent controlled access to observe the game and send player input. Check the expected state and on-screen evidence. Include failures and wrong-target cases, and distinguish scripted automation from the agent's independent decisions.

Direct rendering is the leading candidate for web-compatible scenes. Native rendering remains an alternative to benchmark when desktop features are needed. We won't settle on a single rendering path until we've tested macOS, large scenes, and scenes in motion.
