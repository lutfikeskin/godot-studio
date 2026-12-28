// Owner remotes + the real main-session worker. The scripted provider never calls a model.
import assert from "node:assert/strict";
import { chmod, cp, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as c, until, Workspace } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { readFrame, sharedFrame } from "../roam/context.ts";
import { FrameKind, FrameShare, ProjectScope, ReviewDesk } from "../roam/frame-access.ts";
import { serveFrames } from "../roam/frame-server.ts";
import { projectPack } from "../roam/library.ts";
import { Library } from "../roam/projects.ts";
import { sourceCatalog } from "../roam/source-server.ts";

const root = resolve(process.env.STUDIO_TEST_PLUGIN ?? "roam");
const before = "const SPEED = 11";
const after = "const SPEED = 12";
const code = `extends Node\n${before}\n`;
const scene = "board.tscn";
const node = { id: "19", path: "/root/Board", type: "Node", source: `res://${scene}`, script: "res://pilot.gd" };
const invalidLaunch = { code: "forbidden", message: "Invalid Godot launch" };
const denied = (result) => assert.match(result, /available[^a-z]+false/, result);
const pending = (result) => assert.match(result, /pending-owner-review/, result);

async function exercise(t, runCheck, spelling = (folder) => folder, rootName = "Harbor") {
	await mkdir(".cache", { recursive: true });
	const dir = await realpath(await mkdtemp(resolve(".cache/identity-fix-desk-")));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 4 }));
	const folder = join(dir, rootName);
	await mkdir(folder);
	const script = join(folder, "pilot.gd");
	await writeFile(script, code);
	await writeFile(join(folder, "project.godot"), 'config_version=5\n[application]\nconfig/name="Fixture"\n');
	await writeFile(
		join(folder, scene),
		'[gd_scene format=3]\n[ext_resource type="Script" path="res://pilot.gd" id="a"]\n[node name="Board" type="Node"]\nscript = ExtResource("a")\n',
	);
	const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, c);
	let h;
	try {
		const { name, person } = await owner(server, c);
		const { signIn, machine } = await server.host.root(async (ctx) => {
			const { signIn } = await (await ctx.get(SignIns, {})).issue(
				{ person, name, provider: "test", subject: person, label: "desk", kind: "browser" },
				ctx,
			);
			const one = await ctx.get(OneThing, { kind: ThisDevice.name });
			return { signIn, machine: await until(one.thing, Boolean, ctx) };
		}, c);
		const at = { machine, folder: await spelling(folder, dir) };
		h = await testHarness(
			server,
			{ plugins: [root, resolve("node_modules/@earendil-works/pi-roam/plugins/environments")], location: at },
			c,
		);
		const session = h.session;
		const ask = async (code) => {
			h.respond([
				fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxText("done")]),
			]);
			await h.ask("Fixture only.", c);
			const result = h.results().at(-1);
			assert(!result.isError, result.text.slice(0, 500));
			return result.text;
		};
		const call = (name, input) => ask(`return await tools.lutfy__godot__frame__${name}(${JSON.stringify(input)});`);
		await server.host.root(
			async (ctx) => {
				const here = await ctx.get(Workspace, { workspace: h.workspace });
				const { thing } = await here.makeThing({ kind: FrameKind.name, name: "Godot Studio", input: {} }, ctx);
				await h.held(thing, () => true, c);
				const launch = await (await ctx.get(Library, {})).open({ folder, scene }, ctx);
				assert(launch.frame, launch.error);
				const run = `${launch.frame.token}:7:1`;
				const target = { run, frame: 5, id: node.id };
				const body = sharedFrame(
					{ run, frame: 5, resource: node.source, mode: "inspect", selected: node.id, items: [node] },
					node,
				);
				const slot = await ctx.get(FrameShare, { session, view: "frame" });
				const scope = await ctx.get(ProjectScope, { session, view: "project" });
				const desk = await ctx.get(ReviewDesk, { session, ...at });
				const state = async (check = () => true) => {
                    for(;;){
                        const tick=await until(desk.status,Boolean,ctx);
                        const value=await desk.readStatus({},ctx);
                        if(check(value))return value;
                        await until(desk.status,id=>id!==tick,ctx);
                    }
                };
				const share = (location = at) => slot.share({ at: location, thing, body }, ctx);
				const approve = async ({ grant }) => {
					const { preview } = await slot.previewScript({ grant }, ctx);
					assert.equal(preview?.text, code);
					assert(await slot.approveScript({ grant, ticket: preview.ticket }, ctx));
					return preview;
				};
				const propose = ({ sha256 }) => call("propose", { target, sha256, before, after, summary: "Adjust speed" });
				const source = () => call("source", target);
				const project = async () => {
					const { manifest, error } = await scope.preview({ at, run }, ctx);
					assert(manifest, error);
					const { ticket } = manifest;
					const { grant } = await scope.allow({ ticket, thing }, ctx);
					assert(grant);
					await state((s) => s.project === grant);
					return ticket;
				};
				const roundTrip = async () => {
					const {
						pending: { id, base, next },
					} = await state((s) => !!s.pending);
					assert.equal(await desk.apply({ id, next }, ctx), "");
					assert.equal(await readFile(script, "utf8"), code.replace(before, after));
					assert.equal(await desk.undo({ id, base }, ctx), "");
					assert.equal(await readFile(script, "utf8"), code);
					await state((s) => s.armed && !s.undo && !s.pending && !s.busy);
				};
				await runCheck({
					ctx,
					body,
					slot,
					scope,
					desk,
					at,
					run,
					script,
					folder,
					dir,
					thing,
					ask,
					tree: () => call("tree", {}),
					state,
					share,
					approve,
					propose,
					source,
					project,
					roundTrip,
				});
			},
			c,
			{ principal: { kind: "person", name, person, signIn } },
		);
		assert.deepEqual(h.errors, []);
	} finally {
		try {
			await h?.close(c);
		} finally {
			await server.close(c);
		}
	}
}

test("apply + undo retains the snapshot and tool lock, not its write proof", (t) =>
	exercise(t, async ({ ctx, slot, state, share, approve, propose, source, roundTrip }) => {
		const { grant } = await share();
		const preview = await approve({ grant });
		assert(await slot.startReview({ grant }, ctx));
		pending(await propose(preview));
		await roundTrip();
		assert.match(await source(), /SPEED = 11/);
		denied(await propose(preview));
		const status = await state();
		assert(status.armed && !status.pending && !status.script.editable && !status.script.ready);
		assert(await slot.revokeScript({ grant }, ctx));
		denied(await source());
		assert.equal(await slot.approveScript({ grant, ticket: preview.ticket }, ctx), false);
		const fresh = await approve({ grant });
		assert.notEqual(fresh.ticket, preview.ticket);
		assert.equal(fresh.sha256, preview.sha256);
		pending(await propose(fresh));
		await roundTrip();
	}));

test("project guard is not script readiness; owner state tracks actual worker eligibility", (t) =>
	exercise(t, async ({ ctx, slot, scope, desk, state, share, approve, propose, source, project }) => {
		const ticket = await project();
		const { grant } = await share();
		const preview = await approve({ grant });
		assert.match(await source(), /SPEED = 11/);
		denied(await propose(preview));
		const guarded = await state();
		assert(guarded.armed && guarded.project && guarded.desk);
		assert.deepEqual(guarded.script, { editable: true, ready: false });
		assert(await scope.close({ ticket }, ctx));
		const idle = await state((s) => !s.project);
		assert(idle.armed && idle.script.ready);
		pending(await propose(preview));
		const waiting = await state((s) => !!s.pending);
		assert(!waiting.script.ready);
		assert(await desk.reject({ id: waiting.pending.id }, ctx));
		assert((await state((s) => !s.pending)).script.ready);
		assert(await slot.revokeScript({ grant }, ctx));
		assert.equal((await state()).script, undefined);
	}));

test("non-writable approved source stays analysis only", (t) =>
	exercise(t, async ({ ctx, slot, script, share, approve, state, source }) => {
		await chmod(script, 0o444);
		try {
			const { grant } = await share();
			await approve({ grant });
			assert.match(await source(), /SPEED = 11/);
			assert.equal(await slot.startReview({ grant }, ctx), false);
			assert.deepEqual((await state()).script, { editable: false, ready: false });
		} finally {
			await chmod(script, 0o644);
		}
	}));

// Pi's Location wire schema accepts case variants but requires native separators
// and no trailing slash. Check the other UI spellings at the catalog boundary.
test(
	"Windows slash and trailing separator variants resolve only to the packaged root",
	{ skip: process.platform !== "win32" },
	(t) =>
		exercise(t, async ({ folder, body, run }) => {
			const catalog = sourceCatalog();
			await projectPack(folder, scene, new Map(), (canonical, files) =>
				catalog.record(run.split(":")[0], "owner", canonical, files),
			);
			const frame = readFrame(body);
			for (const spelling of [`${folder}\\`, `${folder.toLowerCase().replaceAll("\\", "/")}/`]) {
				let proof;
				assert.equal(
					(
						await catalog.preview("owner", spelling, frame, (p) => {
							proof = p;
						})
					)?.text,
					code,
				);
				assert.equal(proof.folder, folder);
				assert.equal((await catalog.entry("owner", spelling, run))?.folder, folder);
			}
			for (const spelling of [`${folder}/../Harbor`, `${folder}/.`, `${folder}/project.godot`]) {
				assert.equal(await catalog.preview("owner", spelling, frame), undefined);
				assert.equal(await catalog.entry("owner", spelling, run), undefined);
			}
		}),
);

test(
	"Windows session spelling: canonical script proof and project capture, submit and commit",
	{ skip: process.platform !== "win32" },
	(t) =>
		exercise(
			t,
			async ({ ctx, slot, state, share, approve, propose, source, ask, tree, project, roundTrip }) => {
				const { grant } = await share();
				assert.match(await tree(), /Board/);
				const preview = await approve({ grant });
				assert.match(await source(), /SPEED = 11/);
				assert(await slot.startReview({ grant }, ctx));
				pending(await propose(preview));
				await roundTrip();
				assert(await slot.revokeScript({ grant }, ctx));
				const current = await approve({ grant });
				await project();
				pending(
					await ask(`
		const call = async (name,args) => JSON.parse((await tools["lutfy__godot__frame__"+name](args)).data);
		const base = await call("project", {});
		const draft = await call("stage", {revision:base.revision,key:"pilot.gd",mode:"file",body:${JSON.stringify(code.replace(before, after))}});
		return await call("submit", {revision:draft.revision,summary:"Project speed"});
	`),
				);
				await roundTrip();
				denied(await propose(current));
				assert(!(await state()).script.editable);
			},
			(folder) => folder.toUpperCase(),
		),
);

test(
	"Windows: a launch in k cannot be shared to a session in the distinct Kelvin-sign folder",
	{ skip: process.platform !== "win32" },
	(t) =>
		exercise(
			t,
			async ({ ctx, slot, share, at, folder, tree }) => {
				assert.notEqual(at.folder, folder);
				assert.equal(at.folder.toLowerCase(), folder.toLowerCase());
				const inode = async (path) => (await stat(path, { bigint: true })).ino;
				assert.notEqual(await inode(at.folder), await inode(folder));
				await assert.rejects(share(), invalidLaunch);
				denied(await tree());
				// A real grant for the launch root must still fail the worker's exact location gate.
				const { grant } = await share({ ...at, folder });
				denied(await tree());
				assert(await slot.revoke({ grant }, ctx));
			},
			async (folder, dir) => {
				const sibling = join(dir, "K");
				await cp(folder, sibling, { recursive: true });
				return sibling;
			},
			"k",
		),
);

test("release, cancellation and a newer share win over an in-flight launch check", async (t) => {
	// Drive the actual server handler with a controllable identity check, not an I/O timing race.
	let create, checking;
	serveFrames(
		{
			serve(type, factory) {
				if (type === FrameShare) create = factory;
			},
		},
		{ entry: () => checking },
	);
	const principal = { kind: "person", person: "owner", signIn: "browser" };
	const at = { machine: "local", folder: "fixture" };
	const body = sharedFrame(
		{ run: "test:1:1", frame: 5, resource: node.source, mode: "inspect", selected: node.id, items: [node] },
		node,
	);
	function hold() {
		let release;
		const self = {
			get: () => ({ thing: { value: at.machine } }),
			open(_, drop) {
				release = drop;
			},
		};
		const slot = create({ session: "session" }, principal, {}, self);
		t.after(release);
		return {
			release,
			revoke: (grant) => slot.revoke({ grant }, { principal }),
			begin(abortSignal) {
				const { promise, resolve } = Promise.withResolvers();
				checking = promise;
				const result = slot.share({ at, thing: "marker", body }, { principal, abortSignal });
				return () => {
					resolve({ folder: at.folder, scene, rootId: "fixture-id" });
					return result;
				};
			},
		};
	}
	const closed = hold();
	const finishClosed = closed.begin();
	closed.release();
	const view = hold();
	const finishOpen = view.begin();
	await assert.rejects(finishClosed(), invalidLaunch);
	assert(await view.revoke((await finishOpen()).grant));

	const caller = new AbortController();
	const finishAborted = view.begin(caller.signal);
	caller.abort();
	await assert.rejects(finishAborted(), invalidLaunch);

	const finishSlow = view.begin();
	const finishNewer = view.begin();
	const { grant } = await finishNewer();
	await assert.rejects(finishSlow(), invalidLaunch);
	const finishReplacement = view.begin();
	assert(await view.revoke(grant));
	await assert.rejects(finishReplacement(), invalidLaunch);

	// A cancelled hold can stay alive until its filesystem lookup resolves.
	// Returning to the session must allow fresh consent in the meantime.
	const leaving = new AbortController();
	const late = view.begin(leaving.signal);
	leaving.abort();
	const returned = hold();
	const fresh = await returned.begin()();
	await assert.rejects(late(), invalidLaunch);
	assert(await returned.revoke(fresh.grant));
});

test("an evicted launch cannot authorize another frame, even in the same folder", (t) =>
	exercise(t, async ({ ctx, slot, at, folder, thing, share, body, run, tree }) => {
		const library = await ctx.get(Library, {});
		const initial = await share();
		assert(await slot.revoke({ grant: initial.grant }, ctx));
		let latest;
		// The launch catalog retains at most 32 launches.
		for (let i = 0; i < 32; ++i) {
			const launch = await library.open({ folder, scene }, ctx);
			assert(launch.frame, launch.error);
			latest = `${launch.frame.token}:7:1`;
		}
		await assert.rejects(share(), invalidLaunch);
		denied(await tree());
		const { grant } = await slot.share({ at, thing, body: body.replace(run, latest) }, ctx);
		assert.match(await tree(), /Board/);
		assert(await slot.revoke({ grant }, ctx));
	}));

test("launch rejects a different machine, sibling, traversal or linked spelling", (t) =>
	exercise(t, async ({ ctx, slot, scope, run, at, share, thing, folder, dir }) => {
		const alias = join(dir, "alias");
		await symlink(folder, alias, process.platform === "win32" ? "junction" : "dir");
		const sibling = join(dir, "Harbor2");
		await mkdir(sibling);
		await assert.rejects(share({ ...at, folder: `${folder}/../Harbor` }));
		for (const location of [
			{ ...at, folder: sibling },
			{ ...at, folder: alias },
			{ ...at, machine: thing },
		]) {
			await assert.rejects(share(location), invalidLaunch, JSON.stringify(location));
			assert.equal((await scope.preview({ at: location, run }, ctx)).manifest, undefined, JSON.stringify(location));
		}
		// A byte-identical replacement at the exact same spelling is a different project root.
		const { grant } = await share();
		const original = join(dir, "original");
		await rename(folder, original);
		await cp(original, folder, { recursive: true });
		await assert.rejects(share(), invalidLaunch);
		assert.equal((await slot.previewScript({ grant }, ctx)).preview, undefined);
		assert.equal((await scope.preview({ at, run }, ctx)).manifest, undefined);
		assert(await slot.revoke({ grant }, ctx));
	}));
