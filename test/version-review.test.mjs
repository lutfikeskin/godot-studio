import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import {
	cp,
	link,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	realpath,
	rename,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { test } from "node:test";
import { crc32, inflateRawSync } from "node:zlib";
import { versionReview } from "../roam/version-review.ts";
import { crystal } from "./obj-sample.mjs";
import { cue } from "./wav-sample.mjs";

const owner = "person:login";
const main = "main.tscn";
const scene = "rooms/side.tscn";
const settings = "project.godot";
const config =
	'\uFEFF; local settings\r\nconfig_version=5\r\n[application]\r\nconfig/name="Private game"\r\nrun/main_scene="uid://hero"\r\n';
const header = '[gd_scene format=3 uid="uid://hero"]\n';
const node = '[node name="Room" type="Node3D"]\n';
const base = { [settings]: config, [main]: header + node, [scene]: `[gd_scene format=3]\n${node}` };
const mixed = {
	...base,
	[main]: `${header}[ext_resource type="Texture2D" path="res://art/pixel.png" id="1"]\n${node}`,
	"art/pixel.png": Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPgEgkAAACaAG89nn5kAAAAAElFTkSuQmCC",
		"base64",
	),
	"detached.tres":
		'[gd_resource type="Resource" format=3]\n[ext_resource type="AudioStream" path="res://cue.wav" id="1"]\n[resource]\n',
	"cue.wav": cue({ frames: 32 }).wav,
	"rooms/kıyı.gd": '\uFEFFextends Node\r\nconst Model = preload("../model.obj")\r\n',
	"model.obj": crystal(),
	"sky.gdshader": 'shader_type spatial;\n#include "res://sky.gdshaderinc"\n',
	"sky.gdshaderinc": "// Private shader text\n",
};
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function fixture(t, initial = base) {
	await mkdir(".cache", { recursive: true });
	const parent = await realpath(await mkdtemp(resolve(".cache/version-review-")));
	t.after(() => rm(parent, { force: true, recursive: true, maxRetries: 3 }));
	const folder = join(parent, "Game");
	const path = (key) => join(folder, key);
	async function put(key, data) {
		await mkdir(dirname(path(key)), { recursive: true });
		await writeFile(path(key), data);
	}
	for (const [key, data] of Object.entries(initial)) await put(key, data);
	let time = 1_700_000_000_000;
	const api = versionReview(() => time);
	const prepare = () => api.prepare(owner, folder, scene);
	async function review() {
		const result = await prepare();
		assert(result.preview, result.issue);
		return result.preview;
	}
	return { folder, parent, path, put, api, prepare, review, tick: (ms) => (time += ms) };
}

// Check both views used by ZIP readers without extracting any project paths.
function unpack(data) {
	const end = data.length - 22;
	assert.equal(data.readUInt32LE(end), 0x06054b50);
	const count = data.readUInt16LE(end + 10);
	let index = data.readUInt32LE(end + 16);
	let offset = 0;
	const files = new Map();
	for (let i = 0; i < count; i++) {
		assert.equal(data.readUInt32LE(index), 0x02014b50);
		assert.equal(data.readUInt32LE(index + 42), offset);
		assert.equal(data.readUInt32LE(offset), 0x04034b50);
		assert.deepEqual(data.subarray(index + 6, index + 30), data.subarray(offset + 4, offset + 28));
		assert.equal(data.readUInt16LE(offset + 6), 0x800);
		assert.equal(data.readUInt16LE(offset + 8), 8);
		const n = data.readUInt16LE(offset + 26);
		const key = data.toString("utf8", offset + 30, offset + 30 + n);
		assert.equal(data.toString("utf8", index + 46, index + 46 + n), key);
		assert(!files.has(key));
		const start = offset + 30 + n;
		const next = start + data.readUInt32LE(offset + 18);
		const body = inflateRawSync(data.subarray(start, next));
		assert.equal(body.length, data.readUInt32LE(offset + 22));
		assert.equal(crc32(body), data.readUInt32LE(offset + 14));
		files.set(key, body);
		offset = next;
		index += 46 + n;
	}
	assert.equal(offset, data.readUInt32LE(end + 16));
	assert.equal(index, end);
	return files;
}

test("review exposes only the complete manifest; save returns the exact approved, immutable source ZIP", async (t) => {
	const ignored = {
		"unused.png": "not a PNG",
		"unused.wav": "not audio",
		"unused.obj": "not geometry",
		"cue.wav.import": "import settings",
		"rooms/kıyı.gd.uid": "sidecar",
		"notes.txt": "notes",
		".private.gd": "hidden",
		".godot/cache.gd": "cache",
		"addons/plugin.gd": "plugin",
		"nested/project.godot": config,
		"nested/inner.gd": "nested project",
	};
	const initial = { ...mixed, ...ignored };
	const { folder, path, api, review, tick } = await fixture(t, initial);
	const contents = await readdir(folder, { recursive: true });
	const preview = await review();
	const { ticket, files, digest, bytes } = preview;
	assert.match(ticket, uuid);
	const expected = Object.entries(mixed).map(([key, value]) => ({
		key,
		bytes: Buffer.byteLength(value),
		sha256: sha(value),
	}));
	const source = { folder, main, scene, digest, bytes, count: expected.length };
	assert.deepEqual(preview, { ticket, files, ...source });
	assert.deepEqual(new Set(files), new Set(expected));
	assert(bytes > 0 && bytes <= 4 * 1024 * 1024);
	assert.equal(api.discard("other", ticket), false);
	assert.deepEqual(await api.save("other", ticket, "Guess"), { issue: "expired" });
	// Even an in-process caller cannot change the approval or the returned archive.
	preview.scene = main;
	preview.digest = "0".repeat(64);
	files[0].key = "spoof.gd";
	files.pop();
	const created = tick(179_999);
	const { version } = await api.save(owner, ticket, "   Kıyı 🎲  ");
	const { id } = version.summary;
	assert.match(id, uuid);
	assert.notEqual(id, ticket);
	assert.deepEqual(version.summary, { ...source, id, created, label: "Kıyı 🎲" });
	assert.deepEqual(new Set(version.files), new Set(expected));
	for (const item of [version, version.summary, version.files, ...version.files]) assert(Object.isFrozen(item));
	const data = Buffer.from(version.zip, "base64");
	assert.equal(data.length, bytes);
	assert.equal(sha(data), digest);
	const stored = unpack(data);
	assert.deepEqual(
		[...stored.keys()],
		version.files.map((f) => f.key),
	);
	for (const [key, value] of Object.entries(mixed)) assert.deepEqual(stored.get(key), Buffer.from(value), key);
	assert.deepEqual(await api.save(owner, ticket, "Replay"), { issue: "expired" });
	assert.deepEqual(await readdir(folder, { recursive: true }), contents);
	for (const [key, value] of Object.entries(initial))
		assert.deepEqual(await readFile(path(key)), Buffer.from(value), key);
});

test("source limits apply independently of the smaller launch-preview ZIP budget", async (t) => {
	const { prepare, review, put, api } = await fixture(t);
	// A full-sized script comment, compressed separately for each source file.
	const payload = randomBytes(96 * 1024).toString("base64");
	const body = `#${payload.slice(1)}`;
	let left = 3 * 1024 * 1024 - Buffer.byteLength(base[main] + base[scene]);
	for (let i = 0; left > 0; i++) {
		const text = body.slice(0, left);
		await put(`source${i}.gd`, text);
		left -= text.length;
	}
	const { ticket, bytes, files } = await review();
	assert(bytes > 1_500_000 && bytes <= 4 * 1024 * 1024);
	assert.equal(
		files.reduce((sum, file) => sum + file.bytes, 0),
		3 * 1024 * 1024 + Buffer.byteLength(config),
	);
	await put("extra.gd", "#");
	assert.deepEqual(await api.save(owner, ticket, "Over budget"), { issue: "stale" });
	assert.deepEqual(await prepare(), { issue: "unavailable" });
});

test("rejects malformed labels before consuming a ticket, including controls that trim would remove", async (t) => {
	const { api, review } = await fixture(t);
	const { ticket } = await review();
	for (const label of [
		undefined,
		1,
		"",
		"   ",
		"\nTest",
		"Test\r",
		"\tTest",
		"Test\u2028",
		"\u2029Test",
		"\uFEFFTest",
		"a\0b",
		"x\u202Ey",
		"\uD800",
		"x\uDC00",
		"a".repeat(59) + "🎲",
	]) {
		assert.deepEqual(await api.save(owner, ticket, label), { issue: "invalid" });
	}
	const label = "a".repeat(58) + "🎲";
	assert.equal((await api.save(owner, ticket, label)).version.summary.label, label);
});

test("a parallel confirmation, discard or expiry cannot return a second or revoked record", async (t) => {
	const { api, review, tick } = await fixture(t);
	const save = (ticket) => api.save(owner, ticket, "Save");
	const first = await review();
	const [one, two] = await Promise.all([save(first.ticket), save(first.ticket)]);
	assert(one.version);
	assert.deepEqual(two, { issue: "busy" });
	const second = await review();
	const cancelled = save(second.ticket);
	assert(api.discard(owner, second.ticket));
	assert(!api.discard(owner, second.ticket));
	assert.deepEqual(await cancelled, { issue: "expired" });
	assert.deepEqual(await save(second.ticket), { issue: "expired" });
	const third = await review();
	const expiring = save(third.ticket);
	tick(180_000);
	assert.deepEqual(await expiring, { issue: "expired" });
	assert(!api.discard(owner, third.ticket));
});

test("forgetPersons revokes all logins and in-flight reviews for only the specified people", async (t) => {
	const { api, folder } = await fixture(t);
	const person = 'person,"one"';
	const first = JSON.stringify([person, "login-a"]);
	const second = JSON.stringify([person, "login-b"]);
	const third = JSON.stringify(["removed", "login-c"]);
	const other = JSON.stringify(["person", person]);
	const start = (key) => api.prepare(key, folder, scene);
	const pending = (await start(first)).preview;
	const saving = (await start(second)).preview;
	const removed = (await start(third)).preview;
	const savingNow = api.save(second, saving.ticket, "Cancelled");
	const preparing = start(first);
	const unaffected = start(other);
	api.forgetPersons(new Set([person, "removed"]));
	assert.deepEqual(await preparing, { issue: "expired" });
	assert.deepEqual(await savingNow, { issue: "expired" });
	assert.deepEqual(await api.save(first, pending.ticket, "Revoked"), { issue: "expired" });
	assert(!api.discard(third, removed.ticket));
	const { preview } = await unaffected;
	assert((await api.save(other, preview.ticket, "Independent")).version);
	assert((await start(first)).preview);
});

test("tasks and pending reviews stay bounded even while cancelled reads unwind", async (t) => {
	const { api, prepare, review, tick } = await fixture(t);
	const burst = await Promise.all(Array.from({ length: 12 }, prepare));
	const accepted = burst.filter((r) => r.preview);
	assert.equal(accepted.length, 3);
	assert.equal(burst.filter((r) => r.issue === "busy").length, 9);
	const saves = accepted.map(({ preview: { ticket } }) => {
		const saving = api.save(owner, ticket, "Cancel");
		assert(api.discard(owner, ticket));
		return saving;
	});
	assert.deepEqual(await prepare(), { issue: "busy" });
	for (const result of await Promise.all(saves)) assert.deepEqual(result, { issue: "expired" });
	for (let i = 0; i < 8; i++) await review();
	assert.deepEqual(await prepare(), { issue: "busy" });
	tick(180_000);
	assert(api.discard(owner, (await review()).ticket));
});

test("saved settings, unrelated text, dependency bytes, inventory and physical root are all bound", async (t) => {
	const { api, folder, path, parent, review, put } = await fixture(t, mixed);
	const audio = Buffer.from(mixed["cue.wav"]);
	audio[audio.length - 1] ^= 1;
	for (const [key, value] of [
		[settings, config.replace("Private", "Another")],
		["sky.gdshaderinc", "// Private shader edit\n"],
		["model.obj", mixed["model.obj"].toString().replace("local", "other")],
		["cue.wav", audio],
		["art/pixel.png", "invalid"],
		["new.gd", "# added"],
		["detached.tres", null],
	]) {
		const { ticket } = await review();
		if (value === null) await rm(path(key));
		else await put(key, value);
		assert.deepEqual(await api.save(owner, ticket, "Stale"), { issue: "stale" }, key);
		if (key in mixed) await put(key, mixed[key]);
		else await rm(path(key));
		assert.deepEqual(await api.save(owner, ticket, "Retry"), { issue: "expired" });
	}
	const { ticket } = await review();
	const moved = join(parent, "Old");
	await rename(folder, moved);
	await cp(moved, folder, { recursive: true });
	assert.deepEqual(await api.save(owner, ticket, "Replacement"), { issue: "stale" });
	const fresh = await review();
	await put("ignored.wav", "never referenced");
	assert((await api.save(owner, fresh.ticket, "Unchanged")).version);
});

test("only physical canonical projects and selected scenes can be reviewed", async (t) => {
	const { api, parent, folder, path, prepare } = await fixture(t);
	assert.deepEqual(await api.prepare("", folder, scene), { issue: "access" });
	for (const key of ["", "../main.tscn", "rooms/../main.tscn", "unknown.tscn", ".hidden.tscn", "main.tscn\n"])
		assert((await api.prepare(owner, folder, key)).issue);
	const alias = join(parent, "Alias");
	await symlink(folder, alias, process.platform === "win32" ? "junction" : "dir");
	for (const root of [alias, path(settings), folder + sep, folder + sep + ".", "Game"])
		assert((await api.prepare(owner, root, scene)).issue);
	await link(path(scene), path(".link.tscn"));
	assert.deepEqual(await prepare(), { issue: "unavailable" });
});

test("a scan fallback is never a configured main scene, even when it is the selected scene", async (t) => {
	const { api, folder, put, prepare, review } = await fixture(t);
	const start = "config_version=5\n[application]\n";
	const valid = 'run/main_scene="res://main.tscn"';
	await put(settings, start);
	assert.equal((await api.prepare(owner, folder, main)).issue, "unavailable");
	for (const field of [
		"",
		`; ${valid}`,
		`[display]\n${valid}`,
		'run/main_scene=""',
		"run/main_scene=123",
		`${valid} trailing`,
		`${valid}\n${valid}`,
		`${valid}\nrun/main_scene = "uid://hero"`,
		`${valid}\n"run/main_scene"="res://rooms/side.tscn"`,
		`${valid}\nrun/main_scene.windows="res://rooms/side.tscn"`,
		`${valid}\n[application/run]\nmain_scene="res://rooms/side.tscn"`,
	]) {
		await put(settings, `${start}${field}\n`);
		assert.equal((await prepare()).issue, "unavailable", field);
	}
	await put(
		settings,
		`config_version=5\napplication/run/main_scene="res://rooms/side.tscn"\n[application]\n${valid}\n`,
	);
	assert.deepEqual(await prepare(), { issue: "unavailable" });
	await put(settings, `${start}; ${valid}\n  run/main_scene = "res://rooms/side.tscn" ; explicit main\n`);
	const { ticket, main: configured } = await review();
	assert.equal(configured, scene);
	await put(settings, start);
	assert.deepEqual(await api.save(owner, ticket, "Removed main"), { issue: "stale" });
});

test("settings cannot silently lose assets or admit files outside the saved source dependencies", async (t) => {
	const { api, prepare, review, put } = await fixture(t, mixed);
	await put("splash.png", mixed["art/pixel.png"]);
	await put("unused.wav", mixed["cue.wav"]);
	await put("unused.obj", mixed["model.obj"]);
	for (const field of [
		'boot_splash/image="res://splash.png"',
		'boot_splash/image="splash.png"',
		'"boot_splash/image"="splash.png"',
		'"config/icon"="splash.png"',
		'"config/\\u0069con"="splash.png"',
		'[application/boot_splash]\nimage="splash.png"',
		'[application/config]\nicon="splash.png"',
		'[application/config]\n"icon"="splash.png"',
		'boot_splash/image="res://missing.png"',
		'config/icon="res://icon.svg"',
		'media=PackedStringArray("res://cue.wav", "res://unused.wav")',
		'mesh=Resource("res://unused.obj")',
		'config/icon="uid://missing"',
		'boot_splash/image="res://\\u0073plash.png"',
	]) {
		await put(settings, `${config}${field}\n`);
		assert.equal((await prepare()).issue, "unavailable", field);
	}
	const included = `${config}; config/icon="res://missing.svg"\nconfig/icon="art/pixel.png"\nboot_splash/image="res://art/pixel.png" ; "res://splash.png"\n`;
	await put(settings, included);
	const { files, ticket } = await review();
	assert.equal(files.filter((f) => f.key.endsWith(".png")).length, 1);
	const { version } = await api.save(owner, ticket, "Included splash");
	const zip = unpack(Buffer.from(version.zip, "base64"));
	assert.deepEqual(zip.get("art/pixel.png"), mixed["art/pixel.png"]);
	assert.equal(zip.get(settings).toString(), included);
	assert(!zip.has("splash.png"));
});

test("malformed metadata, unsupported files, conflicting UIDs and unresolved imports fail closed", async (t) => {
	const { prepare, put, path } = await fixture(t);
	for (const [key, data] of [
		[settings, Buffer.concat([Buffer.from(config), Buffer.from([0x3b, 0xff])])],
		[settings, `${config}; hidden \u202e`],
		[settings, config + "[autoload]\n"],
		[settings, config.replace("uid://hero", "res://missing.tscn")],
		[settings, config.replace("uid://hero", "uid://missing")],
		["other.tscn", header + node],
		["other.gd", Buffer.alloc(131073, 65)],
		["other.cs", ""],
		["other.gd", 'extends Node\nconst Bad = preload("res://.private.png")\n'],
		["other.tres", '[gd_resource type="Resource" format=3]\n[ext_resource path="res://missing.wav" id="1"]\n'],
		["other.tscn", '[gd_scene format=3]\n[ext_resource uid="uid://wrong" path="res://main.tscn" id="1"]\n' + node],
	]) {
		await put(key, data);
		assert.deepEqual(await prepare(), { issue: "unavailable" }, key);
		if (key === settings) await put(settings, config);
		else await rm(path(key));
	}
});

test("rejects ambiguous ZIP names including aliases at intermediate path components", async (t) => {
	const { prepare, put, path } = await fixture(t);
	// Compatibility spellings let us exercise collisions even on case-insensitive disks.
	for (const key of [
		"ｍain.tscn",
		"Ｒooms/data.gd",
		"Ｐroject.godot/extra.gd",
		"CONIN＄.gd",
		"ＣＯＭ¹.gd",
		"＿_MACOSX/item.gd",
		"．hidden.gd",
		"dir／item.gd",
		"a：stream.gd",
		"LONGNA~1.gd",
		"in\u034Fvisible.gd",
		"bad\nname.gd",
	].filter((key) => process.platform !== "win32" || !key.includes("\n"))) {
		await put(key, "# not portable\n");
		assert.deepEqual(await prepare(), { issue: "unavailable" }, key);
		await rm(path(key.split("/")[0]), { recursive: true });
	}
});
