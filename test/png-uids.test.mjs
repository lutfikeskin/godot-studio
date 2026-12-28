import assert from "node:assert/strict";
import { test } from "node:test";
import { changedPngUid } from "../roam/resource-ids.ts";

const scene = "levels/main.tscn";
const star = "res://art/star.PnG";
const moon = "res://art/moon.png";
const ref = (path, uid, id = 1) =>
	`[ext_resource type="Texture2D"${uid ? ` uid="uid://${uid}"` : ""} path="${path}" id="${id}"]`;

test("existing PNG pairs survive relative paths, reordered attributes and unrelated edits", () => {
	const before = `${ref(star, "abc")}\n${ref(moon, "def", 2)}`;
	const after = `${ref(moon, "def")}\r\n\t[ext_resource path="../art/star.PnG" uid = "uid://abc" type="Texture2D" id="2"] ; kept`;
	assert.equal(changedPngUid(scene, before, after), false);
	assert.equal(changedPngUid(scene, before, ref(star, "abc")), false);
	assert.equal(changedPngUid(scene, before, `${ref(star, "def")}\n${ref(moon, "abc", 2)}`), true);
});

test("a new or retargeted PNG UID is unverified, even in a new resource", () => {
	for (const owner of [scene, "art/atlas.tres", "MAIN.TSCN"]) {
		assert.equal(changedPngUid(owner, "", ref(star, "abc")), true);
		assert.equal(changedPngUid(owner, `; ${ref(star, "abc")}`, ref(star, "abc")), true);
		assert.equal(changedPngUid(owner, ref(star), ref(star, "abc")), true);
		assert.equal(changedPngUid(owner, ref(star, "abc"), ref(star, "def")), true);
		assert.equal(changedPngUid(owner, ref(star, "abc"), ref(moon, "abc")), true);
		assert.equal(changedPngUid(owner, ref(star, "abc"), ref(star.toLowerCase(), "abc")), true);
	}
});

test("path-only references can be added, removed or retargeted", () => {
	assert.equal(changedPngUid(scene, "", ref(star)), false);
	assert.equal(changedPngUid(scene, ref(star), ref(moon)), false);
	assert.equal(changedPngUid(scene, ref(star, "abc"), ref(moon)), false);
	assert.equal(changedPngUid(scene, ref(star, "abc"), ""), false);
});

test("reusing a UID across the PNG boundary fails in either direction, without policing other edits", () => {
	const png = ref(star, "abc");
	const svg = ref("res://art/star.svg", "abc");
	assert.equal(changedPngUid(scene, png, svg), true);
	assert.equal(changedPngUid(scene, svg, png), true);
	assert.equal(changedPngUid(scene, png, `${png}\n${ref("res://art/star.svg", "abc", 2)}`), true);
	assert.equal(changedPngUid(scene, svg, ref("res://art/star.png.svg", "abc")), false);
	assert.equal(changedPngUid(scene, png, `${png}\n${ref("res://art/star.svg", "def", 2)}`), false);
	assert.equal(changedPngUid("actor.gd", "", png), false);
});
