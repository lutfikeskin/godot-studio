// Build a test-only .pck and substitute it in a disposable browser, never
// modifying the real demo package or the installed plugin.
import { spawnSync } from "node:child_process";
import { cpSync, copyFileSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { resolve, join } from "node:path";
export function buildMeteredPack() {
	const godot = process.env.GODOT_BIN || "C:/Program Files (x86)/Godot/Godot 4.7.exe";
	const tmp = mkdtempSync(resolve(".cache/meter-"));
	try {
		const src = join(tmp, "fixture");
		cpSync("godot", src, { recursive: true, filter: (p) => !p.endsWith(".godot") || p.endsWith("project.godot") });
		const config = join(src, "project.godot");
		writeFileSync(config, readFileSync(config, "utf8") + '\n[autoload]\nLabMark="*res://marker.gd"\n');
		copyFileSync("lab/marker.gd", join(src, "marker.gd"));
		const preset = join(src, "export_presets.cfg");
		const target = resolve(".cache/web_nothreads_release.zip").replaceAll("\\", "/");
		writeFileSync(
			preset,
			readFileSync(preset, "utf8").replace(
				'custom_template/release=""',
				'custom_template/release="' + target + '"',
			),
		);
		const file = join(tmp, "test.pck");
		for (const args of [
			["--editor", "--import"],
			["--export-pack", "Web", file],
		]) {
			const r = spawnSync(godot, ["--headless", "--path", src, ...args], {
				encoding: "utf8",
				timeout: 45000,
				windowsHide: true,
			});
			if (r.status !== 0 || /SCRIPT ERROR|ERROR:/.test(r.stderr))
				throw Error(r.error?.message ?? r.stderr.slice(-900));
		}
		return readFileSync(file);
	} finally {
		rmSync(tmp, { force: true, recursive: true });
	}
}
