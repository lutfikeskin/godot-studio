# Player routes · Night Ferry

**Goal:** steer a boat through a locked barrier using normal player controls. Holding a key for a guessed number of milliseconds is a poor way to stop at a moving target. A `drive` step holds the specified keys together, samples a condition inside the game and releases them when it observes the goal, loses the target, or reaches the time limit.

![Night Ferry in the real Godot Web test, after collecting the pass, opening the barrier and reaching the dock](gallery/route.png)

## Play it yourself

Open [examples/night-ferry/project.godot](../examples/night-ferry/project.godot) in Godot 4 or open its folder in Studio. The scene combines a 3D harbor and a 2D HUD. Use the arrow keys to sail, **E** near the red barrier to open it, and **R** to restart.

- Try to open the barrier without the gold pass. The HUD reports that the gate is locked.
- Return to the starting side, sail diagonally up and right to the pass, then move toward the barrier and press **E** again.
- Sail down and right to the teal dock. The HUD should read **Ferry home**. Restart and verify that the barrier and pass return.

The scene and GDScript are ordinary project files. No Studio bridge, agent-only actions, test flags or special win route are part of the game.

## Ask the agent

In a project conversation, review the source inventory and separately authorize playtests. Image sharing and write approval remain separate. For example:

> First show me that the ferry can't cross without the pass. Use the HUD and position to find the proper route. Collect the pass, unlock the barrier, dock and verify that R restores the starting state. Then make the ferry a little faster and try the same route, without changing the checks or level rules. Report anything you couldn't verify.

An example plan fragment **from the initial position**:

```json
[
  {"op":"check","path":"Ticket","property":"visible","cmp":"eq","value":true,"ms":100},
  {"op":"drive","keys":["ArrowRight","ArrowUp"],"path":"HUD/Status","property":"text","cmp":"contains","value":"Pass ready","ms":2000},
  {"op":"check","path":"Ticket","property":"visible","cmp":"eq","value":false,"ms":150}
]
```

The last check is separate: the observation that stopped the input is not a guarantee of where an actor will settle. Momentum, animation, input processing and frame rate can all affect the result.

### Contract

- Supply 1–3 **distinct** allowed keys and an integer timeout of 40–5,000 ms. Use an exact relative path and the same typed property, comparison and value as a [check](playtest.md). The timeout counts against the existing 15,000 ms plan budget. At most 24 steps, with a separate `check` at the end.
- Start with an observable condition that is **not already satisfied**. If it is already true or the initial sample is unavailable, the driver reports an error without pressing keys. To wait for an object to appear, observe `exists` rather than reading a nonexistent position.
- During movement the game samples locally, not through a network round trip per frame. An unavailable observation or unmet timeout fails the step and ends the route. On timeout the report preserves the last in-budget value, not an eventual match after the deadline. It can equal the initial value if the first update arrived too late.
- A completed drive reports step index, cumulative elapsed milliseconds, `before` and `actual`. Studio validates both observations. A failed drive does not produce invented data for later checks. Only separate check indices can request images; at most three per job and only with explicit image permission.
- The same three-run execution grant and 45-second per-run deadline apply. A passing route is evidence about those checks for the tested revision, not permission to write or a general quality verdict. [Tested Auto](tested-auto.md) requires an additional explicit grant.

## What the integration test does

`npm run test:route` uses a scripted worker on an isolated Pi and real Godot WebGL. It does not use a model provider. The worker tries a blocked route first. After the failed crossing, it reads the result and uses a 21-step route including the negative gate check, diagonal collection, unlock, arrival and reset. It changes only the speed constant in memory (4.2 → 5.3) and verifies the exact same 21 steps on the new revision.

Separately authorized game images verify the gold pass and red barrier, then the missing pass, then the open route with the ferry at the dock. The test checks image digests and actual pixels, not just HUD strings. It also verifies that a picture of an unreached check is unavailable, that all disk bytes stay unchanged during testing and that Undo restores the original project after the one explicitly authorized Auto write.

`npm run test:playtest` also covers parser, evidence and routing limits, including synthetic malformed reports. The Godot input suite checks physical and logical key state, release ordering and timeouts in disposable headless fixtures. Protocol fixtures are not gameplay evidence.
