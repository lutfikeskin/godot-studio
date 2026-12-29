# Longer tasks without silent renewal

A draft may outlast a single development pass. The owner can keep that draft available while a project conversation continues, without giving the agent permanent access.

## Read the activity

In Inspect, start Project Review. Open **Manage permission → Task progress**. Studio shows elapsed and remaining time, the current draft revision, the files that differ from disk, and up to 12 recent events, newest first. The agent cannot author these events. An edit records an actual change to draft bytes, not a disk write. Repeating identical content or resetting an untouched file does not count. The test count includes attempts, not just passes.

![Task details for a disposable game: the old draft failed, main.tscn was edited, and renewal is blocked while testing is enabled](gallery/task.png)

For example, the pictured test expected the pilot to start at x=208 but observed 320. A subsequent scene edit changed the draft revision. **Earlier revision** makes the difference explicit: that failure is not evidence of how the new game plays. Re-test the new revision.

## Continue with the same draft

1. Keep the same Inspect view, project conversation and Pi login open. If the agent is still busy, ask it to finish its current step. Wait for any pending write or review. Rejecting a proposal resets the draft.
2. Turn off playtesting. This ends Auto and image access and clears trial details from task history. Counts remain. This does not retract evidence already attached to a pending proposal. To keep reviewing a test, do that **before** revoking it.
3. Review the current scope. Check the acknowledgement and choose **Renew source sharing** before expiry. If the draft or permission state changes, check the new state first. If files changed on disk, Studio refuses to extend the old snapshot. It never silently merges an external save. The checks are optimistic; an external process can still write after the last check. Any later application is a separate guarded transaction.
4. Continue the conversation explicitly if needed. The remaining window starts from renewal time and lasts **at most 15 minutes**. It cannot extend past **45 minutes from the initial grant**. For example, renewing at minute 12 ends sharing at minute 27, not 30. No new test, media, visual or Auto authority is granted. Give fresh permissions if needed.

This is not a background job, a second chat, a paid model call or a durable checkpoint. It will not send a message, keep a browser alive, restart a stopped agent or save a game. Closing the view, switching sessions, losing the granting hold or login, expiry and revocation still end sharing. For durable recovery, save a **project version** of approved disk files. Versions do not include an in-memory draft.

## Boundaries and verification

- The owner fetches the timeline using the login-checked private trial RPC. The shared notification is opaque. `project({}).task` gives the worker only countdowns and totals, not the owner's renewal tokens. Agent guidance asks it to summarize verified and untested work before losing access.
- The server checks the current ticket, activity epoch, revision, granting hold, login, time, unchanged approved files and idle desk. A disk check cannot resurrect an expired or revoked grant. The initial grant, every renewal and each permission change rotate a private token. A late request cannot replay approval after a permission change. The server enforces both elapsed and wall-clock deadlines. Revocation always remains available.
- `test:task-files` uses a controlled clock for boundary and race cases. `test:auto-worker` checks the same lifecycle across actual isolated Pi logins and scripted agent calls using synthetic protocol messages. Neither is gameplay evidence.
- `test:task` inserts a renewal into a real Godot WebGL run. It checks the failed baseline, retained edit, bilingual consent reset, discarded test details and refusal of the old write token. A fresh authorized run uses ArrowRight and observes the repaired movement. Automatic application, explicit reload and byte-for-byte file Undo complete the journey. The 45-minute limit is verified with a controlled clock, not a 45-minute browser soak.
