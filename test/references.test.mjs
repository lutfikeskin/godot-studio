import assert from "node:assert/strict";
import { test } from "node:test";
import { addReference, assetReference, moveReference, compose, frameCandidate } from "../roam/references.ts";

const run = "scene:A";
const card = {
	key: "models/block.tscn",
	kind: "scene",
	sha256: "f".repeat(64),
	bytes: 15,
	root: "SECRET",
	links: ["foo.gd"],
	text: "source",
};
const asset = assetReference(card, run);
const node = { id: "player", run, text: "Pilot at X=320", body: "private-frame" };

test("only the four inert asset fields are quoted, independent of selection changes", () => {
	const original = { ...card };
	const item = assetReference(original, run);
	original.key = "other";
	original.bytes = 99;
	assert.deepEqual(item, asset);
	assert.equal(item.body, undefined);
	assert.deepEqual(JSON.parse(item.text.split("\n").slice(1, -1).join("\n")), {
		resource: "res://models/block.tscn",
		kind: "scene",
		bytes: 15,
		sha256: "f".repeat(64),
	});
	assert(!item.text.includes("SECRET"));
	assert(!item.text.includes("foo.gd"));
});

test("deduplication keeps the old snapshot; another run is a distinct reference", () => {
	const items = Object.freeze([node, asset]);
	assert.match(addReference(items, { ...node, text: "Pilot at X=340" }), /zaten/);
	assert.match(addReference(items, assetReference(card, run)), /zaten/);
	assert.equal(addReference(items, assetReference(card, "next")).length, 3);
	assert.equal(compose(items), node.text + "\n\n" + asset.text);
	assert.equal(compose(moveReference(items, 1, -1)), asset.text + "\n\n" + node.text);
	assert.equal(moveReference(items, 0, -1), items);
	assert.equal(moveReference(items, 1, 1), items);
	assert.equal(items[0], node);
});

test("separate structured candidate requires one matching node, never includes other text", () => {
	assert.equal(frameCandidate([asset], run), undefined);
	assert.equal(frameCandidate([node, asset], run), node.body);
	assert.equal(frameCandidate([node, asset], "next"), undefined);
	assert.equal(frameCandidate([asset, node, { ...node, id: "gate", run: "next" }], run), undefined);
	assert.equal(frameCandidate([node], undefined), undefined);
	assert(!compose([asset, node]).includes(node.body));
});

test("preview caps count and exact text length including separators; no truncation", () => {
	let items = [];
	for (let i = 0; i < 8; i++) items = addReference(items, { ...node, id: String(i) });
	assert.equal(items.length, 8);
	assert.match(addReference(items, node), /8/);
	const first = { ...node, id: "long", text: "a".repeat(31997) };
	assert.equal(compose(addReference([first], { ...node, text: "x" })).length, 32000);
	assert.match(addReference([first], { ...node, text: "xy" }), /32.000/);
});
