import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ReviewDesk } from "../roam/frame-access.ts";
import { serveReviews } from "../roam/review-server.ts";
import { capture, workbench } from "../roam/workbench.ts";

const session = "session";
const lease = "project";
const owner = { principal: { kind: "person", person: "owner", signIn: "original" } };
const other = { principal: { ...owner.principal, signIn: "another-login" } };
const before = '[gd_scene format=3]\n[node name="Board" type="Node"]\n';
const after =
	'[gd_scene format=3]\n[ext_resource type="Script" path="res://board.gd" id="a"]\n[node name="Board" type="Node"]\nscript = ExtResource("a")\n';
const script = "extends Node\nconst SCORE = 10\n";
const yes = () => true;

// Use the production desk, workbench and file transaction, without starting a server or worker.
async function fixture(t) {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "studio-auto-")));
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 4 }));
	const scene = join(folder, "board.tscn"),
		created = join(folder, "board.gd");
	await writeFile(join(folder, "project.godot"), 'config_version=5\n[application]\nconfig/name="Fixture"\n');
	await writeFile(scene, before);
	const w = workbench(await capture(folder, "board.tscn"));
	for (const [key, body] of [
		["board.tscn", after],
		["board.gd", script],
	]) {
		const staged = w.stage({ key, body, mode: "file", revision: w.revision() });
		assert(staged.revision, staged.error);
	}
	const patch = w.submit({ revision: w.revision(), summary: "Attach board script" });
	assert(patch.view, patch.error);
	patch.view.trial = JSON.stringify({ result: "passed", input: "jump" });

	const at = { machine: "local", folder };
	const replaced = [],
		closed = [];
	const project = {
		lease,
		folder,
		expires: Date.now() + 900_000,
		close: () => closed.push(lease),
		reset() {},
	};
	let create;
	const reviews = serveReviews(
		{
			serve(type, setup) {
				assert.equal(type, ReviewDesk);
				create = setup;
			},
		},
		() => undefined,
		(root, keys) => replaced.push({ root, keys }),
	);
	// Pi keys this remote by person, not sign-in: both logins must use the
	// same factory instance, including the same public notifications.
	const signals = [];
	const desk = create(
		{ session, ...at },
		owner.principal,
		{},
		{
			get: () => ({ rows: {} }),
			liveQuery: () => ({ value: { rows: [owner.principal, other.principal], more: false } }),
			on(_, fn) {
				queueMicrotask(() => fn({ value: { rows: [owner.principal, other.principal], more: false } }));
			},
			writable: (revision) => {
				signals.push(revision);
				return { set: (next) => signals.push(next) };
			},
			open(start, stop) {
				start();
				t.after(stop);
			},
			derive: () => () => signals.at(-1),
		},
	);
	const state = (ctx = owner) => desk.readStatus({}, ctx);
	const open = (login = owner, grant = project) =>
		reviews.openProject(session, at, login.principal.person, login.principal.signIn, grant);
	assert(open());
	function arm() {
		assert(reviews.automation(session, lease, true));
		const token = reviews.auto(session, lease);
		assert(token);
		return token;
	}
	async function original() {
		assert.equal(await readFile(scene, "utf8"), before);
		assert.deepEqual((await readdir(folder)).sort(), ["board.tscn", "project.godot"]);
	}
	return { reviews, patch, project, scene, created, desk, state, signals, open, arm, original, replaced, closed };
}

test("Review is the default; Auto is lease-specific, non-replayable and incompatible with pending review", async (t) => {
	const { reviews, patch, desk, state, arm, original, closed } = await fixture(t);
	assert.equal(reviews.auto(session, lease), undefined);
	assert.equal(reviews.automation(session, "wrong", true), false);
	assert.equal(await reviews.automate(session, lease, "missing", patch, yes), false);
	assert(reviews.submit(session, lease, patch));
	assert.equal(reviews.automation(session, lease, true), false);
	assert(await desk.reject({ id: patch.view.id }, owner));
	const old = arm();
	assert((await state()).auto);
	assert.deepEqual(await state(other), { armed: true, busy: false });
	assert.equal(reviews.automation(session, lease, true), false);
	assert.equal(reviews.submit(session, lease, patch), false);
	assert.equal(reviews.auto(session, "wrong"), undefined);
	assert.equal(reviews.automation(session, "wrong", false), false);
	assert.equal(reviews.auto(session, lease), old);
	assert(reviews.automation(session, lease, false));
	const token = arm();
	assert.notEqual(token, old);
	assert.equal(await reviews.automate(session, lease, old, patch, yes), false);
	assert.equal(await reviews.automate(session, "wrong", token, patch, yes), false);
	assert.equal(await reviews.automate("another", lease, token, patch, yes), false);
	assert.equal(reviews.auto(session, lease), token);
	assert(await desk.finish({ desk: (await state()).desk }, owner));
	assert.deepEqual(closed, [lease]);
	assert.equal(reviews.auto(session, lease), undefined);
	assert.equal(await reviews.automate(session, lease, token, patch, yes), false);
	assert.equal(reviews.guarded(session), false);
	await original();
});

test("turning Auto off leaves owner Apply and the ordinary Review receipt intact", async (t) => {
	const { reviews, patch, desk, state, arm, original, closed } = await fixture(t);
	arm();
	assert(reviews.automation(session, lease, false));
	assert(reviews.submit(session, lease, patch));
	const { id, next, base } = patch.view;
	assert.deepEqual((await state()).pending, patch.view);
	assert.deepEqual(await state(other), { armed: true, busy: false });
	assert.equal(await desk.apply({ id, next }, owner), "");
	assert.deepEqual(closed, [lease]);
	assert.equal((await state()).automatic, undefined);
	assert.equal((await state()).undo.id, id);
	// Unlike Auto, a manual receipt follows the owner across sign-ins.
	assert.equal((await state(other)).undo.id, id);
	assert.equal(await desk.undo({ id, base }, other), "");
	await original();
});

test("one synchronous claim, real write, private after-action preview and exact owner undo", async (t) => {
	const { reviews, patch, desk, state, signals, arm, scene, created, original, replaced, closed } = await fixture(t);
	const token = arm();
	const { id, base } = patch.view;
	const finish = { desk: (await state()).desk, discard: id };
	const armed = desk.status();
	const writing = reviews.automate(
		session,
		lease,
		token,
		patch,
		() => !reviews.available(session, lease) && !reviews.auto(session, lease),
	);
	const writingSignal = desk.status();
	assert.notEqual(writingSignal, armed);
	const locked = await state();
	assert(locked.busy && !locked.auto);
	assert.equal(reviews.auto(session, lease), undefined);
	assert.equal(reviews.available(session, lease), false);
	assert.equal(reviews.submit(session, lease, patch), false);
	assert.equal(reviews.automation(session, lease, true), false);
	assert.equal(await reviews.automate(session, lease, token, patch, yes), false);
	assert.equal(await desk.finish({ desk: finish.desk }, owner), false);
	assert(await writing, (await state()).autoIssue);
	assert.equal(await readFile(scene, "utf8"), after);
	assert.equal(await readFile(created, "utf8"), script);
	assert.deepEqual(closed, [lease]);
	const invalidation = { root: patch.folder, keys: ["board.tscn", "board.gd"] };
	assert.deepEqual(replaced, [invalidation]);
	const status = await state();
	assert(status.armed && !status.project && !status.pending && !status.busy && !status.auto && !status.autoIssue);
	assert.equal(status.undo.id, id);
	assert.deepEqual(status.automatic, patch.view);
	assert.notEqual(desk.status(), writingSignal);
	for (const signal of signals) assert.match(signal, /^[a-f0-9-]{36}$/);
	assert.deepEqual(await state(other), { armed: true, busy: false });
	assert.equal(await desk.finish(finish, other), false);
	assert(await desk.undo({ id, base }, other));
	assert(await desk.undo({ id, base: "0".repeat(64) }, owner));
	assert.equal(await desk.undo({ id, base }, owner), "");
	assert.deepEqual(replaced, [invalidation, invalidation]);
	const undone = await state();
	assert(undone.armed && !undone.automatic && !undone.undo);
	await original();
});

test("disk conflict consumes Auto without creating pending review or leaking the issue to another login", async (t) => {
	const { reviews, patch, state, arm, open, project, original, replaced } = await fixture(t);
	const token = arm();
	await writeFile(join(project.folder, "project.godot"), "; changed\n", { flag: "a" });
	assert.equal(await reviews.automate(session, lease, token, patch, yes), false);
	assert.equal(reviews.auto(session, lease), undefined);
	assert.equal(await reviews.automate(session, lease, token, patch, yes), false);
	const s = await state();
	assert(s.armed && s.autoIssue && !s.pending && !s.automatic && !s.undo && !s.busy && !s.auto);
	assert(reviews.available(session, lease));
	reviews.cancel(session, lease);
	assert((await state()).autoIssue);
	assert.equal((await state(other)).autoIssue, undefined);
	assert(open(other, { ...project, lease: "fresh" }));
	assert.equal((await state(other)).autoIssue, undefined);
	assert.equal(reviews.auto(session, "fresh"), undefined);
	assert.deepEqual(replaced, []);
	await original();
});

for (const revoke of ["disable", "cancel", "expire", "abort"]) {
	test(`in-flight ${revoke} revokes the transaction without releasing the guard`, async (t) => {
		const { reviews, patch, state, project, arm, original, replaced } = await fixture(t);
		const token = arm();
		const caller = new AbortController();
		const writing = reviews.automate(session, lease, token, patch, () => !caller.signal.aborted);
		if (revoke === "disable") assert(reviews.automation(session, lease, false));
		if (revoke === "cancel") reviews.cancel(session, lease);
		if (revoke === "expire") project.expires = Date.now();
		if (revoke === "abort") caller.abort();
		assert.equal(await writing, false);
		if (revoke === "expire" || revoke === "cancel") assert.equal(reviews.automation(session, lease, true), false);
		assert.equal(reviews.auto(session, lease), undefined);
		assert.equal(await reviews.automate(session, lease, token, patch, yes), false);
		const s = await state();
		assert(s.armed && !s.pending && !s.undo && !s.busy);
		assert.deepEqual(replaced, []);
		await original();
	});
}

test("wrong project and late withdrawal fail closed, even after installation of the last file", async (t) => {
	const { reviews, patch, project, state, arm, created, original, replaced } = await fixture(t);
	// Keep the bundle valid on disk; only the project authorization mismatches.
	project.folder = join(patch.folder, "other");
	assert.equal(await reviews.automate(session, lease, arm(), patch, yes), false);
	project.folder = patch.folder;
	let installed = false;
	const writing = reviews.automate(session, lease, arm(), patch, () => {
		installed = existsSync(created);
		return !installed;
	});
	assert.equal(await writing, false);
	assert(installed && (await state()).autoIssue);
	assert.deepEqual(replaced, []);
	await original();
});
