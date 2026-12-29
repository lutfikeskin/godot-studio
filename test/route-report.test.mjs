import assert from "node:assert/strict";
import { test } from "node:test";
import { trials } from "../roam/trial-server.ts";
import { autoCheck } from "../roam/auto-proof.ts";
import { hash } from "../roam/transaction.ts";

const revision = "draft";
const scene = "harbor.tscn";
const workshop = { main: scene, uidIssue: () => undefined, hasScene: (key) => key === scene, revision: () => revision };
const final = { op: "check", path: "HUD/Status", property: "text", cmp: "contains", value: "N", ms: 100 };
const drive = { ...final, op: "drive", keys: ["A", "W"], ms: 300 };
const sceneSource = '[gd_scene format=3]\n[node name="Harbor" type="Node3D"]\n';

function make(t) {
	const s = trials(Date.now() + 900000, () => {});
	t.after(() => s.cancel());
	assert(s.permit(true));
	return s;
}

// Synthetic protocol limits only: actual input and pixel evidence live in
// the headless Godot suite and the Night Ferry WebGL journey.
test("a complete drive report with escaped, maximum-length samples fits the owner and worker contracts", (t) => {
	const s = make(t);
	const steps = [...Array(23).fill(drive), final];
	const request = { revision, scene, plan: JSON.stringify(steps) };
	assert(request.plan.length <= 12000);
	const { id } = s.start(workshop, request);
	const { token } = s.begin(id);
	const body = JSON.stringify(
		steps.map((step, index) => ({
			index,
			elapsed: index * 150 + 100,
			actual: '"'.repeat(299) + "N",
			...(step.op === "drive" ? { before: "\\".repeat(300) } : {}),
		})),
	);
	assert(body.length > 24000 && body.length <= 32000);
	assert(s.complete(id, token, body, ""));
	const report = s.current(id);
	assert.equal(report.state, "passed");
	assert.equal(report.observations.length, 24);
	assert(s.evidence(revision).length < 48000);
	assert.equal(JSON.stringify(report), s.evidence(revision));
});

test("drive is player input for Auto, not a substitute for the independent check or explicit image grant", (t) => {
	const s = make(t);
	const request = { revision, scene, plan: JSON.stringify([drive, final]) };
	assert(s.start(workshop, { ...request, frames: [1] }).error);
	assert(s.visuals(true));
	assert(s.start(workshop, { ...request, frames: [0] }).error);
	assert.equal(s.info().remaining, 3);
	const { id } = s.start(workshop, request);
	const { token } = s.begin(id);
	const body = JSON.stringify([
		{ index: 0, elapsed: 100, before: "A", actual: "N" },
		{ index: 1, elapsed: 120, actual: "N" },
	]);
	assert(s.complete(id, token, body, ""));
	const report = s.current(id);
	const patch = { scene, changes: [{ key: scene, after: sceneSource }] };
	const pack = { token: "permission", job: id, sources: new Map([[scene, hash(sceneSource)]]) };
	const eligible = (job) => autoCheck(pack, "permission", job, revision, patch);
	assert.equal(eligible(report), undefined);
	assert(eligible({ ...report, steps: [drive] }));
	assert(eligible({ ...report, steps: [final] }));
	assert(eligible({ ...report, steps: [final, drive] }));
	assert(eligible({ ...report, state: "failed" }));
	assert(autoCheck(pack, "expired", report, revision, patch));
	assert(autoCheck(pack, "permission", report, "other revision", patch));
});

test("drive without before is not a confirmed result, even with a matching final check", (t) => {
	const s = make(t);
	const request = { revision, scene, plan: JSON.stringify([drive, final]) };
	const { id } = s.start(workshop, request);
	const { token } = s.begin(id);
	const body = JSON.stringify([
		{ index: 0, elapsed: 100, actual: "N" },
		{ index: 1, elapsed: 120, actual: "N" },
	]);
	assert(s.complete(id, token, body, ""));
	assert.equal(s.current(id).state, "error");
});
