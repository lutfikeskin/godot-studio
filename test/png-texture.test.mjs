import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { pack } from "../roam/archive.ts";
import { mountTexture } from "../roam/png-texture.ts";

function chunk(name, body = Buffer.alloc(0)) {
	const data = Buffer.alloc(body.length + 12);
	data.writeUInt32BE(body.length);
	data.write(name, 4);
	body.copy(data, 8);
	data.writeUInt32BE(crc32(data.subarray(4, -4)), data.length - 4);
	return data;
}

// Different aspect ratios; the RGBA image includes zero, partial and full alpha.
function fixture(alpha) {
	const [width, height] = alpha ? [2, 3] : [3, 2];
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width);
	header.writeUInt32BE(height, 4);
	header[8] = 8;
	header[9] = alpha ? 6 : 2;
	const rows = [];
	for (let y = 0; y < height; y++) {
		rows.push(0); // No filter.
		for (let x = 0; x < width; x++) {
			rows.push(17 + x, 48 + y, 129);
			if (alpha) rows.push(85 * (x + y));
		}
	}
	const png = Buffer.concat([
		Buffer.from("89504e470d0a1a0a", "hex"),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(Buffer.from(rows))),
		chunk("IEND"),
	]);
	return { width, height, png };
}

test("only the lookup key contains the filename, even for remap injection strings", () => {
	// Deliberately go beyond the scanner's allowed names, in memory only.
	const key = 'art/[remap] ; ç"\npath="res://other.png';
	const files = new Map();
	mountTexture(files, key, fixture(true));
	assert.equal(files.size, 2);
	const path = [...files.keys()].find((name) => name.endsWith(".ctex"));
	assert.match(path, /^\.godot\/imported\/[a-f0-9]{64}\.ctex$/);
	assert.equal(
		files.get(`${key}.import`).toString(),
		`[remap]\nimporter="texture"\ntype="CompressedTexture2D"\npath="res://${path}"\n`,
	);
});

test("deterministic GST2 with a single tagged PNG, no raw source entry or GPU-specific encoding", () => {
	for (const alpha of [false, true]) {
		const files = new Map();
		const { png } = fixture(alpha);
		mountTexture(files, "tile.png", fixture(alpha));
		const [path] = [...files.keys()].filter((key) => key.endsWith(".ctex"));
		const gst = files.get(path);
		assert.equal(gst.toString("ascii", 0, 4), "GST2");
		assert.equal(gst.readUInt32LE(4), 1);
		assert.equal(gst.readUInt32LE(16), 0);
		assert.equal(gst.readUInt32LE(36), 1);
		assert.equal(gst.readUInt32LE(44), 0);
		assert.equal(gst.readUInt32LE(48), alpha ? 5 : 4);
		assert.equal(gst.readUInt32LE(52), png.length + 4);
		assert.equal(gst.toString("ascii", 56, 60), "PNG ");
		assert.ok(gst.subarray(60).equals(png));
		assert.ok(!files.has("tile.png"));
		const second = new Map();
		mountTexture(second, "tile.png", fixture(alpha));
		assert.ok(pack(files).equals(pack(second)));
	}
});

const project = `config_version=5
[application]
config/name="Texture Fixture"
run/main_scene="res://test.tscn"
[rendering]
renderer/rendering_method="gl_compatibility"
`;
const scene = `[gd_scene format=3]
[ext_resource type="Script" path="res://test.gd" id="1"]
[ext_resource type="Texture2D" path="res://a/tile.png" id="2"]
[ext_resource type="Texture2D" path="res://b/tile.png" id="3"]
[node name="Root" type="Node"]
script = ExtResource("1")
[node name="Flat" type="Sprite2D" parent="."]
texture = ExtResource("2")
[node name="Spatial" type="Sprite3D" parent="."]
texture = ExtResource("3")
`;
// Headless Godot exposes the decoded image but cannot verify rendered pixels.
const script = `extends Node
func verify(texture: Texture2D, width: int, height: int, alpha: bool) -> bool:
    if not texture is CompressedTexture2D or texture.get_size() != Vector2(width, height):
        return false
    var image := texture.get_image()
    if not image or image.get_size() != Vector2i(width, height) or image.has_mipmaps():
        return false
    if image.get_format() != (Image.FORMAT_RGBA8 if alpha else Image.FORMAT_RGB8):
        return false
    for y in height:
        for x in width:
            var expected := Color8(17 + x, 48 + y, 129, 85 * (x + y) if alpha else 255)
            if not image.get_pixel(x, y).is_equal_approx(expected):
                return false
    return true

func _ready():
    if verify($Flat.texture, 3, 2, false) and verify($Spatial.texture, 2, 3, true):
        print("Textures decoded exactly")
    get_tree().quit()
`;

test("Godot --main-pack loads RGB on Sprite2D and RGBA on Sprite3D from only the synthetic remaps and textures", (t) => {
	const files = new Map([
		["project.godot", Buffer.from(project)],
		["test.tscn", Buffer.from(scene)],
		["test.gd", Buffer.from(script)],
	]);
	mountTexture(files, "a/tile.png", fixture(false));
	mountTexture(files, "b/tile.png", fixture(true));
	assert.equal(files.size, 7);

	const godot =
		process.env.GODOT_BIN ??
		(process.platform === "win32"
			? "C:/Program Files (x86)/Godot/Godot 4.7.exe"
			: process.platform === "darwin"
				? "/Applications/Godot.app/Contents/MacOS/Godot"
				: "godot");
	mkdirSync(".cache", { recursive: true });
	const cwd = mkdtempSync(resolve(".cache/pngtex-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }));
	const env = { ...process.env };
	for (const name of [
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
	]) {
		env[name] = join(cwd, name);
		mkdirSync(env[name]);
	}
	const zip = join(cwd, "preview.zip");
	writeFileSync(zip, pack(files));
	const result = spawnSync(
		godot,
		["--headless", "--main-pack", zip, "--log-file", join(cwd, "runtime.log"), "--quit-after", "5"],
		{ cwd, env, encoding: "utf8", timeout: 15000, windowsHide: true },
	);
	if (result.error) throw result.error;
	const log = result.stdout + result.stderr;
	assert.equal(result.status, 0, log);
	assert.doesNotMatch(log, /ERROR:/);
	assert.match(result.stdout, /^Textures decoded exactly$/m);
});
