import assert from "node:assert/strict";
import { test } from "node:test";
import {
	changedObjUid,
	changedPngUid,
	changedWavUid,
	checkResources,
	headerUid,
	importedUids,
	uidIdentity,
} from "../roam/resource-ids.ts";

const scene = "rooms/sky.tscn";
const mesh = "res://models/fin.ObJ";
const ref = (path, uid) => `[ext_resource type="Mesh" path="${path}"${uid ? ` uid="uid://${uid}"` : ""} id="1"]`;
const header = (uid) => `[gd_scene format=3 uid="uid://${uid}"]`;
const original = ref(mesh, "fin1");

// ResourceUID.id_to_text(ResourceUID.text_to_id(...)) from Godot 4.7.2.
// These aliases of fin1 each decode to numeric ID 206236.
const aliases = ["afin1", "d4n4ub6itmefs", "hy20gd3res86k", "b00sgx0roamulm4xh170g170xk"];
test("UID identity matches native noncanonical digits, leading zeros and 63-bit overflow without changing source", () => {
	for (const [canonical, spellings] of [
		["fin1", ["fin1", ...aliases]],
		["a", ["a", "aa", "d4n4ub6itg401", "hy20gd3ren0rs"]],
		["0", ["z", "az"]],
		["ba", ["9", "a9"]],
		["bba", ["99"]],
		["d4n4ub6itg400", ["d4n4ub6itg400", "hy20gd3ren0rr"]],
		["ceqfxbrfqf8hn", ["z".repeat(25)]],
	]) {
		for (const spelling of spellings) {
			const raw = `uid://${spelling}`;
			assert.equal(headerUid(header(spelling)), raw);
			assert.equal(uidIdentity(raw), `uid://${canonical}`);
		}
	}
	const veryLong = "uid://" + "z".repeat(100000) + "a".repeat(63) + "fin1";
	assert.equal(uidIdentity(veryLong), "uid://fin1");
});

test("all media types reserve numeric IDs in the same file and across the snapshot", () => {
	for (const [path, changed] of [
		[mesh, changedObjUid],
		["res://dot.png", changedPngUid],
		["res://tap.wav", changedWavUid],
	]) {
		for (const alias of aliases) {
			for (const [from, to] of [
				["fin1", alias],
				[alias, "fin1"],
			]) {
				const source = ref(path, from);
				const saved = importedUids(new Map([[scene, { text: source }]]));
				assert.equal(saved.get("uid://fin1"), path.slice(6));
				for (const claim of [header(to), ref("actor.gd", to)]) {
					assert.equal(changed(scene, source, claim), true);
					assert.equal(changed("new.tscn", "", claim, saved), true);
				}
				assert.equal(changed(scene, source, ref(path, to)), false);
				assert.equal(changed("new.tscn", "", header("fin2"), saved), false);
			}
		}
	}
});

test("resource checks compare aliases across headers, the configured main UID and all dependency claims", () => {
	const other = "side.tscn";
	const files = new Map([
		[scene, header("afin1")],
		[other, ref("res://rooms/sky.tscn", "fin1")],
	]);
	assert.equal(checkResources(files, scene, "uid://fin1").issue, undefined);
	const duplicate = new Map([["peer.tscn", header("hy20gd3res86k")]]);
	assert.match(checkResources(files, scene, "uid://fin1", duplicate).issue, /Duplicate resource UID/);
	const selected = new Map([[scene, original]]);
	assert.match(checkResources(selected, scene, undefined, duplicate).issue, /UID\/path mismatch/);
	for (const target of ["peer.obj", "dot.png", "tap.wav", "actor.gd"]) {
		const claims = [
			[scene, original],
			[other, ref(target, "afin1")],
		];
		for (const rows of [claims, claims.toReversed()]) {
			const check = checkResources(new Map(rows), scene);
			assert.match(check.issue, /UID\/path mismatch/);
			assert(check.conflicts.get(scene).has("models/fin.ObJ"));
			assert(check.conflicts.get(other).has(target));
		}
	}
	selected.set(other, ref(mesh, "d4n4ub6itmefs"));
	assert.equal(checkResources(selected, scene).issue, undefined);
});

test("OBJ UID pairs survive path normalization and edits; only path-only references can be retargeted", () => {
	const relative = '\t[ext_resource uid = "uid://fin1" id="2" path="../models/fin.ObJ" type="Mesh"] ; kept';
	assert.equal(changedObjUid(scene, original, `${header("sky")}\r\n${relative}`), false);
	assert.equal(changedObjUid(scene, original, ref(mesh)), false);
	assert.equal(changedObjUid(scene, original, ref("other.obj")), false);
	assert.equal(changedObjUid(scene, "", ref(mesh)), false);
	assert.equal(changedObjUid(scene, original, ""), false);
	for (const owner of [scene, "fin.TRES"]) {
		for (const target of [mesh.toLowerCase(), "other.obj", "actor.gd", "fin.png", "fin.wav", "fin.obj.import"]) {
			const reassigned = ref(target, "fin1");
			assert.equal(changedObjUid(owner, original, reassigned), true);
			assert.equal(changedObjUid(owner, reassigned, original), true);
		}
		for (const before of ["", `; ${original}`, ref(mesh), ref(mesh, "fin2")])
			assert.equal(changedObjUid(owner, before, original), true);
	}
	assert.equal(changedObjUid("actor.gd", "", original), false);
});

test("saved OBJ UIDs stay reserved in every source and header even after removing the last original reference", () => {
	const source = '[gd_resource type="Resource" format=3]\n' + original;
	const reserved = importedUids(
		new Map([
			["models/material.tres", { text: source }],
			["example.gd", { text: ref(mesh, "example") }],
			["notes.tscn", { text: `; ${ref(mesh, "comment")}` }],
		]),
	);
	assert.deepEqual([...reserved], [["uid://fin1", "models/fin.ObJ"]]);
	assert.equal(changedObjUid(scene, original, header("fin1")), true);
	for (const after of [
		original,
		ref("actor.gd", "fin1"),
		header("fin1"),
		`\uFEFF; scene\r\n  ${header("fin1")} ; claim`,
	])
		assert.equal(changedObjUid(scene, "", after, reserved), true);
	assert.equal(changedObjUid(scene, "", header("other"), reserved), false);
	assert.equal(changedObjUid(scene, "", ref("actor.gd", "actor1"), reserved), false);
	assert.equal(changedObjUid(scene, "", ref(mesh), reserved), false);
	const controls = checkResources(new Map([[scene, `${header("fin1")}\n${original}`]]), scene);
	assert.match(controls.issue, /UID\/path mismatch/);
	assert(controls.conflicts.get(scene).has("models/fin.ObJ"));
});
