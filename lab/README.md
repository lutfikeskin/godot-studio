# Local Windows tests

Before any test that opens a visible window, `scripts/display.mjs` checks which displays are connected. Machine-specific settings live in `display.local.json` at the project root, outside version control. `monitor` is a Windows monitor model ID. When `leftOfPrimary` is set, the test display must lie entirely to the left of the primary display. The test won’t start if two monitors of the same model match, the requested display is missing, or the window won’t fit in the work area. Display indices can change. The tests don’t change Windows display settings.

- `npm run test:display` checks monitor selection and verifies that the test won’t fall back to the wrong display. It opens no visible windows.
- `npm run lab:window` tests standalone Godot windows and windows with a Win32 owner (`--wid`). On Windows, `--wid` establishes window ownership rather than embedding Godot in a browser. The test targets the owner and game windows separately and checks both positions.
- `npm run lab:forward` runs a temporary copy of Relay Point with Vulkan/Forward+. After verifying the demo window’s PID and HWND, the test uses Windows Graphics Capture to record only that window. The video path is D3D11 → Media Foundation hardware encoder → H.264 → local WebSocket → WebCodecs. There’s no fallback to full-screen capture. The installed FFmpeg build must support `gfxcapture` and `h264_mf`. The server listens on `127.0.0.1` only for the duration of the test.
- `npm run lab:web` provides a direct WebGL 2 comparison. Run it after `npm run build`. Only the temporary browser profile uses the custom test package.

Godot draws a small square in the upper-right corner to indicate the actual selection. The test measures the time from a click until it can first read the square’s new color. This excludes physical display scanout. The two methods use different renderers and pixel readback paths. The browser runs headless. The experimental code was not included in the running Pi plugin.

## PNG import experiment · Phase 6.3 research

Run `npm run lab:texture` from the repository root after the documented build. This experiment uses Godot 4.7.2 and Chromium, both headless. It makes no changes to the installed plugin. The command takes no project path or asset as input. Set `GODOT_BIN` and `CHROMIUM_BIN` to local executables if needed.

[The probe](texture-import.mjs) generates a solid 32 × 32 RGB PNG. It runs the native importer once against a blank throwaway project containing only that PNG and a generated `project.godot`. It redirects conventional profile, cache and temporary directories for the child, verifies that the source image did not change, reads the generated remap and compressed texture into memory, then removes the temporary project. This is **not** OS sandboxing or a recommendation to run the importer on an untrusted project.

Next it builds six small archives in memory and serves them individually to the real Godot Web runtime through the [isolated test harness](../test/web-trial.mjs). All variants try to draw a Sprite2D centered on (64, 64). The test checks the game’s resource-loading result, Godot diagnostics and the actual RGB value of that pixel after rendering. It doesn’t rely on a successful import exit code alone.

| Archive resources | Lookup | Observed result on Windows |
| --- | --- | --- |
| Original PNG only | `load()` | No loader; background (77, 77, 77) |
| PNG and generated texture, no remap | `load()` | No loader; background (77, 77, 77) |
| PNG and remap, no generated texture | `load()` | Missing texture; background (77, 77, 77) |
| PNG, remap and generated texture | `load()` | Loaded; (47, 189, 134) |
| Remap and generated texture only | `load()` | Loaded; (47, 189, 134) |
| Remap and generated texture only | Authored scene `ExtResource` | Loaded; (47, 189, 134) |

The test PNG was 124 bytes, `tile.png.import` was 916 bytes and the corresponding `.ctex` was 94 bytes. Those sizes and the background color are observations, not portable requirements. All positive cases require the exact generated color and no diagnostics.

**Follow-up:** The [owner PNG workflow](../roam/README.md#import-asset--varlık-ekle) keeps the original source and generates a private remap and texture without trusting or copying a project’s `.godot` cache. The normal project reader still rejects unsupported imports. This experiment uses manually assembled packages; it does not implement a file picker, collision handling, asset permissions, editing, exporting or reimporting user textures. It does not cover transparency, custom import settings, different engine versions, full-image fidelity or macOS.

## Smart Inspector feasibility

Run `node --test --test-name-pattern=inspector test/handles.test.mjs`. This disposable headless study informed the Inspector. Its synthetic negative controls are not an editing API. Production coverage lives in `test/properties_cases.gd`, `test/tint_cases.gd` and the real browser probe `npm run test:properties`.

- Re-entering an old angle or scale did **not** reproduce the exact matrix in the 4.7.2 Windows test. Store and guard the local basis, not just Euler fields. Preserve an independently changed position. A rotation setter lost shear, and a reflected X axis decomposed as three negative scales and a half turn. Leave ambiguous poses read-only initially.
- Local visibility may be true under a hidden ancestor. Keep it distinct from effective visibility. For a 2D self tint, avoid changing the modulation inherited by children.
- A direct change to one box's active material changed the second box as well. A private duplicate as a per-instance surface override preserved the other box and allowed restoring the original resource identity (including a missing override). An instance-wide material takes precedence. Start narrowly: one compatible surface with a known built-in material, no scripts or shaders, and no conflicting override.

These assertions cover engine-side values and resource identities, not rendered colors, UI input, history conflict handling or disk persistence. The production probes test actual game pixels, input, history and byte-identical project sources separately. Inspector changes are still temporary.

## Static OBJ: native control vs generated Web mesh

Run `npm run test:obj-web` after building the pinned runtime. The test imports an original tetrahedron in a temporary native Godot project with a redirected home and a muted driver. It uses the resulting ArrayMesh as a control, not as a production dependency. Both variants run separately in opaque WebGL frames with the same camera, light and material.

A raw OBJ without a remap failed with “No loader found for resource” in the Web template. With a private remap, both the native control and the regenerated mesh reported one surface, four faces and size (2, 1.75, 0.75). A local run produced 17,500 lit silhouette pixels, zero differing mask pixels and a maximum one-level RGB difference inside the mask. The assertion allows small renderer differences and checks the center pixel to reject empty frames. This is one fixture, not a promise of identical shading or import behavior for all models.
