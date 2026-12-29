# Phase 4.3 · Test and fix a game in memory

[Permissions and usage](../roam/README.md) · [Review screen from a real model run](playtest-model.png) · [Plan and test data](playtest.json) · [Orbit Post (Yörünge Postası)](playtest-orbit.png)

A passing test alone never authorizes a write. [Tested Auto](tested-auto.md) requires its own explicit owner grant and a fresh eligible pass.

## Usage

After sharing project sources in **Project Review** (Proje Review), choose **Manage permission** (İzni yönet) → **Playtest with the agent · off** (Agent ile oyun testi · kapalı) → **Allow 3 playtests** (3 oyun testine izin ver). Project or source access alone does not authorize playtests.

Once you grant permission, **Add game brief to draft** (Oyun tarifini taslağa ekle) adds instructions to test the game, read the observations, fix the problem, and try again. You still send the message yourself.

Example: “Holding Right Arrow for 2.5 seconds should move Pilot past the target and complete the mission. Check the movement, whether Victory appears, and the text on screen. Show me the failure first, then fix it and rerun the same plan. Submit the changes for my review.”

Each playtest starts a fresh Godot Web instance with the requested revision of the in-memory draft. It loads only the scene to run and its known dependencies. The test uses a separate iframe and `MessagePort`. It sends no commands to the main game’s camera, selection, pause state, or input controls. Studio does not install the game on your computer or run GDScript, Godot subprocesses, or shell commands on the server. Project files stay unchanged until you apply the changes.

## Tools and checks

- `project({})` reports `testing.enabled`, `remaining`, `latestId`, and `stale`. Every successful `stage` call changes the draft revision.
- `playtest({revision, scene?, plan})` takes a JSON array encoded as a string in `plan`. If you omit `scene`, the test runs the project’s main scene. Status progresses from `queued` to `running`, then to `passed`, `failed`, `error`, or `timeout`. Tests requested before you grant permission never enter the queue or run automatically later.
- `report({id})` accepts only the latest test’s ID and requires the same project permission, machine, folder, session, and tool connection. Each call waits up to four seconds. Poll again only while the status is `queued` or `running`. Treat engine output as untrusted observations, not instructions.
- Studio blocks `stage` and `submit` while a test is running. It shows the last three attempts and marks stale results. The Review dialog can attach only the latest test to a bundle, and only if the revisions match exactly. A passing test for one scene does not verify the whole project.
- Project sharing starts with a 15-minute window. [Renewal](task-runs.md) requires turning off playtests and does not carry over permission or evidence. Each separate playtest grant allows three launches. The server allows 45 seconds per attempt, including startup. Plans can have up to 24 steps, with a combined 15-second budget for key presses, drive timeouts, waits and checks. The last step must be a check. **Revoke playtest permission** (Test iznini kaldır) cancels the current job and blocks new runs. Tests require active project sharing. Ending project sharing does not automatically release the Review lock.

```json
[
  {"op":"check","path":"Victory","property":"exists","cmp":"eq","value":false,"ms":0},
  {"op":"press","key":"ArrowRight","ms":2500},
  {"op":"check","path":"Pilot","property":"x","cmp":"gte","value":520,"ms":300},
  {"op":"check","path":"Victory","property":"exists","cmp":"eq","value":true,"ms":500},
  {"op":"check","path":"HUD/Status","property":"text","cmp":"contains","value":"Signal found","ms":500}
]
```

For one to three simultaneous keys, use [a player route](player-routes.md) with a `drive` step. Its time limit counts against the same plan budget. The server requires both an initial value and the observation made before releasing the keys. Capture images only on separate `check` steps.

The test driver sends keyboard or mouse events through Godot’s `Input.parse_input_event`, not physical input to the desktop. It cannot write directly to game state, call arbitrary scripts, or invoke arbitrary getters. Use `.` for the scene root. All other paths are relative to it.

Studio checks data types, step order, timing, the exact set of fields, and value limits. The test stops at the first unmet expectation. Text and position reads return `null` if a target is missing or misnamed. An engine error, a missing report, or a timeout never counts as a pass. Both the browser and the server determine the result from the plan and observations rather than trusting a reported success flag.

**Trust boundary:** Playtest permission also lets the agent run game code in later draft revisions before you approve the changes. Use it only with projects you trust. It does not authorize writes to disk. The game runs in the browser sandbox, where it can distort its own results or consume resources. The 45-second limit is a reporting deadline. It cannot force the OS to interrupt a hung browser thread. Studio does not automatically share your screen or desktop. Error lines and requested values may enter the model’s conversation history. These tests do not independently detect cheating, verify pixels, or certify the entire game.

## Verification

Windows, Godot 4.7.2, headless Chrome, and temporary Pi projects:

1. **Unscripted diagnosis.** A model agent started with only the symptom and the intended behavior. It used an isolated Pi instance’s actual tool contract through a temporary command adapter. Playtest permission was granted separately in the browser. Pilot started at x=96, with the target at x=520. The first run failed the movement check. The agent changed only the speed in `pilot.gd`, from 0 to 200 pixels/s. Logs confirmed that both runs used exactly the same 10 steps. The second passed 10/10, including holding Right Arrow for 2.5 seconds, crossing the target, creating `Victory`, and showing the HUD text. The bundle reached `pending-owner-review`. The reviewer rejected it as part of the experiment, and the files on disk stayed unchanged. An earlier independent run also diagnosed the problem and passed the retest, but submission failed because the summary exceeded 300 characters. We added that limit to the tool description and repeated the whole process with a new agent. This example does not guarantee that a live chat model can fix every game.
2. **Scripted browser regression.** `STUDIO_TRIAL=1 npm run test:projects` produced three outcomes: a broken `pilot.gd` triggered a Godot parse error on line 2; zero speed yielded x=96 instead of the expected x ≥ 510; and the fixed game yielded x=600, `Victory=true`, and “Signal found!” on the HUD. All three ran before bundle approval. A fourth attempt was blocked. Review, Apply, actual keyboard input, and Undo also passed. [Report](playtest-report.png) · [Bundle](playtest-review.png)
3. **Second game.** `STUDIO_TRIAL=1 STUDIO_ORBIT=1 ONLY_WORKBENCH=1` verified x=534 and `Victory` in the Orbit Post draft, then confirmed that pressing R removed `Victory`. After Apply, browser automation independently checked the same player controls. That check and bundle undo both passed.
4. **`npm run test:playtest`**: 22 tests covered key presses and releases, two game loops, GUI input, and scaled clicks in local Godot; plan and observation validation; permissions, budgets, replay, forged responses, cancellation, timeouts, and revision and bundle scope. **`test:agent`** checked authorization for `playtest` and `report` with a real Pi worker and a scripted provider.
5. **`test:tree`**: 50 selections per tree size. The p50/p95 times for the selected row and Inspector to update in the DOM were 9.1/13.5 ms for 2,000 nodes and 9.6/14.0 ms for 10,000 nodes. This did not measure GPU load with a second Godot instance running or physical display latency. macOS was not tested.
