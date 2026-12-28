import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, copyFileSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

import { readFrame, sharedFrame } from "../roam/context.ts";
import { planRows } from "../roam/hierarchy.ts";
import { sceneFeed } from "../roam/outline.ts";
import { quote } from "../roam/protocol.ts";

function inspectFixtures(example) {
	mkdirSync(".cache", { recursive: true });
	const dir = mkdtempSync(resolve(".cache/fix-tree-"));
	const godot =
		process.env.GODOT_BIN ??
		(process.platform === "win32"
			? "C:/Program Files (x86)/Godot/Godot 4.7.exe"
			: process.platform === "darwin"
				? "/Applications/Godot.app/Contents/MacOS/Godot"
				: "godot");
	try {
		cpSync("test/scenes", dir, {
			recursive: true,
			filter: (p) => !p.endsWith(".godot") || p.endsWith("project.godot"),
		});
		copyFileSync("bridge/scene_probe.gd", join(dir, "scene_probe.gd"));
		cpSync("bridge", join(dir, "__studio"), { recursive: true });
		for(const file of ["move_gizmo.gd","position_tool.gd","property_values.gd","tint_value.gd","change_book.gd"]) copyFileSync(join("godot/__studio",file),join(dir,"__studio",file));
		copyFileSync("test/headless_lens.gd", join(dir, "mock.gd"));
		if (example) copyFileSync("test/tree_cases.gd", join(dir, "reader.gd"));
		const args = [
			"--headless",
			"--audio-driver",
			"Dummy",
			"--path",
			dir,
			"--script",
			"res://reader.gd",
			"--quit-after",
			"120",
		];
		if (example) args.push("--", example);
		const result = spawnSync(godot, args, { encoding: "utf8", timeout: 15000, windowsHide: true });
		if (result.error) throw result.error;
		const log = result.stderr + "\n" + result.stdout;
		if (!example) writeFileSync(".cache/scene.log", log);
		if (result.status !== 0 || /SCRIPT ERROR|ERROR:/.test(log)) throw Error(log.slice(0, 1300));
		const data = result.stdout
			.split(/\r?\n/)
			.filter((l) => l.startsWith("STUDIO_PROBE "))
			.map((l) => JSON.parse(l.slice(13)));
		if (example) return data;
		assert.equal(data.length, 2);
		writeFileSync(".cache/scene-snapshots.json", JSON.stringify(data, null, 2) + "\n");
		return data;
	} finally {
		rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
	}
}
const [map, station] = inspectFixtures();
test("native Godot discovers 2D scene hierarchy, scripts and composed transforms", () => {
	const n = map.snapshot.nodes.find((n) => n.name === "TideSwitch");
	assert.equal(n.parent, "/root/Harbor/Dock");
	assert.equal(n.script, "res://switch.gd");
	assert.equal(n.scene, "res://map.tscn");
	assert.deepEqual(n.local, [40, 20]);
	assert.deepEqual(n.world, [160, 100]);
	assert.equal(map.picks[0].node.instance, n.instance);
	assert.equal(map.picks[1].status, "ambiguous_2d");
	assert.equal(map.picks[2].status, "empty");
});
test("root signal links omit nameless engine callbacks, not declared signals", () => {
	assert.deepEqual(map.snapshot.nodes[0].links, []);
	assert.deepEqual(map.snapshot.nodes.find((node) => node.name === "TideSwitch").links, ["tide_changed"]);
});
test("UI covers a 3D object; another click hits the actual 3D physics body", () => {
	assert.equal(station.picks[0].layer, "ui");
	assert.equal(station.picks[0].node.path, "/root/Station/HUD/Status");
	assert.deepEqual(station.picks[0].node.size, [112, 60]);
	assert.equal(station.picks[1].layer, "3d");
	assert.equal(station.picks[1].node.path, "/root/Station/Deck/RightConsole");
	assert.deepEqual(station.picks[1].node.world, [2, 0, 0]);
	assert.equal(station.picks[2].status, "empty");
	assert.equal(station.picks[3].layer, "3d");
	assert.equal(station.picks[3].node.path, "/root/Station/Deck/LeftConsole");
	assert.deepEqual(station.picks[3].node.world, [0, 0, 0]);
});
test("instances keep distinct IDs and owner paths despite sharing scene resources", () => {
	const shells = station.snapshot.nodes.filter((n) => n.name === "Shell");
	assert.equal(shells.length, 2);
	for (const shell of shells) {
		assert.equal(shell.scene, "res://console.tscn");
		assert.equal(shell.within_scene, "Shell");
		assert.equal(shell.owner, shell.instance_root);
	}
	assert.notEqual(shells[0].instance, shells[1].instance);
	assert.notEqual(shells[0].instance_root, shells[1].instance_root);
	assert.notEqual(map.snapshot.run, station.snapshot.run);
	assert.equal(station.snapshot.truncated, false);
});

for (const label of ["old_run", "stale_edit", "cross_axis", "conflict", "runtime", "order", "small","exact","branch","rename","stale_revision","stale_path","reorder","reparent","poll","replace","undo_id","page","bounded_quote","partial","offscreen_peer","clock","custom_clock"]) {
	test("real Lens in 2D and 3D: " + label, () => {
		for (const result of [map, station]) assert.equal(result.lens[label], true, JSON.stringify(result.lens));
	});
}
test("inspect camera is retired when replacing a 3D scene with a 2D scene", () =>
	assert.equal(station.lens.new_camera, true));

function replay(example) {
	const feed = sceneFeed("test");
	const updates = [];
	for (const packet of inspectFixtures(example)) {
		const update = feed({ channel: "studio.1", ...packet });
		if (packet.outline.kind === "chunk") continue;
		assert(update, `dropped ${packet.outline.kind} at seq ${packet.outline.seq}`);
		assert(!update.error && !update.sync, JSON.stringify(update));
		updates.push(update);
	}
	return updates;
}

test("all old commands are rejected across reset; only fresh Inspect pauses the new run", () => {
	const updates = replay("reset");
	const runs = Map.groupBy(updates, ({ state, quote }) => (state ?? quote).run);
	assert.equal(runs.size, 4);
	const [initial, harbor, reset, repeated] = runs.values();
	assert.equal(initial.at(-1).state.mode, "play");
	const [gap, freshPause, selected, captured, edit, playing, inspect, undo] = harbor;
    assert.equal(gap.state.mode,"play");
    assert.equal(freshPause.state.mode,"inspect");
	const links = ["/root/Harbor/Dock/TideSwitch.tide_changed → set_visible"];
	assert.deepEqual(selected.state.items[0].links, links);
	assert.deepEqual(captured.quote.items[0].links, links);
	assert.match(quote(captured.quote, captured.quote.items[0]), /tide_changed → set_visible$/);
	for (const { state } of [edit, playing, inspect]) {
		assert.equal(state.undo, true);
		assert.equal(state.items[0].position[0], 50);
	}
	assert.equal(undo.state.items[0].position[0], 0);
	assert.equal(undo.state.undo, false);
	assert.equal(harbor.at(-1).state.undo, true);

	// Stale commands emit nothing. Only the fresh Inspect, a fresh
	// selection and a fresh Play may follow the reset itself.
	assert.deepEqual(reset.map(({ state }) => state.mode), ["play", "inspect", "inspect", "play"]);
	assert.equal(reset[0].state.selected, "");
	assert.equal(reset[0].state.undo, false);
	assert.equal(reset.at(-1).state.items[0].position[0], 0);
	assert.deepEqual(repeated.map(({ state }) => state.mode), ["play"]);
});

test("SpinBox editor and arrows stay in the public tree; the next selection still works", () => {
	const updates = replay("spin");
	assert.equal(updates.length, 5);
	for (const { state, view } of updates.slice(1, 4)) {
		assert.equal(state.status, "hit");
		assert.equal(state.items[0].path, "/root/World/Count");
		assert.equal(view.tree.ids.size, 3);
	}
	const { state, view } = updates.at(-1);
	assert.equal(state.items[0].path, "/root/World/Count/Public");
	assert.equal(view.tree.ids.get(state.selected).slot, 0);
});

test("nested PackedScene quotes survive decoding in both directions without repeating family as peers", () => {
	const updates = replay("nested");
	assert.equal(updates.length, 5);
	const [, outer, outerQuote, inner, innerQuote] = updates;
	for (const [selection, response, relative, relation] of [
		[outer, outerQuote, inner.state.selected, "child"],
		[inner, innerQuote, outer.state.selected, "parent"],
	]) {
		assert.equal(selection.quote, undefined);
		assert.equal(selection.state.items.length, 1);
		const captured = response.quote;
		assert.equal(captured.selected, selection.state.selected);
		const item = captured.items[0];
		assert(quote(captured, item).includes(item.path));
		const frame = readFrame(sharedFrame(captured, item));
		assert(frame);
		assert.equal(frame.nodes.find((n) => n.id === relative)?.relation, relation);
		assert.deepEqual(
			frame.nodes.filter((n) => n.relation === "peer").map((n) => n.path),
			["/root/World/Other"],
		);
	}
});

test("indexed 81-node scene follows set_script during Play and removal in paused Inspect", () => {
	const updates = replay("script");
	const transition = updates.findIndex((update) => update.state.mode === "play");
	const [selected, play, inspect, indexed, poll] = updates.slice(transition - 1);
	assert.equal(selected.view.catalog.ids.size, 81);
	assert.equal(play.state.mode, "play");
	assert.equal(play.view.catalog, selected.view.catalog);
	assert.equal(inspect.state.mode, "inspect");
	assert.equal(inspect.state.items[0].script, "res://switch.gd");
	const id = inspect.state.selected;
	assert.equal(inspect.view.indexed, false);
	assert.equal(inspect.view.catalog, undefined);
	assert.equal(inspect.view.rev, play.view.rev + 1);
	assert.equal(indexed.view.catalog.ids.get(id).script, "res://switch.gd");
	const hidden = [...indexed.view.catalog.ids.values()].find((n) => n.name === "Offscreen");
	assert(!indexed.view.tree.ids.has(hidden.id));
	const matches = planRows(indexed.view.catalog, new Set(), "switch.gd");
	assert(matches.positions.has(id));
	assert(matches.positions.has(hidden.id));
	assert.equal(poll.state.items[0].script, "");
	assert.equal(poll.view.tree.ids.get(id).script, "");
	const remaining = planRows(poll.view.catalog, new Set(), "switch.gd");
	assert(!remaining.positions.has(id));
	assert(remaining.positions.has(hidden.id));
	assert.equal(poll.view.rev, inspect.view.rev);
});
