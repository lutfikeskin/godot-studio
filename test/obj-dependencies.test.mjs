import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createProject, dependencies, projectPack } from "../roam/library.ts";
import { capture, workbench } from "../roam/workbench.ts";
import { localizeIssue } from "../roam/issues.ts";
import { checkResources, headerUid } from "../roam/resource-ids.ts";
import { key, crystal } from "./obj-sample.mjs";

const main = "main.tscn";
const root = "[gd_scene format=3]\n";
const nodes = '[node name="Game" type="Node3D"]\n[node name="Crystal" type="MeshInstance3D" parent="."]\n';
const examples = [
	root + '[ ext_resource type="Mesh" path="res://Crystal.obj" id="1"]\n' + nodes + 'mesh = ExtResource("1")\n',
	root + nodes + 'mesh = Resource("res://Crystal.obj")\n',
	root + nodes + 'mesh = Resource (\n  "res://Crystal.obj"\n)\n',
];
test("native spaced tags and inline Resource literals require saved model consent and stay in the correct closure", async (t) => {
	await mkdir(".cache", { recursive: true });
	const dir = await mkdtemp(resolve(".cache/model-refs-"));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
	const { folder } = await createProject(dir, "Shelf", "b3");
	await writeFile(join(folder, key), crystal());
	const s = await capture(folder, main);
	assert(!s.models.size);
	for (const body of examples) {
		const w = workbench(s);
		const error = w.stage({ key: main, body, mode: "file", revision: w.revision() }).error;
		assert.match(error, /OBJ dependency outside/);
		assert.deepEqual([...dependencies("scenes/game.tscn", body)], [key]);
		await writeFile(join(folder, main), body);
		const saved = await capture(folder, main);
		assert.deepEqual([...saved.models.keys()], [key]);
		const zip = await projectPack(folder, main, new Map());
		assert(zip.includes("Crystal.obj.import"));
	}
});
test("only genuine resource syntax can enroll a model; ambiguous escapes and malformed headers block packages", () => {
	const text = String.raw`; [ ext_resource path="res://private.obj" id="1"]
[node name="Root" type="Node"]
metadata/doc = "Resource(\"res://not.obj\")"
metadata/path = "[ ext_resource path=\"res://not.obj\"]"
metadata/links = [Resource("res://actual.obj"), ExtResource("1")]
; Resource("res://private.obj")
`;
	assert.deepEqual([...dependencies(main, text)], ["actual.obj"]);
	assert.equal(headerUid('[ gd_scene format=3 uid="uid://shape"]'), "uid://shape");
	for (const body of [
		'[gd_scene format=3 uid="uid://"]',
		'[gd_scene format=3\n uid="uid://abc"]',
		'[ext_resource\n path="res://Crystal.obj" id="1"]',
		'mesh = Resource("res://\\u0041.obj")',
		'mesh = Resource("relative.obj")',
	]) {
		assert.match(checkResources(new Map([[main, body]]), main).issue, /Unsupported/);
	}
});
test("UID conflict messages retain the literal media paths while localizing", () => {
	for (const suffix of ["OBJ", "PNG", "wav"]) {
		const path = "shapes/öğe." + suffix;
		const text =
			'[gd_scene format=3 uid="uid://fin1"]\n[ ext_resource uid="uid://fin1" path="res://' + path + '" id="1"]';
		const { issue } = checkResources(new Map([[main, text]]), main);
		assert.match(issue, /UID\/path mismatch/);
		assert(localizeIssue(issue, "tr").startsWith("UID ile yol eşleşmiyor: " + main + " → " + path));
	}
});
