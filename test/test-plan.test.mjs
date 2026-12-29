import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, parsePlan, planGuide } from "../roam/test-plan.ts";

const plan = (...steps) => parsePlan(JSON.stringify(steps));
const press = { op: "press", key: "ArrowLeft", ms: 40 };
const wait = { op: "wait", ms: 1 };
const click = { op: "click", x: 4095, y: 0 };
const check = (property, value, cmp = "eq") => ({ op: "check", path: ".", property, cmp, value, ms: 0 });
const exists = check("exists", true);
const driveUntil = condition => ({ ...condition, op: "drive", keys: ["ArrowRight", "ArrowUp"], ms: 2000 });
const drive = driveUntil({ ...check("x", 0, "gte"), path: "Ferry" });
const observed = (actual) => ({ index: 0, elapsed: 0, actual });
const driven = (before, actual) => ({ index: 0, elapsed: 2000, before, actual });
const finalCheck = { index: 1, elapsed: 2000, actual: true };
const hidden = ["\0", "\t", "\n", "\x7f", "\u0085", "\u200b", "\u200e", "\u2028", "\u2029", "\u202e", "\u2066", "\ufeff", "\ud800"];

test("the guide's example works as written, including every progress prefix", () => {
	const steps = parsePlan(planGuide.slice(planGuide.indexOf("[{"), planGuide.indexOf("}]\n") + 2));
	const evidence = [
		{ index: 0, elapsed: 0 },
		{ index: 1, elapsed: 160 },
		{ index: 2, elapsed: 560 },
		{ index: 3, elapsed: 560, actual: 102.5 },
		{ index: 4, elapsed: 600, actual: "Ready!" },
		{ index: 5, elapsed: 1260, before: -40, actual: 1.5 },
		{ index: 6, elapsed: 1270, actual: "Docked" },
	];
	assert.deepEqual(steps[5], drive);
	for (let i = 0; i < steps.length; i++) assert.equal(assess(steps, evidence.slice(0, i)), "incomplete");
	assert.equal(assess(steps, evidence), "passed");
});

test("plan size, final check and combined hold, wait and poll budget", () => {
	assert.deepEqual(plan(exists), [exists]);
	const full = [
		...Array(21).fill(click),
		...[press, wait, exists].map(step => ({ ...step, ms: 5000 })),
	];
	assert.deepEqual(plan(...full), full);
	assert.throws(() => plan(click, ...full), /24/);
	assert.throws(() => parsePlan(" ".repeat(131072) + JSON.stringify([exists])), /131072/);
	assert.throws(() => plan(wait, ...full.slice(1)), /15000/);
	for (const steps of [[wait], [exists, press], [click]]) assert.throws(() => plan(...steps), /check/);
	for (const json of [undefined, 1, {}, [exists], "", "null", "{}", "[]", "false", "[secret", '{"steps":[]}']) {
		assert.throws(() => parsePlan(json), err => err instanceof Error && !err.message.includes("secret"));
	}
});

test("only named keys, single uppercase letters and digits, integer durations and viewport clicks", () => {
	for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "Enter", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"]) {
		assert.equal(plan({ ...press, key }, wait, click, exists)[0].key, key);
		assert.deepEqual(plan({ ...drive, keys: [key] }, exists)[0].keys, [key]);
	}
	for (const step of [
		null, [], "press", {}, { op: "secret" }, { ...wait, key: "A" }, { ...press, repeat: true }, { ...click, button: 2 },
		{ ...exists, ["__proto__"]: {} }, { ...exists, passed: true }, { ...exists, value: undefined },
		...["", "a", " ", "AA", "Spacebar", "Enter\n", "Escape", "Tab", "KeyA", "1\u200b", 1, ["A"]].flatMap(key => [
			{ ...press, key }, { ...drive, keys: ["Space", key] },
		]),
		...[press, wait, drive, exists].flatMap(s => [undefined, null, "40", 42.5, true, -1, 5001].map(ms => ({ ...s, ms }))),
		{ ...press, ms: 39 }, { ...wait, ms: 0 },
		...[-1, 4096, 1.5, "0", null, false, undefined].flatMap(v => [{ ...click, x: v }, { ...click, y: v }]),
	]) {
		assert.throws(() => plan(wait, step, exists), err => /^Step 2: /.test(err.message) && !err.message.includes("secret"), JSON.stringify(step));
	}
});

test("drive uses a flat condition and 1–3 distinct press keys, never a nested check or extra fields", () => {
	for (const step of [
		...[undefined, null, "A", {}, [], [null], ["A", "A"], ["A", "B", "A"], ["A", "B", "C", "D"]].map(keys => ({ ...drive, keys })),
		{ ...drive, key: "A" }, { ...drive, before: -2 }, { ...drive, actual: 0 }, { ...drive, ["__proto__"]: {} },
		{ op: "drive", keys: ["Space"], check: exists, ms: 40 }, { ...exists, keys: ["A"] },
		...Object.keys(drive).map(field => ({ ...drive, [field]: undefined })),
	]) assert.throws(() => plan(step, exists), /Step 1:/, JSON.stringify(step));
});

test("drive counts as one step, charges its full timeout and cannot replace the final check", () => {
	const shortest = { ...drive, keys: ["Z", "Space", "9"], ms: 40 };
	const longest = { ...drive, ms: 5000 };
	const full = [...Array(20).fill(shortest), longest, { ...press, ms: 5000 }, { ...wait, ms: 4199 }, { ...exists, ms: 1 }];
	assert.deepEqual(plan(...full), full);
	assert.throws(() => plan(click, ...full), /24/);
	assert.throws(() => plan({ ...shortest, ms: 41 }, ...full.slice(1)), /15000/);
	for (const ms of [0, 1, 39]) assert.throws(() => plan({ ...drive, ms }, exists), /40/);
	assert.throws(() => plan(drive), /check/);
	assert.throws(() => plan(exists, drive), /check/);
});

test("checks and drives address only exact, bounded scene paths and native properties", () => {
	for (const path of [".", "HUD/Status", "Dünya/UI 2/分数_1-2", "A".repeat(240)]) {
		assert.equal(plan({ ...exists, path })[0].path, path);
	}
	for (const path of [
		null, 0, "", " ", " A", "HUD/Status ", "HUD//Status", "Player/", "./HUD", "..", "HUD/../Status", "/root", "/A",
		"%Status", "@Label@3", "res://demo.tscn", "HUD\\Status", "HUD:script", "HUD.text", "A/*", "A".repeat(241),
		...hidden.map(c => `HUD${c}/Status`),
	]) {
		assert.throws(() => plan({ ...exists, path }), /path/);
		assert.throws(() => plan({ ...drive, path }, exists), /path/);
	}
	for (const property of ["script", "name", "get", "position:x", "__proto__", "constructor", "visible\u202e", ["exists"]]) {
		assert.throws(() => plan(check(property, true)), Error);
		assert.throws(() => plan(driveUntil(check(property, true)), exists), Error);
	}
});

test("reject type confusion, invalid comparisons and values outside the evidence bounds", () => {
	for (const step of [
		check("exists", 1), check("visible", "false"), check("visible", null), check("text", false),
		check("x", "2"), check("y", 1e8 + 1), check("z", -1e8 - 1), check("x", {}),
		check("text", "", "contains"), check("text", "a", "gte"), check("text", "z", "lte"),
		check("exists", false, "gte"), check("visible", true, "contains"), check("x", 0, "contains"),
		check("y", 4, "gt"), check("text", "literal", "regex"), check("text", "A".repeat(301)),
		...hidden.map(c => check("text", `a${c}b`)),
	]) {
		assert.throws(() => plan(step), Error, JSON.stringify(step));
		assert.throws(() => plan(driveUntil(step), exists), Error, JSON.stringify(step));
	}
	assert.throws(() => parsePlan(JSON.stringify([check("x", 123)]).replace("123", "1e999")), Error);
});

test("typed equality, literal case-sensitive substring and inclusive numerical comparisons", () => {
	for (const [step, good, bad] of [
		[exists, true, false], [check("exists", false), false, true], [check("visible", false), false, true],
		[check("text", ""), "", " "], [check("text", "A".repeat(300)), "A".repeat(300), "A"],
		[check("text", "A.*", "contains"), "– A.* –", "ABC a.*"], [check("x", 0.5), 0.5, 0.50001],
		[check("x", 100, "gte"), 100, 99.9], [check("y", -5, "lte"), -5, -4],
		[check("y", 0, "gte"), 1e8, -1], [check("z", 0, "lte"), -1e8, 1],
	]) {
		const steps = plan(step);
		assert.equal(assess(steps, [observed(good)]), "passed");
		assert.equal(assess(steps, [observed(bad)]), "failed");
		assert.equal(assess(steps, [observed(null)]), "failed");

		const route = plan(driveUntil(step), exists);
		assert.equal(assess(route, [driven(bad, good)]), "incomplete");
		assert.equal(assess(route, [driven(bad, good), finalCheck]), "passed");
		assert.throws(() => assess(route, [driven(good, good)]), /before/);
		assert.throws(() => assess(route, [driven(good, bad)]), /before/);
		assert.throws(() => assess(route, [driven(null, good)]), /before/);
		assert.equal(assess(route, [driven(bad, bad)]), "failed");
		assert.equal(assess(route, [driven(bad, null)]), "failed");
	}
});

test("failed checks are terminal, even if more steps were planned", () => {
	const steps = plan(press, { ...exists, ms: 5000 }, wait, exists);
	const failed = [{ index: 0, elapsed: 40 }, { index: 1, elapsed: 5040, actual: false }];
	assert.equal(assess(steps, failed), "failed");
	assert.throws(() => assess(steps, [...failed, { index: 2, elapsed: 5041 }]), /failed/);
});

test("drive timeout or lost observation is terminal; successful drive still requires a passing final check", () => {
	const route = plan(drive, exists);
	for (const actual of [-1, null]) {
		const failed = driven(-100, actual);
		assert.equal(assess(route, [failed]), "failed");
		assert.throws(() => assess(route, [failed, finalCheck]), /failed drive/);
	}
	assert.equal(assess(route, [driven(-100, 0), { ...finalCheck, actual: false }]), "failed");
});

test("drive evidence must contain exactly index, elapsed, before and actual; before is drive-only", () => {
	const route = plan(drive, exists);
	const sample = driven(-1, 0);
	for (const evidence of [
		[observed(0)], [{ index: 0, elapsed: 50, before: -1 }], [{ ...sample, after: 0 }],
		[{ ...sample, keys: ["A"] }], [{ ...sample, passed: true }], [{ ...sample, ["__proto__"]: {} }],
		[{ ...sample, index: 1 }], [{ ...sample, elapsed: 0.5 }], [sample, { ...finalCheck, elapsed: 1999 }],
		[sample, { ...finalCheck, before: false }], [Object.create(sample)],
		[Object.defineProperty({ ...sample }, "before", { enumerable: false })],
		[Object.defineProperty({ ...sample }, "actual", { get: () => 0 })],
		Object.defineProperty([], 0, { enumerable: true, get: () => sample }),
	]) assert.throws(() => assess(route, evidence), Error);
	assert.throws(() => assess(plan(press, exists), [{ index: 0, elapsed: 40, before: -1 }]), Error);
});

test("assess revalidates the route and key list, even when passed directly", () => {
	for (const keys of [
		["A", "A"], Array(1), Object.assign(["A"], { extra: true }), Object.defineProperty([], 0, { enumerable: true, get: () => "A" }),
	]) assert.throws(() => assess([{ ...drive, keys }, exists], []), /keys/);
	assert.throws(() => assess([{ ...drive, ms: 0 }, exists], []), /40/);
	assert.throws(() => assess([drive], [driven(-1, 0)]), /check/);
});

test("only ordered evidence with exactly the allowed fields and monotone bounded integer times", () => {
	const steps = plan(wait, exists);
	const first = { index: 0, elapsed: 10 };
	const last = { index: 1, elapsed: 60000, actual: true };
	assert.equal(assess(steps, [first, last]), "passed");
	for (const evidence of [
		null, {}, "[]", first, [null], [[]], Array(1), [last], [first, first], [first, last, last],
		Object.assign([first, last], { passed: true }),
		[{ ...first, index: "0" }], [{ ...first, index: 1 }], [{ ...first, actual: null }], [{ ...first, actual: undefined }],
		[{ ...first, type: "step", run: "secret" }], [first, { ...last, passed: true }], [first, { ...last, extra: 0 }],
		[first, { index: 1, elapsed: 10 }], [first, { ...last, actual: undefined }], [first, Object.create(last)],
		...[undefined, -1, 1.5, 60001, "12", NaN, Infinity].map(elapsed => [{ ...first, elapsed }]),
		[first, { ...last, elapsed: 9 }],
	]) assert.throws(() => assess(steps, evidence), Error);
	for (const step of [press, click]) assert.throws(() => assess(plan(step, exists), [observed(true)]), Error);
});

test("malformed before or actual values cannot be mistaken for failed or successful evidence", () => {
	for (const [step, before, values] of [
		[exists, false, ["true", 1, {}, [], undefined]],
		[check("text", "ok"), "", [true, 1, ["ok"], "A".repeat(301), ...hidden.map(c => `ok${c}`)]],
		[check("x", 0, "gte"), -1, ["2", true, NaN, Infinity, -Infinity, 1e8 + 1, -1e8 - 1]],
	]) {
		const route = plan(driveUntil(step), exists);
		for (const value of values) {
			assert.throws(() => assess(plan(step), [observed(value)]), Error);
			assert.throws(() => assess(route, [driven(value, step.value), finalCheck]), /before/);
			assert.throws(() => assess(route, [driven(before, value)]), /observed value/);
		}
	}
});
