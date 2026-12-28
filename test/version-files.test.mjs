import assert from "node:assert/strict";
import { test } from "node:test";
import { pack } from "../roam/archive.ts";
import { hash } from "../roam/transaction.ts";
import { changes, checkedZip, complete, sameSource } from "../roam/version-files.ts";

const manifest = (entries) => Array.from(entries, ([key, b]) => ({ key, sha256: hash(b), bytes: b.length }));
const files = new Map([
	["project.godot", Buffer.from('config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n')],
	["main.tscn", Buffer.from('[gd_scene format=3]\n[node name="Route" type="Node2D"]\n')],
	["türkçe.gd", Buffer.from("extends Node2D\n")],
]);
const bytes = pack(files);
const source = {
	folder: "fixture",
	scene: "main.tscn",
	main: "main.tscn",
	bytes: bytes.byteLength,
	digest: hash(bytes),
	count: files.size,
};

test("only a complete distinct source set is reviewable", () => {
	const rows = manifest(files);
	assert(complete(source, rows));
	for (const entries of [
		rows.slice(0, -1),
		[...rows, rows[2]],
		[rows[0], rows[1], rows[0]],
		[rows[1], rows[2], { ...rows[0], key: "wrong" }],
		[rows[0], rows[1], { ...rows[2], sha256: "wrong" }],
	]) {
		assert(!complete(source, entries));
	}
	assert(sameSource(source, { ...source }));
	for (const field of Object.keys(source)) assert(!sameSource(source, { ...source, [field]: null }));
});
test("comparison reports content changes, removals and additions with exact case and direction", () => {
	const after = new Map(files);
	after.delete("türkçe.gd");
	after.set("Türkçe.gd", files.get("türkçe.gd"));
	after.set("main.tscn", Buffer.from(files.get("main.tscn").toString().replace("Route", "Stage")));
	const a = manifest(files),
		b = manifest(after);
	assert.deepEqual(changes(a, [...a].reverse()), []);
	const rows = changes(a, b);
	assert.deepEqual(
		rows.map((r) => [r.key, r.kind]),
		[
			["Türkçe.gd", "added"],
			["main.tscn", "changed"],
			["türkçe.gd", "removed"],
		],
	);
	assert.equal(rows[1].old.bytes, rows[1].next.bytes);
	assert.notEqual(rows[1].old.sha256, rows[1].next.sha256);
});
test("download requires exact inspected size, canonical encoding, ZIP header and digest", async () => {
	const zip = bytes.toString("base64");
	const blob = await checkedZip(zip, source);
	assert.equal(blob.type, "application/zip");
	assert.deepEqual(Buffer.from(await blob.arrayBuffer()), bytes);
	const changed = Buffer.from(bytes);
	changed[changed.length - 1] ^= 1;
	await assert.rejects(checkedZip(changed.toString("base64"), source));
	const other = Buffer.alloc(bytes.length);
	await assert.rejects(checkedZip(other.toString("base64"), { ...source, digest: hash(other) }));
	for (const data of ["", zip.slice(0, -4), zip + "\n", zip + "=", zip.replace(/^./, "?")])
		await assert.rejects(checkedZip(data, source));
	await assert.rejects(checkedZip(zip, { ...source, digest: hash("wrong") }));
	await assert.rejects(checkedZip(zip, { ...source, bytes: bytes.length + 1 }));
});
