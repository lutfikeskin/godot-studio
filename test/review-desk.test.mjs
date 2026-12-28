// Owner remotes + the real main-session worker. The scripted provider never calls a model.
import assert from "node:assert/strict";
import { chmod, cp, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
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
import { projectPack } from "../roam/library.ts";
import { Library } from "../roam/projects.ts";
import { sourceCatalog } from "../roam/source-server.ts";

const root = resolve(process.env.STUDIO_TEST_PLUGIN ?? "roam");
const before = "const SPEED = 11";
const after = "const SPEED = 12";
const code = `extends Node\n${before}\n`;
const scene = "board.tscn";
const node = { id: "19", path: "/root/Board", type: "Node", source: `res://${scene}`, script: "res://pilot.gd" };
const denied = (result) => assert.match(result, /available[^a-z]+false/, result);
const pending = (result) => assert.match(result, /pending-owner-review/, result);

async function exercise(t, runCheck, spelling = (folder) => folder) {
	await mkdir(".cache", { recursive: true });
	const dir = await realpath(await mkdtemp(resolve(".cache/fix-desk-")));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 4 }));
	const folder = join(dir, "Harbor");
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
		const at = { machine, folder: spelling(folder) };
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
				const state = (check = () => true) => until(desk.status, check, ctx);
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
			async ({ ctx, slot, state, share, approve, propose, source, ask, project, roundTrip }) => {
				const { grant } = await share();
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
			const { grant } = await share(location);
			assert.equal((await slot.previewScript({ grant }, ctx)).preview, undefined, JSON.stringify(location));
			assert.equal((await scope.preview({ at: location, run }, ctx)).manifest, undefined, JSON.stringify(location));
		}
		// A byte-identical replacement at the exact same spelling is a different project root.
		const original = join(dir, "original");
		await rename(folder, original);
		await cp(original, folder, { recursive: true });
		const { grant } = await share();
		assert.equal((await slot.previewScript({ grant }, ctx)).preview, undefined);
		assert.equal((await scope.preview({ at, run }, ctx)).manifest, undefined);
	}));
