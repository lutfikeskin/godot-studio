import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { directoryId } from "../roam/bundle-commit.ts";
import { serveProjects } from "../roam/project-review.ts";
import { changedWavUid } from "../roam/resource-ids.ts";
import { serveReviews } from "../roam/review-server.ts";
import { archive, capture, checkMediaCapacity, inventory, saveBundle, workbench } from "../roam/workbench.ts";

const main = "main.tscn";
const sound = "fx/tap.WaV";
const other = "fx/drop.wav";
const texture = "dot.png";
const pixel = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNImy4DAAKAARog1O8CAAAAAElFTkSuQmCC",
	"base64",
);
const driver = Buffer.from("# test bridge");
// A single artificial impulse, zero-padded for quota tests. No playback.
function wav(size = 76, impulse = 27) {
	const b = Buffer.alloc(size);
	b.write("RIFF");
	b.writeUInt32LE(size - 8, 4);
	b.write("WAVEfmt ", 8);
	b.writeUInt32LE(16, 16);
	b.writeUInt16LE(1, 20);
	b.writeUInt16LE(1, 22);
	b.writeUInt32LE(48000, 24);
	b.writeUInt32LE(96000, 28);
	b.writeUInt16LE(2, 32);
	b.writeUInt16LE(16, 34);
	b.write("data", 36);
	b.writeUInt32LE(size - 44, 40);
	b.writeInt16LE(impulse, 44);
	return b;
}
const player = (key) =>
	`[gd_scene format=3]\n[ext_resource type="AudioStream" path="res://${key}" id="1"]\n` +
	'[node name="Root" type="Node2D"]\n[node name="Tap" parent="." type="AudioStreamPlayer2D"]\nstream = ExtResource("1")\n';
const script = (key) => `extends Node\nconst EFFECT = preload("res://${key}")\n`;
const paths = (keys) => keys.map((key, i) => `const P${i} = "res://${key}"\n`).join("");
const stage = (w, key, body) => w.stage({ revision: w.revision(), key, mode: "file", body });
const submit = (w) => w.submit({ revision: w.revision(), summary: "Revise effect" });
function fixture(t) {
	mkdirSync(".cache", { recursive: true });
	const folder = mkdtempSync(resolve(".cache/wav-workbench-"));
	t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }));
	mkdirSync(join(folder, "fx"));
	const put = (key, data) => writeFileSync(join(folder, key), data);
	put("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n');
	put(main, player(sound));
	put(sound, wav());
	return { folder, put, snapshot: (scene = main) => capture(folder, scene) };
}
function unpack(zip) {
	const files = new Map();
	let pos = 0;
	while (zip.readUInt32LE(pos) === 0x04034b50) {
		const size = zip.readUInt32LE(pos + 18),
			length = zip.readUInt16LE(pos + 26);
		const name = zip.toString("utf8", pos + 30, pos + 30 + length);
		pos += 30 + length;
		files.set(name, inflateRawSync(zip.subarray(pos, pos + size)));
		pos += size;
	}
	assert.equal(zip.readUInt32LE(pos), 0x02014b50);
	return files;
}
function textOnly(...results) {
	const json = JSON.stringify(results);
	for (const token of [
		'"type":"Buffer"',
		"PackedByteArray",
		"unused.wav",
		"UklGR",
		wav().subarray(44).toString("base64"),
	])
		assert(!json.includes(token), token);
}

test("only referenced WAVs enter the snapshot; agents get resolved paths, not files or samples", async (t) => {
	const { put, snapshot } = fixture(t);
	put("unused.wav", Buffer.alloc(131073));
	put(other, wav());
	put("actor.gd", script(sound));
	const s = await snapshot();
	const manifest = inventory(s, "ticket");
	assert.deepEqual(manifest.wavs, [sound]);
	assert.deepEqual(
		manifest.rows.map((r) => r.key),
		["actor.gd", main],
	);
	assert.deepEqual([...s.sounds.keys()], [sound]);
	assert(s.sounds.get(sound).equals(wav()));
	assert.equal(s.images.size, 0);
	const w = workbench(s);
	const list = w.project({});
	assert.equal(list.count, 2);
	assert(!("wavs" in list));
	for (const key of [main, "actor.gd"])
		assert.deepEqual(w.project({ key, links: true }).edges, [{ uses: sound, resolved: true }]);
	assert.deepEqual(w.project({ find: "RIFF" }).matches, []);
	for (const key of [sound, other, "missing.wav"]) {
		assert.deepEqual(w.project({ key }), { error: "Not in this project snapshot." });
		assert(stage(w, key, "text").error);
	}
	put("later.wav", wav());
	for (const key of [other, "later.wav", "fx/Tap.WaV", "../outside.wav", "missing.wav"]) {
		assert.match(stage(w, main, player(key)).error, /WAV dependency outside/);
		assert.match(stage(w, "new.gd", script(key)).error, /WAV dependency outside/);
	}
	assert.equal(w.revision(), list.revision);
	assert(stage(w, "new.gd", script(sound)).revision);
	const proposal = submit(w);
	assert.deepEqual(
		proposal.changes.map((c) => c.key),
		["new.gd"],
	);
	textOnly(manifest, list, w.project({ key: main }), w.project({ key: sound }), proposal);
});

test("WAV import UIDs may be preserved or dropped, never invented, swapped or moved to another type", async (t) => {
	const { put, snapshot } = fixture(t);
	const saved = player(sound).replace('path="', 'uid="uid://tap1" path="');
	put(main, saved);
	put(other, wav());
	put("other.tscn", player(other));
	const w = workbench(await snapshot());
	assert.equal(changedWavUid(main, saved, saved.replace("res://", "./")), false);
	assert.equal(changedWavUid("effect.tres", saved, saved.replace(sound, "actor.gd")), true);
	assert.equal(changedWavUid(main, saved.replace(sound, texture), saved), true);
	assert.match(stage(w, main, saved.replace(sound, other)).error, /Unverified WAV UID/);
	assert.match(stage(w, main, saved.replace("tap1", "new1")).error, /Unverified WAV UID/);
	assert.match(stage(w, "new.tscn", saved).error, /Unverified WAV UID/);
	assert(stage(w, main, player(other)).revision);
	assert.equal(submit(w).changes[0].after, player(other));
});

test("saved WAV and PNG UIDs cannot be reassigned to scripts in new or edited scenes", async (t) => {
	const { put, snapshot } = fixture(t);
	put(main, player(sound).replace('path="', 'uid="uid://tap1" path="'));
	put(texture, pixel);
	put(
		"fx/atlas.tres",
		'[gd_resource type="AtlasTexture" format=3]\n[ext_resource type="Texture2D" uid="uid://dot2" path="../dot.png" id="1"]\n[resource]\natlas = ExtResource("1")\n',
	);
	put("actor.gd", "extends Node\n");
	const actor = (uid) =>
		`[gd_scene format=3]\n[ext_resource type="Script" uid="uid://${uid}" path="res://actor.gd" id="1"]\n` +
		'[node name="Actor" type="Node"]\nscript = ExtResource("1")\n';
	put("existing.tscn", actor("script3"));
	const w = workbench(await snapshot());
	assert.match(stage(w, "new.tscn", actor("tap1")).error, /Unverified WAV UID/);
	// Dropping the source UID in a draft must not release its saved association.
	assert(stage(w, main, player(sound)).revision);
	const revision = w.revision();
	for (const key of ["new.tscn", "existing.tscn"]) {
		assert.match(stage(w, key, actor("tap1")).error, /Unverified WAV UID/);
		assert.match(stage(w, key, actor("dot2")).error, /Unverified PNG UID/);
		assert.equal(w.revision(), revision);
	}
	assert(!w.hasScene("new.tscn"));
	assert.throws(() => w.playPack(revision, "new.tscn", driver));
	assert.equal(w.project({ key: "existing.tscn" }).text, actor("script3"));
	assert.deepEqual(
		submit(w).changes.map((c) => c.key),
		[main],
	);
	assert(stage(w, "new.tscn", actor("script3")).revision);
	assert.equal(submit(w).changes.length, 2);
});

test("scene headers cannot claim saved WAV or PNG UIDs after dropping their import references", async (t) => {
	const { put, snapshot } = fixture(t);
	put(texture, pixel);
	const saved = player(sound)
		.replace('path="', 'uid="uid://tap1" path="')
		.replace("[node", `[ext_resource type="Texture2D" uid="uid://dot2" path="res://${texture}" id="2"]\n[node`);
	put(main, saved);
	const s = await snapshot();
	assert.equal(s.mainUid, undefined); // The project selects its main scene by path.
	const w = workbench(s);
	const scene = (uid) => player(sound).replace("format=3", `format=3 uid="uid://${uid}"`);
	const rev = w.revision();
	assert.match(stage(w, main, scene("tap1")).error, /Unverified WAV UID/);
	assert.match(stage(w, main, scene("dot2")).error, /Unverified PNG UID/);
	assert.equal(w.revision(), rev);
	assert.equal(w.project({ key: main }).text, saved);
	assert(stage(w, main, player(sound)).revision);
	assert.match(stage(w, "new.tscn", scene("tap1")).error, /Unverified WAV UID/);
	assert.match(stage(w, "new.tscn", scene("dot2")).error, /Unverified PNG UID/);
	assert(!w.hasScene("new.tscn"));
	assert(stage(w, "new.tscn", scene("scene3")).revision);
	assert.equal(submit(w).changes.length, 2);
});

test("owner ZIP retains originals; a draft trial regenerates only its closure and Apply detects changed samples", async (t) => {
	const { folder, put, snapshot } = fixture(t);
	const target = wav(60, -42);
	put(other, target);
	put("other.tscn", player(other));
	put(`${other}.import`, "PRIVATE_SIDECAR");
	put(texture, pixel);
	put("art.gd", paths([texture]));
	const s = await snapshot();
	const w = workbench(s);
	assert(stage(w, main, player(other)).revision);
	const proposal = submit(w);
	assert.equal(proposal.changes.length, 1);
	textOnly(proposal);
	put("unused.wav", wav());
	assert.equal((await snapshot()).stamp, s.stamp);
	put(other, wav(60, -41));
	assert.notEqual((await snapshot()).stamp, s.stamp);
	assert((await saveBundle(proposal, () => true)).error);
	assert.equal(readFileSync(join(folder, main), "utf8"), player(sound));
	rmSync(join(folder, other));
	const native = unpack(Buffer.from(archive(s), "base64"));
	assert.deepEqual(
		[...native.keys()].sort(),
		["project.godot", main, "other.tscn", "art.gd", texture, sound, other].sort(),
	);
	assert(native.get(sound).equals(wav()) && native.get(other).equals(target) && native.get(texture).equals(pixel));
	assert.equal(native.get(main).toString(), player(sound));
	const web = unpack(w.playPack(w.revision(), main, driver));
	assert.equal(web.get(main).toString(), player(other));
	assert(!web.has(other) && !web.has(sound) && !web.has(`${sound}.import`) && !web.has(`${texture}.import`));
	assert(![...web.values()].some((b) => b.includes("PRIVATE_SIDECAR") || b.includes("RIFF")));
	const streams = [...web.keys()].filter((name) => name.endsWith(".tres"));
	assert.equal(streams.length, 1);
	assert(web.get(`${other}.import`).includes(`res://${streams[0]}`));
	assert(web.get(streams[0]).includes("AudioStreamWAV"));
	assert(web.get(streams[0]).includes(target.subarray(44).toString("base64")));
	put(other, target);
	const applied = await saveBundle(proposal, () => true);
	assert(applied.version, applied.error);
	assert((await saveBundle(proposal, () => true, applied.version)).version);
	assert(readFileSync(join(folder, other)).equals(target));
});

test("mixed playtest closures remap both media types without sharing either original", async (t) => {
	const { put, snapshot } = fixture(t);
	put(texture, pixel);
	const saved = player(sound).replace(
		"[node",
		`[ext_resource type="Texture2D" path="res://${texture}" id="2"]\n[node`,
	);
	put(main, `${saved}[node name="Dot" parent="." type="Sprite2D"]\ntexture = ExtResource("2")\n`);
	const w = workbench(await snapshot());
	assert.deepEqual(w.project({ key: main, links: true }).edges, [
		{ uses: sound, resolved: true },
		{ uses: texture, resolved: true },
	]);
	assert.match(stage(w, main, saved.replace(texture, "new.png")).error, /PNG dependency outside/);
	assert.match(stage(w, main, saved.replace(sound, other)).error, /WAV dependency outside/);
	const web = unpack(w.playPack(w.revision(), main, driver));
	for (const key of [sound, texture]) {
		assert(!web.has(key));
		assert(web.has(`${key}.import`));
	}
});

test("a missing WAV cannot enter a saved snapshot later", async (t) => {
	const { put, snapshot } = fixture(t);
	put(main, player(other));
	const s = await snapshot();
	put(other, wav());
	assert(!("wavs" in inventory(s, "ticket")));
	const w = workbench(s);
	assert.equal(w.project({ key: main, links: true }).edges[0].resolved, false);
	assert(stage(w, "extra.gd", "extends Node\n").revision);
	assert.match(submit(w).error, /Missing/);
	assert.throws(() => archive(s));
	assert.throws(() => w.playPack(w.revision(), main, driver));
});

test("capture and placement enforce valid WAVs, 8 distinct files and 512 KiB including headers, independently of PNGs", async (t) => {
	const { put, snapshot } = fixture(t);
	for (const bad of [Buffer.from("RIFF"), wav(131074)]) {
		put(sound, bad);
		await assert.rejects(snapshot());
	}
	const pngs = Array.from({ length: 16 }, (_, i) => `dot${i}.png`);
	const wavs = Array.from({ length: 8 }, (_, i) => `fx/${i}.wav`);
	for (const key of pngs) put(key, pixel);
	for (const key of [sound, ...wavs]) put(key, wav());
	put("refs.gd", paths([...pngs, sound, ...wavs.slice(1)]));
	const s = await snapshot();
	assert.equal(s.sounds.size, 8);
	assert.equal(s.images.size, 16);
	assert.throws(() => checkMediaCapacity(s, Buffer.from(player(other)), other, wav(), new Map()));
	put("refs.gd", paths(wavs));
	await assert.rejects(snapshot());
	for (const key of [sound, ...wavs.slice(0, 3)]) put(key, wav(131072));
	put("refs.gd", paths(wavs.slice(0, 3)));
	const full = await snapshot();
	assert.equal(full.sounds.size, 4);
	assert.throws(() => checkMediaCapacity(full, Buffer.from(player(other)), other, wav(), new Map()));
	put("refs.gd", paths(wavs.slice(0, 4)));
	await assert.rejects(snapshot());
});

for (const limit of ["3 MiB", "512 files"]) {
	test(`mixed PNG and WAV files count towards ${limit} for capture, drafts and placement`, async (t) => {
		const { put, snapshot } = fixture(t);
		put(texture, pixel);
		put("art.gd", paths([texture]));
		if (limit === "3 MiB") {
			for (let i = 0; i < 23; i++) put(`${i}.gdshader`, " ".repeat(131072));
			const used = wav().length + pixel.length + Buffer.byteLength(player(sound) + paths([texture]));
			put("rest.gdshader", " ".repeat(131072 - used));
		} else {
			for (let i = 0; i < 508; i++) put(`${i}.gdshader`, "");
		}
		const s = await snapshot();
		const w = workbench(s);
		assert(stage(w, "more.gd", "#").revision);
		assert.match(submit(w).error, /large/);
		assert.throws(() => w.playPack(w.revision(), main, driver));
		for (const [key, data] of [
			[other, wav()],
			["new.png", pixel],
		])
			assert.throws(() => checkMediaCapacity(s, Buffer.from(player(sound)), key, data, new Map()));
		put("more.gd", "#");
		await assert.rejects(snapshot());
	});
}

test("WAV-only submit checks main and selected Web closures with the Inspect bridge; child placement checks the parent", async (t) => {
	const { put, snapshot } = fixture(t);
	const child = "child.tscn";
	const noise = (length) => createHash("shake256", { outputLength: length }).update("fixture").digest();
	const bridge = new Map([["lens.gd", noise(1_460_000)]]);
	const heavy = '[ext_resource type="Script" path="res://large.gd" id="2"]\n';
	put("large.gd", `extends Node2D\n#${noise(60000).toString("base64")}\n`);
	put(child, player(sound));
	const w = workbench(await snapshot(child), bridge);
	for (const key of [main, child]) {
		assert(stage(w, key, player(sound).replace("[node", `${heavy}[node`)).revision);
		const result = submit(w);
		assert.match(result.error, /1\.5 MB/);
		assert.equal(result.key, key);
		assert(w.stage({ key, mode: "reset", revision: w.revision() }).revision);
	}
	put(
		main,
		`[gd_scene format=3]\n${heavy}[ext_resource type="PackedScene" path="res://${child}" id="1"]\n[node name="Root" type="Node2D"]\n[node name="Child" parent="." instance=ExtResource("1")]\n`,
	);
	const s = await snapshot(child);
	const source = Buffer.from(player(other));
	assert.throws(() => checkMediaCapacity(s, source, other, wav(), bridge));
	checkMediaCapacity(s, source, other, wav(), new Map());
	assert(!s.sounds.has(other));
});

// Exercise the owner RPC and trial state machine in process. Never start a frame or engine.
test("owner WAV consent is explicit, snapshot-bound and independent of PNG and frame permissions", async (t) => {
	const { folder, put } = fixture(t);
	const at = { machine: "device", folder },
		session = "test",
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
	assert.deepEqual(manifest.wavs, [sound]);
	assert.deepEqual(await scope.peek({ ticket, key: sound }, owner), {});
	textOnly(manifest, await scope.peek({ ticket, key: main }, owner));
	assert.equal((await scope.download({ ticket }, agent)).zip, undefined);
	const { zip } = await scope.download({ ticket }, owner);
	assert(unpack(Buffer.from(zip, "base64")).get(sound).equals(wav()));
	for (const allowWav of [undefined, false, 1, "true"])
		assert.equal(await scope.testing(await enable(ticket, { allowWav }), owner), false);
	assert.equal(await scope.testing(await enable(ticket, { allowWav: true }), agent), false);
	assert.equal(await scope.visuals(await enable(ticket), owner), false);
	assert.match(start().error, /permission/);
	assert.equal(await scope.testing(await enable(ticket, { allowWav: true }), owner), true);
	assert.match(start([0]).error, /frame sharing/);
	assert.equal(start().state, "queued");
	assert.equal(await scope.testing(await enable(ticket), owner), false);
	assert.match(start().error, /permission/);
	assert.equal(await scope.close({ ticket }, owner), true);
	put(texture, pixel);
	put("art.gd", paths([texture]));
	const mixed = await share();
	assert.deepEqual(mixed.pngs, [texture]);
	assert.deepEqual(mixed.wavs, [sound]);
	const both = { allowPng: true, allowWav: true };
	assert.equal(await scope.testing(await enable(mixed.ticket, { ...both, ticket }), owner), false);
	assert.equal(await scope.testing(await enable(mixed.ticket, { ...both, allowPng: false }), owner), false);
	assert.equal(await scope.testing(await enable(mixed.ticket, { ...both, allowWav: false }), owner), false);
	assert.match(start().error, /permission/);
	assert.equal(await scope.testing(await enable(mixed.ticket, both), owner), true);
	assert.equal(start().state, "queued");
	assert.equal(await scope.testing({ ticket: mixed.ticket, enable: false }, owner), true);
	assert.match(start().error, /permission/);
	assert.equal(await scope.close({ ticket: mixed.ticket }, owner), true);
	put(main, '[gd_scene format=3]\n[node name="Root" type="Node2D"]\n');
	put("art.gd", "extends Node\n");
	const text = await share();
	assert(!("wavs" in text) && !("pngs" in text));
	assert.equal(reads, 2);
	assert.equal(await scope.testing(await enable(text.ticket), owner), true);
	assert.equal(start().state, "queued");
});
