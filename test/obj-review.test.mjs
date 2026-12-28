import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, link } from "node:fs/promises";
import { join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";
import { createProject, dependencies, projectPack, readProject, validateModels } from "../roam/library.ts";
import { sourceCatalog } from "../roam/source-server.ts";
import { pngReview } from "../roam/png-review.ts";
import { hash } from "../roam/transaction.ts";
import { resourceShelf } from "../roam/resource-cards.ts";
import { assetReference } from "../roam/references.ts";
import { localizeIssue } from "../roam/issues.ts";
import { key, crystal, marker } from "./obj-sample.mjs";
const owner = "owner",
	scene = "main.tscn",
	model = crystal();
const bridge = async () => new Map([["lens.gd", Buffer.from("extends Node\n")]]);
async function setup(t, kind = "3d") {
	await mkdir(".cache", { recursive: true });
	const dir = await mkdtemp(resolve(".cache/obj-review-"));
	t.after(() => rm(dir, { force: true, recursive: true, maxRetries: 3 }));
	const { folder } = await createProject(dir, "Lookout", kind);
	const sources = sourceCatalog();
	await projectPack(folder, scene, await bridge(), (root, files) => sources.record("token", owner, root, files));
	const api = pngReview(sources, bridge);
	const input = { folder, run: "token:1:1", key, data: model.toString("base64"), x: 2.25, y: 0, z: -1.125 };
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
test("OBJ owner import preserves original bytes and scene, never sending geometry through review or the shelf", async (t) => {
	const { folder, api, input, before } = await setup(t);
	assert((await api.prepare("other", input)).issue);
	const response = await api.prepare(owner, input),
		p = response.proposal;
	assert(p, JSON.stringify(response));
	assert.equal(p.kind, "MeshInstance3D");
	assert.deepEqual(p.model, { vertices: 18, triangles: 32, size: [1.5, 1.375, 1.5] });
	assert.equal(p.sha256, hash(model));
	assert.equal(p.node, "Crystal");
	assert(!p.width && !p.wave && !p.height);
	assert.match(p.after, /mesh = ExtResource/);
	assert.equal(p.before, before.toString());
	assert(!(await readdir(folder)).includes(key));
	assert((await api.apply("other", p.ticket)).issue);
	const { receipt } = await api.apply(owner, p.ticket);
	assert(receipt);
	assert((await api.apply(owner, p.ticket)).issue);
	assert.deepEqual(await readFile(join(folder, key)), model);
	const index = await readProject(folder);
	assert.deepEqual(index.models, [key]);
	assert(!index.files.includes(key) && !index.images.includes(key) && !index.sounds.includes(key));
	let shelf;
	const files = unpack(
		await projectPack(folder, scene, await bridge(), (_, sources) => {
			assert.deepEqual(sources.get(key), model);
			shelf = resourceShelf(sources, scene);
		}),
	);
	assert(!files.has(key));
	const generated = /path="res:\/\/([^"]+)"/.exec(files.get(key + ".import").toString())[1];
	assert(files.get(generated).includes('type="ArrayMesh"'));
	for (const bytes of files.values()) assert(!bytes.includes(marker));
	const card = shelf.cards.find((c) => c.key === key);
	assert.equal(card.kind, "model");
	assert.equal(card.sha256, hash(model));
	assert.deepEqual(card.model, p.model);
	assert(shelf.cards[0].links.includes(key));
	const ref = assetReference(card, "demo", "en");
	assert(ref.text.includes(hash(model)) && !ref.body);
	for (const v of [response, shelf, ref]) {
		const text = JSON.stringify(v);
		for (const secret of ["positions", "normals", "vertex_data", marker, input.data]) assert(!text.includes(secret));
	}
	assert((await api.undo("other", receipt)).issue);
	assert((await api.undo(owner, receipt)).done);
	assert.deepEqual(await readFile(join(folder, scene)), before);
	assert(!(await readdir(folder)).includes(key));
});
test("owner OBJ refuses Node2D, missing Z, aliases, external references and extension spoofing", async (t) => {
	const { folder, input, api } = await setup(t);
	const alt = await setup(t, "2d");
	assert.equal((await alt.api.prepare(owner, { ...alt.input, z: undefined })).issue, "unsupported");
	assert((await api.prepare(owner, { ...input, z: undefined })).issue);
	for (const data of [
		Buffer.concat([Buffer.from("mtllib external.mtl\n"), model]),
		Buffer.concat([model, Buffer.from("usemtl other\n")]),
		Buffer.from("RIFF"),
	])
		assert.equal((await api.prepare(owner, { ...input, data: data.toString("base64") })).issue, "invalid");
	for (const name of ["Crystal.wav", "Crystal.png", "Crystal.OBJ", "../Crystal.obj", "com1.obj"]) {
		assert((await api.prepare(owner, { ...input, key: name })).issue);
	}
	await writeFile(join(folder, key + ".ımport"), "external");
	assert.equal((await api.prepare(owner, input)).issue, "collision");
});
test("a peer can add a dependency through an absolute literal, preventing destructive Undo", async (t) => {
	const { folder, input, api } = await setup(t);
	const path = join(folder, "other.gd");
	await writeFile(path, 'extends Node\nconst X = ["no resource"]\n');
	const p = (await api.prepare(owner, input)).proposal;
	assert(p);
	const { receipt } = await api.apply(owner, p.ticket);
	assert(receipt);
	await writeFile(path, 'extends Node\nconst X = ["res://Crystal.obj"]\n');
	assert.equal((await api.undo(owner, receipt)).issue, "stale");
	assert.deepEqual(await readFile(join(folder, key)), model);
});
test("discovery ignores unused malformed models, rejects referenced unsafe or stale files, and reports size limits", async (t) => {
	const { folder, before } = await setup(t);
	const path = join(folder, key);
	await writeFile(path, "mtllib nope.mtl");
	await projectPack(folder, scene, new Map());
	await writeFile(
		join(folder, scene),
		before
			.toString()
			.replace(
				'[node name="Plateau"',
				'[ext_resource type="Mesh" path="res://Crystal.obj" id="c"]\n[node name="Plateau"',
			),
	);
	await assert.rejects(projectPack(folder, scene, new Map()), (error) =>
		/Unsupported OBJ/.test(localizeIssue(error.message, "en")),
	);
	await writeFile(path, Buffer.alloc(131073));
	await assert.rejects(projectPack(folder, scene, new Map()), /128 KiB/);
	await writeFile(path, model);
	await link(path, join(folder, "peer.mesh"));
	await assert.rejects(projectPack(folder, scene, new Map()));
	assert.deepEqual([...dependencies("shaders/test.gdshader", '#include "res://Crystal.obj"')], []);
	assert.deepEqual(
		[...dependencies("nested/ship.gd", 'var shapes=["res://Crystal.obj",preload("Cap.OBJ")]')],
		["Crystal.obj", "nested/Cap.OBJ"],
	);
});
test("separate OBJ count, face, and original byte limits are enforced", () => {
	const group = (n, bytes) => new Map(Array.from({ length: n }, (_, i) => [i + ".obj", bytes]));
	validateModels(group(4, model));
	assert.throws(() => validateModels(group(5, model)), /4 dosya/);
	const padded = Buffer.concat([model, Buffer.from(("#" + "x".repeat(400) + "\n").repeat(228))]);
	assert(padded.length < 131072);
	validateModels(group(2, padded));
	assert.throws(() => validateModels(group(3, padded)), /256 KiB/);
	const many = Buffer.from("v 0 0 0\nv 0 1 0\nv 1 0 0\ns off\n" + "f 1 2 3\n".repeat(2048));
	validateModels(group(2, many));
	assert.throws(() => validateModels(group(3, many)), /4.096/);
});
