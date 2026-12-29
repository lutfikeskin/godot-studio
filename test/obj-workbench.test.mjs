import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { directoryId } from "../roam/bundle-commit.ts";
import { serveProjects } from "../roam/project-review.ts";
import { serveReviews } from "../roam/review-server.ts";
import { archive, capture, checkMediaCapacity, inventory, saveBundle, workbench } from "../roam/workbench.ts";

const main = "main.tscn";
const model = "shapes/wing.ObJ";
const other = "shapes/tail.obj";
const driver = Buffer.from("# inert bridge");
const obj = (width = 2) =>
	Buffer.from(`# PRIVATE_NOTE\r\no OriginalName\r\nv 0 0 0\r\nv ${width} 0 0\r\nv 0 1 0\r\nf 1 2 3\r\n`);
const scene = (key) =>
	`[gd_scene format=3]\n[ext_resource type="Mesh" path="res://${key}" id="1"]\n` +
	'[node name="Root" type="Node3D"]\n[node name="Shape" type="MeshInstance3D" parent="."]\nmesh = ExtResource("1")\n';
const paths = (...keys) => keys.map((key, i) => `const P${i} = "res://${key}"\n`).join("");
const stage = (w, key, body) => w.stage({ revision: w.revision(), key, mode: "file", body });
const submit = (w) => w.submit({ revision: w.revision(), summary: "Update mesh reference" });

function fixture(t) {
	mkdirSync(".cache", { recursive: true });
	const folder = mkdtempSync(resolve(".cache/obj-workbench-"));
	t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }));
	mkdirSync(join(folder, "shapes"));
	const put = (key, data) => writeFileSync(join(folder, key), data);
	put("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n');
	put(main, scene(model));
	put(model, obj());
	return { folder, put, snapshot: (key = main) => capture(folder, key) };
}

// Synthetic one-pixel RGB PNG and a PCM16 WAV containing a single zero. No playback.
const pixel = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQTs8HAAHCAQJT5fb/AAAAAElFTkSuQmCC",
	"base64",
);
const silence = Buffer.from("UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==", "base64");
function addMedia(put) {
	put("dot.png", pixel);
	put("zero.wav", silence);
	put("media.gd", paths("dot.png", "zero.wav"));
}
function unpack(zip) {
	const files = new Map();
	let pos = 0;
	while (zip.readUInt32LE(pos) === 0x04034b50) {
		const size = zip.readUInt32LE(pos + 18),
			length = zip.readUInt16LE(pos + 26);
		const key = zip.toString("utf8", pos + 30, pos + 30 + length);
		pos += 30 + length;
		files.set(key, inflateRawSync(zip.subarray(pos, pos + size)));
		pos += size;
	}
	assert.equal(zip.readUInt32LE(pos), 0x02014b50);
	return files;
}
function noModels(...results) {
	const text = JSON.stringify(results);
	for (const marker of [
		"PRIVATE_NOTE",
		"OriginalName",
		"v 0 0 0",
		"unused.obj",
		"PackedByteArray",
		'"type":"Buffer"',
		obj().toString("base64"),
	])
		assert(!text.includes(marker), marker);
}

test("OBJ inventory is closed over saved text references, never readable or editable as source", async (t) => {
	const { put, snapshot } = fixture(t);
	put("unused.obj", Buffer.alloc(131073));
	put(other, obj(3));
	put("shapes/ref.gd", 'const MESH = preload("wing.ObJ")\n');
	const s = await snapshot();
	const manifest = inventory(s, "ticket");
	assert.deepEqual(manifest.objs, [model]);
	assert.deepEqual([...s.models.keys()], [model]);
	assert.deepEqual(
		manifest.rows.map((r) => r.key),
		[main, "shapes/ref.gd"],
	);
	const w = workbench(s);
	const list = w.project({});
	assert.equal(list.count, 2);
	assert(!("objs" in list));
	for (const key of [main, "shapes/ref.gd"])
		assert.deepEqual(w.project({ key, links: true }).edges, [{ uses: model, resolved: true }]);
	assert.deepEqual(w.project({ find: "PRIVATE_NOTE" }).matches, []);
	for (const key of [model, other, "missing.obj"]) {
		assert.deepEqual(w.project({ key }), { error: "Not in this project snapshot." });
		assert(stage(w, key, "text").error);
	}
	put("late.obj", obj());
	for (const key of [other, "late.obj", "../outside.obj", "shapes/wing.obj", "missing.obj"]) {
		assert.match(stage(w, main, scene(key)).error, /OBJ dependency outside/);
		assert.match(stage(w, "new.gd", paths(key)).error, /OBJ dependency outside/);
	}
	assert.equal(w.revision(), list.revision);
	assert(stage(w, "new.gd", paths(model)).revision);
	const bundle = submit(w);
	assert.deepEqual(
		bundle.changes.map((c) => c.key),
		["new.gd"],
	);
	noModels(manifest, list, w.project({ key: main }), w.project({ key: model }), bundle);
});

test("missing OBJ stays unresolved even if it appears after the snapshot", async (t) => {
	const { put, snapshot } = fixture(t);
	put(main, scene(other));
	const s = await snapshot();
	put(other, obj());
	assert(!("objs" in inventory(s, "ticket")));
	const w = workbench(s);
	assert.deepEqual(w.project({ key: main, links: true }).edges, [{ uses: other, resolved: false }]);
	assert(stage(w, "new.gd", "extends Node\n").revision);
	assert.match(submit(w).error, /Missing/);
	assert.throws(() => archive(s));
	assert.throws(() => w.playPack(w.revision(), main, driver));
});

test("draft edits cannot invent or reassign an OBJ UID, even to a header after dropping the reference", async (t) => {
	const { put, snapshot } = fixture(t);
	const saved = scene(model).replace('path="', 'uid="uid://fin1" path="');
	put(main, saved);
	put(other, obj(3));
	put("other.tscn", scene(other));
	put("actor.gd", "extends Node3D\n");
	const w = workbench(await snapshot());
	assert.match(stage(w, main, saved.replace(model, other)).error, /Unverified OBJ UID/);
	assert.match(stage(w, main, saved.replace("fin1", "new1")).error, /Unverified OBJ UID/);
	assert(stage(w, main, scene(other)).revision);
	const revision = w.revision();
	for (const key of ["other.tscn", "new.tscn"]) {
		assert.match(stage(w, key, saved).error, /Unverified OBJ UID/);
		for (const uid of ["fin1", "afin1", "d4n4ub6itmefs"]) {
			const header = scene(model).replace("format=3", `format=3 uid="uid://${uid}"`);
			const script = `[gd_scene format=3]\n[ext_resource type="Script" uid="uid://${uid}" path="res://actor.gd" id="1"]\n[node name="Root" type="Node3D"]\nscript = ExtResource("1")\n`;
			for (const body of [header, script]) assert.match(stage(w, key, body).error, /Unverified OBJ UID/);
		}
	}
	assert.equal(w.revision(), revision);
	assert(!w.hasScene("new.tscn"));
	assert.equal(submit(w).changes[0].after, scene(other));
});

test("a saved UID collision blocks export and trials until the conflicting path drops its alias", async (t) => {
	const { put, snapshot } = fixture(t);
	put("project.godot", 'config_version=5\n[application]\nrun/main_scene="uid://bird"\n');
	const saved = scene(model)
		.replace("format=3", 'format=3 uid="uid://abird"')
		.replace('path="', 'uid="uid://fin1" path="');
	put(main, saved);
	put(other, obj(3));
	put("other.tscn", scene(other).replace('path="', 'uid="uid://hy20gd3res86k" path="'));
	const s = await snapshot();
	assert.equal(s.main, main);
	const w = workbench(s);
	assert.equal(w.project({ key: main }).text, saved);
	for (const key of [main, "other.tscn"]) assert.equal(w.project({ key, links: true }).edges[0].resolved, false);
	assert.throws(() => archive(s), /UID/);
	assert.throws(() => w.playPack(w.revision(), main, driver), /UID/);
	assert(stage(w, "other.tscn", scene(other)).revision);
	assert.equal(w.uidIssue(), undefined);
	assert.equal(submit(w).changes.length, 1);
});

test("Apply checks exact saved OBJ bytes; ZIP preserves originals while trials regenerate only the draft closure", async (t) => {
	const { folder, put, snapshot } = fixture(t);
	put(other, obj(3));
	put("tail.tscn", scene(other));
	put(`${other}.import`, "PRIVATE_IMPORT");
	put(`${other}.uid`, "PRIVATE_UID");
	const s = await snapshot();
	const w = workbench(s);
	assert(stage(w, main, scene(other)).revision);
	const bundle = submit(w);
	assert.equal(bundle.changes.length, 1);
	noModels(bundle);
	put("unused.obj", obj());
	put(`${other}.import`, "CHANGED_IMPORT");
	assert.equal((await snapshot()).stamp, s.stamp);
	put(other, obj(3).toString().replace("NOTE", "EDIT"));
	assert.notEqual((await snapshot()).stamp, s.stamp);
	assert((await saveBundle(bundle, () => true)).error);
	assert.equal(readFileSync(join(folder, main), "utf8"), scene(model));
	rmSync(join(folder, other));
	const native = unpack(Buffer.from(archive(s), "base64"));
	assert.deepEqual([...native.keys()].sort(), ["project.godot", main, "tail.tscn", model, other].sort());
	assert.deepEqual(native.get(model), obj());
	assert.deepEqual(native.get(other), obj(3));
	assert.equal(native.get(main).toString(), scene(model));
	const web = unpack(w.playPack(w.revision(), main, driver));
	assert.equal(web.get(main).toString(), scene(other));
	for (const key of [model, other, `${model}.import`, `${other}.uid`, "tail.tscn"]) assert(!web.has(key));
	for (const bytes of web.values())
		assert.doesNotMatch(bytes.toString(), /PRIVATE_|CHANGED_IMPORT|OriginalName|v 0 0 0/);
	const meshes = [...web.keys()].filter((key) => key.endsWith(".tres"));
	assert.equal(meshes.length, 1);
	assert(web.get(`${other}.import`).includes(`res://${meshes[0]}`));
	assert(web.get(meshes[0]).includes('type="ArrayMesh"'));
	put(other, obj(3));
	const applied = await saveBundle(bundle, () => true);
	assert(applied.version, applied.error);
	assert((await saveBundle(bundle, () => true, applied.version)).version);
	assert.deepEqual(readFileSync(join(folder, other)), obj(3));
});

test("mixed trials remap each media type and enable mixing only for a reachable WAV", async (t) => {
	const { put, snapshot } = fixture(t);
	addMedia(put);
	const w = workbench(await snapshot());
	const mix = [];
	const trial = () => unpack(w.playPack(w.revision(), main, driver, (enabled) => mix.push(enabled)));
	const first = trial();
	assert(first.has(`${model}.import`) && !first.has("zero.wav.import") && !first.has("dot.png.import"));
	const refs = '[ext_resource type="Script" path="res://media.gd" id="2"]\n';
	assert(stage(w, main, scene(model).replace("[node", `${refs}[node`)).revision);
	const mixed = trial();
	for (const key of [model, "dot.png", "zero.wav"]) {
		assert(!mixed.has(key));
		assert(mixed.has(`${key}.import`));
	}
	assert.deepEqual(mix, [false, true]);
	assert.equal(submit(w).changes.length, 1);
});

function padded(size) {
	const line = "#" + "x".repeat(254) + "\n";
	const body = obj();
	const padding = line.repeat(Math.ceil(size / line.length)).slice(0, size - body.length);
	return Buffer.concat([body, Buffer.from(padding)]);
}

test("capture and placement validate OBJ size, triangle and file counts across the whole saved inventory", async (t) => {
	const { put, snapshot } = fixture(t);
	const preflight = (s, key, data) => checkMediaCapacity(s, Buffer.from(scene(key)), key, data, new Map());
	const start = await snapshot();
	for (const bad of [Buffer.from("mtllib private.mtl\n"), padded(131073)]) {
		assert.throws(() => preflight(start, other, bad));
		put(model, bad);
		await assert.rejects(snapshot());
	}
	const triangles = Buffer.from("v 0 0 0\nv 2 0 0\nv 0 1 0\n" + "f 1 2 3\n".repeat(2048));
	for (const [keys, data] of [
		[[model, other, "a.obj", "b.obj"], obj()],
		[[model, other], padded(131072)],
		[[model, other], triangles],
	]) {
		for (const key of keys) put(key, data);
		put("refs.gd", paths(...keys, model));
		const full = await snapshot();
		assert.equal(full.models.size, keys.length);
		assert.throws(() => preflight(full, "extra.obj", obj()));
		assert(!full.models.has("extra.obj"));
		put("extra.obj", obj());
		put("refs.gd", paths(...keys, "extra.obj"));
		await assert.rejects(snapshot());
	}
});

for (const limit of ["512 files", "3 MiB"]) {
	test(`OBJ counts toward ${limit} for capture, mixed drafts and placement`, async (t) => {
		const { put, snapshot } = fixture(t);
		addMedia(put);
		if (limit === "512 files") {
			for (let i = 0; i < 507; i++) put(`${i}.gdshader`, "");
		} else {
			for (let i = 0; i < 23; i++) put(`${i}.gdshader`, " ".repeat(131072));
			const used =
				obj().length +
				pixel.length +
				silence.length +
				Buffer.byteLength(scene(model) + paths("dot.png", "zero.wav"));
			put("rest.gdshader", " ".repeat(131072 - used));
		}
		const s = await snapshot();
		const w = workbench(s);
		assert(stage(w, "extra.gd", "#").revision);
		assert.match(submit(w).error, /large/);
		assert.throws(() => w.playPack(w.revision(), main, driver));
		for (const [key, data] of [
			[other, obj()],
			["new.png", pixel],
			["new.wav", silence],
		])
			assert.throws(() => checkMediaCapacity(s, Buffer.from(scene(model)), key, data, new Map()));
		put("extra.gd", "#");
		await assert.rejects(snapshot());
	});
}

test("an OBJ-only draft checks both Web launches with the bridge; child placement also checks the parent", async (t) => {
	const { put, snapshot } = fixture(t);
	const child = "child.tscn";
	const noise = (length) => createHash("shake256", { outputLength: length }).update("mesh test").digest();
	const bridge = new Map([["lens.gd", noise(1_460_000)]]);
	const heavy = '[ext_resource type="Script" path="res://large.gd" id="2"]\n';
	put("large.gd", `extends Node3D\n#${noise(60000).toString("base64")}\n`);
	put(child, scene(model));
	const w = workbench(await snapshot(child), bridge);
	for (const key of [main, child]) {
		assert(stage(w, key, scene(model).replace("[node", `${heavy}[node`)).revision);
		const result = submit(w);
		assert.match(result.error, /1\.5 MB/);
		assert.equal(result.key, key);
		assert(w.stage({ key, mode: "reset", revision: w.revision() }).revision);
	}
	put(
		main,
		`[gd_scene format=3]\n${heavy}[ext_resource type="PackedScene" path="res://${child}" id="1"]\n[node name="Root" type="Node3D"]\n[node name="Child" parent="." instance=ExtResource("1")]\n`,
	);
	const s = await snapshot(child);
	const source = Buffer.from(scene(other));
	assert.throws(() => checkMediaCapacity(s, source, other, obj(), bridge));
	checkMediaCapacity(s, source, other, obj(), new Map());
	assert(!s.models.has(other));
});

// Only exercise the in-process owner RPC and queue. No frame or engine starts.
test("project tests require explicit, snapshot-bound OBJ consent separate from images, sounds and frame sharing", async (t) => {
	const { folder, put } = fixture(t);
	const at = { machine: "device", folder },
		session = "session",
		thing = "frame";
	const owner = { principal: { kind: "person", person: "owner", signIn: "login" } };
	const agent = { principal: { kind: "agent" } };
	const rootId = await directoryId(folder);
	let scope,
		reads = 0;
	const self = {
		writable: () => ({ set() {} }),
		derive: () => "",
		get: () => ({ thing: { value: at.machine }, rows: {} }),
		liveQuery: () => ({ value: { rows: [owner.principal], more: false } }),
		on() {},
		open: (_, close) => t.after(close),
	};
	const reviews = serveReviews(
		{ serve() {} },
		() => undefined,
		() => {},
	);
	const projects = serveProjects(
		{
			serve(_, setup) {
				scope = setup({ session }, owner.principal, {}, self);
			},
			references: () => ({ value: [{ params: { session }, principal: owner.principal }] }),
		},
		{ entry: async () => ({ folder, rootId, scene: main }) },
		reviews,
		async () => {
			reads++;
			return new Map();
		},
	);
	async function share() {
		const { manifest } = await scope.preview({ at, run: "test" }, owner);
		assert((await scope.allow({ ticket: manifest.ticket, thing }, owner)).grant);
		return manifest;
	}
	async function enable(ticket, permissions = {}) {
		const { task } = JSON.parse(await scope.readTrial({ ticket }, owner));
		return { ticket, enable: true, window: task.window, ...permissions };
	}
	function start(frames) {
		const plan = JSON.stringify([{ op: "check", path: ".", property: "exists", value: true, cmp: "eq", ms: 0 }]);
		const result = projects.call(
			session,
			thing,
			at,
			(w, _, tests) => tests.start(w, { revision: w.revision(), plan, frames }),
			true,
		);
		return JSON.parse(result.data);
	}
	const manifest = await share();
	const { ticket } = manifest;
	assert.equal(reads, 1);
	assert.deepEqual(manifest.objs, [model]);
	assert.deepEqual(await scope.peek({ ticket, key: model }, owner), {});
	noModels(manifest, await scope.peek({ ticket, key: main }, owner));
	assert.equal((await scope.download({ ticket }, agent)).zip, undefined);
	const { zip } = await scope.download({ ticket }, owner);
	assert.deepEqual(unpack(Buffer.from(zip, "base64")).get(model), obj());
	for (const allowObj of [undefined, false, 1, "true"])
		assert.equal(await scope.testing(await enable(ticket, { allowObj }), owner), false);
	assert.equal(await scope.testing(await enable(ticket, { allowObj: true }), agent), false);
	assert.equal(await scope.visuals(await enable(ticket), owner), false);
	assert.match(start().error, /permission/);
	assert.equal(await scope.testing(await enable(ticket, { allowObj: true }), owner), true);
	assert.match(start([0]).error, /frame sharing/);
	assert.equal(start().state, "queued");
	assert.equal(await scope.testing(await enable(ticket), owner), false);
	assert.match(start().error, /permission/);
	assert.equal(await scope.close({ ticket }, owner), true);
	addMedia(put);
	const mixed = await share();
	assert.deepEqual(mixed.objs, [model]);
	assert.deepEqual(mixed.pngs, ["dot.png"]);
	assert.deepEqual(mixed.wavs, ["zero.wav"]);
	const all = { allowPng: true, allowWav: true, allowObj: true };
	assert.equal(await scope.testing(await enable(mixed.ticket, { ...all, ticket }), owner), false);
	for (const key of ["allowObj", "allowPng", "allowWav"])
		assert.equal(await scope.testing(await enable(mixed.ticket, { ...all, [key]: false }), owner), false);
	assert.match(start().error, /permission/);
	assert.equal(await scope.testing(await enable(mixed.ticket, all), owner), true);
	assert.equal(start().state, "queued");
	assert.equal(await scope.testing({ ticket: mixed.ticket, enable: false }, owner), true);
	assert.match(start().error, /permission/);
	assert.equal(await scope.close({ ticket: mixed.ticket }, owner), true);
	put(main, '[gd_scene format=3]\n[node name="Root" type="Node3D"]\n');
	const unused = await share();
	assert(!("objs" in unused));
	assert.equal(await scope.testing(await enable(unused.ticket, { allowPng: true, allowWav: true }), owner), true);
	assert.equal(start().state, "queued");
});
