import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { link, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { commitBundle, commitObj, commitPng, commitWav, directoryId, fileVersion } from "../roam/bundle-commit.ts";
import { placeObj } from "../roam/png-placement.ts";
import { busy } from "../roam/transaction.ts";

const key = "Stone.obj";
const data = Buffer.from("# original\r\no Stone\r\nv -1 0 0\r\nv 1 0 0\r\nv 0 1 2\r\ns 0\r\nf 1 2 3\r\n");
const before = '[gd_scene format=3]\r\n\r\n[node name="Yard" type="Node3D"]\r\n';
const { after } = placeObj(before, key, { x: 4, y: 2, z: -1 });
const yes = () => true;
const checked = async () => true;
const locked = (path) => busy.has(process.platform === "win32" ? path.toLowerCase() : path);

function accepted(result) {
	assert.equal(result.error, "");
	assert.equal(result.warning, undefined);
	assert.ok(result.version);
	return result.version;
}
function refused(result) {
	assert.ok(result.error);
	assert.equal(result.version, undefined);
	assert.equal(result.warning, undefined);
}

async function fixture(t) {
	const home = await mkdtemp(join(await realpath(tmpdir()), "obj-bundle-"));
	t.after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
	const folder = join(home, "game");
	const path = (name) => join(folder, name);
	const source = path("scenes/Level.tscn");
	const mesh = path(key);
	await mkdir(path("scenes"), { recursive: true });
	await writeFile(path("project.godot"), "config_version=5\n[application]\n");
	await writeFile(source, before);
	const root = { folder, rootId: await directoryId(folder) };
	const scene = { key: "scenes/Level.tscn", before, after, version: await fileVersion(source) };
	const commit = ({ change = scene, name = key, bytes = data, valid = yes, check = checked, receipt, peers } = {}) =>
		commitObj(root, change, name, bytes, valid, check, receipt, peers);
	const versions = () => Promise.all([fileVersion(source), fileVersion(mesh)]);
	async function verify(applied) {
		assert.deepEqual(await readFile(source), Buffer.from(applied ? after : before));
		if (applied) assert.deepEqual(await readFile(mesh), data);
		else assert.ok(!existsSync(mesh));
		for (const p of [folder, source, mesh]) assert.ok(!locked(p));
		for (const p of [folder, path("scenes")])
			assert.ok(!(await readdir(p)).some((s) => s.startsWith(".studio-review-")));
	}
	return { root, path, source, mesh, scene, commit, versions, verify };
}

test("owner Apply snapshots the OBJ, publishes it first and binds exact bytes to Undo", async (t) => {
	const { root, source, mesh, scene, commit, versions, verify } = await fixture(t);
	const valid = () => existsSync(mesh) || (existsSync(source) && readFileSync(source, "utf8") === before);
	const check = async () => [root.folder, source, mesh].every(locked);
	const change = { ...scene };
	const bytes = Buffer.from(data);
	const pending = commit({ change, bytes, valid, check });
	change.after = "changed";
	bytes.fill(0);
	refused(await commitBundle(root, [scene], yes, checked));
	const receipt = accepted(await pending);
	assert.deepEqual(receipt.split(";").slice(1), await versions());
	await verify(true);
	refused(await commitBundle(root, [scene], yes, checked, receipt));
	refused(await commit({ receipt, bytes: Buffer.from(data.toString().replace("original", "modified")) }));
	refused(await commit({ receipt, check: async () => false }));
	await verify(true);
	accepted(await commit({ receipt, valid, check }));
	refused(await commit({ receipt }));
	await verify(false);
});

test("OBJ is not agent-editable text or an interchangeable PNG/WAV operation", async (t) => {
	const { root, scene, commit, verify } = await fixture(t);
	for (const value of [data, data.toString()])
		refused(await commitBundle(root, [{ key, before: null, after: value, version: "" }], yes, checked));
	for (const [other, name] of [
		[commitPng, "Stone.png"],
		[commitWav, "Stone.wav"],
	]) {
		refused(await other(root, scene, key, data, yes, checked));
		refused(await other(root, scene, name, data, yes, checked));
		refused(await commit({ name }));
	}
	const extra = { format: "obj", key, data };
	const text = { ...scene, after: `${before}; unrelated\r\n` };
	const receipt = accepted(await commitBundle(root, [{ ...text, obj: extra }], yes, checked, undefined, extra));
	assert.ok(!existsSync(join(root.folder, key)));
	accepted(await commitBundle(root, [text], yes, checked, receipt));
	await verify(false);
});

test("commit revalidates OBJ syntax, size, simple root name and existing scene", async (t) => {
	const { path, source, scene, commit, verify } = await fixture(t);
	for (const name of [
		"../X.obj",
		"scenes/X.obj",
		"scenes\\X.obj",
		"X.obj:ads.obj",
		"X.OBJ",
		"X.obj.import",
		"X..obj",
		"1.obj",
		"x".repeat(61) + ".obj",
		"aUX.obj",
		"Com9.obj",
		"LPT0.obj",
	])
		refused(await commit({ name }));
	for (const bytes of [
		new Uint8Array(data),
		data.toString(),
		Buffer.alloc(131073),
		Buffer.alloc(0),
		Buffer.from(`mtllib other.mtl\n${data}`),
		Buffer.from(`${data}vt 0 0\n`),
		Buffer.from(data.toString().replace("f 1 2 3", "f -3 -2 -1")),
	])
		refused(await commit({ bytes }));
	for (const change of [
		{ ...scene, key: "New.tscn", before: null, version: "" },
		{ ...scene, before: "stale" },
		{ ...scene, after: data },
		[scene, scene],
	])
		refused(await commit({ change }));
	assert.ok(!existsSync(path("../X.obj")));
	assert.equal(await fileVersion(source), scene.version);
	await verify(false);
});

test("case aliases, directories and native sidecars block OBJ Apply and Undo without clobbering them", async (t) => {
	const { path, scene, source, mesh, commit, verify } = await fixture(t);
	for (const name of [
		key,
		"STONE.OBJ",
		"\u017ftone.obj",
		"Stone.obj.import",
		"sTONE.OBJ.IMPORT",
		"\u017ftone.obj.Import",
	]) {
		const entry = path(name);
		await writeFile(entry, "existing");
		refused(await commit());
		assert.equal(await readFile(entry, "utf8"), "existing");
		await unlink(entry);
		await mkdir(entry);
		refused(await commit());
		assert.deepEqual(await readdir(entry), []);
		await rm(entry, { recursive: true });
	}
	const sidecar = path("Stone.obj.import");
	const peers = async () => {
		if (existsSync(mesh)) await writeFile(sidecar, "native", { flag: "wx" });
		return true;
	};
	refused(await commit({ peers }));
	assert.equal(await readFile(sidecar, "utf8"), "native");
	assert.equal(await fileVersion(source), scene.version);
	await verify(false);
	await unlink(sidecar);
	const receipt = accepted(await commit());
	refused(await commit({ receipt, peers }));
	refused(await commit({ receipt }));
	assert.equal(await readFile(sidecar, "utf8"), "native");
	await verify(true);
});

test("late peer changes and revoked Undo roll back both OBJ slots, preserving a retryable receipt", async (t) => {
	const { source, mesh, scene, commit, versions, verify } = await fixture(t);
	refused(await commit({ peers: async () => !existsSync(mesh) }));
	assert.equal(await fileVersion(source), scene.version);
	await verify(false);
	const receipt = accepted(await commit());
	const installed = await versions();
	refused(await commit({ receipt, valid: () => existsSync(mesh) }));
	refused(await commit({ receipt, peers: async () => existsSync(mesh) }));
	assert.deepEqual(await versions(), installed);
	await verify(true);
	accepted(await commit({ receipt }));
	await verify(false);
});

test("same-byte replacements and extra links reject stale OBJ Apply or Undo", async (t) => {
	const { path, source, mesh, commit, verify } = await fixture(t);
	const backup = path(".saved");
	await rename(source, backup);
	await writeFile(source, before);
	refused(await commit());
	await verify(false);
	await unlink(source);
	await rename(backup, source);
	const receipt = accepted(await commit());
	await link(mesh, backup);
	refused(await commit({ receipt }));
	await unlink(backup);
	await rename(mesh, backup);
	await writeFile(mesh, data);
	refused(await commit({ receipt }));
	await verify(true);
});
