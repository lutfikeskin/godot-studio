import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { it, type TestContext } from "node:test";
import { createHost, openStore, sqliteBackend } from "@earendil-works/chord";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import { BACKGROUND_CONTEXT as ctx, defineFacet, type PiRoamPrincipal, Server } from "@earendil-works/pi-roam/v1";
import { pack } from "../roam/archive.ts";
import { serveVersionVault, VersionVault } from "../roam/version-vault.ts";
import { type StoredVersion, versionLimit } from "../roam/versions.ts";

// Only the local store facet, with real Chord transactions. No Pi, listener, browser or project files.
async function openVault(t: TestContext) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), ctx);
	const errors: unknown[] = [];
	const start = () =>
		createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			store,
			onError: (error) => errors.push(error),
		});
	let host = start();
	t.after(async () => {
		await host.close(ctx);
		await store.close(ctx);
		assert.deepEqual(errors, []);
	});
	async function bind() {
		const { failed } = await host.load([{ name: "lutfy.godot", facet: defineFacet(serveVersionVault) }], ctx);
		assert.deepEqual(failed, []);
		return host.get(VersionVault, {}, ctx);
	}
	return {
		vault: await bind(),
		async rebind() {
			await host.close(ctx);
			host = start();
			return bind();
		},
	};
}

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");
function fixture(n = 1, archiveBytes = 0): StoredVersion {
	const scene = "main.tscn";
	const source = new Map<string, Buffer>([
		["project.godot", Buffer.from("config_version=5\n")],
		[scene, Buffer.from(`[gd_scene format=3]\n[node name="Test${n}" type="Node"]\n`)],
	]);
	// For the storage boundary, leave room for deflate overhead and fill the rest with a ZIP comment.
	if (archiveBytes) source.set("payload.bin", randomBytes(archiveBytes - 8192));
	let data = pack(source);
	if (archiveBytes) {
		const comment = Buffer.alloc(archiveBytes - data.length, 32);
		data.writeUInt16LE(comment.length, data.length - 2);
		data = Buffer.concat([data, comment]);
	}
	const files = Array.from(source, ([key, file]) => ({ key, bytes: file.length, sha256: sha256(file) }));
	return {
		summary: {
			id: randomUUID(),
			folder: resolve(".cache", "vault-fixture"),
			label: `Checkpoint ${n}`,
			created: 1700000000000 + n,
			main: scene,
			scene,
			bytes: data.length,
			count: files.length,
			digest: sha256(data),
		},
		files,
		zip: data.toString("base64"),
	};
}

it("reads the same immutable version after a fresh host binds to the store", async (t) => {
	const { vault, rebind } = await openVault(t);
	const person = "owner";
	const version = fixture();
	const expected = structuredClone(version);
	assert.equal(await vault.put({ person, version }, ctx), "ok");
	version.summary.label = "Changed";
	version.files.length = 0;
	const fresh = await rebind();
	assert.deepEqual(await fresh.list({ person }, ctx), [expected.summary]);
	assert.deepEqual(await fresh.get({ person, id: expected.summary.id }, ctx), expected);
});

it("isolates histories and archives by exact person and guards deletion with the stored digest", async (t) => {
	const { vault } = await openVault(t);
	const version = fixture();
	const { id, digest } = version.summary;
	const person = "owner";
	const other = "Owner";
	assert.equal(await vault.put({ person, version }, ctx), "ok");
	assert.deepEqual(await vault.list({ person: other }, ctx), []);
	assert.equal(await vault.get({ person: other, id }, ctx), null);
	assert.equal(await vault.remove({ person: other, id, digest }, ctx), false);
	assert.equal(await vault.put({ person: other, version }, ctx), "ok");
	assert.equal(await vault.remove({ person, id, digest: "0".repeat(64) }, ctx), false);
	const changed = fixture(2);
	changed.summary.id = id;
	assert.equal(await vault.put({ person, version: changed }, ctx), "invalid");
	assert.deepEqual(await vault.get({ person, id }, ctx), version);
	assert.equal(await vault.remove({ person, id, digest }, ctx), true);
	assert.equal(await vault.get({ person, id }, ctx), null);
	assert.deepEqual(await vault.list({ person }, ctx), []);
	assert.deepEqual(await vault.get({ person: other, id }, ctx), version);
	// A malformed text key would become a replacement character in the table.
	assert.equal(await vault.put({ person: "\uFFFD", version }, ctx), "ok");
	assert.deepEqual(await vault.list({ person: "\uD800" }, ctx), []);
	assert.equal(await vault.get({ person: "\uD800", id }, ctx), null);
	assert.equal(await vault.remove({ person: "\uD800", id, digest }, ctx), false);
});

it("rejects inconsistent metadata and noncanonical bytes without reserving a version", async (t) => {
	const { vault } = await openVault(t);
	const person = "owner";
	const version = fixture();
	for (const patch of [
		{ digest: "0".repeat(64) },
		{ bytes: version.summary.bytes - 1 },
		{ count: 1 },
		{ id: "bad" },
		{ label: "first\nsecond" },
		{ folder: "local" },
		{ main: "missing.tscn" },
		{ scene: "../main.tscn" },
	]) {
		const invalid = { ...version, summary: { ...version.summary, ...patch } };
		assert.equal(await vault.put({ person, version: invalid }, ctx), "invalid");
	}
	const duplicate = { ...version, files: [version.files[0], version.files[0]] };
	assert.equal(await vault.put({ person, version: duplicate }, ctx), "invalid");
	const malformed = { ...version, zip: `${version.zip}\n` };
	assert.equal(await vault.put({ person, version: malformed }, ctx), "invalid");
	assert.deepEqual(await vault.list({ person }, ctx), []);
	assert.equal(await vault.put({ person, version }, ctx), "ok");
});

it("checks duplicates per folder and capacity per person atomically, without evicting old versions", async (t) => {
	const { vault } = await openVault(t);
	const person = "owner";
	const save = (version: StoredVersion) => vault.put({ person, version }, ctx);
	const first = fixture();
	const copy = fixture();
	assert.deepEqual((await Promise.all([save(first), save(copy)])).sort(), ["duplicate", "ok"]);
	const [saved] = await vault.list({ person }, ctx);
	const moved = fixture();
	moved.summary.folder += "-copy";
	assert.equal(await save(moved), "ok");
	const results = await Promise.all(Array.from({ length: versionLimit - 1 }, (_, i) => save(fixture(i + 2))));
	assert.equal(results.filter((result) => result === "ok").length, versionLimit - 2);
	assert.equal(results.filter((result) => result === "limit").length, 1);
	const history = await vault.list({ person }, ctx);
	assert.equal(history.length, versionLimit);
	assert.deepEqual(
		history,
		history.toSorted((a, b) => b.created - a.created),
	);
	assert.deepEqual(
		history.find(({ id }) => id === saved.id),
		saved,
	);
	assert.deepEqual(
		history.find(({ id }) => id === moved.summary.id),
		moved.summary,
	);
	assert.equal(await vault.remove({ person, id: saved.id, digest: saved.digest }, ctx), true);
	assert.equal(await save(fixture()), "ok");
});

it("round-trips a 4 MiB archive and refuses the next save past 32 MiB of decoded bytes", async (t) => {
	const { vault } = await openVault(t);
	const person = "owner";
	const large = fixture(1, 4 * 1024 * 1024);
	const { id, digest } = large.summary;
	assert.equal(await vault.put({ person, version: large }, ctx), "ok");
	for (let i = 1; i < 8; i++) {
		const summary = { ...large.summary, id: randomUUID(), folder: `${large.summary.folder}-${i}` };
		assert.equal(await vault.put({ person, version: { ...large, summary } }, ctx), "ok");
	}
	const small = fixture(2);
	assert.equal(await vault.put({ person, version: small }, ctx), "limit");
	assert.equal((await vault.list({ person }, ctx)).length, 8);
	assert.ok((await vault.get({ person, id }, ctx))?.zip === large.zip);
	assert.equal(await vault.put({ person: "other", version: small }, ctx), "ok");
	assert.equal(await vault.remove({ person, id, digest }, ctx), true);
	assert.equal(await vault.put({ person, version: small }, ctx), "ok");
});
