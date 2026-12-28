import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, link } from "node:fs/promises";
import { join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";
import { createProject, dependencies, projectPack, readProject, validateSounds } from "../roam/library.ts";
import { sourceCatalog } from "../roam/source-server.ts";
import { pngReview } from "../roam/png-review.ts";
import { hash } from "../roam/transaction.ts";
import { resourceShelf } from "../roam/resource-cards.ts";
import { assetReference } from "../roam/references.ts";
import { cue, marker } from "./wav-sample.mjs";

const owner = "owner",
	scene = "main.tscn",
	key = "Sonar.wav";
const { pcm, wav } = cue();
const bridge = async () => new Map([["lens.gd", Buffer.from("extends Node\n")]]);
async function setup(t, kind = "2d") {
	await mkdir(".cache", { recursive: true });
	const dir = await mkdtemp(resolve(".cache/wav-review-"));
	t.after(() => rm(dir, { force: true, recursive: true, maxRetries: 3 }));
	const { folder } = await createProject(dir, "Harbor", kind);
	const sources = sourceCatalog();
	await projectPack(folder, scene, await bridge(), (root, files) => sources.record("token", owner, root, files));
	const api = pngReview(sources, bridge);
	const input = {
		folder,
		run: "token:1:1",
		key,
		data: wav.toString("base64"),
		x: 12.375,
		y: -2,
		...(kind === "3d" ? { z: 4 } : {}),
	};
	return { api, folder, input, before: await readFile(join(folder, scene)) };
}
function unpack(zip) {
	const files = new Map();
	for (let i = 0; zip.readUInt32LE(i) === 0x04034b50; ) {
		const n = zip.readUInt16LE(i + 26),
			start = i + 30 + n,
			end = start + zip.readUInt32LE(i + 18);
		files.set(zip.toString("utf8", i + 30, start), inflateRawSync(zip.subarray(start, end)));
		i = end;
	}
	return files;
}
for (const kind of ["2d", "3d"])
	test("owner " + kind + ": no autoplay, private stream, metadata-only shelf and exact Undo", async (t) => {
		const { api, folder, input, before } = await setup(t, kind);
		const reply = await api.prepare(owner, input);
		assert(reply.proposal, JSON.stringify(reply));
		const p = reply.proposal;
		assert.equal(p.kind, kind === "2d" ? "AudioStreamPlayer2D" : "AudioStreamPlayer3D");
		assert.equal(p.node, "Sonar");
		assert.equal(p.sha256, hash(wav));
		assert.deepEqual(p.wave, { channels: 2, sampleRate: 11025, frames: 22050, offset: wav.length - pcm.length });
		assert(!p.width && !p.height);
		assert(!JSON.stringify(reply).includes(input.data));
		assert(!JSON.stringify(reply).includes(marker));
		assert(!JSON.stringify(reply).includes(pcm.toString("base64")));
		assert.match(p.after, /stream = ExtResource/);
		assert(!p.after.includes("autoplay"));
		assert.equal(p.before, before.toString());
		assert(!(await readdir(folder)).includes(key));
		assert((await api.apply("stranger", p.ticket)).issue);
		const { receipt } = await api.apply(owner, p.ticket);
		assert(receipt);
		assert((await api.apply(owner, p.ticket)).issue);
		assert.deepEqual(await readFile(join(folder, key)), wav);
		const files = await readProject(folder);
		assert.deepEqual(files.sounds, [key]);
		assert(!files.files.includes(key) && !files.images.includes(key));
		let shelf;
		const web = unpack(
			await projectPack(folder, scene, await bridge(), (_, sources) => {
				assert.deepEqual(sources.get(key), wav);
				shelf = resourceShelf(sources, scene);
			}),
		);
		assert(!web.has(key));
		for (const bytes of web.values()) assert(!bytes.includes(Buffer.from(marker)));
		const path = /path="res:\/\/([^"]+)"/.exec(web.get(key + ".import").toString())[1];
		assert(web.get(path).includes(Buffer.from(pcm.toString("base64"))));
		const card = shelf.cards.find((c) => c.key === key);
		assert.deepEqual(
			[card.kind, card.sampleRate, card.frames, card.channels, card.sha256],
			["sound", 11025, 22050, 2, hash(wav)],
		);
		assert(shelf.cards[0].links.includes(key));
		const ref = assetReference(card, "demo", "en");
		assert(ref.text.includes(hash(wav)) && !ref.body);
		for (const value of [shelf, ref]) {
			const text = JSON.stringify(value);
			assert(!text.includes(input.data) && !text.includes(marker) && !text.includes(pcm.toString("base64")));
		}
		assert((await api.undo("stranger", receipt)).issue);
		assert((await api.undo(owner, receipt)).done);
		assert(!(await readdir(folder)).includes(key));
		assert.deepEqual(await readFile(join(folder, scene)), before);
	});
test("owner tickets reject mismatched file types, stale scene, name, dimensions, aliases and sidecars", async (t) => {
	const { api, folder, input, before } = await setup(t);
	await writeFile(join(folder, "Beep.WAV.import"), "external");
	for (const change of [
		{ key: "Beep.wav" },
		{ key: "Pilot.wav" },
		{ key: "PRN.wav" },
		{ key: "Cue.png" },
		{ key: "Sonar.WAV" },
		{ key: "../other.wav" },
		{ key: "Sonar.ogg" },
		{ x: 1e7 },
		{ z: 0 },
		{ data: input.data + "=" },
	]) {
		assert((await api.prepare(owner, { ...input, ...change })).issue, JSON.stringify(change).slice(0, 40));
	}
	await writeFile(join(folder, "Switch.wav.ımport"), "sidecar");
	assert.equal((await api.prepare(owner, { ...input, key: "Switch.wav" })).issue, "collision");
	const { proposal: p } = await api.prepare(owner, input);
	assert(p);
	await writeFile(join(folder, scene), before + "; changed");
	assert((await api.apply(owner, p.ticket)).issue);
	assert(!(await readdir(folder)).includes(key));
});
test("no reads of unused WAVs, external imports or cache; linked and malformed referenced audio rejected", async (t) => {
	const { api, folder, input } = await setup(t);
	await writeFile(join(folder, "unrelated.wav"), "ignored");
	const { proposal: p } = await api.prepare(owner, input);
	const result = await api.apply(owner, p.ticket);
	assert(result.done);
	await writeFile(join(folder, key + ".import"), 'path="res://other.gd"');
	const pack = unpack(await projectPack(folder, scene, new Map()));
	assert(!pack.has("unrelated.wav") && !pack.has("unrelated.wav.import"));
	assert(!pack.get(key + ".import").includes("other.gd"));
	assert((await api.undo(owner, result.receipt)).issue);
	await link(join(folder, key), join(folder, "alias.wav"));
	await assert.rejects(projectPack(folder, scene, new Map()));
	await rm(join(folder, "alias.wav"));
	await writeFile(join(folder, key), Buffer.alloc(131073));
	await assert.rejects(projectPack(folder, scene, new Map()), /128 KiB/);
	await writeFile(join(folder, key), "invalid");
	await assert.rejects(projectPack(folder, scene, new Map()));
});
test("case-sensitive keys, WAV quotas and normalized shader exclusions", () => {
	const text = 'const CUE="res://Sound.WAV" # "res://hidden.wav"\nconst FX=preload(\n# play\n"local.wav")';
	assert.deepEqual([...dependencies("hero/player.gd", text)], ["Sound.WAV", "hero/local.wav"]);
	assert.deepEqual([...dependencies("main.gdshader", '#include "res://ignored.WAV/."')], []);
	const small = cue({ frames: 12 }).wav;
	const batch = (n, a) => new Map(Array.from({ length: n }, (_, i) => [i + ".wav", a]));
	assert.doesNotThrow(() => validateSounds(batch(8, small)));
	assert.throws(() => validateSounds(batch(9, small)));
	assert.doesNotThrow(() => validateSounds(batch(5, wav)));
	assert.throws(() => validateSounds(batch(6, wav)));
});

test("the game, owner inventory and ZIP agree on the exact root runtime load in a nested script", async (t) => {
	const { folder } = await setup(t);
	const { capture, archive, inventory } = await import("../roam/workbench.ts");
	const { sound: duration } = await import("../roam/png-copy.ts");
	const script = "hero/player.gd";
	await mkdir(join(folder, "hero"));
	const root = cue({ rate: 16000, frames: 128 }).wav;
	const nested = cue({ rate: 8000, frames: 81 }).wav;
	await writeFile(
		join(folder, scene),
		'[gd_scene format=3]\n[ext_resource type="Script" path="res://hero/player.gd" id="1"]\n[node name="Game" type="Node2D"]\nscript = ExtResource("1")\n',
	);
	await writeFile(join(folder, "cue.wav"), root);
	await writeFile(join(folder, "hero", "cue.wav"), nested);
	for (const [method, picked, rate] of [
		["load", "cue.wav", 16000],
		["ResourceLoader.load", "cue.wav", 16000],
		["preload", "hero/cue.wav", 8000],
	]) {
		await writeFile(join(folder, script), "extends Node2D\nvar effect = " + method + '("cue.wav")\n');
		const s = await capture(folder, scene);
		assert.deepEqual(inventory(s, "id").wavs, [picked]);
		const files = unpack(Buffer.from(archive(s), "base64"));
		const shelf = resourceShelf(files, scene);
		assert.deepEqual(
			[...files.keys()].filter((k) => k.endsWith(".wav")),
			[picked],
		);
		assert.deepEqual(shelf.cards.find((c) => c.key === script).links, [picked]);
		const web = unpack(await projectPack(folder, scene, new Map()));
		const stream = /path="res:\/\/([^"]+)"/.exec(web.get(picked + ".import").toString())[1];
		assert(web.get(stream).includes("mix_rate = " + rate));
	}
	assert.match(duration("en", 48000, 1, 1), /0\.021 ms/);
	assert.match(duration("tr", 48000, 1, 1), /0,021 ms/);
});
