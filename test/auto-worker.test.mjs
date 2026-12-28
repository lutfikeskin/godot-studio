// Protocol tests only: a disposable Pi server, a scripted main-session worker and
// synthetic owner observation messages. No engine or browser; NOT gameplay evidence.
import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as c, until, Workspace } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { FrameKind, ProjectScope, ReviewDesk } from "../roam/frame-access.ts";
import { encodePictures } from "../roam/pictures.ts";
import { Library } from "../roam/projects.ts";
import { crystal } from "./obj-sample.mjs";
import { cue } from "./wav-sample.mjs";

const root = resolve(process.env.STUDIO_TEST_PLUGIN ?? "roam");
const scene = "active.tscn";
const main = "main.tscn";
const script = "shared.gd";
const original = "extends Node\nconst VALUE = 1\n";
const changed = original.replace("1", "2");
const summary = "Synthetic protocol fixture";
const check = { op: "check", path: ".", property: "exists", cmp: "eq", value: true, ms: 0 };
const press = { op: "press", key: "ArrowRight", ms: 400 };
const click = { op: "click", x: 320, y: 180 };
const media = { allowPng: true, allowWav: true, allowObj: true };

// Reactive state is shared between holds. Even a second login that knows the
// exact session, view and ticket should see only an opaque invalidation signal.
async function invalidation(cell, ctx, ...privateValues) {
	const signal = await until(cell, () => true, ctx);
	assert.match(signal, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
	assert(!privateValues.includes(signal));
	return signal;
}

async function exercise(t, run, withMedia = false) {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "studio-auto-")));
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 4 }));
	const put = (key, body) => writeFile(join(folder, key), body);
	const disk = (key) => readFile(join(folder, key), "utf8");
	await put(
		"project.godot",
		`config_version=5\n[application]\nconfig/name="Fixture"\nrun/main_scene="res://${main}"\n`,
	);
	// Both entry points package the same script: coverage alone must not authorize the wrong scene.
	for (const key of [main, scene]) {
		await put(
			key,
			`[gd_scene format=3]\n[ext_resource type="Script" path="res://${script}" id="s"]\n[node name="Root" type="Node"]\nscript = ExtResource("s")\n`,
		);
	}
	await put(script, original);
	await put("outside.gd", original);
	if (withMedia) {
		const [png] = encodePictures(JSON.stringify([{ index: 0, width: 1, height: 1, rgb: "AAAA" }]), [0]);
		await put("pixel.png", Buffer.from(png.image.data, "base64"));
		await put("cue.wav", cue().wav);
		await put("mesh.obj", crystal());
		await put(
			"media.gd",
			'extends Node\nconst P = preload("res://pixel.png")\nconst W = preload("res://cue.wav")\nconst M = preload("res://mesh.obj")\n',
		);
	}
	const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER], leaveOut: ["ssh"] }, c);
	let h;
	try {
		const { name, person } = await owner(server, c);
		const { login, other, machine } = await server.host.root(async (ctx) => {
			const accounts = await ctx.get(SignIns, {});
			const issue = async (label) => {
				const { signIn } = await accounts.issue(
					{ person, name, provider: "test", subject: person, label, kind: "browser" },
					ctx,
				);
				return { kind: "person", name, person, signIn };
			};
			const one = await ctx.get(OneThing, { kind: ThisDevice.name });
			return {
				login: await issue("auto"),
				other: await issue("other"),
				machine: await until(one.thing, Boolean, ctx),
			};
		}, c);
		assert.notEqual(login.signIn, other.signIn);
		const revokeLogin = () =>
			server.host.root(async (ctx) => {
				const signIns = await ctx.get(SignIns, {});
				assert(await signIns.revoke({ person, signIn: login.signIn }, ctx));
			}, c);
		const at = { machine, folder };
		h = await testHarness(
			server,
			{
				plugins: [
					root,
					resolve("node_modules/@earendil-works/pi-roam/plugins/tools"),
					resolve("node_modules/@earendil-works/pi-roam/plugins/environments"),
				],
				location: at,
			},
			c,
		);
		const session = h.session;
		const params = { session, view: "auto" };
		// The worker must not be able to grant itself a test or a write via the owner remote.
		await assert.rejects(
			server.host.root(async (ctx) => ctx.get(ProjectScope, params), c, { principal: { kind: "worker", session } }),
		);
		const ask = async (code) => {
			const tool = fauxToolCall("codemode", { code });
			let response;
			h.respond([
				fauxAssistantMessage([tool], { stopReason: "toolUse" }),
				({ messages }) => {
					response = messages.findLast((m) => m.role === "toolResult" && m.toolCallId === tool.id);
					return fauxAssistantMessage([fauxText("done")]);
				},
			]);
			assert.equal((await h.ask("Protocol fixture only.", c)).status, "done");
			assert.equal(response?.toolName, "codemode");
			return response;
		};
		const agent = async (method, args = {}) => {
			const response = await ask(`
				const r = await tools.lutfy__godot__frame__${method}(${JSON.stringify(args)});
				if (!r.available) return r;
				const { rules, sceneGuide, ...data } = JSON.parse(r.data);
				return data;
			`);
			const text = response.content.at(-1).text;
			assert(!response.isError, text.slice(0, 300));
			return JSON.parse(text);
		};
		const blocked = async () => {
			const path = join(folder, "blocked.txt");
			const response = await ask(`return await tools.write(${JSON.stringify({ path, content: "blocked" })});`);
			assert.match(response.content.map((x) => x.text).join(" "), /Godot Studio Review/);
			await assert.rejects(readFile(path), { code: "ENOENT" });
		};
		const afterRelease = await server.host.root(
			async (ctx) => {
				const here = await ctx.get(Workspace, { workspace: h.workspace });
				const { thing } = await here.makeThing({ kind: FrameKind.name, name: "Godot Studio", input: {} }, ctx);
				await h.held(thing, (entry) => entry.granted.has("use"), c);
				const launch = await (await ctx.get(Library, {})).open({ folder, scene }, ctx);
				assert(launch.frame, launch.error);
				const scope = await ctx.get(ProjectScope, params);
				const desk = await ctx.get(ReviewDesk, { session, ...at });
				const state = () => desk.readStatus({}, ctx);
				const { manifest, error } = await scope.preview({ at, run: `${launch.frame.token}:7:1` }, ctx);
				assert(manifest, error);
				assert.equal(manifest.main, main);
				assert.equal(manifest.scene, scene);
				const { ticket } = manifest;
				const automation = (enable) => scope.automation({ ticket, enable }, ctx);
				const testing = (enable, permissions = {}) => scope.testing({ ticket, enable, ...permissions }, ctx);
				const otherLogin = (fn) =>
					server.host.root(
						async (ctx) =>
							fn({
								ctx,
								scope: await ctx.get(ProjectScope, params),
								desk: await ctx.get(ReviewDesk, { session, ...at }),
							}),
						c,
						{ principal: other },
					);
				assert.equal(await automation(true), false);
				const lease = await scope.allow({ ticket, thing }, ctx);
				assert(lease.grant && lease.seconds > 0 && lease.seconds <= 900);
				assert.equal((await state()).project, lease.grant);
				const project = () => agent("project");
				const arm = async () => {
					assert(await automation(true));
					const { auto, testing } = await project();
					assert(typeof auto === "string" && auto && auto !== ticket && auto !== lease.grant);
					assert(testing.enabled && !testing.visuals);
					assert.equal((await state()).auto, true);
					return auto;
				};
				const stage = async (revision, key = script, body = changed) => {
					const draft = await agent("stage", { revision, key, mode: "file", body });
					assert.equal(draft.status, "staged-in-memory", draft.error);
					assert(draft.revision && draft.revision !== revision);
					return draft.revision;
				};
				const submit = (revision, auto) => agent("submit", { revision, summary, auto });
				const refused = async (revision, auto) => {
					const result = await submit(revision, auto);
					assert(result.error || result.available === false, JSON.stringify(result));
					const s = await state();
					assert(!s.busy && !s.pending && !s.automatic && !s.undo);
					assert.equal(await disk(script), original);
				};
				// Only exchange protocol messages. Never visit a launch URL or run a pack.
				const trial = async (revision, { entry = scene, input = press, outcome = "passed" } = {}) => {
					const steps = input ? [input, check] : [check];
					const job = await agent("playtest", { revision, scene: entry, plan: JSON.stringify(steps) });
					assert.equal(job.state, "queued", job.error);
					const { id } = job;
					const { frame } = await scope.begin({ ticket, id }, ctx);
					assert(frame?.token);
					const observations = input ? [{ index: 0, elapsed: 400 }] : [];
					if (outcome !== "error")
						observations.push({ index: observations.length, elapsed: 420, actual: outcome === "passed" });
					assert(
						await scope.finishTest(
							{ ticket, id, token: frame.token, observations: JSON.stringify(observations), error: "" },
							ctx,
						),
					);
					const report = await agent("report", { id });
					assert.equal(report.state, outcome);
					assert.equal(report.scene, entry);
					assert.equal(report.revision, revision);
					const data = JSON.stringify(report);
					assert(!data.includes(frame.token) && !data.includes(ticket) && !data.includes(lease.grant));
					return report;
				};
				return run({
					ctx,
					scope,
					desk,
					state,
					ticket,
					testing,
					automation,
					otherLogin,
					revokeLogin,
					arm,
					project,
					agent,
					stage,
					trial,
					submit,
					refused,
					blocked,
					put,
					disk,
				});
			},
			c,
			{ principal: login },
		);
		await afterRelease?.();
		assert.deepEqual(h.errors, []);
	} finally {
		try {
			await h?.close(c);
		} finally {
			await server.close(c);
		}
	}
}

test("Auto protocol: owner login, execution and media consent are separate; Review stays the default", (t) =>
	exercise(
		t,
		async (fixture) => {
			const { testing, automation, otherLogin, scope, ticket, ctx, state } = fixture;
			const { arm, project, agent, stage, submit, refused } = fixture;
			const other = (enable) => otherLogin(({ ctx, scope }) => scope.automation({ ticket, enable }, ctx));
			assert.equal(await automation(true), false);
			for (const missing of Object.keys(media)) {
				assert.equal(await testing(true, { ...media, [missing]: false }), false);
				assert.equal(await automation(true), false);
			}
			assert(await testing(true, media));
			assert.equal(await other(true), false);
			assert.equal(await scope.automation({ ticket: "wrong", enable: true }, ctx), false);
			const base = await project();
			assert.equal(base.auto, undefined);
			const revision = await stage(base.revision);
			const token = await arm();
			assert.equal(await other(false), false);
			assert.equal(await automation(true), false);
			assert.equal((await project()).auto, token);
			const plan = JSON.stringify([press, check]);
			assert.match((await agent("playtest", { revision, scene, plan, frames: [1] })).error, /permission required/i);
			assert(await testing(false));
			assert.equal((await project()).auto, undefined);
			assert.equal(await automation(true), false);
			await refused(revision, token);
			assert.equal((await submit(revision)).status, "pending-owner-review");
			assert((await state()).pending);
			assert(await scope.close({ ticket }, ctx));
			assert.equal(await automation(true), false);
			assert.deepEqual(await project(), { available: false });
		},
		true,
	));

test("Auto protocol: execution revocation invalidates a running trial and its completion token", (t) =>
	exercise(t, async ({ testing, arm, project, stage, agent, scope, ticket, ctx, refused, automation, otherLogin }) => {
		assert(await testing(true));
		const auto = await arm();
		const revision = await stage((await project()).revision);
		const { id } = await agent("playtest", { revision, scene, plan: JSON.stringify([press, check]) });
		const { frame } = await scope.begin({ ticket, id }, ctx);
		assert(frame?.token);
		const signal = await invalidation(scope.trial, ctx, ticket, id, auto, revision, frame.token);
		const trial = JSON.parse(await scope.readTrial({ ticket }, ctx));
		assert.equal(trial.latest.id, id);
		assert.equal(trial.latest.state, "running");
		assert.equal(await scope.readTrial({ ticket: "wrong" }, ctx), "");
		const observations = JSON.stringify([
			{ index: 0, elapsed: 400 },
			{ index: 1, elapsed: 420, actual: true },
		]);
		const completion = { ticket, id, token: frame.token, observations, error: "" };
		await otherLogin(async ({ ctx, scope, desk }) => {
			await invalidation(scope.trial, ctx, ticket, id, auto, revision, frame.token);
			assert.equal(await scope.finishTest(completion, ctx), false);
			assert.equal(await scope.readTrial({ ticket }, ctx), "");
			const status = await desk.readStatus({}, ctx);
			assert(!status.project && !status.auto && !status.desk);
		});
		assert(await automation(false));
		assert.equal(await automation(true), false); // Cannot adopt a trial already in flight.
		assert(await testing(false));
		assert.notEqual(await invalidation(scope.trial, ctx, id, ticket, revision), signal);
		assert.equal(await scope.finishTest(completion, ctx), false);
		assert.deepEqual(await agent("report", { id }), { available: false });
		assert(await testing(true));
		assert.equal((await project()).auto, undefined);
		await refused(revision, auto);
		const fresh = await arm();
		await refused(revision, fresh);
		assert(await scope.close({ ticket }, ctx));
		assert.equal(await scope.readTrial({ ticket }, ctx), "");
		await refused(revision, fresh);
	}));

test("Auto protocol: releasing the granting hold cancels Auto even when another login holds the same scope", (t) =>
	exercise(t, async ({ testing, arm, project, stage, trial, submit, agent, disk, otherLogin, ticket }) => {
		assert(await testing(true));
		const auto = await arm();
		const revision = await stage((await project()).revision);
		const { id } = await trial(revision);
		// Keep B's hold across A's root exit. Neither login is revoked and neither calls close().
		const held = Promise.withResolvers();
		const released = Promise.withResolvers();
		const second = otherLogin(async ({ ctx, scope, desk }) => {
			assert.equal((await desk.readStatus({}, ctx)).desk, undefined);
			assert.equal(await scope.readTrial({ ticket }, ctx), "");
			held.resolve();
			await released.promise;
			const result = await submit(revision, auto);
			assert.equal(await disk(script), original, "Auto outlived its granting hold");
			assert(result.error || result.available === false);
			assert.deepEqual(await project(), { available: false });
			assert.deepEqual(await agent("report", { id }), { available: false });
			assert.equal(await scope.automation({ ticket, enable: true }, ctx), false);
			const s = await desk.readStatus({}, ctx);
			assert(s.armed && s.desk && !s.project && !s.auto && !s.pending && !s.automatic && !s.undo);
			assert(await desk.finish({ desk: s.desk }, ctx));
		});
		await Promise.race([held.promise, second]);
		return () => {
			released.resolve();
			return second;
		};
	}));

test("Auto protocol: revoking the granting login after a pass blocks submit even with a second hold", (t) =>
	exercise(t, async (fixture) => {
		const { testing, arm, project, stage, trial, submit, agent, disk } = fixture;
		const { ticket, otherLogin, revokeLogin } = fixture;
		assert(await testing(true));
		const auto = await arm();
		const revision = await stage((await project()).revision);
		const { id } = await trial(revision);
		// Keep the very same remotes held. The login ends, not the object lifetime.
		await otherLogin(async ({ ctx, scope, desk }) => {
			assert.equal((await desk.readStatus({}, ctx)).desk, undefined);
			await revokeLogin();
			const result = await submit(revision, auto);
			assert.equal(await disk(script), original, "Revoked Auto permission wrote to disk");
			assert(result.error || result.available === false);
			assert.deepEqual(await project(), { available: false });
			assert.deepEqual(await agent("report", { id }), { available: false });
			assert.equal(await scope.readTrial({ ticket }, ctx), "");
			const recovered = await desk.readStatus({}, ctx);
			assert(recovered.armed && recovered.desk && !recovered.project && !recovered.auto && !recovered.busy);
			assert(!recovered.pending && !recovered.undo && !recovered.automatic);
			assert(await desk.finish({ desk: recovered.desk }, ctx));
			assert.equal((await desk.readStatus({}, ctx)).armed, false);
		});
	}));

test("Auto protocol: revoking the granting login after apply keeps the private receipt inaccessible", (t) =>
	exercise(t, async (fixture) => {
		const { testing, arm, project, stage, trial, submit, disk } = fixture;
		const { state, otherLogin, revokeLogin } = fixture;
		assert(await testing(true));
		const auto = await arm();
		const revision = await stage((await project()).revision);
		await trial(revision);
		assert.equal((await submit(revision, auto)).status, "applied-auto");
		const receipt = await state();
		assert(receipt.automatic?.trial && receipt.undo);
		await otherLogin(async ({ ctx, desk }) => {
			assert.equal((await desk.readStatus({}, ctx)).desk, undefined);
			await revokeLogin();
			assert(!(await state()).automatic, "Revoked login still read the private Auto receipt");
			const recovered = await desk.readStatus({}, ctx);
			assert(recovered.armed && recovered.desk && !recovered.busy && !recovered.auto);
			assert(!recovered.automatic && !recovered.undo && !recovered.pending && !recovered.project);
			const { id, base } = receipt.undo;
			assert(await desk.undo({ id, base }, ctx), "Another login must not inherit Undo");
			assert(await desk.finish({ desk: recovered.desk }, ctx));
			assert.equal((await desk.readStatus({}, ctx)).armed, false);
			assert.equal(await disk(script), changed);
		});
	}));

test("Auto protocol: a prior pass, a check without input and incomplete observations do not qualify", (t) =>
	exercise(t, async ({ testing, arm, project, stage, trial, refused }) => {
		assert(await testing(true));
		const revision = await stage((await project()).revision);
		await trial(revision);
		const token = await arm();
		await refused(revision, token);
		await trial(revision, { input: null });
		await refused(revision, token);
		await trial(revision, { outcome: "error" });
		await refused(revision, token);
	}));

test("Auto protocol: exact launch scene, current revision and every changed file in the test pack", (t) =>
	exercise(t, async ({ testing, arm, project, stage, trial, refused, disk }) => {
		assert(await testing(true));
		const token = await arm();
		const revision = await stage((await project()).revision);
		await refused(revision, token);
		await trial(revision, { entry: main });
		await refused(revision, token);
		await trial(revision);
		// Identical content, new draft revision: a hash match is not enough.
		const next = await stage(revision);
		await refused(revision, token);
		await refused(next, token);
		const uncovered = await stage(next, "outside.gd");
		await trial(uncovered);
		await refused(uncovered, token);
		assert.equal(await disk("outside.gd"), original);
	}));

test("Auto protocol: a changed disk snapshot consumes the write attempt without overwriting or queuing", (t) =>
	exercise(t, async ({ testing, arm, project, stage, trial, refused, state, put, disk }) => {
		assert(await testing(true));
		const token = await arm();
		const revision = await stage((await project()).revision);
		await trial(revision);
		// Even an untouched file outside the tested closure participates in conflict detection.
		await put("outside.gd", changed);
		await refused(revision, token);
		assert.equal(await disk("outside.gd"), changed);
		const s = await state();
		assert(s.armed && !s.auto && s.autoIssue);
		await put("outside.gd", original);
		await refused(revision, token);
	}));

test("Auto protocol: only a fresh token and latest pass can apply once; owner receipt, guard and Undo", (t) =>
	exercise(t, async (fixture) => {
		const { ctx, desk, testing, automation, arm, state, otherLogin } = fixture;
		const { project, agent, stage, trial, submit, refused, blocked, disk } = fixture;
		assert(await testing(true));
		const first = await arm();
		await blocked();
		const extra = "extra.gd";
		const dependency = "extends RefCounted\n";
		const updated = `${changed}const EXTRA = preload("res://${extra}")\n`;
		const before = await disk(scene);
		const after = before.replace('name="Root"', 'name="Updated"');
		const created = await stage((await project()).revision, extra, dependency);
		const linked = await stage(created, script, updated);
		const revision = await stage(linked, scene, after);
		await trial(revision);
		assert(await automation(false));
		await refused(revision, first);
		const token = await arm();
		assert.notEqual(token, first);
		await refused(revision, token);
		await trial(revision, { outcome: "failed" });
		await refused(revision, token);
		const report = await trial(revision, { input: click });
		await refused(revision);
		await refused(revision, first);
		await refused(revision, "wrong");
		const signal = await invalidation(desk.status, ctx, revision, token, report.id);
		const result = await submit(revision, token);
		assert.equal(result.status, "applied-auto", result.error);
		assert.deepEqual(result.files.toSorted(), [scene, extra, script]);
		assert.equal(result.test, report.id);
		assert.equal(result.revision, revision);
		assert.equal(await disk(scene), after);
		assert.equal(await disk(script), updated);
		assert.equal(await disk(extra), dependency);
		const s = await state();
		assert(s.armed && !s.auto && !s.busy && !s.pending && !s.project);
		const { id, base, next } = s.undo;
		const secrets = [id, s.desk, token, revision, report.id];
		assert.notEqual(await invalidation(desk.status, ctx, ...secrets), signal);
		assert.equal(s.automatic.id, id);
		assert.equal(s.automatic.base, base);
		assert.equal(s.automatic.next, next);
		assert.equal(s.automatic.summary, summary);
		assert.deepEqual(JSON.parse(s.automatic.trial), report);
		assert.deepEqual(
			s.automatic.files.map(({ key, created, before, after }) => ({ key, created, before, after })),
			[
				{ key: extra, created: true, before: "", after: dependency },
				{ key: script, created: false, before: original, after: updated },
				{ key: scene, created: false, before, after },
			],
		);
		assert.deepEqual(await project(), { available: false });
		assert.deepEqual(await agent("report", { id: report.id }), { available: false });
		assert.deepEqual(await submit(revision, token), { available: false });
		assert.equal(await testing(true), false);
		assert.equal(await automation(true), false);
		await blocked();
		await otherLogin(async ({ ctx, desk }) => {
			await invalidation(desk.status, ctx, ...secrets);
			const status = await desk.readStatus({}, ctx);
			assert(await desk.undo({ id, base }, ctx));
			assert.equal(await desk.finish({ desk: s.desk, discard: id }, ctx), false);
			assert(!status.automatic && !status.undo && !status.desk, "Private Auto receipt exposed to a second sign-in");
		});
		assert.equal(await desk.finish({ desk: s.desk }, ctx), false);
		assert.equal(await desk.undo({ id, base }, ctx), "");
		assert.equal(await disk(script), original);
		assert.equal(await disk(scene), before);
		await assert.rejects(disk(extra), { code: "ENOENT" });
		const undone = await state();
		assert(undone.armed && !undone.undo && !undone.automatic && !undone.auto && !undone.project);
		assert.deepEqual(await project(), { available: false });
		assert.equal(await desk.finish({ desk: s.desk }, ctx), true);
	}));
