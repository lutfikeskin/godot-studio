import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDisplay } from "../scripts/display.mjs";

const main = {
	index: 0,
	id: "DEL",
	primary: true,
	left: 0,
	top: 0,
	right: 1920,
	bottom: 1080,
	workX: 0,
	workY: 0,
	workWidth: 1920,
	workHeight: 1032,
};
const left = {
	...main,
	index: 1,
	id: "GSM",
	primary: false,
	left: -1920,
	top: -44,
	right: 0,
	bottom: 1036,
	workX: -1920,
	workY: -44,
};
const prefs = { monitor: "GSM", leftOfPrimary: true };
test("use the configured left monitor, even if its Godot screen index changes", () => {
	const found = resolveDisplay([main, left], prefs, 704, 672);
	assert.equal(found.x, -1312);
	assert.equal(found.y, 136);
	assert.equal(found.index, 1);
	assert.equal(
		resolveDisplay(
			[
				{ ...left, index: 0 },
				{ ...main, index: 1 },
			],
			prefs,
			704,
			672,
		).index,
		0,
	);
});
test("never fall back to the other display or straddle screens", () => {
	for (const displays of [
		[main],
		[left, left],
		[{ ...left, primary: true }],
		[{ ...left, left: 1920, right: 3840 }],
	]) {
		assert.throws(() => resolveDisplay(displays, prefs, 704, 672));
	}
	assert.throws(() => resolveDisplay([main, left], prefs, 2200, 672));
});
