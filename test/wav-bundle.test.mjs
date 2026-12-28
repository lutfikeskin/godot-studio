import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { link, mkdir, mkdtemp, readFile, readdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { commitBundle, commitPng, commitWav, directoryId, fileVersion } from "../roam/bundle-commit.ts";
import { busy } from "../roam/transaction.ts";

// Two synthetic stereo PCM16 frames, never played.
function impulse(value = -17) {
	const bytes = Buffer.alloc(52);
	bytes.write("RIFF");
	bytes.writeUInt32LE(bytes.length - 8, 4);
	bytes.write("WAVEfmt ", 8);
	bytes.writeUInt32LE(16, 16);
	bytes.writeUInt16LE(1, 20);
	bytes.writeUInt16LE(2, 22);
	bytes.writeUInt32LE(8000, 24);
	bytes.writeUInt32LE(32000, 28);
	bytes.writeUInt16LE(4, 32);
	bytes.writeUInt16LE(16, 34);
	bytes.write("data", 36);
	bytes.writeUInt32LE(bytes.length - 44, 40);
	bytes.writeInt16LE(value, 46);
	return bytes;
}

const pixel = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=",
	"base64",
);
const yes = () => true;
const checked = async () => true;
const locked = (path) => busy.has(process.platform === "win32" ? path.toLowerCase() : path);
function success(result) {
	assert.equal(result.error, "");
	assert.equal(result.warning, undefined);
	assert.ok(result.version);
	return result.version;
}
function fail(result) {
	assert.ok(result.error);
	assert.equal(result.version, undefined);
	assert.equal(result.warning, undefined);
}

async function fixture(t) {
	await mkdir(".cache", { recursive: true });
	const base = await mkdtemp(resolve(".cache/wav-bundle-"));
	t.after(() => rm(base, { recursive: true, force: true, maxRetries: 3 }));
	const folder = join(base, "game");
	const path = (name) => join(folder, name);
	const key = "Switch.wav",
		data = impulse(),
		sound = path(key);
	const source = path("scenes/Level 1.tscn");
	const header = "\uFEFF[gd_scene format=3]\r\n";
	const node = '[node name="Level" type="Node2D"]\r\n';
	const before = header + node;
	const placed = (name, resource, type, field) =>
		header +
		`[ext_resource type="${resource}" path="res://${name}" id="1"]\r\n` +
		node +
		`[node name="Switch" type="${type}" parent="."]\r\n${field} = ExtResource("1")\r\n`;
	const after = placed(key, "AudioStream", "AudioStreamPlayer2D", "stream");
	await mkdir(path("scenes"), { recursive: true });
	await writeFile(path("project.godot"), "config_version=5\n[application]\n");
	await writeFile(source, before);
	const root = { folder, rootId: await directoryId(folder) };
	const scene = { key: "scenes/Level 1.tscn", before, after, version: await fileVersion(source) };
	const art = { ...scene, after: placed("Switch.png", "Texture2D", "Sprite2D", "texture") };
	const commit = ({ change = scene, name = key, bytes = data, valid = yes, check = checked, receipt, peers } = {}) =>
		commitWav(root, change, name, bytes, valid, check, receipt, peers);
	const versions = () => Promise.all([fileVersion(source), fileVersion(sound)]);
	async function verify(applied) {
		assert.deepEqual(await readFile(source), Buffer.from(applied ? after : before));
		if (applied) assert.deepEqual(await readFile(sound), data);
		else assert.ok(!existsSync(sound));
		for (const p of [folder, source, sound]) assert.ok(!locked(p));
		for (const p of [folder, path("scenes")])
			assert.deepEqual(
				(await readdir(p)).filter((s) => s.startsWith(".studio-review-")),
				[],
			);
	}
	return { root, path, key, data, source, sound, scene, art, commit, versions, verify };
}

test("WAV Apply and Undo lock the pair and never publish a dangling scene reference", async (t) => {
	const { root, scene, data, source, sound, commit, versions, verify } = await fixture(t);
	const checks = [],
		probes = [];
	const check = async () => {
		checks.push([locked(root.folder), locked(source), locked(sound), existsSync(sound)]);
		return true;
	};
	const peers = async (staging) => {
		probes.push([staging.size, [...staging].every(existsSync), existsSync(sound)]);
		return true;
	};
	const valid = () => existsSync(sound) || (existsSync(source) && readFileSync(source, "utf8") === scene.before);
	const bytes = Buffer.from(data),
		change = { ...scene };
	const pending = commit({ bytes, change, valid, check, peers });
	bytes.fill(0);
	change.after = "not reviewed";
	fail(await commitBundle(root, [scene], yes, checked));
	const receipt = success(await pending);
	assert.deepEqual(receipt.split(";").slice(1), await versions());
	await verify(true);
	fail(await commit({ receipt, check: async () => false }));
	await verify(true);
	success(await commit({ receipt, valid, check, peers }));
	assert.deepEqual(checks, [
		[true, true, true, false],
		[true, true, true, true],
	]);
	assert.deepEqual(probes, [
		[2, true, false],
		[2, true, true],
		[2, true, true],
		[2, true, false],
	]);
	fail(await commit({ receipt }));
	await verify(false);
});

test("owner entry points reject the other format by both name and bytes and cannot mix assets", async (t) => {
	const { root, path, key, data, scene, art, sound, source, verify } = await fixture(t);
	const image = "Switch.png";
	for (const [name, bytes] of [
		[key, data],
		[key, pixel],
		[image, data],
	])
		fail(await commitPng(root, art, name, bytes, yes, checked));
	for (const [name, bytes] of [
		[image, pixel],
		[image, data],
		[key, pixel],
	])
		fail(await commitWav(root, scene, name, bytes, yes, checked));
	assert.equal(await fileVersion(source), scene.version);
	await verify(false);
	const extra = { format: "wav", key, data };
	const receipt = success(
		await commitPng(root, { ...art, wav: extra }, image, pixel, yes, checked, undefined, undefined, extra),
	);
	assert.deepEqual(await readFile(path(image)), pixel);
	assert.ok(!existsSync(sound));
	success(await commitPng(root, art, image, pixel, yes, checked, receipt));
	assert.ok(!existsSync(path(image)));
	await verify(false);
});

test("agent bundles cannot stage WAV files, binary text or hidden binary operations", async (t) => {
	const { root, key, data, scene, sound, verify } = await fixture(t);
	for (const change of [
		{ key, before: null, after: data, version: "" },
		{ key, before: null, after: "text", version: "" },
		{ ...scene, after: data },
		{ key: "New.gd", before: null, after: data, version: "" },
	])
		fail(await commitBundle(root, [change], yes, checked));
	const extra = { format: "wav", key, data };
	const injected = { ...scene, format: "wav", wav: extra };
	const receipt = success(await commitBundle(root, [injected], yes, checked, undefined, extra));
	assert.ok(!existsSync(sound));
	success(await commitBundle(root, [scene], yes, checked, receipt));
	await verify(false);
});

test("WAV commits require a canonical buffer, a simple root name and exactly one existing scene", async (t) => {
	const { path, scene, data, source, commit, verify } = await fixture(t);
	for (const name of [
		"../X.wav",
		"scenes/X.wav",
		"scenes\\X.wav",
		"X.wav:ads.wav",
		"X.WAV",
		"X.wav.import",
		".X.wav",
		"X..wav",
		"X-w.wav",
		"1X.wav",
		"X".repeat(61) + ".wav",
		"nUL.wav",
		"com0.wav",
		"Lpt9.wav",
	])
		fail(await commit({ name }));
	const corrupt = impulse();
	corrupt.writeUInt16LE(8, 34);
	for (const bytes of [corrupt, data.subarray(0, -1), Buffer.alloc(131073), new Uint8Array(data), "text"])
		fail(await commit({ bytes }));
	await writeFile(path("script.gd"), scene.before);
	for (const change of [
		{ ...scene, key: "script.gd", version: await fileVersion(path("script.gd")) },
		{ ...scene, key: "New.tscn", before: null, version: "" },
		{ ...scene, after: data },
		{ ...scene, before: "stale" },
		[scene, scene],
	])
		fail(await commit({ change }));
	assert.ok(!existsSync(path("../X.wav")));
	assert.equal(await fileVersion(source), scene.version);
	await verify(false);
});

test("case aliases, directories and native WAV sidecars block publication, including late arrivals", async (t) => {
	const { path, key, source, scene, sound, commit, versions, verify } = await fixture(t);
	for (const name of [key, "SWITCH.WAV", "Switch.wav.import", "sWITCH.wav.IMPORT", "\u017fwitch.wav.IMPORT"]) {
		const p = path(name);
		await writeFile(p, "existing");
		fail(await commit());
		assert.equal(await readFile(p, "utf8"), "existing");
		await unlink(p);
		await mkdir(p);
		fail(await commit());
		assert.deepEqual(await readdir(p), []);
		await rm(p, { recursive: true });
	}
	assert.equal(await fileVersion(source), scene.version);
	const sidecar = sound + ".IMPORT";
	fail(
		await commit({
			valid: () => {
				if (existsSync(sound) && !existsSync(sidecar)) writeFileSync(sidecar, "native", { flag: "wx" });
				return true;
			},
		}),
	);
	assert.equal(await readFile(sidecar, "utf8"), "native");
	await verify(false);
	await unlink(sidecar);
	const receipt = success(await commit());
	const installed = await versions();
	fail(
		await commit({
			receipt,
			check: async () => {
				await writeFile(sidecar, "native", { flag: "wx" });
				return true;
			},
		}),
	);
	fail(await commit({ receipt }));
	assert.deepEqual(await versions(), installed);
	assert.equal(await readFile(sidecar, "utf8"), "native");
	await verify(true);
});

test("a late peer change or revoked approval rolls back both slots and leaves Undo retryable", async (t) => {
	const { root, scene, sound, source, commit, versions, verify } = await fixture(t);
	fail(await commit({ peers: async () => !existsSync(sound) }));
	assert.equal(await fileVersion(source), scene.version);
	await verify(false);
	const receipt = success(await commit());
	const installed = await versions();
	fail(await commitBundle(root, [scene], yes, checked, receipt));
	fail(await commit({ receipt, valid: () => existsSync(sound) }));
	fail(await commit({ receipt, peers: async () => existsSync(sound) }));
	assert.deepEqual(await versions(), installed);
	await verify(true);
	success(await commit({ receipt }));
	await verify(false);
});

test("a competing writer during WAV Undo keeps the public name and leaves the original recoverable", async (t) => {
	const { root, source, scene, sound, data, commit } = await fixture(t);
	const receipt = success(await commit());
	const installed = await fileVersion(source);
	const result = await commit({
		receipt,
		valid: () => {
			if (!existsSync(sound)) writeFileSync(sound, "concurrent", { flag: "wx" });
			return true;
		},
	});
	assert.ok(result.error);
	assert.equal(result.version, undefined);
	assert.equal(await readFile(sound, "utf8"), "concurrent");
	assert.equal(await fileVersion(source), installed);
	assert.equal(await readFile(source, "utf8"), scene.after);
	const recovery = (await readdir(root.folder)).find((name) => name.startsWith(".studio-review-"));
	assert.ok(recovery && result.warning?.includes(recovery));
	assert.deepEqual(await readFile(join(root.folder, recovery, "original")), data);
	for (const p of [root.folder, source, sound]) assert.ok(!locked(p));
});

test("WAV Undo binds the original samples, installed file identities and scene parent", async (t) => {
	const { path, sound, source, data, commit, verify } = await fixture(t);
	const receipt = success(await commit());
	fail(await commit({ receipt, bytes: impulse(9) }));
	const backup = path(".saved");
	await link(sound, backup);
	fail(await commit({ receipt }));
	await unlink(backup);
	await rename(sound, backup);
	await writeFile(sound, data);
	fail(await commit({ receipt }));
	await unlink(sound);
	await rename(backup, sound);
	await rename(path("scenes"), backup);
	await mkdir(path("scenes"));
	await rename(join(backup, "Level 1.tscn"), source);
	fail(await commit({ receipt }));
	await verify(true);
});
