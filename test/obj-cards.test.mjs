import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { browserCopy, filterCards } from "../roam/browser-copy.ts";
import { assetReference } from "../roam/references.ts";
import { resourceShelf } from "../roam/resource-cards.ts";

const key = "shapes/Işık.OBJ";
const scene = "world/start.tscn";
const triangle = Buffer.from(`# PrivateNote Color(1, 0, 0)
o PrivateShape
v 5.25 6 7
v 7.75 6 7
v 5.25 9 7
vn 0 0 1
f 1//1 2//1 3//1
`);
function snapshot() {
	return new Map([
		[key, Buffer.from(triangle)],
		[
			scene,
			Buffer.from(`[gd_scene format=3]
[ext_resource type="ArrayMesh" path="res://${key}" id="1"]
[node name="World" type="Node3D"]
[node name="Lamp" type="MeshInstance3D" parent="."]
mesh = ExtResource("1")
`),
		],
	]);
}

test("OBJ cards retain only validated counts, XYZ size and the original file identity", () => {
	const files = snapshot();
	const { cards, total } = resourceShelf(files, scene);
	assert.equal(total, 2);
	assert.equal(cards[0].key, scene);
	assert.deepEqual(cards[0].links, [key]);
	const bytes = triangle.length;
	const sha256 = createHash("sha256").update(triangle).digest("hex");
	assert.deepEqual(cards[1], {
		key,
		kind: "model",
		bytes,
		sha256,
		model: { vertices: 3, triangles: 1, size: [2.5, 3, 0] },
		colors: [],
		links: [],
	});
	assert.deepEqual(files.get(key), triangle);
	for (const lang of ["en", "tr"]) {
		const ref = assetReference(cards[1], "snapshot", lang);
		assert.equal(ref.body, undefined);
		assert.deepEqual(JSON.parse(ref.text.split("\n").slice(1, -1).join("\n")), {
			resource: `res://${key}`,
			kind: "model",
			bytes,
			sha256,
		});
		assert.doesNotMatch(JSON.stringify([cards, ref]), /PrivateNote|PrivateShape|5\.25|7\.75/);
	}
});

test("the model filter, localized type search and dimensions work in either language", () => {
	const { cards } = resourceShelf(snapshot(), scene);
	const [world, lamp] = cards;
	for (const lang of ["en", "tr"]) {
		assert.deepEqual(filterCards(cards, "model", "", lang), [lamp]);
		for (const query of [".obj", "IŞIK", "model", "STATIC MODEL", "STATİK MODEL"]) {
			const results = filterCards(cards, "", query, lang);
			assert.equal(results.length, 1);
			assert.equal(results[0], lamp);
		}
		assert.deepEqual(filterCards(cards, "model", "Node3D", lang), []);
		assert.deepEqual(filterCards(cards, "scene", "Node3D", lang), [world]);
		assert.deepEqual(filterCards(cards, "", "PrivateShape", lang), []);
	}
	assert.match(browserCopy.en.model(lamp.model), /3 vertices.*1 triangle.*2\.5 × 3 × 0/);
	assert.match(browserCopy.tr.model(lamp.model), /3 köşe.*1 üçgen.*2,5 × 3 × 0/);
});

test("unsupported OBJ data, unsafe keys and import artifacts never become cards or links", () => {
	const files = snapshot();
	files.set("bad.obj", Buffer.concat([Buffer.from("mtllib other.mtl\n"), triangle]));
	files.set("empty.obj", Buffer.from("# no geometry"));
	files.set(".godot/imported/cache.obj", triangle);
	files.set("__studio/data.obj", triangle);
	files.set("mesh.obj.import", triangle);
	files.set("mesh.obj.uid", triangle);
	files.set("invisible\u200b.obj", triangle);
	files.set("huge.obj", Buffer.alloc(131_073, 32));
	files.set(scene, Buffer.from([...files.keys()].map((path) => `[ext_resource path="res://${path}"]`).join("\n")));
	const { cards, total } = resourceShelf(files, scene);
	assert.equal(total, 2);
	assert.deepEqual(cards.map((card) => card.key), [scene, key]);
	assert.deepEqual(cards[0].links, [key]);
});

test("model cards stay within the launch package count, byte and triangle budgets", () => {
	const shelf = (...sources) => resourceShelf(new Map(sources.map((data, i) => [`${i}.obj`, data])), "");
	assert.equal(shelf(triangle, triangle, triangle, triangle, triangle).total, 4);
	const padded = Buffer.concat([triangle, Buffer.alloc(131_072 - triangle.length, `#${"a".repeat(126)}\n`)]);
	assert.equal(shelf(padded, padded, triangle).total, 2);
	const grid = [];
	for (let y = 0; y <= 32; y++) {
		for (let x = 0; x <= 32; x++) grid.push(`v ${x} ${y} 0`);
	}
	for (let y = 0; y < 32; y++) {
		for (let x = 0; x < 32; x++) {
			const i = 1 + y * 33 + x;
			grid.push(`f ${i} ${i + 1} ${i + 33}`, `f ${i + 1} ${i + 34} ${i + 33}`);
		}
	}
	const tile = Buffer.from(grid.join("\n"));
	assert(tile.length * 2 + triangle.length < 262_144);
	const { cards } = shelf(tile, tile, triangle);
	assert.deepEqual(cards.map((card) => card.model.triangles), [2048, 2048]);
});
