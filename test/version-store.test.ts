// Real Pi clients exercise Library admission; only the server can hold the private vault.
// No page, worker, game launch or built WebGL assets. All data lives in the test Pi's temporary root.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { after, before, it } from "node:test";
import { AllPeople, type Ctx, BACKGROUND_CONTEXT as context, type Reference, until } from "@earendil-works/pi-roam/v1";
import {
	ids,
	owner,
	person,
	refused,
	type TestServer,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { pack } from "../roam/archive.ts";
import { Library } from "../roam/projects.ts";
import { VersionVault } from "../roam/version-vault.ts";
import { type StoredVersion, versionLimit } from "../roam/versions.ts";

const plugin = resolve(process.env.STUDIO_TEST_PLUGIN ?? "roam");
const temp = process.platform === "win32" ? "TEMP" : "TMPDIR";
const previous = process.env[temp];
let pi: TestServer;

before(async () => {
	// testServer makes and removes its own unique data, home and plugin directories under tmpdir().
	await mkdir(".cache", { recursive: true });
	process.env[temp] = resolve(".cache");
	pi = await testServer({ plugins: [plugin], leaveOut: ["ssh"] }, context);
});

after(async () => {
	try {
		await pi?.close(context);
		if (pi) assert.deepEqual(pi.errors, []);
	} finally {
		if (previous === undefined) delete process.env[temp];
		else process.env[temp] = previous;
	}
});

const main = "main.tscn";
const scene = "room.tscn";
const label = "Before the bridge";
const sources = new Map([
	[
		"project.godot",
		Buffer.from('config_version=5\n[application]\nconfig/name="Harbor"\nrun/main_scene="res://main.tscn"\n'),
	],
	[main, Buffer.from('[gd_scene format=3]\n[node name="Game" type="Node2D"]\n')],
	["pilot.gd", Buffer.from("extends Node2D\r\n# café\r\n")],
	[scene, Buffer.from('[gd_scene format=3]\n[node name="Room" type="Node2D"]\n')],
]);
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const files = [...sources].map(([key, data]) => ({ key, bytes: data.length, sha256: hash(data) }));
const archive = pack(sources);
const zip = archive.toString("base64");
const source = { main, scene, count: files.length, bytes: archive.length, digest: hash(archive) };

async function project() {
	const folder = await mkdtemp(join(pi.home, "harbor-"));
	for (const [key, data] of sources) await writeFile(join(folder, key), data);
	await writeFile(join(folder, ".draft.gd"), "# not a saved source\n");
	return folder;
}

async function review(library: Reference<typeof Library>, folder: string, ctx: Ctx) {
	const answer = await library.prepareVersion({ folder, scene }, ctx);
	assert(answer.preview?.ticket, answer.issue);
	const { ticket } = answer.preview;
	assert.deepEqual(answer, { preview: { ...source, folder, files, ticket } });
	return ticket;
}

async function newOwner(name: string) {
	const user = await person(pi, { name }, context);
	await pi.host.root(async (ctx) => {
		const store = await thingsStore(pi.host, ctx);
		await store.setOwner({ person: user.person, owner: true }, ctx);
	}, context);
	return user;
}

it("keeps only confirmed source versions across sign-ins and a Pi restart, even without the original folder", async () => {
	const user = await newOwner("Returning owner");
	const first = await pi.client(user, context);
	const second = await pi.client(user, context);
	const folder = await project();
	const saved = await first.root(async (ctx) => {
		const library = await ctx.get(Library, {});
		const ticket = await review(library, folder, ctx);
		await second.root(async (other) => {
			const login = await other.get(Library, {});
			assert.equal(await login.discardVersion({ ticket }, other), false);
			assert.deepEqual(await login.saveVersion({ ticket, label }, other), { issue: "expired" });
		}, context);
		assert.deepEqual(await library.listVersions({}, ctx), { history: [] });
		const result = await library.saveVersion({ ticket, label }, ctx);
		assert(result.saved, result.issue);
		const { id, created } = result.saved;
		assert(id && created > 0);
		assert.deepEqual(result, { saved: { ...source, folder, id, created, label } });
		assert.deepEqual(await library.saveVersion({ ticket, label }, ctx), { issue: "expired" });
		return result.saved;
	}, context);
	const { id, digest } = saved;
	async function retrieve(ctx: Ctx) {
		const library = await ctx.get(Library, {});
		assert.deepEqual(await library.listVersions({}, ctx), { history: [saved] });
		assert.deepEqual(await library.inspectVersion({ id }, ctx), { detail: { summary: saved, files } });
		assert.deepEqual(await library.downloadVersion({ id }, ctx), { zip });
	}
	await second.root(async (ctx) => {
		const library = await ctx.get(Library, {});
		const ticket = await review(library, folder, ctx);
		assert.deepEqual(await library.saveVersion({ ticket, label: "Renamed" }, ctx), { issue: "duplicate" });
		await retrieve(ctx);
	}, context);
	assert.deepEqual((await readdir(folder)).sort(), [".draft.gd", ...sources.keys()].sort());
	for (const [key, data] of sources) assert.deepEqual(await readFile(join(folder, key)), data);
	await rm(folder, { recursive: true });

	// pi.client mints a fresh login each time. Hold both person and sign-in constant here,
	// with an unchanged, unsaved project, so an expired ticket proves restart lost the review.
	const principal = { ...user, signIn: ids.signIn("same-login") };
	const pending = await project();
	const ticket = await pi.host.root(async (ctx) => review(await ctx.get(Library, {}), pending, ctx), context, {
		principal,
	});
	assert.deepEqual(pi.errors, []);
	pi = await pi.restart(context);
	await pi.host.root(
		async (ctx) => {
			const library = await ctx.get(Library, {});
			assert.deepEqual(await library.saveVersion({ ticket, label }, ctx), { issue: "expired" });
		},
		context,
		{ principal },
	);
	const returning = await pi.client(user, context);
	await returning.root(async (ctx) => {
		const library = await ctx.get(Library, {});
		assert.deepEqual(await library.removeVersion({ id, digest: "0".repeat(64) }, ctx), { issue: "missing" });
		await retrieve(ctx);
		assert.deepEqual(await library.removeVersion({ id, digest }, ctx), { done: true });
		assert.deepEqual(await library.listVersions({}, ctx), { history: [] });
		assert.deepEqual(await library.inspectVersion({ id }, ctx), { issue: "missing" });
		assert.deepEqual(await library.downloadVersion({ id }, ctx), { issue: "missing" });
	}, context);
});

it("denies non-owners, workers and unsigned calls", async () => {
	const user = await owner(pi, context);
	const visitor = await person(pi, { name: "Visitor" }, context);
	const guest = await pi.client(visitor, context);
	await refused(guest.root((ctx) => ctx.get(Library, {}), context));
	await refused(
		pi.host.root((ctx) => ctx.get(Library, {}), context, {
			principal: { kind: "worker", session: ids.session("test") },
		}),
	);
	await refused(
		pi.host.root(async (ctx) => (await ctx.get(Library, {})).listVersions({}, ctx), context, { principal: user }),
	);
});

it("isolates owners, revokes live access on demotion and purges only a permanently removed person's versions", async (t) => {
	const user = await owner(pi, context);
	const first = await pi.client(user, context);
	const visitor = await person(pi, { name: "Co-owner" }, context);
	const folder = await project();
	await first.root(async (ctx) => {
		const people = await ctx.get(AllPeople, {});
		const mine = await ctx.get(Library, {});
		await people.setOwner({ person: visitor.person, owner: true }, ctx);
		const coOwner = await pi.client(visitor, context);
		const { kept, demoted } = await coOwner.root(async (other) => {
			const theirs = await other.get(Library, {});
			const ticket = await review(theirs, folder, other);
			const { saved, issue } = await theirs.saveVersion({ ticket, label }, other);
			assert(saved, issue);
			const { id, digest } = saved;
			assert.deepEqual(await mine.listVersions({}, ctx), { history: [] });
			assert.deepEqual(await mine.inspectVersion({ id }, ctx), { issue: "missing" });
			assert.deepEqual(await mine.downloadVersion({ id }, ctx), { issue: "missing" });
			assert.deepEqual(await mine.removeVersion({ id, digest }, ctx), { issue: "missing" });
			const ownTicket = await review(mine, folder, ctx);
			const own = await mine.saveVersion({ ticket: ownTicket, label }, ctx);
			assert(own.saved, own.issue);
			assert.notEqual(own.saved.id, id);
			assert.deepEqual(await mine.listVersions({}, ctx), { history: [own.saved] });
			assert.deepEqual(await theirs.listVersions({}, other), { history: [saved] });
			assert.deepEqual(await theirs.downloadVersion({ id }, other), { zip });

			await people.setOwner({ person: visitor.person, owner: false }, ctx);
			await until(theirs.state, (state) => state.kind === "failed" && state.cause.kind === "denied", other);
			await refused(theirs.downloadVersion({ id }, other));
			return { kept: own.saved, demoted: saved };
		}, context);

		await pi.host.root(async (server) => {
			const vault = await server.get(VersionVault, {});
			const former = { person: visitor.person };
			const row = { ...former, id: demoted.id };
			assert.deepEqual(await vault.list(former, server), [demoted]);
			assert.deepEqual(await vault.get(row, server), { summary: demoted, files, zip });
			// Removal schedules Pi's PersonsRemoved job. Wait for the real private store, not the UI.
			await people.removePerson(former, ctx);
			await t.waitFor(
				async () => {
					assert.deepEqual(await vault.list(former, server), []);
					assert.equal(await vault.get(row, server), null);
				},
				{ timeout: 10000 },
			);
			assert.deepEqual(await vault.list({ person: user.person }, server), [kept]);
			assert.deepEqual(await vault.get({ person: user.person, id: kept.id }, server), { summary: kept, files, zip });
		}, context);
		assert.deepEqual(await mine.downloadVersion({ id: kept.id }, ctx), { zip });
	}, context);
});

it("delivers a multi-megabyte ZIP intact over the owner's real client connection", async () => {
	const user = await newOwner("Large archive fixture");
	const client = await pi.client(user, context);
	const folder = await project();
	// Incompressible GDScript comments, below the per-file and total source limits.
	for (let i = 0; i < 24; i++) {
		const body = `extends Node\n# ${randomBytes(90 * 1024).toString("base64")}\n`;
		await writeFile(join(folder, `notes-${i}.gd`), body);
	}
	await client.root(async (ctx) => {
		const library = await ctx.get(Library, {});
		const { preview, issue } = await library.prepareVersion({ folder, scene }, ctx);
		assert(preview, issue);
		assert.equal(preview.count, sources.size + 24);
		assert(preview.bytes > 2 * 1024 * 1024);
		const result = await library.saveVersion({ ticket: preview.ticket, label }, ctx);
		assert(result.saved, result.issue);
		const download = await library.downloadVersion({ id: result.saved.id }, ctx);
		assert(download.zip, download.issue);
		const bytes = Buffer.from(download.zip, "base64");
		assert.equal(bytes.length, preview.bytes);
		assert.equal(hash(bytes), preview.digest);
	}, context);
});

it("admits only one concurrent save for the last slot and never evicts an existing version", async () => {
	const user = await newOwner("Quota fixture");
	// Seed the real server tables directly; race the last two confirmations through Library.
	const existing = Array.from(
		{ length: versionLimit - 1 },
		(_, index): StoredVersion => ({
			summary: { ...source, folder: join(pi.home, `game-${index}`), label, id: randomUUID(), created: index },
			files,
			zip,
		}),
	);
	await pi.host.root(async (ctx) => {
		const vault = await ctx.get(VersionVault, {});
		await Promise.all(
			existing.map(async (version) => {
				assert.equal(await vault.put({ person: user.person, version }, ctx), "ok");
			}),
		);
	}, context);
	const client = await pi.client(user, context);
	await client.root(async (ctx) => {
		const library = await ctx.get(Library, {});
		const folders = await Promise.all([project(), project()]);
		const tickets = await Promise.all(folders.map((folder) => review(library, folder, ctx)));
		const save = (ticket: string) => library.saveVersion({ ticket, label }, ctx);
		const results = await Promise.all(tickets.map(save));
		const winner = results.find((r) => r.saved)?.saved;
		assert(winner);
		assert.deepEqual(
			results.filter((r) => !r.saved),
			[{ issue: "limit" }],
		);
		const history = [winner, ...existing.map((v) => v.summary).reverse()];
		assert.deepEqual(await library.listVersions({}, ctx), { history });
		const { id, digest } = winner;
		assert.deepEqual(await library.removeVersion({ id, digest }, ctx), { done: true });
		const remaining = folders[results.findIndex((r) => r.issue === "limit")];
		const retry = await save(await review(library, remaining, ctx));
		assert.equal(retry.saved?.folder, remaining);
	}, context);
});
