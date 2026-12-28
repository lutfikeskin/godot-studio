import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { test } from "node:test";
import { previewPack } from "../roam/native-index.ts";
import { nativeService } from "../roam/native-server.ts";
import { sourceCatalog } from "../roam/source-server.ts";

const owner = "owner-sign-in";
const token = "preview";
const scene = "level.tscn";
const settings = 'config_version=5\n[application]\nconfig/name="First"\nrun/main_scene="res://menu.tscn"\n';
const menu = '[gd_scene format=3]\n[node name="Menu" type="Node"]\n';
const level = `[gd_scene format=3]
[ext_resource type="Script" path="res://player.gd" id="1"]
[node name="Level" type="Node3D"]
script = ExtResource("1")
`;
const script = 'extends Node3D\nconst Model = preload("res://shape.obj")\n';
const mesh = "# A\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";

async function project(folder) {
	await mkdir(folder);
	await writeFile(join(folder, "project.godot"), settings);
	await writeFile(join(folder, "menu.tscn"), menu);
	await writeFile(join(folder, scene), level);
	await writeFile(join(folder, "player.gd"), script);
	await writeFile(join(folder, "shape.obj"), mesh);
}

async function fixture(t) {
	await mkdir(".cache", { recursive: true });
	const root = await mkdtemp(resolve(".cache/native-server-"));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
	const game = join(root, "Game");
	await project(game);
	const pack = await previewPack(game, scene, new Map());
	const { folder } = pack.info;
	const origin = { folder, run: `${token}:1:1` };
	const sources = sourceCatalog();
	sources.record(token, owner, folder, pack.files, pack.index);
	const clock = { time: 0 };
	const bridge = t.mock.fn(async () => new Map());
	const starts = [];
	const editor = {
		status: t.mock.fn(() => "available"),
		open: t.mock.fn(async (path, valid) => {
			if (!(await valid())) return "stale";
			starts.push(path);
			return "started";
		}),
	};
	const api = nativeService(sources, bridge, editor, () => clock.time);
	async function review() {
		const result = await api.review(owner, origin);
		assert.ok(result.review, result.issue);
		assert.equal(result.review.ticket.length, 36);
		return result.review;
	}
	const put = (key, bytes) => writeFile(join(folder, key), bytes);
	return { root, folder, pack, origin, sources, clock, bridge, editor, starts, api, review, put };
}

test("only the exact owner preview can check or review, and another sign-in cannot consume its ticket", async (t) => {
	const { api, sources, origin, root, folder, pack, bridge, editor, starts, review } = await fixture(t);
	const other = join(root, "Other");
	await project(other);
	const alternate = await previewPack(other, scene, new Map());
	sources.record("other-game", owner, alternate.info.folder, alternate.files, alternate.index);
	sources.record("legacy", owner, folder, pack.files);
	for (const [signIn, input] of [
		["other", origin],
		[owner, { ...origin, run: "unknown:1:1" }],
		[owner, { ...origin, run: `${token}:1` }],
		[owner, { ...origin, run: "legacy:1:1" }],
		[owner, { ...origin, run: "other-game:1:1" }],
		[owner, { ...origin, folder: alternate.info.folder }],
		[owner, { ...origin, folder: folder + sep }],
		[owner, { ...origin, folder: join(folder, "project.godot") }],
	]) {
		assert.deepEqual(await api.check(signIn, input), { issue: "expired" });
		assert.deepEqual(await api.review(signIn, input), { issue: "expired" });
	}
	assert.equal(bridge.mock.callCount(), 0);
	assert.equal(editor.status.mock.callCount(), 0);
	const result = await review();
	const { ticket } = result;
	assert.deepEqual(result, { ticket, editor: "available", changes: [], indexChanged: false });
	assert.equal(api.discard("other", ticket), false);
	assert.deepEqual(await api.launch("other", ticket), { issue: "expired" });
	assert.deepEqual(await api.reload("other", ticket), { issue: "expired" });
	assert.equal(editor.open.mock.callCount(), 0);
	assert.deepEqual(await api.launch(owner, ticket), { started: true });
	assert.deepEqual(starts, [folder]);
	assert.deepEqual(await api.launch(owner, ticket), { issue: "expired" });
});

test("focus is read-only and ignores unrelated content, importer sidecars and generated runtime files", async (t) => {
	const { api, origin, pack, put, review, bridge, editor } = await fixture(t);
	assert.deepEqual(await api.check(owner, origin), { changed: false });
	await put("menu.tscn", menu.replace("Menu", "Start"));
	await put("unused.gd", 'extends Node\nconst X = preload("res://missing.gd")\n');
	await put("shape.obj.import", "unrelated native metadata");
	assert.deepEqual(await api.check(owner, origin), { changed: false });
	assert.equal(bridge.mock.callCount(), 0);
	assert.equal(editor.status.mock.callCount(), 0);
	bridge.mock.mockImplementationOnce(async () => new Map([["lens.gd", Buffer.from("extends Node\n")]]));
	const { ticket, changes, indexChanged } = await review();
	assert.deepEqual(changes, []);
	assert.equal(indexChanged, false);
	await put("unused.gd", "extends Node\n");
	const { pack: fresh } = await api.reload(owner, ticket);
	assert.deepEqual(fresh.zip, pack.zip);
	assert.equal(fresh.info.main, "menu.tscn");
	assert.equal(fresh.files.keys().next().value, scene);
	assert.equal(fresh.files.has("menu.tscn"), false);
	assert.equal(fresh.files.has("unused.gd"), false);
	assert.equal(editor.open.mock.callCount(), 0);
});

test("raw settings require re-review even when normalized Web settings and ZIP are identical", async (t) => {
	const { api, origin, pack, put, review, starts, sources, folder } = await fixture(t);
	const renamed = settings.replace("First", "Other");
	await put("project.godot", renamed);
	assert.deepEqual(await api.check(owner, origin), { changed: true });
	const initial = await review();
	assert.deepEqual(initial.changes, [{ key: "project.godot", kind: "changed" }]);
	assert.equal(initial.indexChanged, false);
	const next = `${renamed}; native-only comment\n`;
	await put("project.godot", next);
	assert.deepEqual(await api.launch(owner, initial.ticket), { issue: "stale" });
	assert.deepEqual(starts, []);
	assert.deepEqual(await api.reload(owner, initial.ticket), { issue: "expired" });
	const current = await review();
	assert.deepEqual(current.changes, initial.changes);
	const { pack: fresh } = await api.reload(owner, current.ticket);
	assert.equal(fresh.info.name, "Other");
	assert.deepEqual(fresh.files.get("project.godot"), pack.files.get("project.godot"));
	assert.deepEqual(fresh.zip, pack.zip);
	assert.equal(await readFile(join(folder, "project.godot"), "utf8"), next);
	sources.record("refresh", owner, folder, fresh.files, fresh.index);
	assert.deepEqual(await api.check(owner, { folder, run: "refresh:1:1" }), { changed: false });
	assert.deepEqual(await api.check(owner, origin), { changed: true });
});

test("scene names are reviewed separately from the selected closure, including same-count renames", async (t) => {
	const { api, origin, folder, put, review } = await fixture(t);
	await put("extra.tscn", menu);
	assert.deepEqual(await api.check(owner, origin), { changed: true });
	const first = await review();
	assert.deepEqual(first.changes, []);
	assert.equal(first.indexChanged, true);
	await rename(join(folder, "extra.tscn"), join(folder, "next.tscn"));
	assert.deepEqual(await api.reload(owner, first.ticket), { issue: "stale" });
	const { pack } = await api.reload(owner, (await review()).ticket);
	assert.deepEqual(pack.info.scenes, [scene, "menu.tscn", "next.tscn"]);
	assert.equal(pack.files.has("next.tscn"), false);
});

test("the review tracks original transitive media, removed dependencies and newly introduced bytes", async (t) => {
	const { api, origin, put, review, starts } = await fixture(t);
	await put("shape.obj", mesh.replace("# A", "# B"));
	assert.deepEqual(await api.check(owner, origin), { changed: true });
	const first = await review();
	assert.deepEqual(first.changes, [{ key: "shape.obj", kind: "changed" }]);
	await put("other.obj", mesh);
	await put("player.gd", script.replace("shape.obj", "other.obj"));
	assert.deepEqual(await api.reload(owner, first.ticket), { issue: "stale" });
	const second = await review();
	assert.deepEqual(second.changes, [
		{ key: "player.gd", kind: "changed" },
		{ key: "shape.obj", kind: "removed" },
		{ key: "other.obj", kind: "added" },
	]);
	await put("other.obj", mesh.replace("# A", "# C"));
	assert.deepEqual(await api.launch(owner, second.ticket), { issue: "stale" });
	assert.deepEqual(starts, []);
	const { ticket } = await review();
	await put("shape.obj", "now unused");
	const { pack } = await api.reload(owner, ticket);
	assert.equal(pack.files.get("other.obj").toString(), mesh.replace("# A", "# C"));
	assert.equal(pack.files.has("shape.obj"), false);
});

test("missing dependencies or selected scenes never fall back to the main scene or a cached pack", async (t) => {
	const { api, origin, folder, review, starts, put, bridge } = await fixture(t);
	await put("player.gd", script.replace("shape.obj", "missing.obj"));
	assert.deepEqual(await api.check(owner, origin), { changed: true });
	assert.equal(bridge.mock.callCount(), 0);
	assert.deepEqual(await api.review(owner, origin), { issue: "unavailable" });
	await put("player.gd", script);
	const first = await review();
	const second = await review();
	await rm(join(folder, "shape.obj"));
	assert.deepEqual(await api.check(owner, origin), { changed: true });
	assert.deepEqual(await api.review(owner, origin), { issue: "unavailable" });
	assert.deepEqual(await api.reload(owner, first.ticket), { issue: "stale" });
	await rm(join(folder, scene));
	assert.deepEqual(await api.check(owner, origin), { changed: true });
	assert.deepEqual(await api.review(owner, origin), { issue: "unavailable" });
	assert.deepEqual(await api.launch(owner, second.ticket), { issue: "stale" });
	assert.deepEqual(starts, []);
	await rm(join(folder, "project.godot"));
	assert.deepEqual(await api.check(owner, origin), { issue: "unavailable" });
	assert.deepEqual(await api.review(owner, origin), { issue: "unavailable" });
});

test("replacing the launch root with byte-identical files invalidates the run and both approvals", async (t) => {
	const { api, origin, root, folder, starts, review, bridge } = await fixture(t);
	const first = await review();
	const second = await review();
	// Swap after the catalog lookup, before the review can read any project bytes.
	bridge.mock.mockImplementationOnce(async () => {
		await rename(folder, join(root, "original"));
		await project(folder);
		return new Map();
	});
	assert.deepEqual(await api.review(owner, origin), { issue: "stale" });
	assert.deepEqual(await api.check(owner, origin), { issue: "expired" });
	assert.deepEqual(await api.review(owner, origin), { issue: "expired" });
	assert.deepEqual(await api.launch(owner, first.ticket), { issue: "stale" });
	assert.deepEqual(await api.reload(owner, second.ticket), { issue: "stale" });
	assert.deepEqual(starts, []);
});

test("reload and launch race for one approval; the first request consumes it before awaiting validation", async (t) => {
	const { api, review, starts, folder } = await fixture(t);
	for (const [first, second] of [
		["reload", "launch"],
		["launch", "reload"],
	]) {
		const { ticket } = await review();
		const [winner, loser] = await Promise.all([api[first](owner, ticket), api[second](owner, ticket)]);
		assert.deepEqual(loser, { issue: "expired" });
		if (first === "reload") assert.equal(winner.pack.info.folder, folder);
		else assert.deepEqual(winner, { started: true });
		assert.equal(api.discard(owner, ticket), false);
	}
	assert.deepEqual(starts, [folder]);
});

test("eight live approvals fill the quota; discard and the exact expiry boundary release capacity", async (t) => {
	const { api, origin, review, clock } = await fixture(t);
	const tickets = new Set();
	for (let i = 0; i < 8; i++) tickets.add((await review()).ticket);
	assert.equal(tickets.size, 8);
	const [discarded, expired] = tickets;
	clock.time = 179999;
	assert.deepEqual(await api.review(owner, origin), { issue: "busy" });
	assert.equal(api.discard(owner, discarded), true);
	assert.equal(api.discard(owner, discarded), false);
	assert.deepEqual(await api.launch(owner, discarded), { issue: "expired" });
	const recent = await review();
	clock.time++;
	assert.deepEqual(await api.reload(owner, expired), { issue: "expired" });
	await review();
	assert.ok((await api.reload(owner, recent.ticket)).pack);
});

test("a full task queue rejects checks, reviews and confirmations without opening the editor", async (t) => {
	const { api, origin, review, editor } = await fixture(t);
	const first = await review();
	const second = await review();
	const pending = [review(), review(), review()];
	const blocked = await Promise.all([
		api.check(owner, origin),
		api.review(owner, origin),
		api.reload(owner, first.ticket),
		api.launch(owner, second.ticket),
	]);
	await Promise.all(pending);
	for (const result of blocked) assert.deepEqual(result, { issue: "busy" });
	assert.equal(editor.open.mock.callCount(), 0);
	assert.deepEqual(await api.check(owner, origin), { changed: false });
});

test("expiry during final preparation cancels both reload and the editor's validation callback", async (t) => {
	const { api, review, starts, clock, bridge } = await fixture(t);
	for (const action of ["launch", "reload"]) {
		const { ticket } = await review();
		bridge.mock.mockImplementationOnce(async () => {
			clock.time += 180000;
			return new Map();
		});
		assert.deepEqual(await api[action](owner, ticket), { issue: "stale" });
		assert.deepEqual(await api[action](owner, ticket), { issue: "expired" });
	}
	assert.deepEqual(starts, []);
});

test("an in-flight review cannot outlive its catalog entry even with identical replacement data", async (t) => {
	const { api, origin, review, sources, pack, folder, bridge } = await fixture(t);
	const { ticket } = await review();
	bridge.mock.mockImplementationOnce(async () => {
		sources.record(token, owner, folder, pack.files, pack.index);
		return new Map();
	});
	assert.deepEqual(await api.review(owner, origin), { issue: "expired" });
	assert.deepEqual(await api.launch(owner, ticket), { issue: "expired" });
	assert.deepEqual(await api.check(owner, origin), { changed: false });
});

test("reviewing with the editor off or already running permits refresh but never a later launch", async (t) => {
	const { api, review, editor } = await fixture(t);
	for (const status of ["off", "running"]) {
		editor.status.mock.mockImplementation(() => status);
		const first = await review();
		assert.equal(first.editor, status);
		assert.ok((await api.reload(owner, first.ticket)).pack);
		const second = await review();
		editor.status.mock.mockImplementation(() => "available");
		assert.deepEqual(await api.launch(owner, second.ticket), { issue: "unavailable" });
		assert.deepEqual(await api.reload(owner, second.ticket), { issue: "expired" });
	}
	assert.equal(editor.open.mock.callCount(), 0);
});

test("unexpected errors are bounded, do not leak diagnostics and do not make a ticket reusable", async (t) => {
	const { api, origin, review, editor, bridge, starts } = await fixture(t);
	const fail = () => {
		throw Error("private diagnostic");
	};
	bridge.mock.mockImplementationOnce(fail);
	assert.deepEqual(await api.review(owner, origin), { issue: "unavailable" });
	const first = await review();
	bridge.mock.mockImplementationOnce(fail);
	assert.deepEqual(await api.reload(owner, first.ticket), { issue: "stale" });
	assert.deepEqual(await api.launch(owner, first.ticket), { issue: "expired" });
	const second = await review();
	editor.open.mock.mockImplementationOnce(fail);
	assert.deepEqual(await api.launch(owner, second.ticket), { issue: "failed" });
	assert.deepEqual(await api.reload(owner, second.ticket), { issue: "expired" });
	assert.deepEqual(starts, []);
});

test("abort while confirming never starts an editor; the ticket cannot be replayed", async (t) => {
	const {api,bridge,review,starts}=await fixture(t);
	const {ticket}=await review();
	const controller=new AbortController();
	bridge.mock.mockImplementation(async()=>{
		controller.abort();
		return new Map();
	});
	assert.equal((await api.launch(owner,ticket,controller.signal)).issue,"stale");
	assert.equal((await api.launch(owner,ticket)).issue,"expired");
	assert.deepEqual(starts,[]);
});

for(const action of ["launch","reload"]){
	test(action+" rejects a save after reading files but before finishing the pack",async t=>{
		const {api,bridge,review,starts,folder}=await fixture(t);
		const {ticket}=await review();
		let saved=false;
		bridge.mock.mockImplementation(async()=>({
			*[Symbol.iterator](){
				writeFileSync(join(folder,"project.godot"),settings+"\n; external save\n");
				saved=true;
				yield ["lens.gd",Buffer.from("extends Node\n")];
			},
		}));
		const result=await api[action](owner,ticket);
		assert(saved);
		assert.equal(result.issue,"stale");
		assert.deepEqual(starts,[]);
	});
}

test("a root replaced during setup is refused before trying to read its project settings",async t=>{
	const {folder,pack,root}=await fixture(t);
	await rename(folder,join(root,"previous"));
	await mkdir(folder);
	// No settings in this directory. An attempt to read them would instead
	// produce the ordinary project.godot-not-found error.
	await assert.rejects(previewPack(folder,scene,new Map(),pack.index.rootId),/Dosyalar değişti/);
});
