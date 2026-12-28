# Lamp Route · Phase 5 gameplay and visual repair

**Both runs passed all 20 steps. Only one had a visible player.** This example separates a game's logical result from the player's experience.

Open [the sample project](../examples/lamp-route/project.godot) in Godot 4.7.2 or unpack the [eight-file ZIP](../examples/lamp-route.zip). The distributed version is the playable one. No Studio runtime, imports or test flags are required.

## Play

Press **Enter**. Walk right to see the locked gate refuse passage. Walk left to collect the brass key. Return to the gate and press **Space** or **Enter**. Walk right to light the lighthouse. **R** returns to the start screen. The keeper, level and HUD are separate scenes. The artwork is drawn locally with Godot primitives.

## What the agent saw

The [same test](../test/lamp-route.json) ran twice in a fresh, isolated WebGL instance. Seven real key presses and thirteen checks cover the title, locked-gate response, movement limit, key, unlocked gate, lighthouse beam, completion text and reset. The combined input and check budget is 11,400 ms. Frame indices below are zero-based, as in the tool contract.

| Check | First run | Repaired run |
| --- | --- | --- |
| 3 · Locked gate | ![Locked gate, no keeper at the barrier](lamp-route/before-gate.png) | ![The keeper stands to the left of the locked gate](lamp-route/after-gate.png) |
| 7 · Key acquired | ![The key has disappeared but the bridge is empty](lamp-route/before-key.png) | ![Keeper and lit hand lamp on the left](lamp-route/after-key.png) |
| 15 · Lighthouse lit | ![The beam lights the bay, no player in sight](lamp-route/before-light.png) | ![The keeper stands outside the lit lighthouse](lamp-route/after-light.png) |

### Blind exercise

A disposable Studio project started with a seven-file in-memory draft. The probe added one invisible-player defect to the draft, not to the example. A second agent was asked to look for visual issues without being told the cause. It was given a fixed route and test frames, not the surrounding repository. The adapter required all three picture reads before staging an edit.

The agent retrieved the three initial PNGs before requesting any source bodies, then inspected `main.tscn` and `hero.tscn`. It removed only `modulate = Color(1, 1, 1, 0)` from the hero scene. It did not modify the route, input timings, objectives, game logic or assertions. It replayed the same route and retrieved all three images again. The result was a pending seven-file proposal, not a disk edit. The harness rejected the proposal. Project contents matched the initial snapshot at the measured checkpoints.

| Scene | Revision | Job |
| --- | --- | --- |
| main.tscn | `11fda948-7fc4-4ad7-af7f-6b441a758286` | `511dba5a-3080-4237-90bd-8389555a0375` |
| main.tscn | `d57faccf-54bc-4956-9549-7668c3cf9311` | `6bbd80d8-33cf-4cb7-ba96-80a1b189ead9` |

This was an independent agent using a constrained adapter over real Pi project, playtest, report, picture and submission contracts. The adapter selected the plan and wrote returned images to a disposable test directory for the agent to read. It was **not** an unattended run in an unmodified Pi chat. Native image delivery through Pi Code Mode is [tested separately](visual-tests.md). These six frames do not prove that every frame or every game is playable.

## Repeat the regression

With the same prerequisites as [the browser tests](../CONTRIBUTING.md):

```sh
STUDIO_LAMP=1 ONLY_WORKBENCH=1 npm run test:projects
```

The automated replay deliberately knows the defect and its fix. It uses real Pi contracts and Godot WebGL but makes no model calls. It compares the exact plans, all 20 observations and outcomes, matches each PNG digest to its job and revision, and checks both the scarf and brass-colored clothing in a small expected region at each waypoint. In the exercise above, counts went from zero in each region to 157/367, 136/308 and 134/308. The test uses lower bounds, not exact pixel counts; animation changes the outline. These thresholds are specific to this artwork. It also checks that both revisions become inaccessible after rejection.

An independent review identified two gaps in the first replay. It now explicitly checks observation counts, reassesses both reports and compares project contents while the proposal is still pending as well as after rejection. This is not a continuous filesystem monitor.
