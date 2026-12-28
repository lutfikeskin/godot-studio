import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const godot =
	process.env.GODOT_BIN ??
	(process.platform === "win32"
		? "C:/Program Files (x86)/Godot/Godot 4.7.exe"
		: process.platform === "darwin"
			? "/Applications/Godot.app/Contents/MacOS/Godot"
			: "godot");
for (const [kind, proof] of [
	["move", "MOVE_OK"],
	["gizmo", "GIZMO_OK"],
	["camera", "CAMERA_OK"],
	["inspector", "INSPECTOR_OK"],
	["properties", "PROPERTIES_OK"],
	["changes", "CHANGES_OK"],
	["tint", "TINT_OK"],
]) {
	test("Godot Inspect: " + kind + " geometry and safety checks", () => {
		mkdirSync(".cache", { recursive: true });
		const dir = mkdtempSync(resolve(".cache/handles-"));
		try {
			mkdirSync(join(dir, "__studio"));
			for (const script of ["position_tool.gd", "move_gizmo.gd", "property_values.gd", "tint_value.gd", "change_book.gd"])
				copyFileSync(join("godot/__studio", script), join(dir, "__studio", script));
			if (kind === "camera" || kind === "properties" || kind === "changes") {
				for (const script of ["lens.gd", "scene_probe.gd", "outline.gd"])
					copyFileSync(join("bridge", script), join(dir, "__studio", script));
				copyFileSync("test/headless_lens.gd", join(dir, "headless_lens.gd"));
			}
			writeFileSync(
				join(dir, "project.godot"),
				"config_version=5\n[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=360\n",
			);
			copyFileSync("test/" + kind + "_cases.gd", join(dir, "check.gd"));
			const result = spawnSync(
				godot,
				[
					"--headless",
					"--audio-driver",
					"Dummy",
					"--path",
					dir,
					"--script",
					"res://check.gd",
					"--quit-after",
					"240",
				],
				{ encoding: "utf8", timeout: 15000, windowsHide: true },
			);
			if (result.error) throw result.error;
			const log = result.stderr + result.stdout;
			assert.equal(result.status, 0, log);
			assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/);
			assert(log.split(/\r?\n/).includes(proof), log);
		} finally {
			rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
		}
	});
}
