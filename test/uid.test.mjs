import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { projectPack, readProject } from "../roam/library.ts";
import { capture, workbench, archive, saveBundle } from "../roam/workbench.ts";
import { trials } from "../roam/trial-server.ts";

const start = "z_main.tscn";
const uid = "uid://dyxwrh6vbrm3";
const first = "uid://bvy1wirh5trte",
	second = "uid://byq102mfaxq4h";
const header = (id) => "[gd_scene format=3" + (id ? ' uid="' + id + '"' : "") + "]\n";
const node = '[node name="Root" type="Node2D"]\n';
const actor = (id, x) => header(id) + node + "position = Vector2(" + x + ", 2)\n";
function scene(ref, target = "b.tscn", main = uid) {
	return (
		header(main) +
		'[ext_resource type="PackedScene" ' +
		(ref ? 'uid="' + ref + '" ' : "") +
		'path="res://' +
		target +
		'" id="1"]\n' +
		node +
		'[node name="Actor" parent="." instance=ExtResource("1")]\n'
	);
}
function fixture(t, entry = uid) {
	mkdirSync(".cache", { recursive: true });
	const dir = mkdtempSync(resolve(".cache/uids-")),
		folder = join(dir, "game");
	mkdirSync(folder);
	t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
	const put = (key, body) => writeFileSync(join(folder, key), body);
	put(
		"project.godot",
		'config_version=5\n[application]\nconfig/name="Example"\nrun/main_scene="' +
			entry +
			'"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n',
	);
	put("a.tscn", actor(first, 1));
	put("b.tscn", actor(second, 9));
	put(start, scene(first, "a.tscn"));
	const snapshot = () => capture(folder, start);
	return { dir, folder, put, snapshot };
}
function stage(w, key, body) {
	const result = w.stage({ revision: w.revision(), mode: "file", key, body });
	assert(result.revision, JSON.stringify(result));
}
const propose = (w) => w.submit({ revision: w.revision(), summary: "Update actor" });
function blocked(t, w) {
	assert.match(propose(w).error ?? "", /UID/);
	assert.throws(() => w.playPack(w.revision(), start, Buffer.from("# bridge")), /UID/);
	const tests = trials(Date.now() + 10000, () => {});
	t.after(() => tests.cancel());
	tests.permit(true);
	const result = tests.start(w, {
		revision: w.revision(),
		plan: JSON.stringify([{ op: "check", path: ".", property: "exists", value: true, cmp: "eq", ms: 0 }]),
	});
	assert.match(result.error ?? "", /UID/);
	assert.equal(tests.info().remaining, 3);
}
test("R01: stale PackedScene UID blocks submit, Web test before charging, disk preview and export", async (t) => {
	const { snapshot, put, folder } = fixture(t);
	const w = workbench(await snapshot());
	stage(w, start, scene(first)); // path B, but UID A
	const links = w.project({ key: start, links: true });
	assert.equal(links.edges.find((e) => e.uses === "b.tscn").resolved, false);
	assert.match(links.uidIssue, /UID/);
	blocked(t, w);
	stage(w, start, scene(second));
	assert(propose(w).changes);
	assert(w.playPack(w.revision(), start, Buffer.from("# driver")).length);
	put(start, scene(first));
	await assert.rejects(projectPack(folder, start, new Map()), /UID/);
	const bad = await snapshot();
	assert.throws(() => archive(bad), /UID/);
});
test("R01: ext_resource must resolve exactly including path before UID and relative paths", async (t) => {
	const { snapshot } = fixture(t);
	const w = workbench(await snapshot());
	const swapped = scene(first).replace(
		'uid="' + first + '" path="res://b.tscn"',
		'path="b.tscn" uid = "' + first + '"',
	);
	stage(w, start, swapped);
	blocked(t, w);
	stage(w, start, swapped.replace(first, second));
	assert(propose(w).changes);
	stage(w, start, scene("uid://missing"));
	blocked(t, w);
	stage(w, start, scene(""));
	assert(propose(w).changes);
	stage(w, "copy.tscn", actor(second, 0));
	blocked(t, w);
});
test("R02: removing or changing the configured main UID never silently retargets or passes a draft", async (t) => {
	const { folder, put, snapshot } = fixture(t);
	const w = workbench(await snapshot());
	for (const id of ["", "uid://xyz"]) {
		stage(w, start, header(id) + node + '; uid="' + uid + '"\n');
		blocked(t, w);
	}
	stage(w, start, header(uid) + node);
	assert(propose(w).changes);
	stage(w, "duplicate.tscn", header(uid) + node);
	blocked(t, w);
	put("a.tscn", header(uid) + node);
	await assert.rejects(readProject(folder), /UID/);
	put("a.tscn", header("") + '; uid="' + uid + '"\n' + node);
	put(start, header("") + node);
	await assert.rejects(readProject(folder), /UID/);
});
test("R02: main UID handles config spacing and comments; path-only projects remain valid", async (t) => {
	const { folder, put } = fixture(t);
	put("project.godot", 'config_version=5\n[application]\nrun/main_scene = "' + uid + '" ; select me\n');
	put(start, '\uFEFF[gd_scene uid = "' + uid + '" format=3] ; a comment\n' + node);
	assert.equal((await readProject(folder)).info.main, start);
	put("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://z_main.tscn"\n');
	put(start, header("") + node);
	const w = workbench(await capture(folder, start));
	stage(w, start, scene("", "b.tscn", ""));
	assert(propose(w).changes);
	assert(w.playPack(w.revision(), start, Buffer.from("# bridge")).length);
});
test("R01/R02: matching UID survives Review, ZIP, clean Godot import and native instantiation", async (t) => {
	const { snapshot, dir } = fixture(t);
	const w = workbench(await snapshot());
	stage(w, start, scene(second));
	const save = await saveBundle(propose(w), () => true);
	assert(save.version, save.error);
	const out = join(dir, "clean");
	mkdirSync(out);
	const zip = Buffer.from(archive(await snapshot()), "base64");
	let pos = 0;
	while (zip.readUInt32LE(pos) === 0x04034b50) {
		const size = zip.readUInt32LE(pos + 18),
			len = zip.readUInt16LE(pos + 26);
		const key = zip.toString("utf8", pos + 30, pos + 30 + len);
		assert(["project.godot", start, "a.tscn", "b.tscn"].includes(key));
		pos += 30 + len;
		writeFileSync(join(out, key), inflateRawSync(zip.subarray(pos, pos + size)), { flag: "wx" });
		pos += size;
	}
	assert.equal(readFileSync(join(out, start), "utf8"), scene(second));
	const probe = join(dir, "uid-check.gd");
	writeFileSync(
		probe,
		'extends SceneTree\nfunc _initialize():\n    var main = ProjectSettings.get_setting("application/run/main_scene")\n    var path = ResourceUID.get_id_path(ResourceUID.text_to_id(main))\n    var root = load(path).instantiate()\n    print(path, " -> ", root.get_node("Actor").scene_file_path, " at x=", root.get_node("Actor").position.x)\n    root.free()\n    quit()\n',
	);
	const godot =
		process.env.GODOT_BIN ??
		(process.platform === "win32"
			? "C:/Program Files (x86)/Godot/Godot 4.7.exe"
			: process.platform === "darwin"
				? "/Applications/Godot.app/Contents/MacOS/Godot"
				: "godot");
	for (const args of [["--import"], ["--script", probe]]) {
		const r = spawnSync(godot, ["--headless", "--audio-driver", "Dummy", "--path", out, ...args], {
			windowsHide: true,
			encoding: "utf8",
			timeout: 20000,
		});
		assert.equal(r.status, 0, r.error?.message || r.stderr);
		assert.doesNotMatch(r.stdout + r.stderr, /SCRIPT ERROR|ERROR:/);
		if (args[0] === "--script") assert.match(r.stdout, /res:\/\/z_main.tscn -> res:\/\/b.tscn at x=9/);
	}
});
