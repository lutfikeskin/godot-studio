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

test("Godot Inspect: position-only placement in the current root's local space", () => {
	mkdirSync(".cache", { recursive: true });
	const dir = mkdtempSync(resolve(".cache/drop-engine-"));
	try {
		mkdirSync(join(dir, "__studio"));
		for (const script of ["position_tool.gd", "move_gizmo.gd", "property_values.gd", "tint_value.gd", "change_book.gd"])
			copyFileSync(join("godot/__studio", script), join(dir, "__studio", script));
		for (const script of ["lens.gd", "scene_probe.gd", "outline.gd"])
			copyFileSync(join("bridge", script), join(dir, "__studio", script));
		for (const script of ["headless_lens.gd", "drop_cases.gd"]) copyFileSync(join("test", script), join(dir, script));
		// Match the canvas_items / keep stretch policy used by mountWeb.
		writeFileSync(
			join(dir, "project.godot"),
			`config_version=5
[display]
window/size/viewport_width=640
window/size/viewport_height=360
window/stretch/mode="canvas_items"
window/stretch/aspect="keep"
[rendering]
renderer/rendering_method="gl_compatibility"
`,
		);
		const result = spawnSync(
			godot,
			[
				"--headless",
				"--audio-driver",
				"Dummy",
				"--path",
				dir,
				"--log-file",
				join(dir, "godot.log"),
				"--script",
				"res://drop_cases.gd",
				"--quit-after",
				"240",
			],
			{
				encoding: "utf8",
				timeout: 15000,
				windowsHide: true,
				env: { ...process.env, APPDATA: dir, LOCALAPPDATA: dir, HOME: dir, XDG_DATA_HOME: dir },
			},
		);
		if (result.error) throw result.error;
		const log = result.stderr + result.stdout;
		assert.equal(result.status, 0, log);
		assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/);
		assert(log.split(/\r?\n/).includes("DROP_OK"), log);
	} finally {
		rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
	}
});
