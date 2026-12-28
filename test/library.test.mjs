import { hierarchy, initialOpen, rowsFor } from "../roam/hierarchy.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, link, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";
import { createProject, libraryError, projectPack, readProject } from "../roam/library.ts";
import { decode, quote } from "../roam/protocol.ts";
import { readFrame, sharedFrame } from "../roam/context.ts";
import {sourceCatalog} from "../roam/source-server.ts";
import { isolatedFrame } from "../roam/isolated.ts";

async function scratch(t) {
	await mkdir(".cache", { recursive: true });
	const path = await mkdtemp(resolve(".cache/library-"));
	t.after(() => rm(path, { recursive: true, force: true, maxRetries: 3 }));
	return path;
}
async function put(dir, file, value) {
	await writeFile(join(dir, file), value);
}
const config = 'config_version=5\n[application]\nconfig/name="Test"\n';
function unpack(data) {
	const entries = new Map();
	let i = 0;
	while (data.readUInt32LE(i) === 0x04034b50) {
		const n = data.readUInt16LE(i + 26),
			bytes = data.readUInt32LE(i + 18),
			length = data.readUInt32LE(i + 22);
		const start = i + 30 + n;
		const value = inflateRawSync(data.subarray(start, start + bytes));
		assert.equal(value.length, length);
		entries.set(data.toString("utf8", i + 30, start), value.toString("utf8"));
		i = start + bytes;
	}
	return entries;
}
test("standard 2D and 3D projects in new folders only; no files in an existing game are changed", async (t) => {
	const root = await scratch(t);
	const original = await createProject(root, "Yeni Liman", "2d");
	const world = await createProject(root, "Plato", "3d");
	const digest = async () =>
		createHash("sha256")
			.update(await readFile(join(original.folder, "project.godot")))
			.digest("hex");
	const hash = await digest();
	for (const name of ["Yeni Liman", "..", "x/y", "NUL", "bad.", "y\\z", ".private", 'test:"foo"']) {
		await assert.rejects(createProject(root, name, "3d"));
	}
	await assert.rejects(createProject(original.folder, "sub", "2d"));
	assert.equal(hash, await digest());
	assert.deepEqual((await readdir(original.folder)).sort(), ["main.tscn", "pilot.gd", "project.godot"]);
	assert.deepEqual((await readdir(world.folder)).sort(), ["main.tscn", "project.godot"]);
	assert.deepEqual((await readProject(join(original.folder, "project.godot"))).info, original);
});
test("scan doesn't follow symlinks, import caches, nested projects, hidden files, unrelated files or unapproved paths", async (t) => {
	const root = await scratch(t);
	const { folder } = await createProject(root, "Boat", "2d");
	await mkdir(join(folder, ".godot"));
	await put(folder, ".godot/secret.gd", "not part of source");
	await put(folder, ".secret.gd", "private");
	await put(folder, "notes.md", "private");
	await mkdir(join(folder, "nested"));
	await put(folder, "nested/project.godot", config);
	await put(folder, "nested/main.tscn", "[node]");
	await mkdir(join(folder, "extra"));
	await put(folder, "extra/.gdignore", "");
	await put(folder, "extra/source.gd", "ignored");
	const { info } = await readProject(folder);
	assert.deepEqual(info.scenes, ["main.tscn"]);
	await assert.rejects(projectPack(folder, "../other.tscn", new Map()));
	await assert.rejects(readProject(folder + "/../Boat"));
	await assert.rejects(readProject("relative"));
	const zip = unpack(await projectPack(folder, "main.tscn", new Map([["lens.gd", Buffer.from("shim")]])));
	assert.deepEqual(Array.from(zip.keys()).sort(), [
		".godot/global_script_class_cache.cfg",
		"__studio/lens.gd",
		"main.tscn",
		"pilot.gd",
		"project.godot",
	]);
	assert.equal(zip.get("__studio/lens.gd"), "shim");
	assert(!zip.get("project.godot").includes("Boat"));
	const outside = join(root, "elsewhere");
	await mkdir(outside);
	const junction = join(folder, "linked");
	await symlink(outside, junction, process.platform === "win32" ? "junction" : "dir");
	await assert.rejects(readProject(folder));
	await assert.rejects(readProject(junction));
	await rm(junction, { recursive: true, force: true });
	await put(outside, "a.gd", "secret");
	await link(join(outside, "a.gd"), join(folder, "moved.gd"));
	await assert.rejects(projectPack(folder, "main.tscn", new Map()));
});
test("Godot UID scenes, Unicode paths, size limits and unsupported imports", async (t) => {
	const root = await scratch(t);
	await put(root, "project.godot", config + 'run/main_scene="uid://abc"\n[editor]\npassword="secret"');
	await put(root, "a.tscn", "[gd_scene format=3]");
	await put(root, "kıyı.tscn", '[gd_scene format=3 uid="uid://abc"]');
	const { info } = await readProject(root);
	assert.equal(info.main, "kıyı.tscn");
	const zip = unpack(await projectPack(root, "kıyı.tscn", new Map()));
	assert(zip.get("project.godot").includes("res://kıyı.tscn"));
	assert(!zip.get("project.godot").includes("secret"));
	// Keep the main UID valid so the missing import (not an orphan UID) is what fails.
	await put(root, "kıyı.tscn", '[gd_scene format=3 uid="uid://abc"]\n[ext_resource type="Texture2D" path="res://icon.png" id="1"]');
	await assert.rejects(projectPack(root, "kıyı.tscn", new Map()), /icon.png/);
	await put(root, "a.gd", " ".repeat(3 * 1024 * 1024));
	await assert.rejects(projectPack(root, "a.tscn", new Map()), /3 MB/);
	await put(root, "app.cs", "// unsupported");
	await assert.rejects(readProject(root));
});
test("the sandbox does not grant a writable origin, server/network access, or a service worker", () => {
	const frame = isolatedFrame('if("serviceWorker"in navigator){}', "", "start()");
	const policy = frame.headers["Content-Security-Policy"];
	assert(policy.includes("sandbox allow-scripts;") && !policy.includes("allow-same-origin"));
	assert(policy.includes("connect-src blob:;") && policy.includes("default-src 'none'"));
	assert(!frame.body.includes("serviceWorker"));
	assert(!frame.body.includes("project.godot"));
});
test("opaque snapshots require the right launch, exact IDs and vector dimensions; edits cannot mutate a quote", () => {
	const node = {
		id: "195003010000000001",
		type: "Area2D",
		name: "Lever",
		path: "/room/Lever",
		parent: "/room",
		script: "res://lever.gd",
		owner: "/room",
		origin: "/room",
		relative: "Lever",
		source: "res://room.tscn",
		controller: "",
		links: [],
		local: [10, 5],
		position: [10, 5],
		layer: "2d",
	};
	const scene = {
		type: "scene",
		channel: "studio.1",
		run: "one:17",
		selected: node.id,
		items: [node],
		mode: "inspect",
		frame: 7,
		resource: "res://room.tscn",
		camera: "2d",
		status: "hit",
		truncated: false,
		undo: false,
	};
	assert.equal(decode(scene), undefined);
	assert.equal(decode(scene, "two"), undefined);
	assert.equal(decode({ ...scene, items: [node, node] }, "one"), undefined);
	assert.equal(decode({ ...scene, selected: "999" }, "one"), undefined);
	for (const position of [
		[2, 3, 4],
		[0, NaN],
		[8, Infinity],
		["x", 3],
	])
		assert.equal(decode({ ...scene, items: [{ ...node, position }] }, "one"), undefined);
	const valid = decode(scene, "one");
	assert(valid);
	const text = quote(valid, valid.items[0], "Harbor");
	node.position[0] = 42;
	assert(text.includes("(10, 5)") && !text.includes("(42, 5)") && text.includes("195003010000000001"));
	assert(!text.includes("Relay Point"));
});

test("tree separates same-name instances, follows actual parents, and search is non-destructive", () => {
	const node = (id, path, script = "") => ({
		id,
		path,
		name: path.split("/").at(-1),
		type: "Node",
		owner: "/r",
		parent: path.slice(0, path.lastIndexOf("/")),
		script,
	});
	const root = node("r", "/r");
	const a = node("a", "/r/A"),
		b = node("b", "/r/B");
	const sub = node("leaf", "/r/B/Lens/Işık", "res://bulb.gd");
	const tree = hierarchy([root, a, b, node("1", "/r/A/Lens"), node("2", "/r/B/Lens"), sub]);
	const open = initialOpen(tree);
	assert.deepEqual(
		tree.trail("leaf").map((i) => i.id),
		["r", "b", "2", "leaf"],
	);
	assert.deepEqual(
		rowsFor(tree, open, "Lens").map((r) => r.node.id),
		["r", "a", "1", "b", "2"],
	);
	assert.deepEqual(
		rowsFor(tree, open, "bulb.gd").map((r) => r.node.id),
		["r", "b", "2", "leaf"],
	);
	assert.deepEqual(
		rowsFor(tree, open, "ışık").map((r) => r.node.id),
		["r", "b", "2", "leaf"],
	);
	assert.deepEqual(
		rowsFor(tree, open, "").map((r) => r.node.id),
		["r", "a", "b"],
	);
	const moved = hierarchy([root, b, { ...sub, parent: "/r/B", path: "/r/B/Işık" }]);
	assert.deepEqual(
		moved.trail("leaf").map((i) => i.id),
		["r", "b", "leaf"],
	);
	assert.deepEqual(moved.trail("1"), []);
});
test("quote limits direct children, without mixing in grandchildren or another instance", () => {
	const make = (id) => ({
		id,
		name: id,
		type: "Node",
		parent: "/r",
		path: "/r/" + id,
		script: "",
		source: "res://main.tscn",
		origin: "/r",
		relative: id,
	});
	const root = { ...make("r"), path: "/r", parent: "", relative: "." };
	const data = {
		run: "sample",
		items: [
			root,
			...Array.from({ length: 20 }, (_, i) => make("child" + i)),
			{ ...make("deep"), path: "/r/child1/deep", parent: "/r/child1" },
		],
	};
	const summary = quote(data, root, "Test");
	assert(summary.includes("alt düğümler (20)") && summary.includes("+8 daha"));
	assert(!summary.includes("deep") && !summary.includes("child12"));
});

test("creation explains the invalid name in Turkish without creating an orphan folder", async (t) => {
	const root = await scratch(t);
	for (const [name, reason] of [
		["Kutup?Yolu", /Oyun ad.*\?/],
		["a/b", /Oyun ad.*\//],
		["a\u202eb", /denetim/],
		["project.godot", /ayrılmış/],
		["NUL.txt", /ayrılmış/],
		[".gizli", /nokta/],
		["Liman.", /nokta/],
		[" Liman", /boşluk/],
		["x".repeat(65), /1–64/],
	]) {
		await assert.rejects(createProject(root, name, "2d"), (e) => {
			assert.match(libraryError(e), reason);
			assert(!libraryError(e).includes(name));
			return true;
		});
	}
	await assert.rejects(createProject(root, "Liman", "XX"), /tür/);
	assert.deepEqual(await readdir(root), []);
});

test("colliding names explain how to retry; simultaneous creates cannot overwrite the winner", async (t) => {
	const root = await scratch(t);
	const collision = /zaten var.*oyun adı.*üst klasör/;
	await put(root, "Kutup Yolu", "original");
	await assert.rejects(createProject(root, "Kutup Yolu", "3d"), collision);
	assert.equal(await readFile(join(root, "Kutup Yolu"), "utf8"), "original");
	const results = await Promise.allSettled([
		createProject(root, "İlk Liman", "2d"),
		createProject(root, "İlk Liman", "2d"),
	]);
	const created = results.filter((result) => result.status === "fulfilled");
	assert.equal(created.length, 1);
	assert.match(libraryError(results.find((result) => result.status === "rejected").reason), collision);
	assert.deepEqual((await readProject(created[0].value.folder)).info, created[0].value);
});
test("unrelated scene assets don't prevent opening a self-contained scene", async (t) => {
	const { folder } = await createProject(await scratch(t), "Harbor", "2d");
	await put(
		folder,
		"unused.tscn",
		'[gd_scene format=3]\n[ext_resource type="Texture2D" path="res://unused.png" id="1"]',
	);
	const zip = unpack(await projectPack(folder, "main.tscn", new Map()));
	assert(zip.has("pilot.gd"));
	assert(!zip.has("unused.tscn"));
	await put(
		folder,
		"dep.tres",
		'[gd_resource type="Resource" format=3]\n[ext_resource type="Texture2D" path="res://used.png" id="1"]',
	);
	await put(folder, "main.tscn", '[gd_scene format=3]\n[ext_resource type="Resource" path="res://dep.tres" id="1"]');
	await assert.rejects(projectPack(folder, "main.tscn", new Map()), /used.png/);
});
test("import only intended Godot sections; no unrelated metadata in the input map", async (t) => {
	const root = await scratch(t);
	await put(root, "main.tscn", "[gd_scene format=3]");
	const cfg =
		'config_version=5\n[custom]\nconfig/name="wrong"\n[application]\nconfig/name="Harbor"\n[input]\nmove={"deadzone": 0.5, "events": []}\n[service-settings] ; not an input action\nsecret="not-for-export"\n';
	await put(root, "project.godot", cfg);
	const packed = unpack(await projectPack(root, "main.tscn", new Map())).get("project.godot");
	assert(packed.includes("move="));
	assert(!packed.includes("not-for-export"), "non-input settings crossed preview boundary");
	assert.equal((await readProject(root)).info.name, "Harbor");
	await put(root, "project.godot", cfg + "   [autoload] ; no startup code allowed\n");
	await assert.rejects(readProject(root), /Autoload/);
});
test("a frozen frame is a bounded data projection, not the current selection or a script body", () => {
	const root = {
		id: "2",
		path: "/root/Station",
		type: "Node3D",
		source: "res://station.tscn",
		script: "res://station.gd",
		position: [1, 2, 3],
		symbol: "DO_NOT_SEND",
	};
	const kids = Array.from({ length: 25 }, (_, i) => ({
		...root,
		id: String(i + 3),
		parent: root.path,
		path: root.path + "/Kid" + i,
	}));
	const scene = {
		mode: "inspect",
		run: "test:1",
		resource: root.source,
		frame: 6,
		selected: root.id,
		items: [root, ...kids],
	};
	const original = sharedFrame(scene, root);
	const parsed = readFrame(original);
	assert.equal(parsed.nodes.length, 13);
	assert(!original.includes("DO_NOT_SEND"));
	assert(!original.includes("Kid12"));
	root.position[0] = 900;
	assert.equal(readFrame(original).nodes[0].position[0], 1);
	assert.equal(sharedFrame(scene, kids[0]), undefined);
	assert.equal(sharedFrame({ ...scene, mode: "play" }, root), undefined);
	const bad = [
		[
			"duplicate",
			(f) => {
				f.nodes[1].id = "2";
			},
		],
		[
			"outside",
			(f) => {
				f.nodes[1].contents = "script";
			},
		],
		[
			"delimiter",
			(f) => {
				f.nodes[0].path = "/root/a\nb";
			},
		],
		[
			"runtime",
			(f) => {
				f.nodes[0].runtimeOnly = true;
			},
		],
		[
			"invalid vector",
			(f) => {
				f.nodes[0].position = [0, null];
			},
		],
	];
	for (const [label, fn] of bad) {
		const copy = JSON.parse(original);
		fn(copy);
		assert.equal(readFrame(JSON.stringify(copy, null, 2)), undefined, label);
	}
});

test("source proof binds launch, sign-in, project, target, dependencies, bytes and file identity",async t=>{
    const folder=await scratch(t);
    const scene='[gd_scene format=3]\n[ext_resource type="Script" path="res://pilot.gd" id="a"]\n[node name="Harbor" type="Node"]\nscript = ExtResource("a")\n';
    const code='extends Node\n# Türkçe · 謝\n';
    await put(folder,"project.godot",config);
    await put(folder,"board.tscn",scene);
    await put(folder,"pilot.gd",code);
    await put(folder,"private.gd","extends Node");
    const catalog=sourceCatalog();
    const node={script:"res://pilot.gd",source:"res://board.tscn",runtimeOnly:false,relation:"target",id:"7"};
    const frame={run:"launch:10:1",frame:3,resource:"res://board.tscn",nodes:[node]};
    const preview=(change={})=>catalog.preview("person",folder,{...frame,nodes:[{...node,...change}]});
    const load=()=>projectPack(folder,"board.tscn",new Map([["lens.gd",Buffer.from("extends Node")]]),
      (root,files)=>catalog.record("launch","person",root,files));
    await load();
    assert.equal((await preview()).text,code);
    assert.equal(await catalog.preview("other",folder,frame),undefined);
    assert.equal(await catalog.preview("person",folder,{...frame,run:"launch:1:1:2"}),undefined);
    for(const item of [{runtimeOnly:true},{relation:"peer"},{source:"res://other.tscn"},{script:"res://private.gd"},{script:"res://a/../pilot.gd"},{script:"res://__studio/lens.gd"}])
        assert.equal(await preview(item),undefined);
    for(const bad of ["x".repeat(24577),"extends Node\n#\u202e",Buffer.from([0xff,0xfe]),"\t".repeat(24576)]){
        await put(folder,"pilot.gd",bad);
        await load();
        assert.equal(await preview(),undefined);
    }
    await put(folder,"pilot.gd",code);
    await load();
    const hard=join(folder,"link.gd");
    await link(join(folder,"pilot.gd"),hard);
    assert.equal(await preview(),undefined);
    await rm(hard);
    assert.equal((await preview()).text,code);
    await rm(join(folder,"pilot.gd"));
    assert.equal(await preview(),undefined);
});
