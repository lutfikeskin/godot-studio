import assert from "node:assert/strict";
import { test } from "node:test";
import { taskRun, windowMs } from "../roam/task-server.ts";

function fixture() {
	let now = 0,
		notices = 0,
		installed = 0;
	const task = taskRun(
		() => notices++,
		() => now,
		() => 0,
	);
	const read = () => task.snapshot("revision", ["main.tscn"]);
	const set = (timestamp) => (now = timestamp);
	const renew = (disk = async () => true, valid = () => true, install = (end) => (installed = end)) =>
		task.renew(read().epoch, "revision", valid, disk, install);
	return { task, read, set, renew, notices: () => notices, installed: () => installed };
}
const minute = 60_000;

test("renew starts a fresh window from now; neither time nor future windows are banked", async () => {
	const { read, set, renew, task, installed } = fixture();
	assert.equal(windowMs, 15 * minute);
	const start = read();
	assert.equal(start.remainingMs, 15 * minute);
	assert.equal(start.limitMs, 45 * minute);
	assert(!(await renew()));
	for (const [minutes, end] of [
		[1, 16],
		[15, 30],
		[29, 44],
		[34, 45],
	]) {
		set(minutes * minute);
		const prior = read();
		assert(await renew());
		const next = read();
		assert.equal(installed(), end * minute);
		assert.equal(task.expires, installed());
		assert.equal(next.limitMs, (45 - minutes) * minute);
		assert.equal(next.remainingMs, (end - minutes) * minute);
		assert.notEqual(next.window, prior.window);
		assert.notEqual(next.epoch, prior.epoch);
		assert(!task.permits(prior.window));
		assert(!task.permits(undefined));
		assert(task.permits(next.window));
	}
	set(44 * minute);
	assert(!(await renew()));
	assert.equal(task.agent().seconds, 60);
	set(45 * minute);
	assert(!(await renew()));
	assert.equal(read().remainingMs, 0);
	assert.equal(read().limitMs, 0);
	assert.equal(read().renewals, 4);
});
test("expiration cannot be reversed at the deadline or after it", async () => {
	for (const when of [windowMs, windowMs + 1]) {
		const { set, renew, installed } = fixture();
		set(when);
		assert(!(await renew()));
		assert.equal(installed(), 0);
	}
});
for (const cause of [
	"expired",
	"new edit",
	"new permission",
	"revoked",
	"disk error",
	"disk change",
	"setup failure",
]) {
	test("race: " + cause + " during renewal cannot extend the current window", async () => {
		const { task, read, set, renew, installed } = fixture();
		set(1);
		const first = read();
		const { promise, resolve, reject } = Promise.withResolvers();
		let active = true;
		const pending = renew(
			() => promise,
			() => active,
			cause === "setup failure"
				? () => {
						throw Error();
					}
				: undefined,
		);
		assert(!(await renew()));
		if (cause === "expired") set(windowMs);
		if (cause === "new edit") task.edit("fresh", "game.gd");
		if (cause === "new permission") task.trial({ enabled: true, remaining: 3, visuals: false });
		if (cause === "revoked") active = false;
		if (cause === "disk error") reject(Error());
		else resolve(cause !== "disk change");
		assert(!(await pending));
		assert.equal(read().window, first.window);
		assert.equal(task.expires, windowMs);
		assert.equal(installed(), 0);
	});
}
test("task history limits memory, separates past revisions and omits sensitive evidence", () => {
	const { task, read, notices } = fixture();
	for (let i = 0; i < 50; i++) task.edit("draft" + i, "ship.gd");
	assert.equal(read().events.length, 12);
	assert.equal(read().events.at(-1).revision, "draft38");
	const state = { enabled: true, remaining: 2, visuals: true };
	const latest = {
		id: "private-id",
		revision: "draft49",
		scene: "ship.tscn",
		steps: [],
		observations: [{ actual: "private-note" }],
	};
	const before = read();
	for (const phase of ["queued", "running", "failed"]) {
		task.trial({ ...state, latest: { ...latest, state: phase } });
	}
	const failed = read();
	assert.equal(failed.events[0].state, "failed");
	assert.equal(failed.runs, 1);
	assert.equal(failed.edits, 50);
	assert.equal(before.events[0].kind, "edit");
	assert.equal(notices(), 53);
	assert(!JSON.stringify(failed).includes("private"));
	assert.deepEqual(Object.keys(task.agent()).sort(), ["edits", "limitSeconds", "renewals", "runs", "seconds"]);
	task.edit("next", "other.gd");
	task.trial({ ...state, latest: { ...latest, state: "failed" }, stale: true });
	assert.equal(read().events[1].revision, "draft49");
	task.trial({ enabled: false, remaining: 0, visuals: false });
	assert(!read().events.some((e) => e.kind === "test"));
	assert.equal(read().runs, 1);
	task.reset("empty");
	assert.deepEqual(read().events, [{ kind: "reset", elapsed: 0, revision: "empty" }]);
	assert.equal(read().edits, 51);
});

test("a clock rollback cannot extend the actual session beyond 45 minutes", async () => {
	let wall = 0,
		real = 0;
	const task = taskRun(
		() => {},
		() => wall,
		() => real,
	);
	const snapshot = () => task.snapshot("revision", []);
	const renew = () =>
		task.renew(
			snapshot().epoch,
			"revision",
			() => true,
			async () => true,
			() => {},
		);
	wall = real = 14 * minute;
	assert(await renew());
	wall = 20 * minute;
	real = 28 * minute;
	assert.equal(snapshot().remainingMs, minute);
	assert(await renew());
	wall = 34 * minute;
	real = 42 * minute;
	assert(await renew());
	assert.equal(snapshot().remainingMs, 3 * minute);
	assert.equal(snapshot().limitMs, 3 * minute);
	wall = 37 * minute;
	real = 45 * minute;
	assert.equal(snapshot().remainingMs, 0);
	assert.equal(task.expires, 0);
	assert(!(await renew()));
});

test("a single window cannot be resurrected after a backward wall-clock step", async () => {
	let wall = 0,
		real = 0;
	const task = taskRun(
		() => {},
		() => wall,
		() => real,
	);
	const { epoch } = task.snapshot("revision", []);
	wall = 8 * minute;
	real = 15 * minute;
	assert.equal(task.agent().seconds, 0);
	assert.equal(task.expires, 0);
	assert(
		!(await task.renew(
			epoch,
			"revision",
			() => true,
			async () => true,
			() => assert.fail(),
		)),
	);
});

test("every positive grant needs the current consent token, including the initial grant", () => {
	const { read, task } = fixture();
	for (let i = 0; i < 4; i++) {
		const prior = read();
		assert(!task.permits(undefined));
		assert(task.permits(prior.window));
		task.rotate();
		assert(!task.permits(prior.window));
		assert.notEqual(prior.epoch, read().epoch);
	}
});
