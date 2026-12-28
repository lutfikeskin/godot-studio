import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { versionService } from "../roam/version-service.ts";
import { verifiedVersion, versionProof } from "../roam/version-proof.ts";

const caller = { person: "owner", signIn: "browser-one" };
const id = randomUUID();
const bytes = Buffer.from("PK\x03\x04example");
const digest = createHash("sha256").update(bytes).digest("hex");
const summary = {
	id,
	digest,
	label: "First",
	folder: "project",
	created: 123,
	bytes: bytes.length,
	count: 2,
	main: "main.tscn",
	scene: "main.tscn",
};
const files = ["project.godot", "main.tscn"].map((key) => ({ key, bytes: 2, sha256: "a".repeat(64) }));
const zip = bytes.toString("base64");
const record = { summary, files, zip };
const service = versionService();

test("owner version replies separate the index, manifest and explicit download", async () => {
	const access = async (params) => {
		assert.deepEqual(params, { person: caller.person, id });
		return record;
	};
	const history = await service.list(caller, async (params) => {
		assert.deepEqual(params, { person: caller.person });
		return [summary];
	});
	assert.deepEqual(history, { history: [summary] });
	assert.deepEqual(await service.inspect(caller, id, access), { detail: { summary, files } });
	assert.deepEqual(await service.download({ ...caller, signIn: "browser-two" }, id, access), { zip });
});
test("no request body can select a different person's record", async () => {
	let calls = 0;
	let actual;
	const denied = await service.remove(caller, { id, digest, person: "other" }, async (params) => {
		calls++;
		actual = params;
		return false;
	});
	assert.deepEqual(actual, { person: "owner", id, digest });
	assert.deepEqual(denied, { issue: "missing" });
	assert.equal(calls, 1);
	for (const owner of [{}, { person: "someone" }, { signIn: "something" }, { person: "", signIn: "something" }]) {
		for (const op of ["inspect", "download"])
			await assert.rejects(
				service[op](owner, id, async () => {
					calls++;
				}),
			);
		await assert.rejects(
			service.list(owner, async () => {
				calls++;
			}),
		);
		await assert.rejects(
			service.remove(owner, { id, digest }, async () => {
				calls++;
			}),
		);
	}
	assert.equal(calls, 1);
});
test("mismatched summaries and damaged downloads fail closed without returning data or internal errors", async () => {
	for (const op of ["inspect", "download"]) {
		for (const invalid of [
			{ ...record, zip: zip + "\n" },
			{ ...record, zip: Buffer.alloc(bytes.length).toString("base64") },
			{ ...record, files: [files[0], files[0]] },
			{ ...record, files: [] },
			{ ...record, summary: { ...summary, id: randomUUID() } },
			{ ...record, summary: { ...summary, main: "another.tscn" } },
			{ ...record, summary: { ...summary, bytes: bytes.length + 1 } },
		])
			assert.deepEqual(await service[op](caller, id, async () => invalid), { issue: "damaged" });
		assert.deepEqual(await service[op](caller, id, async () => null), { issue: "missing" });
		assert.deepEqual(
			await service[op](caller, id, async () => {
				throw Error("private diagnostic");
			}),
			{ issue: "failed" },
		);
	}
});

test("persisted metadata checksum binds each file, person, folder and ZIP digest before inspection or download", async () => {
	const proof = versionProof(caller.person, summary, files);
	assert.deepEqual(verifiedVersion(caller.person, summary, { files, zip, proof }), record);
	const other = { ...summary, folder: "another" };
	for (const invalid of [null, {}, [null, files[1]]]) {
		assert.equal(verifiedVersion(caller.person, summary, { files: invalid, zip, proof }), null);
	}
	for (const [person, s, rows] of [
		["other", summary, files],
		[caller.person, other, files],
		[caller.person, { ...summary, label: "wrong" }, files],
		[caller.person, { ...summary, digest: hashForTest("another") }, files],
		[caller.person, summary, files.map((f) => ({ ...f, bytes: f.bytes + 1 }))],
		[caller.person, summary, files.map((f) => ({ ...f, sha256: hashForTest(f.key) }))],
		[caller.person, summary, [...files, { key: "unexpected", sha256: hashForTest(""), bytes: 0 }]],
		[caller.person, summary, [files[0], { ...files[1], key: "other.tscn" }]],
	]) {
		const get = async () => verifiedVersion(person, s, { files: rows, zip, proof });
		assert.equal(await get(), null);
		assert.deepEqual(await service.inspect(caller, id, get), { issue: "missing" });
		assert.deepEqual(await service.download(caller, id, get), { issue: "missing" });
	}
	function hashForTest(text) {
		return createHash("sha256").update(text).digest("hex");
	}
});
