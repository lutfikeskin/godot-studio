# Phase 3.1 · Read-only frame sharing

Frame access does not include source code. Neither `tree` nor `inspect` returns it. [Phase 3.3](source-review.md) adds **separate** permission to read a copy of one GDScript file.

**Scope:** In Godot Studio, you can let the main agent in a project session read a fixed Inspect frame that you approve. This does not involve MCP, continuous scene streaming, or a new chat system. The local Relay Point demo does not connect to these tools.

## User workflow

1. Selecting a node only updates the Inspector. Quote (**Alıntıla**) saves a snapshot of the current text and a limited set of structured data in local memory. Neither step shares anything with the agent.
2. To send the text, choose Add to draft (**Taslağa ekle**) and use Pi’s usual Send button. This does not grant tool access.
3. For optional tool access, open Share via agent tools (**Agent araçlarıyla paylaş…**) in the correct project session. Check the JSON and the recipient. Share frame for 2 minutes (**Kareyi paylaş · 2 dk**) grants read access to that session’s main agent without sending a message or calling a model. An agent already running can request the data immediately.
4. Revoke access (**Erişimi kapat**) blocks future reads. Leaving Inspect, switching runs or sessions, or closing the associated view also revokes access. The server enforces a 120-second limit. Previous tool responses may remain in Pi history. A second view in the same session cannot override the first view’s grant.

## Contract

- `roam/context.ts` includes only the selected object, its parent, up to 12 direct children, and up to 4 matching instances from the same source. The limit is 18 records and 48,000 characters. Fields cover address, type, position or rectangle, source and script paths, transient status, and visibility. The response excludes file contents, machine and folder details, screenshots, and arbitrary extra keys. Treat project names and paths as untrusted data.
- `roam/frame-access.ts` keeps a persistent tool connection in the session where the user enables it. The connection stores no shared content. No connection is added by default. Tools may still appear after access expires, but no shared data remains available.
- `roam/frame-server.ts` stores grants in server memory, separately from the connection. Only the signed-in Pi owner can grant access. The limit is one record per session and 32 per server. Closing a temporary view removes only that view’s grant.
- `roam/worker.ts` uses Pi’s standard `thingHarness` interface with `scope: main`. The working directory and machine come from the open Pi conversation, not tool arguments. One session cannot use another session’s record.
- `lutfy__godot__frame__tree({})` returns a partial tree and the `run` and `frame` values for the current share. `lutfy__godot__frame__inspect({run,frame,id})` returns one object on an exact match. `id` is always a string. Both tools return JSON text or `available:false`. These responses do not verify the live scene or grant editing rights.
- These two Studio tools do not grant terminal access, source reads, input control, or write access. They do not restrict Pi’s other tools either. Broader Review/Auto controls and file edits were left for later phases.

## Verification

- `npm run test:agent` used a temporary Pi server, two Pi workers, and a scripted mock model. It covered reads before approval, folder and session mismatches, an overwrite attempt from another tab, stale runs and frames, an unknown object, revocation, and view disposal. The shared sample was readable with the correct identity and location. A visitor could not open the permission object. No external provider was called.
- `npm run test:projects` used headless Chrome and Godot Web on a separate server. The preview included the actual `RightConsole/Shell`, its parent, and `LeftConsole/Shell`, but excluded the unrelated HUD. Tests covered sharing, changing the selection without affecting the shared frame, revoking and renewing access, switching sessions, and checking that project files stayed unchanged. The UI and worker tests were separate, not an end-to-end gameplay test with a real model. The tests did not wait two full minutes for expiry.
- The final package passed `build`, `lint` (22), `check`, `test:library` (11), `test:scenes` (10), `test:display` (2), `test:agent`, `test:page`, `test:projects`, and `test:viewport`. Native Windows capture and macOS were out of scope for this round.
- Live Pi: 36 files matched. Artifacts: `.cache/release-frames.hashes.json` and `.cache/previous-frames-mkqN7C`. Apply 9 affected only `lutfy.godot`. The server, worker, and web updates succeeded without a restart. Nothing was shared in the regular Pi session used for this check, and the namespace was not exposed there. The manifest stayed at `0.2.0`.
