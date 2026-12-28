# Decision log

Record consequential product and engineering choices here. This is not a changelog: include what we chose, why and where the boundary lies.

## Repository and workflow · following 9ef2874

- **English repository, localized product.** English documentation and commit messages keep development accessible. The original product and regression journeys used Turkish. Keep that coverage and preserve authored sample data when adding languages.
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

## Phase 6.1 · A read-only Asset Browser

- **Project packages, not a second filesystem browser.** Derive owner-only card metadata from the exact selected-scene file map already read for launch. Do not fetch a second copy, execute a scene for thumbnails, or expand access to unrelated files. This is intentionally narrower than a full project asset library.
- **Static preview, bounded work.** Display type, direct literal relationships and RGB palette hints instead of pretending to render arbitrary assets. The launch metadata is limited to 512 cards and 160 KiB of JSON. The UI pages 12 cards at a time. No calls on selection.
- **Quote references, never attach automatically.** The owner checks a frozen relative path, size, kind and package hash in the existing quote preview. Only a separate action can insert this text into a matching session. Import, dragging onto a scene and sending source bytes need separate designs.
- **Label the entry point, not the live scene.** A game can change scenes during Play. The shelf belongs to the launch snapshot, not the current runtime tree. A 17-resource fixture checks paging, resets the selection on page changes and transitions to another scene with Enter before checking the original badge.
- **Review fixes.** Ignore nested-class inheritance when inferring a script's own base. Remove links to cards omitted by the JSON byte limit. Both issues were reproduced by failing tests before correction. Extend the browser test across matching and non-matching sessions, including returning to an unchanged preview. Bump the changed library, project-scope and agent-frame contracts to v2. Pi's server, web and worker facets are installed together; mixed-generation clients are not supported. The plugin package stays at its alpha version.

## Phase 6.2 · Developer pass and multi-reference tasks

- **Test as a developer first.** Follow the [walkthrough](developer-pass.md) on a disposable install. Treat a worker replay as a replay, not an end-to-end model conversation. Inspect what a person can see and do, not just what a DOM locator can reach.
- **A drop means preview.** A draggable card carries a random, one-use local marker, not a path, URL, file or source. Only the live card from this run and session can add its frozen reference. A click or keyboard quote takes the same route. Neither path inserts into Pi until the owner asks.
- **One ordered task, bounded.** Allow eight references and 32,000 UTF-16 code units, including separators. This keeps a handful of related resources and nodes reviewable without truncating a quote. Repeating a target in the same run preserves its first snapshot. Remove and re-quote to refresh. Old-run text may still be useful for comparisons, but is labeled and cannot authorize a new structured read.
- **No combined grants.** The single structured preview can accompany assets but needs exactly one current node. A second node must not silently choose or widen a frame. An active grant is independent of edits to the draft. Keep its revoke control visible when the tool stack scrolls. Do not cache frame holds for the normal 30-second grace period.
- **Authorize a directory, not a lowercase spelling.** Compare canonical folder components conservatively in the browser, including when matching recent projects and inserting into a composer. On the server, check the recorded launch against the current machine, owner sign-in and physical directory before installing a grant. This can refuse a legitimate noncanonical spelling; it is preferable to exposing one project to another session.
- **Pause intent can outlive one scene, commands cannot.** If the first replacement run is still playing when an Inspect request is pending, ask it to pause once. Clear the intent on Play, acknowledgment or preview teardown. An old command must never operate on a different run. Keep temporary Undo across Play only while the original node, path and edited coordinate still match.

## Pi Roam controls and appearance

- **Use the page's controls and theme.** Follow the [plugin design guide](https://rcarmo.github.io/pi-roam-plugins/design/) and [component guide](https://rcarmo.github.io/pi-roam-plugins/components/), not the palette of their website. Reuse Pi title rows, recent project rows, icons, loading and error states. Use Elanor fields, buttons, segmented controls, checkboxes and named stack gaps. Read Pi's canvas, surface, text, border, status, focus and typography tokens. A browser color-scheme media query is not Pi's active theme.
- **Keep Godot interactions specialized.** Reuse Elanor Search directly for node and resource paths: Pi 1.12's SearchField cuts input at 200 characters, shorter than a valid resource key. Keep native selects for long lists of paths and project/session identities. Preserve the virtual tree's fixed row height, independent disclosure control, drag targets, numeric validation and native modal boundaries. No theme filters on game canvases or evidence images.
- **Focus is not renewed consent.** Pending Elanor buttons can keep keyboard focus as an action changes. Ignore repeated activation keys in approval controls: holding Enter while revoking must not regrant, and discarding Undo requires a new action. Reveal the active playtest in both nested scroll areas; Chromium can suspend a fully clipped game. The native Pi conversation keeps its own keyboard and selection behavior.
- **Keep standalone builds independent.** Only the demo and renderer lab bundle Pi design tokens, Elanor and a small host adapter. The actual plugin imports its controls from the Pi page. Neither build needs a network theme service.

## Follow the user's language · after e2407ca

- **One decision per view, not a separate preference.** Read the resolved locale from Pi's `useMessages` subscription. Pi owns the explicit preference, browser matching and language changes. Studio uses Turkish for `tr` and English for other Pi locales. Only the host-free standalone page subscribes to browser changes directly; it takes the first supported English or Turkish variant, then defaults to English. Never set another app's document language.
- **Localize presentation, not project data.** Keep typed per-area labels and feedback keys. Translate known Studio errors when displayed, preserving arbitrary diagnostic text and path suffixes. The game and its data, identifiers, stored messages, frozen quotes and permission records are not localization targets. Capture new quote headings when requested. Changing the UI language does not replace an iframe, invoke tools or restart a test.
- **Exercise both language paths.** Existing UI journeys declare Turkish explicitly. The bilingual probe uses a disposable Pi owner and the native preferences UI, plus a separate host-free browser. It checks a real running scene, live permissions, session draft, mixed reference text and standalone note; no real user setting is touched.

## Editor feel: direct position controls · after c325c58

- **Stay inside the engine.** A shared GDScript position tool and projected overlay serve both Relay Point and the transient Inspect pack. Viewport motion previews directly in Godot; the host receives a drag flag and the resulting selection, not a transform RPC per mouse move. The project bridge is never installed into the user's game. The two shared sources live in `godot/__studio/` and are packaged under the same reserved path for the transient lens.
- **One gesture, one guarded change.** World-axis handles use frozen projection geometry, while exact local coordinates allow lossless cancellation and history under transformed parents. Reject stale instances, changed coordinates, invalid projections and deferred physics writes. Do not silently convert game state into file changes. Visual movement cannot insert or update a frozen quote.
- **Small toolbar, contextual input.** Keep camera, Move and fixed Undo/Redo slots above the viewport. Never borrow Play keys, global shortcuts or native text undo. Focus and camera pan respect the projection, including orthographic and frustum views. Position comes first; rotation, scale and turning temporary edits into reviewed proposals are separate work.

## Smart Inspector · after 665e52a

- **Keep the interaction small.** Add local angles, scale, visibility and a context-dependent tint. Do not ship a property crawler, a resource editor, or more toolbar icons. The viewport still moves positions. Unsupported targets omit controls instead of guessing. A local eye is not the effective visibility of a node under a hidden parent.
- **One chronology, independent guards.** The engine stamps the pose, visibility and tint separately for the current selection. A new run, changed path or stale property is not authorization to overwrite it. Local rotation and scale share one exact basis; independent position edits survive. Replaying decimal Euler angles loses information. Even setting Node2D.position can recompose an unrelated basis, so preserve the matrix and move its origin.
- **Copy before tinting.** Never edit a shared material. Store both exact resource identities and validated native fields; never send those records across the bridge. The usual duplicate operation can drop hidden properties. Exclude mutable ArrayMesh surfaces and materials with scene-local ownership. Limit 2D tint to self modulation. No arbitrary shader uniforms, resource traversal, textures read back or attachment of project scripts.
- **No new sharing path.** Inspector values live on an Inspect-only envelope, outside the nodes used for quotes, shares and search. A deliberate Quote keeps the established snapshot format, including current position and effective visibility. It does not include a proposed patch, Inspector stamps, tint or local basis. A future visual change collection is separate work.

## Visual Changes · after bba04a8

- **A local net diff, not a file patch.** The engine groups successful edits by node identity and property, with a guarded starting point independent of the rolling Undo stack. A canceled gesture never enrolls a row. Returning to the original value hides it. Reverting one row creates one inverse edit without rewinding other work. A changed parent space, material or runtime value can invalidate a row.
- **Bound the cost.** Track up to 30 groups, warn explicitly when further groups cannot be recorded, and do not silently adopt a new baseline. Snapshot on edits, command checks and occasional pauses between gestures, not on every pointer sample. Only the selected object gets frequent Inspector refreshes.
- **Recheck before preview.** Verify selected versions against a fresh engine response, include only matching checked rows, and freeze them as one inert reference. A changed selection is not a reason to insert a substitute. Text insertion, user send, model access, project execution and disk approval remain separate. Persisting an edit uses the normal proposal and Review flow, not direct scene serialization.
- **Delivery gate.** Changes go to the private repository by pull request. CI uses a read-only token and pinned actions, checks locked dependencies, types, local safeguards and real headless Godot scenes. Full WebGL and Pi UX tests remain separate local checks. Missing checks, an unreviewed update or open review findings do not authorize the next stage or installation.
