import assert from "node:assert/strict";
import { test } from "node:test";
import { dependencies } from "../roam/library.ts";
import { resourceShelf } from "../roam/resource-cards.ts";
import { scriptDependencies } from "../roam/script-paths.ts";
import { hash, prepare } from "../roam/transaction.ts";

const owner = "actors/pilot.gd";
const scan = (text) => [...scriptDependencies(owner, text)];

test("runtime loads start at the project root; preload and extends start beside the script", () => {
	const script = [
		'\uFEFFextends "base.gd"',
		'const LOCAL = preload(r"cue.wav")',
		"const OTHER = preload(r'../fx/./tap.WaV')",
		'var a = load("cue.wav")',
		'var b = ResourceLoader.load("cue.wav")',
		"var c = ResourceLoader.load(r'fx/../Cue.WAV', 'AudioStream', ResourceLoader.CACHE_MODE_REUSE)",
		'var icon = load("art/icon.PNG")',
		'const BADGE = preload("badge.png")',
		'var script = load("base.gd")',
		'const LEVEL = preload("rooms/next.tscn")',
		'get_tree().change_scene_to_file("rooms/next.tscn")',
	].join("\r\n");
	const expected = [
		"actors/base.gd",
		"actors/cue.wav",
		"fx/tap.WaV",
		"cue.wav",
		"cue.wav",
		"Cue.WAV",
		"art/icon.PNG",
		"actors/badge.png",
		"base.gd",
		"actors/rooms/next.tscn",
		"rooms/next.tscn",
	];
	assert.deepEqual(scan(script), expected);
	for (const key of [owner, "actors/pilot.GD"]) assert.deepEqual([...dependencies(key, script)], expected);
});

test("absolute literals retain case, hash signs, percent signs and supported standalone assignments", () => {
	const text = `const CUE: String = "res://fx/100%.wav" # exact filename
const NEXT := r'res://FX/Çıt #1.WAV'; const ICON = "res://art/ok.PnG"
var scene = "res://stage.tscn"
const OTHER = "res://wheel.gd"
const STYLE = "res://style.tres"
const SHADER = "res://a.gdshader"
const INCLUDE = "res://b.gdshaderinc"
const LOCAL = "cue.wav"
const TEXT = "res://notes.txt"
const SAMPLE = "RES://ignored.wav"
const ABSOLUTE = preload("res://FX/../Fx/Hit.WAV")
var hit = load(r"res://100%.wav")`;
	assert.deepEqual(scan(text), [
		"fx/100%.wav",
		"FX/Çıt #1.WAV",
		"art/ok.PnG",
		"stage.tscn",
		"wheel.gd",
		"style.tres",
		"a.gdshader",
		"b.gdshaderinc",
		"Fx/Hit.WAV",
		"100%.wav",
	]);
});

test("multiline calls accept complete raw and triple literals, not quoted examples or comments", () => {
	const script = String.raw`## preload("res://comment.wav")
const DOC = """Example:
	load('res://quoted.wav') # ' "
"""
const EXAMPLE = r'''ResourceLoader.load("res://hidden.wav")'''
"""res://bare-doc.wav"""
const HINT = "escaped \"res://hint.wav\""
const NOTE = 'try preload("res://example.wav")'
print("try res://example.wav")
other.load("unrelated.wav")
not_preload("no.wav")
şload("no.wav")
var a = preload(
	# "ignore.wav" and no closing )
	r"""tap.wav""" # also ignore "res://never.wav"
)
var b = ResourceLoader.load(
	'''res://One.wav''' # don't end the call here
	, "AudioStream"
)
var c = load(
	"""Two.wav"""
)`;
	assert.deepEqual(scan(script), ["actors/tap.wav", "One.wav", "Two.wav"]);
});

test("grouped loader arguments and threaded ResourceLoader paths retain the native resolution base", () => {
	const script = `const ICON = preload(("res://icon.png"))
const CUE = preload(( # grouping and comments do not change the base
	(r"cue.wav")
))
var hit = load((("cue.wav")))
ResourceLoader.load_threaded_request("res://level.tscn")
ResourceLoader.load_threaded_request(("cue.wav"), "AudioStream", true)
ResourceLoader.load_threaded_get_status(r"cue.wav", progress)
ResourceLoader.load_threaded_get((("cue.wav")))
other.load_threaded_request("not-loaded.wav")`;
	assert.deepEqual(scan(script), ["icon.png", "actors/cue.wav", "cue.wav", "level.tscn", "cue.wav", "cue.wav", "cue.wav"]);
});

test("the conservative inventory includes whole absolute values in collections, returns and unknown calls", () => {
	const script = `const PATHS = ["res://icon.png"]
const CUE = """res://100%.wav"""
const TABLE = {
	"res://key.tres": [r'res://FX/Tap.WAV', {"child": ("res://actors/child.gd")}],
	"shader": '''res://shader.gdshader''',
	"clips": ["relative.wav", "res://notes.txt", "res://x.wav" + ext],
}
func scene_path():
	return (("res://level.tscn"))
func clip():
	return "res://a.wav" if enabled else "res://b.wav"
store("res://one.png", (("res://two.wav")))
other.load("res://custom.wav")
print("res://printed.wav")`;
	assert.deepEqual(scan(script), [
		"icon.png",
		"100%.wav",
		"key.tres",
		"FX/Tap.WAV",
		"actors/child.gd",
		"shader.gdshader",
		"level.tscn",
		"a.wav",
		"b.wav",
		"one.png",
		"two.wav",
		"custom.wav",
		"printed.wav",
	]);
});

test("parentheses cannot disguise concatenation or formatting inside arguments or collections", () => {
	const script = `const X = (("res://a.wav")) + ".txt"
const Y = prefix + ("res://b.wav")
const PATHS = [("res://x.wav") + ext, "res://%s.png" % key, ("res://{name}.gd").format(dict)]
const A = preload(("res://x.wav") + ext)
const B = preload(("res://b.png" + ext))
ResourceLoader.load_threaded_request((("res://%s.tscn")) % level)
return ("res://file.wav") + ext`;
	assert.deepEqual(scan(script), []);
});

test("computed path fragments never become dependencies, even at a line or comment boundary", () => {
	const script = String.raw`const X = "res://a.wav" + ".txt"
const Y = prefix + "res://b.wav"
const Z = "res://c.wav" \
	+ suffix
const FORMAT = "res://%s.wav" % name
const JOINED = preload("res://x.wav"+ext)
const RENAMED = preload(r'res://a.wav'.replace("a", "b"))
var a = load("res://x.wav" # literal fragment
	+ ext)
var b = ResourceLoader.load(
	"res://%s.wav"
	% name, "AudioStream")
var c = load("res://{name}.wav".format(params))
var d = load(prefix + "res://fragment.wav")
var e = load("res://real.wav").duplicate()`;
	assert.deepEqual(scan(script), ["real.wav"]);
});

test("only plain local resource keys are discovered; explicit unsupported imports stay unresolved", () => {
	const script = String.raw`load("user://save.wav")
load("/absolute.wav")
load("res:///absolute.wav")
load("res://escaped\u0020name.wav")
load("no_extension")
load("missing.svg")`;
	assert.deepEqual(scan(script), ["missing.svg"]);
});

test("single-script review does not confuse same-named local and root WAVs", () => {
	const before = 'const CUE = preload(r"cue.wav")';
	const text = `\uFEFFextends Node\r\n${before}\r\n`;
	const file = { key: owner, hash: hash(text) };
	const edit = (after) => prepare(file, "root", text, { before, after, summary: "Update cue", sha256: file.hash });
	assert(edit('var cue = load("res://actors/cue.wav")'));
	for (const after of [
		'var cue = load("cue.wav")',
		'var cue = ResourceLoader.load(r"cue.wav", "AudioStream")',
		'const CUE = "res://actors/Cue.wav"',
		'const CUE = preload("res://100%.wav")',
		'const CUE = preload(("res://private.png"))',
		'const PATHS = ["res://unapproved.wav"]',
		'var cue = ResourceLoader.load_threaded_request("res://other.tscn")',
	])
		assert.equal(edit(after), undefined, after);
});

test("the shelf follows the same script-relative and project-relative edges as packaging", () => {
	const text = `const A = preload(r"child.gd")
var b = ResourceLoader.load("child.gd")
var c = load("res://unused.gd" + ext)`;
	const files = new Map([[owner, Buffer.from(text)]]);
	for (const path of ["actors/child.gd", "child.gd", "unused.gd"]) files.set(path, Buffer.from("extends Node"));
	const card = resourceShelf(files, "").cards.find((c) => c.key === owner);
	assert.deepEqual(card.links, ["actors/child.gd", "child.gd"]);
});

test("long comments, excessive path traversals and an unterminated triple string stay bounded", () => {
	const comments = '# "res://hidden.wav"\n'.repeat(20000);
	const excessive = `load("res://${"a/../".repeat(20000)}unrelated.wav")`;
	const unfinished = `"""${"\\".repeat(200000)}${'load("res://example.wav")'.repeat(10000)}`;
	const grouped = `${"(".repeat(30000)}"hit.wav"${")".repeat(30000)}`;
	assert.deepEqual(scan(`${excessive}\npreload(\n${comments}${grouped}\n)\n${unfinished}`), ["actors/hit.wav"]);
});
