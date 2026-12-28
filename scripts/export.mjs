// Use only the single-threaded Web template from the matching official build.
// Never installs templates or exports from an existing user project.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync, mkdtempSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleStudio } from "./standalone.mjs";
import { adaptLoader } from "./web-loader.mjs";
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const godot =
	process.env.GODOT_BIN ??
	(process.platform === "win32"
		? "C:/Program Files (x86)/Godot/Godot 4.7.exe"
		: process.platform === "darwin"
			? "/Applications/Godot.app/Contents/MacOS/Godot"
			: "godot");
const version = spawnSync(godot, ["--headless", "--version"], { encoding: "utf8", windowsHide: true });
if (!version.stdout?.trim().startsWith("4.7.2.stable"))
	throw Error("Set GODOT_BIN to a Godot 4.7.2 executable: " + (version.error?.message ?? version.stdout));
mkdirSync(".cache", { recursive: true });
mkdirSync("roam/dist", { recursive: true });
const target = resolve(".cache/web_nothreads_release.zip");
let zip;
if (!existsSync(target)) {
	const offset = 1053533745,
		length = 10221796;
	const url =
		"https://github.com/godotengine/godot-builds/releases/download/4.7.2-stable/Godot_v4.7.2-stable_export_templates.tpz";
	const response = await fetch(url, { headers: { Range: "bytes=" + offset + "-" + (offset + length + 300) } });
	if (response.status !== 206 || !response.headers.get("content-range")?.startsWith("bytes " + offset + "-")) {
		await response.body?.cancel();
		throw Error(
			"Range unavailable; extract templates/web_nothreads_release.zip from the official 4.7.2 TPZ into .cache/ manually.",
		);
	}
	const rec = Buffer.from(await response.arrayBuffer());
	const start = 30 + rec.readUInt16LE(26) + rec.readUInt16LE(28);
	zip = inflateRawSync(rec.subarray(start, start + length), { maxOutputLength: 10245903 });
} else zip = readFileSync(target);
if (
	createHash("sha256").update(zip).digest("hex") !==
	"d3ee2f08cef0cf3cf6678a6355a92a8db48ccdd35cbd2e8bfd5f0e8a0b4032a0"
)
	throw Error("Template hash mismatch");
if (!existsSync(target)) writeFileSync(target, zip);
const tmp = mkdtempSync(resolve(".cache/export-"));
try {
	const src = join(tmp, "project");
	cpSync("godot", src, { recursive: true, filter: (p) => !p.endsWith(".godot") || p.endsWith("project.godot") });
	const preset = join(src, "export_presets.cfg");
	writeFileSync(
		preset,
		readFileSync(preset, "utf8").replace(
			'custom_template/release=""',
			'custom_template/release="' + target.replaceAll("\\", "/") + '"',
		),
	);
	for (const args of [
		["--editor", "--import"],
		["--export-release", "Web", join(tmp, "stage.html")],
	]) {
		const r = spawnSync(godot, ["--headless", "--path", src, ...args], {
			encoding: "utf8",
			timeout: 60000,
			windowsHide: true,
		});
		if (r.status !== 0 || /SCRIPT ERROR|Parse Error|ERROR:/.test(r.stderr))
			throw Error(r.error?.message ?? r.stderr + "\n" + r.stdout.slice(-500));
	}
	for (const name of [
		"stage.js",
		"stage.wasm",
		"stage.pck",
		"stage.audio.worklet.js",
		"stage.audio.position.worklet.js",
	]) {
		if (existsSync(join(tmp, name))) cpSync(join(tmp, name), join("roam/dist", name));
	}
} finally {
	rmSync(tmp, { recursive: true, force: true });
}
adaptLoader("roam/dist/stage.js");
cpSync("frame", "roam/dist", { recursive: true });
cpSync("bridge","roam/dist/bridge",{recursive:true});
for (const file of ["move_gizmo.gd","position_tool.gd","property_values.gd","tint_value.gd","change_book.gd"]) cpSync(join("godot/__studio",file),join("roam/dist/bridge",file));
await bundleStudio();
console.log("Godot 4.7.2 web build ready.");
