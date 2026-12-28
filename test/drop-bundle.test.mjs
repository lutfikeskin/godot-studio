import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { commitBundle, commitPlacement, directoryId, fileVersion } from "../roam/bundle-commit.ts";
import { placeExisting } from "../roam/png-placement.ts";
import { busy, hash } from "../roam/transaction.ts";
import { crystal } from "./obj-sample.mjs";

const yes = () => true;
const checked = async () => true;
const locked = (path) => busy.has(process.platform === "win32" ? path.toLowerCase() : path);
const good = (result) => {
	assert.equal(result.error, "");
	assert.equal(result.warning, undefined);
	assert(result.version);
	return result.version;
};
const refused = (result) => {
	assert(result.error);
	assert.equal(result.warning, undefined);
	assert.equal(result.version, undefined);
};

async function fixture(t) {
	await mkdir(".cache", { recursive: true });
	const folder = await mkdtemp(resolve(".cache/drop-bundle-"));
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 3 }));
	const key = "media/Gem.obj";
	const source = join(folder, "view.tscn"),
		mesh = join(folder, key);
	await mkdir(join(folder, "media"));
	await writeFile(join(folder, "project.godot"), "config_version=5\n[application]\n");
	const bytes = crystal();
	await writeFile(mesh, bytes);
	const before = `[gd_scene format=3]\n[ext_resource type="Mesh" path="res://${key}" id="1"]\n[node name="Board" type="Node3D"]\n`;
	const { after } = placeExisting(before, key, { x: 1, y: 2, z: 3 });
	await writeFile(source, before);
	const root = { folder, rootId: await directoryId(folder) };
	const scene = { key: "view.tscn", before, after, version: await fileVersion(source) };
	const proof = { key, inventory: hash(bytes) };
	const commit = ({
		receipt,
		change = scene,
		placement = proof,
		valid = yes,
		check = checked,
		peers = checked,
	} = {}) => commitPlacement(root, change, placement, valid, check, receipt, peers);
	async function verify(applied, version = scene.version) {
		assert.equal(await readFile(source, "utf8"), applied ? after : before);
		assert.equal(await fileVersion(source), version);
		for (const f of [source, mesh, folder]) assert(!locked(f));
		assert(!(await readdir(folder, { recursive: true })).some((path) => path.includes(".studio-review-")));
	}
	return { root, source, mesh, scene, proof, bytes, commit, verify };
}

test("one staged scene, locks on the full dependency, and no agent-bundle receipt crossover", async (t) => {
	const { root, source, mesh, scene, proof, bytes, commit, verify } = await fixture(t);
	const version = await fileVersion(mesh);
	const checks = [],
		probes = [];
	const check = async () => {
		checks.push([root.folder, source, mesh].every(locked));
		return true;
	};
	const peers = async (staging) => {
		probes.push([staging.size, [...staging].every(existsSync), readFileSync(source, "utf8") === scene.after]);
		return true;
	};
	const placement = { ...proof },
		change = { ...scene };
	const applying = commit({ placement, change, check, peers });
	placement.key = "elsewhere.obj";
	change.after = "not reviewed";
	refused(await commitBundle(root, [scene], yes, checked));
	const receipt = good(await applying);
	const installed = await fileVersion(source);
	assert.deepEqual(receipt.split(";").slice(1), [installed]);
	refused(
		await commitBundle(root, [{ ...scene, placement: proof }], yes, checked, receipt, { placement: proof, peers }),
	);
	refused(await commit({ receipt, check: async () => false }));
	refused(await commit({ receipt, placement: { ...proof, inventory: hash("other") } }));
	await verify(true, installed);
	good(await commit({ receipt, check, peers }));
	assert.deepEqual(checks, [true, true]);
	assert.deepEqual(probes, [
		[1, true, false],
		[1, true, true],
		[1, true, true],
		[1, true, false],
	]);
	assert.deepEqual(await readFile(mesh), bytes);
	assert.equal(await fileVersion(mesh), version);
	refused(await commit({ receipt }));
	refused(await commitPlacement(root, scene, proof, yes, checked, undefined, undefined));
	refused(await commit({ placement: { ...proof, key: "media/../media/Gem.obj" } }));
	refused(await commit({ change: { ...scene, key: "New.tscn", before: null, version: "" } }));
});

test("peer drift after staging or installation and late revocation roll back the scene only", async (t) => {
	const { root, source, mesh, scene, bytes, commit, verify } = await fixture(t);
	const peer = join(root.folder, "peer.gd");
	const original = "# previous\n",
		edited = "# external\n";
	await writeFile(peer, original);
	let receipt;
	for (const undo of [false, true]) {
		const version = await fileVersion(source);
		const expected = undo ? scene.after : scene.before;
		for (const phase of ["staged", "installed", "sidecar"]) {
			const sidecar = mesh + ".IMPORT";
			const peers = async () => {
				const installed = (await readFile(source, "utf8")) !== expected;
				if (phase === "sidecar") {
					if (installed) await writeFile(sidecar, edited, { flag: "wx" });
				} else if (installed === (phase === "installed")) await writeFile(peer, edited);
				return (await readFile(peer, "utf8")) === original;
			};
			refused(await commit({ receipt, peers }));
			await verify(undo, version);
			assert.deepEqual(await readFile(mesh), bytes);
			assert.equal(await readFile(phase === "sidecar" ? sidecar : peer, "utf8"), edited);
			if (phase === "sidecar") await unlink(sidecar);
			else await writeFile(peer, original);
		}
		refused(await commit({ receipt, valid: () => !existsSync(source) || readFileSync(source, "utf8") === expected }));
		await verify(undo, version);
		receipt = good(await commit({ receipt }));
	}
	assert.equal(await readFile(source, "utf8"), scene.before);
});
