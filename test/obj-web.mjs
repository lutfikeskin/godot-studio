// Compare two real WebGL renders of an original tetrahedron. Only the control
// uses native import. The preview must use the production validator and packer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "../scripts/browser.mjs";
import { mountWeb } from "../roam/library.ts";
import { assess } from "../roam/test-plan.ts";
import { openTrial, play } from "./web-trial.mjs";

const shape = `o Token
v -1 -0.75 0
v 1 -0.75 0
v 0 1 0
v 0 0 -0.75
vn 0 0 1
vn 0 -0.70710678 -0.70710678
vn 0.72414 0.41379 -0.55172
vn -0.72414 0.41379 -0.55172
f 1//1 2//1 3//1
f 1//2 4//2 2//2
f 2//3 4//3 3//3
f 3//4 4//4 1//4
`;
const game = `[gd_scene format=3]
[ext_resource type="Mesh" path="res://Token.obj" id="obj"]
[ext_resource type="Script" path="res://game.gd" id="code"]
[sub_resource type="StandardMaterial3D" id="color"]
roughness = 1.0
albedo_color = Color(0.12549,0.81961,0.53333,1)
[node name="Table" type="Node3D"]
script = ExtResource("code")
[node name="Token" type="MeshInstance3D" parent="."]
mesh = ExtResource("obj")
material_override = SubResource("color")
[node name="Light" type="DirectionalLight3D" parent="."]
rotation = Vector3(-0.4,0.3,0)
[node name="Camera" type="Camera3D" parent="."]
position = Vector3(0,0,3)
projection = 1
size = 3.6
[node name="Report" type="Label" parent="."]
`;
const script = `extends Node3D
func _ready():
    var m := $Token.mesh as ArrayMesh
    $Report.text = "%s %d %d %s" % [m.get_class(),m.get_surface_count(),m.get_faces().size()/3,m.get_aabb().size]
    if not OS.has_feature("web"):
        print($Report.text)
        get_tree().quit(ResourceSaver.save(m,"res://control.tres"))
`;
const measurement = "ArrayMesh 1 4 (2.0, 1.75, 0.75)";

function nativeControl(t) {
	const home = mkdtempSync(join(tmpdir(), "obj-render-"));
	t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
	const dir = join(home, "fixture");
	mkdirSync(dir);
	const env = { ...process.env };
	for (const key of [
		"HOME",
		"USERPROFILE",
		"APPDATA",
		"LOCALAPPDATA",
		"XDG_CONFIG_HOME",
		"XDG_CACHE_HOME",
		"XDG_DATA_HOME",
		"TEMP",
		"TMP",
		"TMPDIR",
	])
		env[key] = home;
	const bin =
		env.GODOT_BIN ?? (env["ProgramFiles(x86)"] ? join(env["ProgramFiles(x86)"], "Godot", "Godot 4.7.exe") : "godot");
	for (const [file, data] of Object.entries({
		"Token.obj": shape,
		"game.tscn": game,
		"game.gd": script,
		"project.godot": 'config_version=5\n[application]\nrun/main_scene="res://game.tscn"\n',
	}))
		writeFileSync(join(dir, file), data);
	for (const action of [["--import"], ["--quit-after", "10"]]) {
		const r = spawnSync(
			bin,
			["--headless", "--audio-driver", "Dummy", "--log-file", join(home, "godot.log"), "--path", dir, ...action],
			{ cwd: dir, env, encoding: "utf8", windowsHide: true, timeout: 30000 },
		);
		if (r.error) throw r.error;
		assert.equal(r.status, 0, r.stderr);
		assert.doesNotMatch(r.stderr + r.stdout, /ERROR:/);
		if (action.length === 2) assert(r.stdout.includes(measurement));
	}
	return readFileSync(join(dir, "control.tres"));
}

async function render(browser, control) {
	const page = await browser.newPage();
	const base = new Map([
		["game.tscn", Buffer.from(game)],
		["game.gd", Buffer.from(script)],
	]);
	const models = new Map();
	if (control) {
		base.set(
			"Token.obj.import",
			Buffer.from('[remap]\nimporter="wavefront_obj"\ntype="Mesh"\npath="res://.godot/imported/token.tres"\n'),
		);
		base.set(".godot/imported/token.tres", control);
	} else models.set("Token.obj", Buffer.from(shape));
	const zip = mountWeb(
		base,
		"game.tscn",
		new Map([["display", ["window/size/viewport_width=640", "window/size/viewport_height=360"]]]),
		new Map([["playtest.gd", readFileSync("bridge/playtest.gd")]]),
		"playtest",
		new Map(),
		new Map(),
		models,
	);
	try {
		await openTrial(page, zip);
		const steps = [
			{ op: "wait", ms: 100 },
			{ op: "check", path: "Report", property: "text", cmp: "eq", value: measurement, ms: 400 },
		];
		const result = await page.evaluate(play, { steps, frames: [1], includePixels: true });
		assert.deepEqual(result.diagnostics, []);
		assert.equal(assess(steps, result.observations), "passed");
		assert.equal(result.captures.length, 1);
		return Buffer.from(result.captures[0].rgb, "base64");
	} finally {
		await page.close();
	}
}

test("generated WebGL ArrayMesh matches a native OBJ control: winding, normals, dimensions and lit silhouette", async (t) => {
	const native = nativeControl(t);
	const browser = await launch();
	t.after(() => browser.close());
	const original = await render(browser, native),
		preview = await render(browser);
	function hit(rgb, i) {
		return rgb[i] < 75 && rgb[i + 1] > 170 && rgb[i + 2] > 80 && rgb[i + 2] < 180;
	}
	let area = 0,
		delta = 0,
		peak = 0;
	for (let i = 0; i < original.length; i += 3) {
		const expected = hit(original, i);
		if (expected) area++;
		if (expected !== hit(preview, i)) delta++;
		else if (expected) for (let k = 0; k < 3; k++) peak = Math.max(peak, Math.abs(original[i + k] - preview[i + k]));
	}
	const center = (180 * 640 + 320) * 3;
	console.log({ area, delta, peak, center: [...preview.subarray(center, center + 3)] });
	assert(hit(original, center) && hit(preview, center));
	assert(Math.abs(area - 17500) <= 200 && delta <= 100 && peak <= 4);
});
