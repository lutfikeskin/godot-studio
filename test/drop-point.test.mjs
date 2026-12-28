import assert from "node:assert/strict";
import test from "node:test";
import { acceptsPlacement, placementPoint } from "../roam/placement-point.ts";

const p = { run: "abc:123:1", rev: 2, request: 5, until: 100, kind: "Sprite2D" };
const packet = {
	channel: "studio.1",
	type: "placement",
	run: p.run,
	rev: 2,
	request: 5,
	point: { x: 42.123456, y: -0.00001 },
};

test("an isolated game can suggest a position, never a resource, filename or operation", () => {
	const point = { ...packet.point, key: "fabricated.png", op: "apply", ticket: "secret", path: "res://anything" };
	assert.deepEqual(placementPoint(p, { ...packet, point }, 10), { x: 42.123, y: 0 });
	assert.deepEqual(placementPoint({ ...p, kind: "Sprite3D" }, { ...packet, point: { x: 3, y: 0, z: -32.3 } }, 1), {
		x: 3,
		y: 0,
		z: -32.3,
	});
});
test("unrelated channels, launches, revisions and stale gestures cannot open a review", () => {
	for (const change of [
		{ channel: "host.1" },
		{ type: "scene" },
		{ run: "abc:124:1" },
		{ rev: 3 },
		{ request: "5" },
		{ request: 6 },
	]) {
		assert.equal(placementPoint(p, { ...packet, ...change }, 4), undefined);
	}
	for (const now of [100, 101, NaN, Infinity]) assert.equal(placementPoint(p, packet, now), null);
});
test("reject invalid projections rather than silently placing at the origin", () => {
	for (const point of [
		undefined,
		null,
		true,
		[],
		{ x: 0, y: NaN },
		{ x: 0, y: null },
		{ x: "42", y: 0 },
		{ x: Infinity, y: 1 },
		{ x: 1, y: -1000001 },
		{ x: 1, y: 2, z: 3 },
	]) {
		assert.equal(placementPoint(p, { ...packet, point }, 2), null);
		assert.equal(placementPoint({ ...p, kind: "Sprite3D" }, { ...packet, point }, 2), null);
	}
	assert.equal(placementPoint({ ...p, kind: "Sprite3D" }, packet, 2), null);
});
test("only shelf media may enter the coordinate flow, models only in 3D", () => {
	for (const kind of ["sound", "image", "model", "script", "scene", "resource", "shader"]) {
		const card = { kind };
		assert.equal(acceptsPlacement(undefined, card), false);
		assert.equal(acceptsPlacement({ kind: "Sprite2D" }, card), ["sound", "image"].includes(kind));
		assert.equal(acceptsPlacement({ kind: "Sprite3D" }, card), ["sound", "image", "model"].includes(kind));
	}
});
