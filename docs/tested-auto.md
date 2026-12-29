# Tested Auto · One write after a playtest

Keep **Review** if you want to inspect code before it is saved. Auto is a separate decision to let the agent write **one unreviewed bundle**. Neither opening a project nor passing a test gives this authority.

## Example: save a temporary move

1. In Inspect, move an object. In **Changes** select the relevant position, quote it, check the frozen text and add it to your draft. The quoted world position is not necessarily the authored local position.
2. In the same project conversation, review the source inventory and start Project Review. Allow a playtest separately. Read the active project path and scene in **Auto**, tick the acknowledgement and enable it. No message is sent by these controls.
3. Ask the agent to verify the authored value and parent transform, stage the correction only if unambiguous, test player movement from the new position and submit. Send the message yourself. Quotes alone do not authorize reads, execution or edits.
4. **Turn off Auto** to keep a manual draft instead. Revoking playtests or closing project access also disarms Auto. Cancellation cannot undo a completed write.
5. If the agent succeeds, open **Receipt & undo**. Read the observed values, summary and file tabs. A single-line replacement shows that line and a way to expand the entire file. Reopen the scene explicitly to run the saved code. Until you do, the current Inspect instance can still show other temporary edits.
6. Undo checks the receipt against the installed files. If somebody saved over them, Studio refuses to overwrite the new work. Auto Undo is held in memory for the granting Pi login only. Signing out or restarting the plugin/server loses it. Exiting Review with the receipt discards it too. Save a project version first for longer-lived recovery.

![Auto receipt with the tested position change from 320 to 208 and full-file comparison available; folder masked](gallery/auto.png)

## Checks before writing

- **Identity and time.** Auto is off by default. It belongs to the current [source-sharing window](task-runs.md) (at most 15 minutes, no Auto carry-over), login, active scene and session. The authorizing login must still exist and hold the scope. Ending that login does not transfer its data to another device. The owner can explicitly exit the surviving tool guard after a confirmed sign-out.
- **Explicit request.** Read `project({})` when starting work. A grant supplies an opaque `auto` value. Pass it with `submit({revision,summary,auto})` only when the user intends Auto. A missing, revoked or superseded token is not silently converted into the other mode. Never put the token in a user-facing summary.
- **Fresh pass.** After arming, test the exact revision on `project.scene`, which may differ from the main scene. The latest eligible trial must pass with player input (press, [drive](player-routes.md) or click) followed by a separate check. Check an outcome that actually matters; don't add irrelevant steps or weaken assertions. A pass from before arming, an untested edit or merely observing a static node is insufficient.
- **Coverage.** Each changed file must match the SHA-256 of the bytes in the server-built test pack's static scene dependencies. Stay within the existing project limits: eligible .gd and .tscn sources, at most 24 files and 192 KiB before and after combined. No settings, media writes, deletion or arbitrary paths. Request manual Review for work spanning untested scenes; don't artificially attach resources to qualify.
- **One attempt.** Eligibility errors leave the grant available for correction within the remaining budget. Starting the disk transaction spends it, even if a conflict, cancellation or I/O error prevents confirmation. The transaction checks targets and untouched dependencies, including settings and referenced media. A successful write closes project sharing. It does not start another test, reload the scene, lift the tool guard, or change any independent frame permissions.

## What this proves

A pass says which player inputs and observations were reported for a specific draft. The agent chooses its assertions. Matching pack bytes do not prove that a particular branch ran, that the game looks right, or that the code is safe. Playtest, individual media and image permissions remain independent. Only use trusted games and agents. Optimistic filesystem checks and rollback cannot guarantee atomicity against another writer, a crash or a power failure.

- `test:auto-desk`: real disposable transactions and mid-write changes to settings, dependencies and inventory.
- `test:auto-worker`: isolated Pi, multiple logins and a scripted worker with synthetic reports. This verifies authorization and protocol only.
- `test:auto`: isolated Pi and a real silent Godot Web game. A scripted worker uses the frozen X=208 quote while the live Inspector has moved on to 260. The initial check fails at 320. After staging, the game starts at 208 and ArrowRight moves the pilot past 263. Only the tested scene is written. Explicit reload shows 208; disk Undo restores the original files and reopening shows 320. No external model or desktop capture is involved.
