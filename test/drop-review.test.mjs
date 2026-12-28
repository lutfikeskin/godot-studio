import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { link, mkdir, mkdtemp, readFile, readdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileVersion } from "../roam/bundle-commit.ts";
import { projectPack } from "../roam/library.ts";
import { encodePictures } from "../roam/pictures.ts";
import { pngReview } from "../roam/png-review.ts";
import { resourceShelf } from "../roam/resource-cards.ts";
import { sourceCatalog } from "../roam/source-server.ts";
import { hash } from "../roam/transaction.ts";
import { capture } from "../roam/workbench.ts";
import { crystal, marker as modelTag } from "./obj-sample.mjs";
import { cue, marker as waveTag } from "./wav-sample.mjs";

// Only original, inert fixtures. Nothing in this test runs the project or plays audio.
const owner = "owner",
	scene = "stages/Deck.tscn",
	main = "Title.tscn";
const image = "Glass Work/Signal.PnG",
	sound = "Audio/Chime.WAV",
	model = "Models/Crystal.obj";
const rgb = Buffer.alloc(8 * 8 * 3, Buffer.from([93, 218, 244])).toString("base64");
const [shot] = encodePictures(JSON.stringify([{ index: 0, width: 8, height: 8, rgb }]), [0]);
const assets = new Map([
	[image, Buffer.from(shot.image.data, "base64")],
	[sound, cue({ frames: 8 }).wav],
	[model, crystal()],
]);
const paths = (keys) => keys.map((key, i) => `const P${i} = "res://${key}"\n`).join("");
const bridge = new Map([["lens.gd", Buffer.from("extends Node\n")]]);
async function fixture(t, root = "Node3D") {
	await mkdir(".cache", { recursive: true });
	const dir = await mkdtemp(resolve(".cache/drop-review-"));
	t.after(() => rm(dir, { force: true, recursive: true, maxRetries: 3 }));
	const folder = join(dir, "Garden");
	const path = (key) => join(folder, key);
	const put = async (key, data) => {
		await mkdir(dirname(path(key)), { recursive: true });
		await writeFile(path(key), data);
	};
	const before = [
		"[gd_scene load_steps=3 format=3]",
		`[ext_resource type="Texture2D" uid="uid://halo" path="res://${image}" id="light"]`,
		'[ext_resource type="Script" path="res://actor.gd" id="actor"]',
		`[node name="Deck" type="${root}"]`,
		'script = ExtResource("actor")',
		'[node name="Signal" type="Node" parent="."]',
		"",
	].join("\r\n");
	await put("project.godot", `config_version=5\n[application]\nrun/main_scene="res://${main}"\n`);
	await put(
		main,
		`[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://${scene}" id="1"]\n` +
			'[ext_resource type="Script" path="res://title.gd" id="2"]\n[node name="Title" type="Node"]\n',
	);
	await put(scene, before);
	await put("actor.gd", `extends ${root}\n` + paths([sound, model]));
	await put("title.gd", "extends Node\n");
	for (const [key, bytes] of assets) await put(key, bytes);
	await put(".godot/imported/native.ctex", "private cache");
	const sources = sourceCatalog();
	const hooks = { bridge };
	let now = 1000;
	const api = pngReview(
		sources,
		async () => {
			hooks.beforePack?.();
			return hooks.bridge;
		},
		() => now,
	);
	const launch = async (key = scene, token = "start") => {
		let cards;
		await projectPack(folder, key, bridge, (canonical, files) => {
			sources.record(token, owner, canonical, files);
			cards = resourceShelf(files, key).cards;
		});
		return cards;
	};
	const input = (key) => ({
		folder,
		run: "start:1:1",
		key,
		sha256: hash(assets.get(key)),
		x: -5.25,
		y: 0,
		...(root === "Node3D" ? { z: 1.125 } : {}),
	});
	const review = (key = image) => api.preparePlacement(owner, input(key));
	const evict = () => sources.record("start", owner, folder, new Map());
	return { folder, path, put, before, hooks, api, launch, input, review, evict, advance: (ms) => (now += ms) };
}

for (const [root, key, kind, field] of [
	["Node2D", image, "Sprite2D", "texture"],
	["Node3D", sound, "AudioStreamPlayer3D", "stream"],
	["Node3D", model, "MeshInstance3D", "mesh"],
])
	test(`${kind}: the owner reviews one scene; Apply and Undo never replace or duplicate media`, async (t) => {
		const { folder, path, before, api, launch, review, evict } = await fixture(t, root);
		const card = (await launch()).find((c) => c.key === key);
		const tree = async () => (await readdir(folder, { recursive: true })).sort();
		const names = await tree();
		const versions = () => Promise.all([...assets.keys()].map((k) => fileVersion(path(k))));
		const original = await versions();
		const verify = async (text) => {
			assert.equal(await readFile(path(scene), "utf8"), text);
			assert.deepEqual(await tree(), names);
			assert.deepEqual(await versions(), original);
			for (const [name, bytes] of assets) assert.deepEqual(await readFile(path(name)), bytes);
			assert.equal(await readFile(path(".godot/imported/native.ctex"), "utf8"), "private cache");
		};
		const answer = await review(key);
		const p = answer.proposal;
		assert(p, JSON.stringify(answer));
		assert.deepEqual(
			[p.existing, p.scene, p.before, p.kind, p.sha256, p.bytes],
			[true, scene, before, kind, card.sha256, card.bytes],
		);
		assert.equal(p.after.split(`path="res://${key}"`).length, 2);
		assert(p.after.includes(`${field} = ExtResource(`));
		assert(!p.after.includes("autoplay"));
		if (key === image) {
			assert.equal(p.node, "Signal2");
			assert(p.after.startsWith(before));
			assert(p.after.includes('texture = ExtResource("light")'));
			assert(p.after.includes("Vector2(-5.25, 0)"));
			assert.deepEqual([p.width, p.height], [8, 8]);
		} else {
			assert(p.after.includes("Vector3(-5.25, 0, 1.125)"));
			if (key === sound) assert.equal(p.wave.frames, card.frames);
			else assert.deepEqual(p.model, card.model);
		}
		for (const token of [
			waveTag,
			modelTag,
			"positions",
			"normals",
			assets.get(key).toString("base64"),
			'"type":"Buffer"',
		])
			assert(!JSON.stringify(answer).includes(token));
		await verify(before);
		const { after, ticket } = p;
		Object.assign(p, { key: "forged.obj", after: "tampered", existing: false });
		assert((await api.apply("other", ticket)).issue);
		assert((await api.undo(owner, ticket)).issue);
		const [result, again] = await Promise.all([api.apply(owner, ticket), api.apply(owner, ticket)]);
		assert(result.done && result.receipt, JSON.stringify(result));
		assert(again.issue);
		await verify(after);
		assert.equal((await review(key)).issue, "stale", "the mounted launch did not reload itself");
		assert.deepEqual(
			(await launch(scene, "reload")).find((c) => c.key === key),
			card,
		);
		evict(); // Restoration uses a separate approval, independent of launch liveness.
		assert((await api.undo("other", result.receipt)).issue);
		assert((await api.undo(owner, result.receipt)).done);
		assert((await api.undo(owner, result.receipt)).issue);
		await verify(before);
	});

test("exact recorded shelf identity only, not a matching digest, another scene, an alias or an unused path", async (t) => {
	const { api, input, put, launch, path, before } = await fixture(t);
	const bytes = assets.get(model);
	for (const key of ["Unused.obj", "Other.obj", "Hidden!.obj"]) await put(key, bytes);
	await put("title.gd", paths(["Other.obj"]));
	await put("actor.gd", paths([model, "Hidden!.obj"]));
	await put("Broken.obj", "not a model");
	const cards = await launch();
	assert(!cards.some((c) => ["Unused.obj", "Other.obj", "Hidden!.obj"].includes(c.key)));
	assert((await launch(main, "title")).some((c) => c.key === "Other.obj"));
	const original = input(model);
	for (const key of [
		"Other.obj",
		"Unused.obj",
		"Hidden!.obj",
		"Broken.obj",
		"../Crystal.obj",
		"Models/crystal.obj",
		"Models//Crystal.obj",
		"Models/../Models/Crystal.obj",
		"res://" + model,
		path(model),
		"__studio/X.obj",
		"actor.gd",
	]) {
		const result = await api.preparePlacement(owner, { ...original, key, data: bytes.toString("base64") });
		assert(result.issue && !result.proposal, key);
	}
	for (const patch of [
		{ sha256: hash("forged") },
		{ sha256: undefined },
		{ x: 0.0001 },
		{ y: Infinity },
		{ z: undefined },
		{ folder: original.folder + "/.." },
		{ run: "other:1:1" },
		{ run: "start:1" },
	])
		assert((await api.preparePlacement(owner, { ...original, ...patch })).issue);
	assert((await api.preparePlacement("outsider", original)).issue);
	assert((await api.prepare(owner, { ...original, existing: true })).issue);
	assert((await api.preparePlacement(owner, original)).proposal);
	assert.equal(await readFile(path(scene), "utf8"), before);
});

test("fresh bytes cannot refresh a launch; native remaps and ambiguous paths are rejected, never followed", async (t) => {
	const { api, path, input, put, launch, review, before } = await fixture(t, "Node2D");
	await launch();
	assert.equal((await review(model)).issue, "unsupported");
	const sidecar = `${image}.ımport`;
	await put(sidecar, "untrusted import instructions");
	assert.equal((await review()).issue, "sidecar");
	assert.equal(await readFile(path(sidecar), "utf8"), "untrusted import instructions");
	await unlink(path(sidecar));
	await mkdir(path("Glaß Work"));
	assert.equal((await review()).issue, "collision");
	await rm(path("Glaß Work"), { recursive: true });
	const changed = Buffer.from(assets.get(sound));
	changed[changed.indexOf(waveTag)] = 88;
	await put(sound, changed);
	await projectPack(input(sound).folder, scene, bridge);
	for (const req of [input(image), input(sound), { ...input(sound), sha256: hash(changed) }])
		assert.equal((await api.preparePlacement(owner, req)).issue, "stale");
	assert.equal(await readFile(path(scene), "utf8"), before);
});

test("an unrelated scene cannot claim the reused texture UID through an equivalent spelling", async (t) => {
	const { api, path, put, before, review, launch } = await fixture(t);
	await launch();
	const { proposal } = await review();
	assert(proposal.after.includes('uid="uid://halo"'));
	await put("Elsewhere.png", assets.get(image));
	await put(
		"Other.tscn",
		'[gd_scene format=3]\n[ext_resource type="Texture2D" uid="uid://ahalo" path="res://Elsewhere.png" id="1"]\n[node name="Other" type="Node2D"]\n',
	);
	assert((await api.apply(owner, proposal.ticket)).issue);
	// The selected launch is valid in isolation, but the native UID namespace is shared.
	assert((await launch()).some((card) => card.key === image));
	assert.equal((await review()).issue, "collision");
	assert.equal(await readFile(path(scene), "utf8"), before);
});

test("metadata-only rewrites of the reviewed model prevent Apply and Undo", async (t) => {
	for (const undo of [false, true]) {
		const { api, path, put, before, review, launch } = await fixture(t);
		await launch();
		const { proposal: p } = await review(model);
		const receipt = undo ? (await api.apply(owner, p.ticket)).receipt : undefined;
		const edited = Buffer.from(assets.get(model));
		edited[edited.indexOf(modelTag)] = 88;
		await put(model, edited);
		const result = undo ? await api.undo(owner, receipt) : await api.apply(owner, p.ticket);
		assert.equal(result.issue, "stale");
		assert.deepEqual(await readFile(path(model)), edited);
		assert.equal(await readFile(path(scene), "utf8"), undo ? p.after : before);
	}
});

test("stale dependencies, identical replacements, swapped parents, links and sidecars guard Apply and Undo", async (t) => {
	const { path, put, launch, review, api, before } = await fixture(t);
	await launch();
	const { proposal: p } = await review(model);
	let receipt;
	for (const undo of [false, true]) {
		const attempt = () => (undo ? api.undo(owner, receipt) : api.apply(owner, p.ticket));
		const blocked = async () => {
			assert.equal((await attempt()).issue, "stale");
			assert.equal(await readFile(path(scene), "utf8"), undo ? p.after : before);
		};
		const backup = path(".kept");
		for (const name of [scene, model, sound, "title.gd"]) {
			await rename(path(name), backup);
			await put(name, await readFile(backup));
			await blocked();
			await unlink(path(name));
			await rename(backup, path(name));
		}
		for (const name of [model, scene]) {
			const dir = dirname(path(name));
			await rename(dir, backup);
			await mkdir(dir);
			const kept = join(backup, name.split("/")[1]);
			await rename(kept, path(name));
			await blocked();
			await rename(path(name), kept);
			await rm(dir, { recursive: true });
			await rename(backup, dir);
		}
		await link(path(model), backup);
		await blocked();
		await unlink(backup);
		await put(model + ".IMPORT", "native");
		await blocked();
		await unlink(path(model + ".IMPORT"));
		const answer = await attempt();
		assert(answer.done, JSON.stringify(answer));
		receipt = answer.receipt;
	}
	assert.equal(await readFile(path(scene), "utf8"), before);
});

test("owner tickets expire, can be discarded, and cannot outlive launch revocation during Apply", async (t) => {
	const { advance, launch, api, review, hooks, path, before, evict } = await fixture(t);
	await launch();
	const ticket = async () => (await review()).proposal.ticket;
	const cancelled = await ticket();
	assert(!api.discard("other", cancelled));
	assert(api.discard(owner, cancelled));
	assert((await api.apply(owner, cancelled)).issue);
	const expired = await ticket();
	advance(180001);
	assert.equal((await api.apply(owner, expired)).issue, "expired");
	const active = await ticket();
	hooks.beforePack = evict;
	assert.equal((await api.apply(owner, active)).issue, "expired");
	assert.equal(await readFile(path(scene), "utf8"), before);
});

test("mixed media limits count one existing asset only once, including peers outside the launch", async (t) => {
	const { folder, put, launch, review, api, path, before } = await fixture(t);
	const extra = [];
	for (const [key, limit] of [
		[image, 16],
		[sound, 8],
		[model, 4],
	]) {
		for (let i = 1; i < limit; i++) {
			const peer = "copy" + i + key.slice(-4);
			await put(peer, assets.get(key));
			extra.push(peer);
		}
	}
	await put("extras.gd", paths(extra));
	await launch();
	const snapshot = await capture(folder, scene);
	assert.deepEqual([snapshot.images.size, snapshot.sounds.size, snapshot.models.size], [16, 8, 4]);
	const { proposal } = await review(model);
	assert(proposal);
	await put("excess.obj", assets.get(model));
	await put("extras.gd", paths([...extra, "excess.obj"]));
	assert.equal((await review(model)).issue, "limit");
	assert((await api.apply(owner, proposal.ticket)).issue);
	assert.equal(await readFile(path(scene), "utf8"), before);
});

test("the larger scene must fit the whole 3 MiB saved inventory, not just the selected closure", async (t) => {
	const { folder, put, launch, review } = await fixture(t);
	await put("previous.wav", cue({ frames: 1024 }).wav);
	await put("previous.gd", paths(["previous.wav"]));
	const s = await capture(folder, scene);
	let left = 3 * 1024 * 1024;
	for (const f of s.files.values()) left -= Buffer.byteLength(f.text);
	for (const group of [s.images, s.sounds, s.models]) for (const b of group.values()) left -= b.length;
	for (let i = 0; left > 0; i++, left -= 131072) await put(i + ".gdshader", " ".repeat(Math.min(left, 131072)));
	await launch();
	await capture(folder, scene);
	assert.equal((await review()).issue, "limit");
});

const noise = (n) => createHash("shake256", { outputLength: n }).update("drop quota fixture").digest();
for (const target of [scene, main])
	test("preflight includes the prospective Web closure and bridge for " + target, async (t) => {
		const { folder, path, put, launch, review, api, hooks, before } = await fixture(t);
		if (target === scene)
			await put("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://' + scene + '"\n');
		else await put("title.gd", "extends Node\n#" + noise(8000).toString("base64") + "\n");
		await launch();
		const { proposal } = await review(sound);
		assert(proposal);
		// Fill the old package nearly to its compressed limit. The new node,
		// not the saved project or the bridge by itself, must be what exceeds it.
		const payload = (n) => new Map([["lens.gd", noise(n)]]);
		const measured = await projectPack(folder, target, payload(1440000));
		hooks.bridge = payload(1440000 + 1499980 - measured.length);
		const current = await projectPack(folder, target, hooks.bridge);
		assert(current.length <= 1500000 && current.length >= 1499960, String(current.length));
		assert.equal((await review(sound)).issue, "limit");
		assert((await api.apply(owner, proposal.ticket)).issue);
		assert.equal(await readFile(path(scene), "utf8"), before);
	});
