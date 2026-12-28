# Decision log

Record consequential product and engineering choices here. This is not a changelog: include what we chose, why and where the boundary lies.

## Repository and workflow · following 9ef2874

- **English repository, localized product.** English documentation and commit messages keep development accessible. Turkish UI strings and sample data stay intact so the working app and tests do not change language by accident. Full UI localization is a separate design choice.
- **Real screenshots, not mockups.** Capture the demo and a disposable project through a headless Pi harness. Review screenshots before publishing and retain historic evidence under its original filenames. Do not expose a real workspace, desktop, account details or filesystem paths in the gallery.
- **One verified increment per checkpoint.** Apply the [phase loop](../CONTRIBUTING.md) before starting the next change. A passing test is evidence for its scenario only. Live installation is distinct from committing source.

## Phase 4.4 · Visual evidence

- **Game pixels require separate consent.** No implicit screenshots from frame sharing, opening a project or authorizing execution. An enabled grant covers up to three checks per remaining test, not a continuous video feed. Revoke deletes the Studio copy but cannot retract delivered content.
- **Read back after a real draw, in the disposable Web game only.** Bound the larger dimension to 640 and the area to 230,400 pixels. The sandbox sends RGB, not an arbitrary compressed image. Construct PNGs with built-in Node primitives on the server. A SHA-256 binds the gallery to a particular result, not to the honesty of the game.
- **One upload per frame.** A single request with three 640 × 360 images disconnected the isolated browser at Pi's 1 MiB inbound limit. Send them sequentially under the private completion token; do not raise global server limits. Publish only after checking the complete report or the observed prefix through the first failure.
- **Keep visual judgment distinct from assertion status.** Use native Pi image blocks, not a string of base64; report exactly which pictures were actually seen. Treat content in pixels as untrusted. Test selection, previews, composer drafts and Review do not automatically transmit pictures to a model.

## Phase 5 · Gameplay verification

- **Include a false positive as the main example.** A transparent player can finish a level and still make it unplayable. Keep the gameplay plan identical across the repair. Separate the blind exercise from its deterministic regression replay and from Pi transport verification.
- **Use a small original game.** Lamp Route is self-contained and playable without the plugin. Only the disposable baseline uses the visual defect. Keep the example ZIP byte-for-byte consistent with the sources.
