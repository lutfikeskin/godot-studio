import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { capture, unchanged, workbench } from "../roam/workbench.ts";
import { cue } from "./wav-sample.mjs";

const settings = 'config_version=5\n[application]\nconfig/name="Demo"\nrun/main_scene="uid://dyxwrh6vbrm3"\n';
const scene = '[gd_scene format=3 uid="uid://dyxwrh6vbrm3"]\n[node name="Demo" type="Node"]\n';
const script = 'extends Node\nconst SOUND = preload("res://cue.wav")\nconst MESH = preload("res://mesh.obj")\n';
const mesh = "v 0 0 0\nv 2 0 0\nv 0 1 0\nf 1 2 3\n";
const { wav } = cue({ frames: 100 });

async function fixture(t) {
	const dir = await fs.mkdtemp(join(await fs.realpath(tmpdir()), "studio-task-"));
	t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 4 }));
	const folder = join(dir, "game");
	await fs.mkdir(folder);
	const path = (key) => join(folder, key);
	// Restore the same mtime even on rewrites and replacements. Metadata
	// alone must not stand in for a second byte check or a physical file ID.
	async function put(key, data) {
		await fs.writeFile(path(key), data);
		await fs.utimes(path(key), 1700000000, 1700000000);
	}
	async function replace(key) {
		const saved = join(dir, "saved");
		await fs.rename(path(key), saved);
		await put(key, await fs.readFile(saved));
	}
	await put("project.godot", settings);
	await put("main.tscn", scene);
	await put("a.gd", script);
	await put("empty.gd", "");
	await put("shader.gdshader", "shader_type spatial;\n");
	await put("cue.wav", wav);
	await put("mesh.obj", mesh);
	const s = await capture(folder, "main.tscn");
	assert(s.sounds.has("cue.wav") && s.models.has("mesh.obj"));
	return { s, dir, folder, path, put, replace };
}

test("no-op stages preserve the draft and revision; restoring saved bytes is an edit", async (t) => {
	const { s } = await fixture(t);
	const w = workbench(s);
	const stage = (key, mode, body) => w.stage({ revision: w.revision(), key, mode, body });
	function noop(...args) {
		const before = w.project({});
		assert.deepEqual(stage(...args), { status: "unchanged", revision: before.revision, changed: before.changed });
		assert.deepEqual(w.project({}), before);
	}
	noop("unused.gd", "reset");
	noop("a.gd", "reset");
	noop("a.gd", "file", script);
	noop("empty.gd", "file", "");
	const edited = script + "# edit\n";
	assert.equal(stage("a.gd", "file", edited).status, "staged-in-memory");
	assert.equal(stage("new.gd", "file", script).status, "staged-in-memory");
	noop("a.gd", "file", edited);
	noop("a.gd", "replace", JSON.stringify({ before: "edit", after: "edit" }));
	noop("new.gd", "file", script);
	noop("unused.gd", "reset");
	assert.equal(w.project({ key: "a.gd" }).text, edited);
	const before = w.revision();
	assert.deepEqual(stage("a.gd", "file", script).changed, ["new.gd"]);
	assert.notEqual(w.revision(), before);
	assert.deepEqual(stage("new.gd", "reset").changed, []);
	noop("new.gd", "reset");
});

// Interleave another writer with a real later file open, not a timer. Keep
// the interception local to this serial test process, never a production API.
async function observe(s, onOpen) {
	const open = fs.open;
	fs.open = async (path, ...args) => {
		await onOpen(path);
		return open(path, ...args);
	};
	syncBuiltinESMExports();
	try {
		return await unchanged(s);
	} finally {
		fs.open = open;
		syncBuiltinESMExports();
	}
}

for (const [key, data] of [
	["project.godot", settings.replace("Demo", "Game")],
	["a.gd", script.replace("SOUND", "AUDIO")],
	["cue.wav", Buffer.from(wav).fill(0, wav.length - 20)],
	["new.gd", "extends Node\n"],
]) {
	test(`renewal refuses a concurrent ${key} save while reading a later peer`, async (t) => {
		const { s, put, path } = await fixture(t);
		let injected = false;
		const result = await observe(s, async (file) => {
			if (file === path("mesh.obj") && !injected) {
				await put(key, data);
				injected = true;
			}
		});
		assert(injected);
		assert.equal(result, false);
		assert.deepEqual(await fs.readFile(path(key)), Buffer.from(data));
	});
}

for (const key of ["project.godot", "a.gd", "shader.gdshader", "cue.wav", "mesh.obj"]) {
	test(`renewal refuses same-byte replacement of ${key}`, async (t) => {
		const { s, replace } = await fixture(t);
		await replace(key);
		assert.equal(await unchanged(s), false);
	});
}

test("the final identity check catches a replacement after both byte checks", async (t) => {
	const { s, path, replace } = await fixture(t);
	let passes = 0;
	let replaced = false;
	const result = await observe(s, async (file) => {
		if (file === path("mesh.obj") && ++passes === 2) {
			await replace("cue.wav");
			replaced = true;
		}
	});
	assert(replaced);
	assert.equal(result, false);
});

test("a formerly missing media dependency appearing mid-check is rejected, not opened", async (t) => {
	const { folder, path, put } = await fixture(t);
	await put("missing.gd", 'extends Node\nconst SOUND = preload("res://missing.wav")\n');
	const s = await capture(folder, "main.tscn");
	let injected = false;
	const opened = new Set();
	const result = await observe(s, async (file) => {
		opened.add(file);
		if (file === path("mesh.obj") && !injected) {
			await put("missing.wav", wav);
			injected = true;
		}
	});
	assert(injected && !opened.has(path("missing.wav")));
	assert.equal(result, false);
});

test("renewal never reads unrelated media or a new UID scene header", async (t) => {
	const { s, path, put } = await fixture(t);
	await put("unused.wav", "not audio");
	const opened = new Set();
	const check = () => observe(s, (file) => opened.add(file));
	assert.equal(await check(), true);
	await put("new.tscn", scene.replace("dyxwrh6vbrm3", "xyz"));
	assert.equal(await check(), false);
	assert(!opened.has(path("unused.wav")) && !opened.has(path("new.tscn")));
});

test("renewal verifies the physical folder before opening any files", async (t) => {
	const { s, folder, dir, put } = await fixture(t);
	await fs.rename(folder, join(dir, "saved"));
	await fs.mkdir(folder);
	await put("project.godot", settings);
	const opened = [];
	assert.equal(await observe(s, (file) => opened.push(file)), false);
	assert.deepEqual(opened, []);
});
