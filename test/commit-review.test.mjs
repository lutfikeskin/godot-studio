import assert from "node:assert/strict";
import { mkdirSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileVersion } from "../roam/bundle-commit.ts";
import { projectPack, readProject } from "../roam/library.ts";
import { commit, hash, prepare, projectStamp, writeProof } from "../roam/transaction.ts";
import { capture, saveBundle, workbench } from "../roam/workbench.ts";

const yes = () => true;
const scene = "main.tscn";
const script = "scripts/player.gd";
const source = "extends Node\nconst SPEED = 1\n";
const edited = source.replace("1", "2");
const created = "extra.gd";
const id = async (path) => {
	const st = await stat(path, { bigint: true });
	return `${st.dev}:${st.ino}`;
};

async function fixture(t) {
	await mkdir(".cache", { recursive: true });
	const base = await mkdtemp(resolve(".cache/fix-files-"));
	t.after(() => rm(base, { recursive: true, force: true, maxRetries: 3 }));
	const folder = join(base, "game");
	const moved = join(base, "moved");
	await mkdir(join(folder, "scripts"), { recursive: true });
	await writeFile(
		join(folder, "project.godot"),
		'config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n',
	);
	await writeFile(
		join(folder, scene),
		'[gd_scene format=3]\n[ext_resource type="Script" path="res://scripts/player.gd" id="a"]\n[node name="Game" type="Node"]\nscript = ExtResource("a")\n',
	);
	await writeFile(join(folder, script), source);
	return { folder, moved };
}

async function propose(folder, key = created) {
	const w = workbench(await capture(folder, scene));
	const stage = w.stage({ revision: w.revision(), mode: "file", key, body: edited });
	assert.equal(stage.status, "staged-in-memory", stage.error);
	const bundle = w.submit({ revision: stage.revision, summary: "Change script" });
	assert.equal(bundle.changes?.length, 1, bundle.error);
	return bundle;
}

// Replace just the root: the children, including any staged file or installed
// script, keep their original filesystem identities and timestamps.
function replaceRoot(folder, moved) {
	renameSync(folder, moved);
	mkdirSync(folder);
	for (const name of readdirSync(moved)) renameSync(join(moved, name), join(folder, name));
}

function refused(result) {
	assert.match(result.error, /yeniden incele/);
	assert.equal(result.version, undefined);
}

test("creation-only Apply refuses a byte-identical copy at the reviewed path before staging", async (t) => {
	const { folder, moved } = await fixture(t);
	const bundle = await propose(folder);
	assert.equal(bundle.changes[0].before, null);
	const entries = await readdir(folder);
	await rename(folder, moved);
	await cp(moved, folder, { recursive: true });
	assert.notEqual(await id(folder), await id(moved));
	refused(await saveBundle(bundle, yes));
	assert.deepEqual(await readdir(folder), entries);
	assert.deepEqual(await readdir(moved), entries);
	const fresh = await propose(folder);
	assert.notEqual(fresh.view.base, bundle.view.base);
	const applied = await saveBundle(fresh, yes);
	assert.ok(applied.version, applied.error);
	assert.equal((await saveBundle(fresh, yes, applied.version)).error, "");
});

test("Undo binds its receipt to the reviewed root even when the installed object moves intact", async (t) => {
	const { folder, moved } = await fixture(t);
	const bundle = await propose(folder);
	const applied = await saveBundle(bundle, yes);
	assert.ok(applied.version, applied.error);
	const path = join(folder, created);
	const version = await fileVersion(path);
	replaceRoot(folder, moved);
	assert.notEqual(await id(folder), await id(moved));
	assert.equal(await fileVersion(path), version);
	refused(await saveBundle(bundle, yes, applied.version));
	// Even a substituted current root ID must not make the original receipt transferable.
	refused(await saveBundle({ ...bundle, rootId: await id(folder) }, yes, applied.version));
	assert.equal(await readFile(path, "utf8"), edited);
	assert.equal(await fileVersion(path), version);
	for (const name of await readdir(folder)) await rename(join(folder, name), join(moved, name));
	await rm(folder, { recursive: true });
	await rename(moved, folder);
	assert.equal((await saveBundle(bundle, yes, applied.version)).error, "");
	assert.ok(!(await readdir(folder)).includes(created));
});

test("a root moved away after staging still asks for review, not a generic permissions retry", async (t) => {
	const { folder, moved } = await fixture(t);
	const bundle = await propose(folder);
	const replacement = `${moved}-copy`;
	await cp(folder, replacement, { recursive: true });
	const entries = await readdir(folder);
	let staged;
	const result = await saveBundle(bundle, () => {
		if (staged) return true;
		staged = readdirSync(folder).find((name) => name.startsWith(".studio-review-"));
		if (staged) {
			renameSync(folder, moved);
			renameSync(replacement, folder);
		}
		return true;
	});
	assert.ok(staged);
	refused(result);
	assert.ok(result.warning?.includes(staged));
	assert.deepEqual(await readdir(folder), entries);
	assert.deepEqual(
		(await readdir(moved)).filter((name) => name !== staged),
		entries,
	);
});

test("a root swap mid-commit is detected even if a nested parent and private staging directory survive", async (t) => {
	const { folder, moved } = await fixture(t);
	const bundle = await propose(folder, script);
	const parent = join(folder, "scripts");
	const parentId = await id(parent);
	let swapped = false;
	const result = await saveBundle(bundle, () => {
		if (!swapped && readdirSync(parent).some((name) => name.startsWith(".studio-review-"))) {
			replaceRoot(folder, moved);
			swapped = true;
		}
		return true;
	});
	assert.ok(swapped);
	assert.equal(await id(parent), parentId);
	assert.notEqual(await id(folder), await id(moved));
	refused(result);
	assert.equal(await readFile(join(folder, script), "utf8"), source);
	assert.equal(await fileVersion(join(folder, script)), bundle.changes[0].version);
});

async function patchFor(folder) {
	let stamp;
	await projectPack(folder, scene, new Map(), (_, files) => {
		stamp = projectStamp(files);
	});
	const file = await writeProof({ folder, scene, key: script, hash: hash(source), stamp });
	return prepare(file, "/root/Game", source, {
		before: "const SPEED = 1",
		after: "const SPEED = 2",
		sha256: file.hash,
		summary: "Adjust speed",
	});
}

test("single-script Undo at 2048 entries excludes its own staging directory, not user files", async (t) => {
	const { folder } = await fixture(t);
	const path = join(folder, script);
	// Three files and one subdirectory; fill to 2047 entries before Apply.
	for (let i = 4; i < 2047; i++) writeFileSync(join(folder, `note${i}.txt`), "");
	const patch = await patchFor(folder);
	const applied = await commit(patch, yes);
	assert.ok(applied.version, applied.error);
	assert.equal(await readFile(path, "utf8"), edited);
	const unrelated = join(folder, "unrelated.txt");
	await writeFile(unrelated, "keep");
	await readProject(folder);
	const undo = await commit(patch, yes, applied.version);
	assert.ok(undo.version, undo.error);
	assert.equal(await readFile(path, "utf8"), source);
	assert.equal(await readFile(unrelated, "utf8"), "keep");
	assert.deepEqual(await readdir(join(folder, "scripts")), ["player.gd"]);
	const again = await patchFor(folder);
	const full = await commit(again, yes);
	assert.ok(full.version, full.error);
	await writeFile(join(folder, "one-more.txt"), "");
	await assert.rejects(readProject(folder), /2048/);
	assert.ok((await commit(again, yes, full.version)).error);
	assert.equal(await readFile(path, "utf8"), edited);
});
