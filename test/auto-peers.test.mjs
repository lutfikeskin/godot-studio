import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readProject } from "../roam/library.ts";
import { capture, saveBundle, workbench } from "../roam/workbench.ts";

const scene = "board.tscn";
const settings = 'config_version=5\n[application]\nrun/main_scene="res://board.tscn"\n';
const before =
	'[gd_scene format=3]\n[ext_resource type="Mesh" path="res://stone.obj" id="a"]\n[node name="Board" type="MeshInstance3D"]\nmesh = ExtResource("a")\n';
const after =
	'[gd_scene format=3]\n[ext_resource type="Script" path="res://board.gd" id="a"]\n[node name="Board" type="Node"]\nscript = ExtResource("a")\n';
const mesh = "v 0 0 0\nv 2 0 0\nv 0 1 0\nf 1 2 3\n";
const peer = "extends Node\nconst SCORE = 10\n";
const created = "board.gd";
const yes = () => true;

async function fixture(t) {
	const folder = await mkdtemp(join(await realpath(tmpdir()), "studio-peers-"));
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 4 }));
	const path = (key) => join(folder, key);
	const put = (key, text) => writeFileSync(path(key), text);
	const get = (key) => readFileSync(path(key), "utf8");
	put("project.godot", settings);
	put(scene, before);
	put("stone.obj", mesh);
	put("peer.gd", peer);
	async function propose() {
		const w = workbench(await capture(folder, scene));
		for (const [key, body] of [
			[scene, after],
			[created, "extends Node\n"],
		]) {
			const staged = w.stage({ key, body, mode: "file", revision: w.revision() });
			assert(staged.revision, staged.error);
		}
		return w.submit({ revision: w.revision(), summary: "Replace the mesh with a scripted node" });
	}
	const staged = () => readdirSync(folder).some((name) => name.startsWith(".studio-review-"));
	const installed = () => existsSync(path(created));
	function restored() {
		assert.equal(get(scene), before);
		assert(!installed() && !staged());
	}
	return { folder, path, put, get, propose, staged, installed, restored };
}

function refused(result) {
	assert.equal(result.version, undefined);
	assert(result.error);
	assert.equal(result.warning, undefined);
}

for (const [phase, key, changed] of [
	["staging", "peer.gd", peer.replace("10", "11")],
	["installed", "project.godot", settings + "; concurrent edit\n"],
	// The installed scene no longer references this originally approved model.
	["installed", "stone.obj", mesh.replace("2", "3")],
	["installed", "added.gd", peer],
	["installed", "resolved.obj", mesh],
]) {
	test(`bundle refuses a concurrent ${key} save (${phase}) and preserves the other writer`, async (t) => {
		const { path, put, get, propose, staged, installed, restored } = await fixture(t);
		if (key === "resolved.obj") put("peer.gd", 'extends Node\nconst M = preload("res://resolved.obj")\n');
		const bundle = await propose();
		assert(bundle.changes, bundle.error);
		let injected = false,
			published = false;
		// Observe actual transaction boundaries, not timers or callback counts.
		const result = await saveBundle(bundle, () => {
			if (!injected && (phase === "staging" ? staged() : installed())) {
				put(key, changed);
				injected = true;
			}
			if (!existsSync(path(scene)) || get(scene) === after) published = true;
			return true;
		});
		assert(injected);
		refused(result);
		assert.equal(published, phase === "installed");
		assert.equal(get(key), changed);
		restored();
	});
}

test("dropping an original media reference is allowed; Undo ignores unrelated later saves", async (t) => {
	const { put, get, propose, restored } = await fixture(t);
	const bundle = await propose();
	put("unused.obj", "not a model"); // Not an approved dependency; never open it.
	const result = await saveBundle(bundle, yes);
	assert(result.version, result.error);
	assert.equal(get(scene), after);
	put("peer.gd", peer.replace("10", "20"));
	put("stone.obj", mesh.replace("2", "4"));
	put("project.godot", settings + "; later edit\n");
	const undo = await saveBundle(bundle, yes, result.version);
	assert(undo.version, undo.error);
	assert.equal(get("peer.gd"), peer.replace("10", "20"));
	assert.equal(get("stone.obj"), mesh.replace("2", "4"));
	restored();
});

test("new files respect 2048 entries at submission, commit and final verification", async (t) => {
	const { folder, path, put, propose, staged, installed, restored } = await fixture(t);
	for (let i = 4; i < 2047; i++) put(`note${i}.txt`, "");
	assert.equal((await readProject(folder)).entries, 2047);
	const bundle = await propose();
	assert(bundle.changes, bundle.error);
	put(".ignored", "");
	assert.equal((await readProject(folder)).entries, 2048);
	assert((await propose()).error, "new scripts require a free directory entry");
	let began = false;
	const full = await saveBundle(bundle, () => {
		if (staged()) began = true;
		return true;
	});
	refused(full);
	assert(!began, "a full project should fail before staging");
	restored();
	await rm(path(".ignored"));
	let injected = false;
	const unrelated = path(".studio-review-not-ours");
	const result = await saveBundle(bundle, () => {
		if (!injected && installed()) {
			mkdirSync(unrelated);
			injected = true;
		}
		return true;
	});
	assert(injected);
	refused(result);
	assert(existsSync(unrelated));
	await rm(unrelated, { recursive: true });
	restored();
	const applied = await saveBundle(bundle, yes);
	assert(applied.version, applied.error);
	assert.equal((await readProject(folder)).entries, 2048);
	mkdirSync(unrelated);
	assert((await saveBundle(bundle, yes, applied.version)).version);
	assert(existsSync(unrelated));
	await rm(unrelated, { recursive: true });
	restored();
});
