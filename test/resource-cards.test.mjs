import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { resourceShelf } from "../roam/resource-cards.ts";

const snapshot = (sources) => new Map(Object.entries(sources).map(([k, v]) => [k, Buffer.from(v)]));

test("active scene first, exact snapshot bytes and only static metadata", () => {
	const scene = "world/Ön Salon.tscn";
	const files = snapshot({
		"project.godot": "private settings",
		".godot/global_script_class_cache.cfg": "private cache",
		"__studio/lens.gd": "private bridge",
		"pilot.gd": `extends Area2D # private note
const palette = preload('res://colors.tres')
const level = "res://world/Ön Salon.tscn"
var tint = Color("eeaa66ff")`,
		"colors.tres": `[gd_resource type="Gradient" format=3]
[resource]
colors = [Color(1, 0.5, .25), Color(0.5, 0, 0, 1)]`,
		[scene]: `\uFEFF[gd_scene format=3]\r\n
[ext_resource type="Script" path="res://pilot.gd" id="1"]
[ext_resource path = "../pilot.gd" id="2"]
[ext_resource path="absent.tres" id="3"]
[node name="private name" type = "Node2D"]
[node name="Öğe" type="Sprite2D" parent="."]
modulate = Color(0, 0.2, 1, 1)
text = "private text"`,
	});
	const original = structuredClone([...files]);
	const { total, cards } = resourceShelf(files, scene);
	assert.equal(total, 3);
	assert.deepEqual(cards[0], {
		key: scene,
		kind: "scene",
		bytes: files.get(scene).length,
		sha256: createHash("sha256").update(files.get(scene)).digest("hex"),
		root: "Node2D",
		nodes: 2,
		colors: ["#0033FF"],
		links: ["pilot.gd"],
	});
	assert.deepEqual(
		cards.slice(1).map((c) => [c.key, c.kind, c.root, c.colors, c.links]),
		[
			["colors.tres", "resource", "Gradient", ["#FF8040", "#800000"], []],
			["pilot.gd", "script", "Area2D", ["#EEAA66"], ["colors.tres", scene]],
		],
	);
	assert.doesNotMatch(JSON.stringify(cards), /private|res:\/\/|Öğe|absent/);
	assert.deepEqual(structuredClone([...files]), original);
});

test("reject unsafe, hidden, non-resource and reserved keys, including through links", () => {
	const invalid = [
		"__STUDIO/lens.gd",
		"a/__studio/test.gd",
		".godot/cache.gd",
		"a/.hidden.gd",
		"addons/x.gd",
		"a/../x.gd",
		"a/./x.gd",
		"a//x.gd",
		"/x.gd",
		"res://x.gd",
		"user://x.gd",
		"C:/x.gd",
		"a\\x.gd",
		"bad\ng.gd",
		"x\u0000.gd",
		"x\u202e.gd",
		"x\u2066.gd",
		"x\u200b.gd",
		"x\u2028.gd",
		"x`x.gd",
		"<node>.gd",
		" x.gd",
		"x./y.gd",
		"nul.gd",
		"a".repeat(180) + ".gd",
		"script.gd.uid",
		"x.png",
		"x.godot",
	];
	const files = snapshot({ "safe.gd": invalid.map((k) => `load("res://${k}")`).join("\n") });
	for (const key of invalid) files.set(key, Buffer.from("extends Node"));
	const { total, cards } = resourceShelf(files, invalid[0]);
	assert.equal(total, 1);
	assert.deepEqual(cards[0].links, []);
	assert.equal(cards[0].key, "safe.gd");
});

test("ignore comments, strings, dynamic paths, expressions and arbitrary type names", () => {
	const files = snapshot({
		"a.tscn": `[gd_scene format=3]
; [node type="Button"]
[node name="Root" instance=ExtResource("1")]
text = "Color(0, 1, 0)
[node type=\\"TextureRect\\"]"
[node name="Child" type="Button" parent="."]
; Color(0, 1, 0)`,
		"b.gd": `# extends Node
extends PrivateClass
"""
extends Node3D
load("res://a.tscn")
Color(1, 0, 0)
"""
print('Color(1, 0, 0)') # Color(0, 0, 1)
var n = Color(1 + 2, 0, 0)
var x = load("res://a.tscn" + suffix)
var y = load("user://save.gd")
var z = load("/a.tscn")`,
		"f.gdshader": `/*
#include "res://a.tscn"
*/
// #include "res://a.tscn"
#include "inc.gdshaderinc"`,
		"inc.gdshaderinc": "// private shader source",
	});
	const { cards } = resourceShelf(files, "a.tscn");
	assert.equal(cards[0].nodes, 2);
	for (const card of cards) {
		assert.equal(card.root, undefined);
		assert.deepEqual(card.colors, []);
		assert.deepEqual(card.links, card.key === "f.gdshader" ? ["inc.gdshaderinc"] : []);
	}
	assert.deepEqual(
		cards.slice(2).map((c) => c.kind),
		["shader", "shader"],
	);
});

test("palette and direct links are unique in first-seen order and bounded", () => {
	const files = snapshot({
		"a.gd": `extends "0.gd"
var red = Color('#f00')
var also_red = Color(1, 0, 0, 0.5)
${Array.from({ length: 10 }, (_, i) => `load("${i}.gd"); Color("#00000${i}")`).join("\n")}`,
	});
	for (let i = 0; i < 10; i++) files.set(`${i}.gd`, Buffer.from(""));
	const card = resourceShelf(files, "").cards.at(-1);
	assert.deepEqual(card.colors, ["#FF0000", "#000000", "#000001", "#000002", "#000003"]);
	assert.deepEqual(card.links, ["0.gd", "1.gd", "2.gd", "3.gd", "4.gd", "5.gd"]);
});

test("deterministic card and UTF-8 JSON limits preserve eligible total and selected scene", () => {
	for (const prefix of ["", "ş".repeat(170)]) {
		const files = snapshot({ "z.tscn": "[gd_scene format=3]" });
		for (let i = 0; i < 600; i++) files.set(`${prefix}${i}.gd`, Buffer.from("extends Node"));
		const result = resourceShelf(files, "z.tscn");
		assert.deepEqual(resourceShelf(new Map([...files].reverse()), "z.tscn"), result);
		assert.equal(result.total, 601);
		assert.equal(result.cards[0].key, "z.tscn");
		assert.ok(prefix ? result.cards.length < 512 : result.cards.length === 512);
		assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 160 * 1024);
	}
});

test("long malformed runs and unclosed strings do not expand into metadata", () => {
	const files = snapshot({
		"huge.gd": `extends Node\n${"Color(".repeat(100000)}${" ".repeat(1000000)}\n"""${"\\".repeat(1000000)}Color(0, 0, 0)`,
	});
	const [card] = resourceShelf(files, "").cards;
	assert.equal(card.root, "Node");
	assert.deepEqual(card.colors, []);
	assert.equal(card.bytes, files.get("huge.gd").length);
});

test("nested classes do not supply a script's outer base", () => {
	const files = snapshot({
		"base.gd": "extends Node2D",
		"a.gd": 'extends "res://base.gd"\nclass Nested:\n    extends Node3D',
		"b.gd": "\uFEFFextends Node2D\nclass Child:\n\textends RefCounted",
	});
	const { cards } = resourceShelf(files, "");
	assert.equal(cards[0].root, undefined);
	assert.deepEqual(cards[0].links, ["base.gd"]);
	assert.equal(cards[1].root, "Node2D");
});
test("every displayed link is searchable even when the UTF-8 cap truncates the shelf", () => {
	const keys = Array.from({ length: 511 }, (_, i) => String(511 - i).padStart(3, "0") + "z".repeat(171) + ".gd");
	const files = snapshot({ "main.tscn": keys.map((k) => '[ext_resource path="res://' + k + '"]').join("\n") });
	for (const key of keys) files.set(key, Buffer.from("extends Node"));
	const { cards, total } = resourceShelf(files, "main.tscn");
	assert(cards.length < total);
	const shown = new Set(cards.map((c) => c.key));
	for (const card of cards) assert(card.links.every((path) => shown.has(path)));
});
