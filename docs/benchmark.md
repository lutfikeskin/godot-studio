# Relay Point · Initial Windows performance comparison

**Can Godot Web reach 60 FPS when rendering directly in Pi?** Yes, in this GPU-accelerated run with a small 3D scene and the 2D HUD enabled. We don't yet have results for larger scenes, desktop game compatibility, or macOS.

| Environment | Mean engine FPS | p95 frame interval per 1 s window (min–max) | p95 rAF interval | Selection latency (median / p95) |
|---|---:|---:|---:|---:|
| Godot 4.7.2 for Windows, GL Compatibility | 476.1 | 2.6–3.4 ms | — | — |
| Standalone Chrome, WASM/WebGL 2 | 173.8 | 7.2–19.5 ms | 10.9 ms | 11.6 / 15.8 ms |
| Pi Roam 1.12.0, same Chrome + WebGL 2 | 143.5 | 9.1–11.5 ms | 10.8 ms | 12.0 / 18.8 ms |

## Method

- **Setup:** Windows, NVIDIA GeForce RTX 3060 Ti. Both web runs used headless Chrome 159.0.8154.113 with hardware-accelerated ANGLE / Direct3D 11 and Godot's official single-threaded web release template. The Pi run used an isolated test server, not the user's Pi installation. On desktop, the Godot executable ran a temporary copy of the same demo in a window positioned off-screen, not in headless mode. This was not a benchmark of a desktop release export.
- **Workload:** All three runs used a 704 × 672 internal resolution, the same fixed camera, an animated crystal, shadows, and a 2D HUD. We ran each environment once, with a 3-second warm-up followed by eight windows of about one second each.
- **Frame timing:** We used `Time.get_ticks_usec()` to measure elapsed time between Godot's `RenderingServer.frame_post_draw` signals. FPS = total frames / total seconds. We calculated the p95 frame interval separately for each window and report the lowest and highest of those p95 values. In the browser, we also measured `requestAnimationFrame` (rAF) intervals. These timings don't measure GPU completion, frames shown on a physical monitor, or keyboard latency.
- **Selection:** Playwright then made 30 clicks, alternating between the energy crystal (**Enerji kristali**) and the traveler (**Gezgin**). Timing started at `pointerdown` in the iframe and ended when a `MutationObserver` detected a change to the Inspector text on the parent page. This excludes input latency before the OS receives the event and the time it takes the display to emit light. There's no comparable desktop measurement because the desktop version has no equivalent React Inspector.
- **GPU check:** Pi's standard page test checks functionality and launches Chromium with `--disable-gpu`. That explains the roughly 20 FPS we saw with the Microsoft Basic Render Driver in this scene. The performance run opens the same test server in GPU-enabled Chrome and records the adapter actually used. Don't assume hardware acceleration is active.
- **Reproduction:** Run `npm run build` followed by `npm run bench`. See [`README.md`](../README.md) for Node and Godot version requirements. The benchmark uses [`scripts/benchmark.mjs`](../scripts/benchmark.mjs) and [`godot/relay.gd`](../godot/relay.gd).
- **Raw results:** [`docs/windows-relay.json`](windows-relay.json). **Screenshots:** [`docs/pi-studio.png`](pi-studio.png) and [`docs/level-complete.png`](level-complete.png).

## What this doesn't establish

This was a short feasibility test of one scene. We can't attribute the entire performance gap to Pi or assume that direct rendering will always match desktop performance. The next comparison should include a moving camera under load, large 2D and 3D projects, 1080p/HiDPI, and repeated runs. It should measure CPU, GPU, and memory use as well as latency all the way to the physical display. We haven't chosen a display and input path for projects that require native features.
