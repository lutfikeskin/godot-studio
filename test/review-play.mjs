// Extra scenario only: the exact mismatched-UID reproduction and its repair.
// Keep the ordinary five-file Beacon and Orbit scenarios independent.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { inflateRawSync } from "node:zlib";
const run = promisify(execFile);
const oldUID = "uid://bvy1wirh5trte",
	newUID = "uid://byq102mfaxq4h";

export function withReviewFixtures(mission) {
	return [
		{ ...mission[0], body: mission[0].body + '\nfunc _ready() -> void:\n    push_warning("No errors detected")\n' },
		...mission.slice(1),
		{
			mode: "file",
			key: "original.tscn",
			body: '[gd_scene format=3 uid="' + oldUID + '"]\n[node name="Pilot" type="Node2D"]\n',
		},
	];
}

export async function verifyMismatch({ at, ref, c, revision, plan, summary, parse }) {
	const stage = async (edit) => {
		revision = parse(await ref.stage({ at, edit: { ...edit, revision } }, c)).revision;
	};
	const replace = (key, before, after) => stage({ key, mode: "replace", body: JSON.stringify({ before, after }) });
	await stage({
		mode: "scene",
		key: "main.tscn",
		body: JSON.stringify([
			{
				op: "add",
				name: "Count",
				parent: ".",
				type: "SpinBox",
				props: { offset_left: "72.0", offset_top: "90.0", offset_right: "280.0", offset_bottom: "144.0" },
			},
		]),
	});
	await replace("pilot.tscn", "[gd_scene ", '[gd_scene uid="' + newUID + '" ');
	await replace("main.tscn", 'path="res://pilot.tscn"', 'uid="' + oldUID + '" path="res://pilot.tscn"');
	for (const reply of [
		await ref.playtest({ at, edit: { revision, plan } }, c),
		await ref.submit({ at, edit: { revision, summary } }, c),
	]) {
		assert(reply.available);
		assert.match(JSON.parse(reply.data).error, /UID\/path mismatch/);
	}
	const state = parse(await ref.project({ at, query: {} }, c));
	assert.equal(state.testing.remaining, 3);
	assert.match(state.uidIssue, /UID\/path mismatch/);
	await replace("main.tscn", oldUID, newUID);
	assert.equal(parse(await ref.project({ at, query: {} }, c)).uidIssue, undefined);
	console.log("PASS R01 stale UID blocked before play or submit; 3/3 runs available. Explicit UID repair.");
	return revision;
}

// No editor metadata from the original project. Only decompress the expected
// flat source files, then import in Godot and drive the same right-arrow hold.
export async function verifyExport(data, installed, dir) {
	const out = join(dir, "clean-export");
	mkdirSync(out);
	const keys = new Set(Object.keys(installed));
	let pos = 0;
	while (data.readUInt32LE(pos) === 0x04034b50) {
		const size = data.readUInt32LE(pos + 18),
			n = data.readUInt16LE(pos + 26);
		const key = data.toString("utf8", pos + 30, pos + 30 + n);
		assert(/^[\w-]+\.(tscn|gd|godot)$/.test(key) && keys.delete(key), key);
		pos += 30 + n;
		const raw = inflateRawSync(data.subarray(pos, pos + size));
		assert.equal(raw.toString(), installed[key]);
		writeFileSync(join(out, key), raw, { flag: "wx" });
		pos += size;
	}
	assert.equal(keys.size, 0);
	const godot =
		process.env.GODOT_BIN ??
		(process.platform === "win32"
			? "C:/Program Files (x86)/Godot/Godot 4.7.exe"
			: process.platform === "darwin"
				? "/Applications/Godot.app/Contents/MacOS/Godot"
				: "godot");
	for (const args of [["--import"], ["--script", resolve("test/review-drive.gd")]]) {
		const { stdout, stderr } = await run(godot, ["--headless", "--audio-driver", "Dummy", "--path", out, ...args], {
			windowsHide: true,
			encoding: "utf8",
			timeout: 23000,
		});
		assert.doesNotMatch(stdout + stderr, /SCRIPT ERROR|ERROR:|invalid UID/i);
		if (args[0] === "--script") {
			assert.match(stdout, /ACTOR res:\/\/pilot\.tscn/);
			assert.match(stdout, /POSITION 600(?:\.0)? Victory true HUD BEACON[^\n]*Signal found!/);
			console.log(
				"PASS R01 fresh ZIP, native Godot 4, same 2150 ms right arrow:",
				stdout
					.split("\n")
					.filter((l) => /^(ACTOR|POSITION)/.test(l))
					.join(" ")
					.trim(),
			);
		}
	}
}
