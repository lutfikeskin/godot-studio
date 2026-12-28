import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { link, mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep, toNamespacedPath } from "node:path";
import { test } from "node:test";
import { nativeEditor } from "../roam/native-editor.ts";

// No editor, subprocess or real project. The fake only has a recognizable
// header and enough inert bytes to exercise a short final hash block.
const windows = process.platform === "win32";
const header = windows ? "4d5a0000" : process.platform === "darwin" ? "cffaedfe" : "7f454c46";
const bytes = Buffer.concat([Buffer.from(header, "hex"), Buffer.alloc(1024 * 1024 + 7, 123)]);
const digest = (data) => createHash("sha256").update(data).digest("hex");
const sha256 = digest(bytes);
const yes = async () => true;

async function fixture(t) {
	const root = await realpath(await mkdtemp(join(tmpdir(), "studio-native-")));
	t.after(() => rm(root, { recursive: true, force: true }));
	async function directory(name) {
		const path = join(root, name);
		await mkdir(path);
		return realpath(path);
	}
	const install = await directory("Editör 🧰");
	const folder = await directory("İlk Oyun & 二 --script");
	const name = windows ? "Editor.exe" : "Editor";
	const file = join(install, name);
	await writeFile(file, bytes, { mode: 0o700 });
	const env = { GODOT_STUDIO_EDITOR: file, GODOT_STUDIO_EDITOR_SHA256: sha256 };
	const calls = [];
	function spawn(path, args, options) {
		const child = new EventEmitter();
		const call = { path, args, options, child, unref: 0 };
		child.unref = () => call.unref++;
		calls.push(call);
		queueMicrotask(() => child.emit("spawn"));
		return child;
	}
	return { root, install, folder, name, file, env, calls, spawn };
}

async function off(editor, folder) {
	let checks = 0;
	assert.equal(editor.status(folder), "off");
	assert.equal(
		await editor.open(folder, async () => {
			checks++;
			return true;
		}),
		"unavailable",
	);
	assert.equal(checks, 0);
}

test("disabled unless the admin explicitly pins the exact installed binary", async (t) => {
	const { file, env, folder, calls, spawn } = await fixture(t);
	for (const config of [
		{},
		{ GODOT_BIN: file, GODOT_STUDIO_EDITOR_SHA256: sha256 },
		{ GODOT_STUDIO_EDITOR: file },
		...["", "x".repeat(64), sha256.slice(1), ` ${sha256}`, `${sha256}\n`, `sha256:${sha256}`].map(
			(GODOT_STUDIO_EDITOR_SHA256) => ({ ...env, GODOT_STUDIO_EDITOR_SHA256 }),
		),
	])
		await off(nativeEditor(config, spawn), folder);
	assert.equal(calls.length, 0);
});

test("provisioning does not imply a digest match: open must hash through the final byte before approval", async (t) => {
	const { env, folder, calls, spawn } = await fixture(t);
	const other = Buffer.from(bytes);
	other[other.length - 1] ^= 1;
	const editor = nativeEditor({ ...env, GODOT_STUDIO_EDITOR_SHA256: digest(other) }, spawn);
	assert.equal(editor.status(folder), "available");
	let approved = false;
	assert.equal(
		await editor.open(folder, async () => {
			approved = true;
			return true;
		}),
		"unavailable",
	);
	assert.equal(approved, false);
	assert.equal(calls.length, 0);
});

test("no relative, noncanonical, ambiguous, redirected or project-controlled editor", async (t) => {
	const { root, install, name, file, env, folder, calls, spawn } = await fixture(t);
	const inProject = join(folder, name);
	const ambiguous = join(install, `my%20${name}`);
	const script = join(install, `script-${name}`);
	const text = "#!/bin/sh\n# Not an editor\n";
	await writeFile(inProject, bytes, { mode: 0o700 });
	await writeFile(ambiguous, bytes, { mode: 0o700 });
	await writeFile(script, text, { mode: 0o700 });
	const alias = join(root, "alias");
	await symlink(install, alias, windows ? "junction" : "dir");
	const invalid = [
		name,
		`"${file}"`,
		`${file} --version`,
		`${install}${sep}.${sep}${name}`,
		`${folder}${sep}..${sep}Editör 🧰${sep}${name}`,
		`${install}${sep}${sep}${name}`,
		join(install, "absent.exe"),
		install,
		inProject,
		ambiguous,
		join(alias, name),
	];
	if (windows) {
		invalid.push(toNamespacedPath(file), `${file}:stream.exe`);
		for (const suffix of [".bat", ".cmd", "_console.exe"]) {
			const other = join(install, `Other${suffix}`);
			await writeFile(other, bytes);
			invalid.push(other);
		}
	} else {
		const redirected = join(install, "redirected");
		const inert = join(install, "inert");
		await symlink(file, redirected);
		await writeFile(inert, bytes, { mode: 0o600 });
		invalid.push(redirected, inert, `/${file}`);
	}
	for (const path of invalid) await off(nativeEditor({ ...env, GODOT_STUDIO_EDITOR: path }, spawn), folder);
	await off(nativeEditor({ GODOT_STUDIO_EDITOR: script, GODOT_STUDIO_EDITOR_SHA256: digest(text) }, spawn), folder);
	await link(file, join(folder, "another-link"));
	await off(nativeEditor(env, spawn), folder);
	assert.equal(calls.length, 0);
});

test("the folder must be a literal, canonical, unambiguous Godot path", async (t) => {
	const { root, install, file, env, folder, calls, spawn } = await fixture(t);
	const editor = nativeEditor(env, spawn);
	const alias = join(root, "project-alias");
	const nested = join(install, "nested-project");
	await mkdir(nested);
	await symlink(folder, alias, windows ? "junction" : "dir");
	for (const name of ["project%20files", "project files", "X\u202eY"]) await mkdir(join(root, name));
	for (const path of [
		"",
		"--path",
		"project.godot",
		folder + sep,
		`${folder}${sep}.`,
		`${folder}\0`,
		alias,
		install,
		nested,
		root,
		file,
		join(root, "X\u202eY"),
		join(root, "project%20files"),
	])
		await off(editor, path);
	assert.equal(calls.length, 0);
});

test("one fixed argv, private environment, non-project cwd and no shell, IO or version probe", async (t) => {
	const { install, file, env, folder, calls, spawn } = await fixture(t);
	const secret = "private-value";
	const editor = nativeEditor(
		{
			...env,
			GODOT_STUDIO_EDITOR_SHA256: sha256.toUpperCase(),
			PATH: folder,
			GODOT_BIN: secret,
			NODE_OPTIONS: secret,
			NODE_V8_COVERAGE: secret,
			LD_PRELOAD: secret,
			DYLD_INSERT_LIBRARIES: secret,
			SSH_AUTH_SOCK: secret,
			PI_TOKEN: secret,
			HOME: install,
			USERPROFILE: install,
			DISPLAY: ":0",
		},
		spawn,
	);
	assert.equal(editor.status(folder), "available");
	assert.equal(calls.length, 0);
	let checked = 0;
	const result = await editor.open(folder, async () => {
		checked++;
		return true;
	});
	assert.equal(result, "started");
	assert.equal(checked, 1);
	assert.equal(calls.length, 1);
	const call = calls[0];
	assert.equal(call.path, file);
	assert.deepEqual(call.args, ["--editor", "--recovery-mode", "--single-window", "--path", folder]);
	assert.equal(call.options.cwd, dirname(file));
	assert.equal(call.options.shell, false);
	assert.equal(call.options.stdio, "ignore");
	assert.equal(call.options.detached, true);
	assert.equal(call.unref, 1);
	const childEnv = call.options.env;
	assert.equal(Object.getPrototypeOf(childEnv), null);
	assert.equal(childEnv[windows ? "USERPROFILE" : "HOME"], install);
	if (!windows) assert.equal(childEnv.DISPLAY, ":0");
	assert.equal(childEnv.GODOT_STUDIO_EDITOR, undefined);
	assert.equal(childEnv.GODOT_STUDIO_EDITOR_SHA256, undefined);
	assert.notEqual(childEnv.PATH, folder);
	assert.ok(!Object.values(childEnv).includes(secret));
	call.child.emit("exit", 0);
});

test("fail closed on expired confirmation, changed installation or final folder swap", async (t) => {
	const { root, folder, file, env, calls, spawn } = await fixture(t);
	const editor = nativeEditor(env, spawn);
	assert.equal(await editor.open(folder, async () => false), "stale");
	assert.equal(await editor.open(folder, async () => "yes"), "stale");
	assert.equal(
		await editor.open(folder, async () => {
			throw Error("private details");
		}),
		"stale",
	);
	assert.equal(
		await editor.open(folder, async () => {
			await rename(folder, join(root, "previous"));
			await mkdir(folder);
			return true;
		}),
		"stale",
	);
	assert.equal(
		await editor.open(folder, async () => {
			// Same bytes, different file while the last disk check is pending.
			await rename(file, join(root, "previous-editor"));
			await writeFile(file, bytes, { mode: 0o700 });
			return true;
		}),
		"unavailable",
	);
	await off(editor, folder);
	const repinned = nativeEditor(env, spawn);
	assert.equal(repinned.status(folder), "available");
	await writeFile(file, Buffer.alloc(bytes.length + 1, 42));
	await off(repinned, folder);
	assert.equal(calls.length, 0);
});

test("final identity check catches edits during validation, including new hard links", async (t) => {
	const { folder, file, env, calls, spawn } = await fixture(t);
	const editor = nativeEditor(env, spawn);
	assert.equal(
		await editor.open(folder, async () => {
			await link(file, join(folder, "editor-link"));
			return true;
		}),
		"unavailable",
	);
	assert.equal(calls.length, 0);
});

test("one in-flight launch and at most four tracked editors until exit", async (t) => {
	const { root, folder, env, calls, spawn } = await fixture(t);
	const editor = nativeEditor(env, spawn);
	const others = [1, 2, 3, 4].map((n) => join(root, `project-${n}`));
	for (const path of others) await mkdir(path);
	const entered = Promise.withResolvers();
	const approval = Promise.withResolvers();
	const first = editor.open(folder, async () => {
		entered.resolve();
		return approval.promise;
	});
	await entered.promise;
	assert.equal(await editor.open(folder, yes), "busy");
	assert.equal(await editor.open(others[0], yes), "busy");
	assert.equal(calls.length, 0);
	approval.resolve(true);
	assert.equal(await first, "started");
	assert.equal(editor.status(folder), "running");
	calls[0].child.emit("error", Error("after spawn"));
	assert.equal(await editor.open(folder, yes), "busy");
	for (const path of others.slice(0, 3)) assert.equal(await editor.open(path, yes), "started");
	assert.equal(await editor.open(others[3], yes), "busy");
	assert.equal(calls.length, 4);
	calls[0].child.emit("exit", 0);
	assert.equal(editor.status(folder), "available");
	assert.equal(await editor.open(folder, yes), "started");
	calls[0].child.emit("close", 0);
	assert.equal(editor.status(folder), "running");
	for (const { child } of calls) child.emit("close", 0);
	assert.equal(editor.status(folder), "available");
});

test("spawn errors never leak or leave a stuck launch lock", async (t) => {
	const { folder, env, spawn } = await fixture(t);
	let attempt = 0;
	const editor = nativeEditor(env, (...args) => {
		if (++attempt === 1) throw Error("private spawn failure");
		if (attempt === 3) return spawn(...args);
		const child = new EventEmitter();
		child.unref = () => {};
		queueMicrotask(() => {
			child.emit("error", Error("failed to start"));
			child.emit("error", Error("late error"));
			child.emit("close", 1);
		});
		return child;
	});
	assert.equal(await editor.open(folder, yes), "failed");
	assert.equal(await editor.open(folder, yes), "failed");
	assert.equal(editor.status(folder), "available");
	assert.equal(await editor.open(folder, yes), "started");
});
