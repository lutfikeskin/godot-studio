import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { crc32, deflateSync, inflateRawSync } from "node:zlib";
import { directoryId } from "../roam/bundle-commit.ts";
import {projectPack} from "../roam/library.ts";
import {pngReview} from "../roam/png-review.ts";
import {sourceCatalog} from "../roam/source-server.ts";
import { validatePng } from "../roam/png.ts";
import { serveProjects } from "../roam/project-review.ts";
import { serveReviews } from "../roam/review-server.ts";
import { archive, capture, inventory, saveBundle, workbench } from "../roam/workbench.ts";

const scene = "main.tscn";
const texture = "art/star.png";
const secret = "PRIVATE_TEXTURE_METADATA";
const driver = Buffer.from("# test driver");
function chunk(name, body) {
	const data = Buffer.alloc(12 + body.length);
	data.writeUInt32BE(body.length);
	data.write(name, 4);
	body.copy(data, 8);
	data.writeUInt32BE(crc32(data.subarray(4, -4)), data.length - 4);
	return data;
}
const noise = (size, seed) => createHash("shake256", { outputLength: size }).update(seed).digest();
function png(width = 1, note = secret, height = width, seed) {
	const stride = width * 3 + 1;
	const rows = seed ? noise(stride * height, seed) : Buffer.alloc(stride * height);
	for (let i = 0; i < rows.length; i += stride) rows[i] = 0;
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width);
	header.writeUInt32BE(height, 4);
	header[8] = 8;
	header[9] = 2;
	return Buffer.concat([
		Buffer.from("89504e470d0a1a0a", "hex"),
		chunk("IHDR", header),
		chunk("tEXt", Buffer.from(`Comment\0${note}`)),
		chunk("IDAT", deflateSync(rows)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}
const sprite = (key, type = "Sprite2D") =>
	`[gd_scene format=3]\n[ext_resource type="Texture2D" path="res://${key}" id="1"]\n` +
	`[node name="Star" type="${type}"]\ntexture = ExtResource("1")\n`;
const script = (key) => `extends Node\nconst SPRITE = preload("res://${key}")\n`;
function fixture(t) {
	mkdirSync(".cache", { recursive: true });
	const folder = mkdtempSync(resolve(".cache/png-workbench-"));
	t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }));
	mkdirSync(join(folder, "art"));
	const put = (key, data) => writeFileSync(join(folder, key), data);
	put("project.godot", 'config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n');
	put(scene, sprite(texture));
	put(texture, png());
	return { folder, put, snapshot: () => capture(folder, scene) };
}
function unpack(zip) {
	const files = new Map();
	let pos = 0;
	while (zip.readUInt32LE(pos) === 0x04034b50) {
		const size = zip.readUInt32LE(pos + 18),
			length = zip.readUInt16LE(pos + 26);
		const name = zip.toString("utf8", pos + 30, pos + 30 + length);
		pos += 30 + length;
		files.set(name, inflateRawSync(zip.subarray(pos, pos + size)));
		pos += size;
	}
	assert.equal(zip.readUInt32LE(pos), 0x02014b50);
	return files;
}
function textOnly(...results) {
	const text = JSON.stringify(results);
	assert(!text.includes(secret) && !text.includes("iVBOR") && !text.includes('"type":"Buffer"'));
}
const stage = (w, key, body) => w.stage({ revision: w.revision(), key, body, mode: "file" });
const submit = (w) => w.submit({ revision: w.revision(), summary: "Update star" });

test("Project Review admits referenced PNGs as closed dependency leaves, never as source or draft files", async (t) => {
	const { put, snapshot } = fixture(t);
	put("extra.gd", script(texture));
	put("private.png", png());
	put("unused.png", Buffer.alloc(131073));
	const s = await snapshot();
	const w = workbench(s);
	const manifest = inventory(s, "ticket");
	assert.deepEqual(manifest.pngs, [texture]);
	assert.deepEqual(
		manifest.rows.map((r) => r.key),
		["extra.gd", scene],
	);
	assert.deepEqual([...s.images.keys()], [texture]);
	assert(s.images.get(texture).equals(png()));
	const list = w.project({});
	assert.equal(list.count, 2);
	assert.equal(list.pngs, undefined);
	assert(!JSON.stringify(list).includes("private.png"));
	for (const key of [scene, "extra.gd"]) {
		assert.deepEqual(w.project({ key, links: true }).edges, [{ uses: texture, resolved: true }]);
	}
	assert.deepEqual(w.project({ find: secret }).matches, []);
	for (const key of [texture, "private.png", "missing.png"]) {
		assert.deepEqual(w.project({ key }), { error: "Not in this project snapshot." });
		assert(stage(w, key, "not a PNG").error);
	}
	put("later.png", png());
	for (const key of ["private.png", "later.png", "art/Star.png", "../outside.png", "absent.png"]) {
		assert.match(stage(w, scene, sprite(key)).error, /snapshot/);
		assert.match(stage(w, "new.gd", script(key)).error, /snapshot/);
	}
	assert.equal(w.revision(), list.revision);
	assert(stage(w, "new.gd", script(texture)).revision);
	const proposal = submit(w);
	assert.deepEqual(
		proposal.changes.map((c) => c.key),
		["new.gd"],
	);
	textOnly(manifest, list, w.project({ key: scene }), w.project({ key: texture }), proposal);
});

test("ZIP keeps original metadata, trial pack regenerates only its closure, Apply detects metadata-only conflicts", async (t) => {
	const { folder, put, snapshot } = fixture(t);
	const other = "art/planet.png";
	put("space.tscn", sprite(other, "Sprite3D"));
	put(other, png(2));
	put(`${texture}.import`, secret);
	mkdirSync(join(folder, ".godot"));
	put(".godot/cache.ctex", secret);
	const s = await snapshot();
	const w = workbench(s);
	assert(stage(w, scene, sprite(other)).revision);
	const proposal = submit(w);
	assert.equal(proposal.changes.length, 1);
	textOnly(proposal);
	put("unused.png", png());
	assert.equal((await snapshot()).stamp, s.stamp);
	const otherNote = "X".repeat(secret.length);
	put(other, png(2, otherNote));
	assert.notEqual((await snapshot()).stamp, s.stamp);
	assert((await saveBundle(proposal, () => true)).error);
	assert.equal(readFileSync(join(folder, scene), "utf8"), sprite(texture));
	rmSync(join(folder, other)); // Neither the owner ZIP nor a draft can depend on a new disk read.
	const native = unpack(Buffer.from(archive(s), "base64"));
	assert.deepEqual([...native.keys()].sort(), ["project.godot", scene, "space.tscn", texture, other].sort());
	assert(native.get(texture).equals(png()));
	assert(native.get(other).equals(png(2)));
	assert.equal(native.get(scene).toString(), sprite(texture));
	const web = unpack(w.playPack(w.revision(), scene, driver));
	assert.equal(web.get(scene).toString(), sprite(other));
	assert(!web.has(other) && !web.has(`${texture}.import`) && !web.has("space.tscn"));
	assert(![...web.values()].some((b) => b.includes(secret) || b.includes(otherNote)));
	const ctex = [...web.keys()].filter((name) => name.endsWith(".ctex"));
	assert.equal(ctex.length, 1);
	assert(web.get(`${other}.import`).includes(`res://${ctex[0]}`));
	assert(web.get(ctex[0]).includes(validatePng(png(2)).png));
	put(other, png(2));
	const applied = await saveBundle(proposal, () => true);
	assert(applied.version, applied.error);
	assert((await saveBundle(proposal, () => true, applied.version)).version);
	assert(readFileSync(join(folder, other)).equals(png(2)));
});

test("changing a texture path must drop its unverified import UID", async (t) => {
	const { put, snapshot } = fixture(t);
	const other = "art/planet.png";
	const saved = sprite(texture).replace('path="', 'uid="uid://x1star" path="');
	put(scene, saved);
	put(other, png(2));
	put("space.tscn", sprite(other));
	const w = workbench(await snapshot());
	const rev = w.revision();
	assert.match(stage(w, scene, saved.replace(texture, other)).error, /Unverified PNG UID/);
	assert.equal(w.revision(), rev);
	assert(stage(w, scene, sprite(other)).revision);
	assert.equal(submit(w).changes[0].after, sprite(other));
});

test("submit preflights the compressed main and selected Web closures, not every saved scene", async (t) => {
	const { folder, put } = fixture(t);
	const selected = "selected.tscn";
	const keys = Array.from({ length: 16 }, (_, i) => `art/tile${i}.png`);
	for (const key of keys) put(key, png(200, secret, 160, key));
	const tiles = (paths) =>
		[
			"[gd_scene format=3]",
			...paths.map((key, i) => `[ext_resource type="Texture2D" path="res://${key}" id="${i}"]`),
			'[node name="Tiles" type="Node2D"]',
			...paths.map((_, i) => `[node name="Tile${i}" type="Sprite2D" parent="."]\ntexture = ExtResource("${i}")`),
			"",
		].join("\n");
	put(scene, tiles(keys.slice(0, 8)));
	put(selected, tiles(keys.slice(8)));
	put("unused.tscn", tiles(keys));
	const w = workbench(await capture(folder, selected));
	rmSync(join(folder, "art"), { recursive: true }); // Preflight must use only the closed snapshot.
	assert(stage(w, "extra.gd", "extends Node\n").revision);
	assert.equal(submit(w).changes.length, 1);
	for (const target of [scene, selected]) {
		assert(stage(w, target, tiles(keys)).revision);
		const result = submit(w);
		textOnly(result);
		assert.match(result.error, /1\.5 MB/);
		assert.equal(result.key, target);
		assert(w.stage({ key: target, mode: "reset", revision: w.revision() }).revision);
	}
});

test("a missing or case-mismatched dependency cannot be discovered after the snapshot", async (t) => {
	const { folder, put, snapshot } = fixture(t);
	put(scene, sprite("art/STAR.png"));
	const s = await snapshot();
	assert.equal(s.images.size, 0);
	rmSync(join(folder, texture));
	put("art/STAR.png", png());
	const w = workbench(s);
	assert.equal(w.project({ key: scene, links: true }).edges[0].resolved, false);
	assert(stage(w, "test.gd", "extends Node\n").revision);
	assert.match(submit(w).error, /Missing/);
	assert.throws(() => archive(s));
	assert.throws(() => w.playPack(w.revision(), scene, driver));
});

test("capture validates referenced bytes, counts distinct PNGs and applies the total pixel budget", async (t) => {
	const { put, snapshot } = fixture(t);
	for (const bad of [Buffer.from(secret), png(513), png(1, "x".repeat(131072))]) {
		put(texture, bad);
		await assert.rejects(snapshot());
	}
	const keys = Array.from({ length: 16 }, (_, i) => `image${i}.png`);
	const refs = (count) =>
		put(
			"paths.gd",
			keys
				.slice(0, count)
				.map((k, i) => `const P${i} = "res://${k}"\n`)
				.join(""),
		);
	put(texture, png());
	for (const k of keys) put(k, png());
	refs(15);
	assert.equal((await snapshot()).images.size, 16);
	refs(16);
	await assert.rejects(snapshot());
	put(texture, png(512));
	for (const key of keys.slice(0, 3)) put(key, png(512));
	refs(3);
	assert.equal((await snapshot()).images.size, 4);
	refs(4);
	await assert.rejects(snapshot());
});

for (const limit of ["3 MiB", "512 files"]) {
	test(`both capture and drafts count PNGs toward ${limit}`, async (t) => {
		const { put, snapshot } = fixture(t);
		if (limit === "3 MiB") {
			for (let i = 0; i < 23; i++) put(`${i}.gdshader`, " ".repeat(131072));
			put("rest.gdshader", " ".repeat(131072 - png().length - Buffer.byteLength(sprite(texture))));
		} else {
			for (let i = 0; i < 510; i++) put(`${i}.gdshader`, "");
		}
		const w = workbench(await snapshot());
		assert(stage(w, "more.gd", "#").revision);
		assert.match(submit(w).error, /large/);
		assert.throws(() => w.playPack(w.revision(), scene, driver));
		put("more.gd", "#");
		await assert.rejects(snapshot());
	});
}

// Exercise the actual owner methods and trial state machine with an in-process
// facet host. No running Pi, engine, browser, bridge build or sign-in service.
async function ownerScope(t, folder, lensFiles) {
	const session = "test",
		thing = "frame",
		at = { machine: "device", folder };
	const owner = { principal: { kind: "person", person: "owner", signIn: "login" } };
	const rootId = await directoryId(folder);
	const self = {
		writable: () => ({ set() {} }),
		derive: () => "",
		get: () => ({ thing: { value: at.machine }, rows: {} }),
		liveQuery: () => ({ value: { rows: [owner.principal], more: false } }),
		on() {},
		open: (_, close) => t.after(close),
	};
	let desk, scope;
	const reviews = serveReviews(
		{
			serve(_, setup) {
				desk = setup({ session, ...at }, owner.principal, {}, self);
			},
		},
		() => undefined,
		() => {},
	);
	const projects = serveProjects(
		{
			serve(_, setup) {
				scope = setup({ session }, owner.principal, {}, self);
			},
			references: () => ({ value: [{ params: { session }, principal: owner.principal }] }),
		},
		{ entry: async () => ({ folder, rootId, scene }) },
		reviews,
		lensFiles,
	);
	const share = async () => {
		const { manifest } = await scope.preview({ at, run: "test" }, owner);
		assert((await scope.allow({ ticket: manifest.ticket, thing }, owner)).grant);
		return manifest;
	};
	async function enable(ticket, permissions = {}) {
		const { task } = JSON.parse(await scope.readTrial({ ticket }, owner));
		return { ticket, enable: true, window: task.window, ...permissions };
	}
	function start(frames) {
		const plan = JSON.stringify([{ op: "check", path: ".", property: "exists", value: true, cmp: "eq", ms: 0 }]);
		const result = projects.call(
			session,
			thing,
			at,
			(w, _, tests) => tests.start(w, { revision: w.revision(), plan, frames }),
			true,
		);
		return JSON.parse(result.data);
	}
	function propose(body) {
		const result = projects.call(
			session,
			thing,
			at,
			(w, lease) => {
				assert(stage(w, scene, body).revision);
				const patch = submit(w);
				if (patch.error) return patch;
				assert(reviews.submit(session, lease, patch));
				return { id: patch.view.id };
			},
			true,
		);
		return JSON.parse(result.data);
	}
	return { scope, owner, share, enable, start, propose, reject: (id) => desk.reject({ id }, owner) };
}

test("owner preview binds the Inspect bridge to the quota check across grant and rejection", async (t) => {
	const { folder, put } = fixture(t);
	const other = "art/planet.png";
	put(other, png(200, secret, 160, other));
	put("space.tscn", sprite(other));
	let reads = 0;
	const { share, propose, reject } = await ownerScope(t, folder, async () => {
		reads++;
		return new Map([["lens.gd", noise(1_440_000, "private Inspect bridge")]]);
	});
	await share();
	assert.equal(reads, 1);
	assert.match(propose(sprite(other)).error, /1\.5 MB/);
	const { id } = propose(sprite(texture).replace("Star", "Comet"));
	assert(id);
	assert(await reject(id));
	assert.match(propose(sprite(other)).error, /1\.5 MB/);
	assert.equal(reads, 1);
});

test("owner testing RPC requires a fresh explicit PNG grant, independently of frame sharing", async (t) => {
	const { folder } = fixture(t);
	const { scope, owner, share, enable, start } = await ownerScope(t, folder);
	const manifest = await share();
	const { ticket } = manifest;
	assert.deepEqual(manifest.pngs, [texture]);
	assert.deepEqual(await scope.peek({ ticket, key: texture }, owner), {});
	textOnly(manifest, await scope.peek({ ticket, key: scene }, owner));
	const agent = { principal: { kind: "agent" } };
	assert.equal((await scope.download({ ticket }, agent)).zip, undefined);
	const { zip } = await scope.download({ ticket }, owner);
	assert(unpack(Buffer.from(zip, "base64")).get(texture).equals(png()));
	assert.equal(await scope.testing(await enable(ticket), owner), false);
	assert.equal(await scope.testing(await enable(ticket, { allowPng: false }), owner), false);
	assert.equal(await scope.testing(await enable(ticket, { allowPng: true }), agent), false);
	assert.equal(await scope.visuals(await enable(ticket), owner), false);
	assert.match(start().error, /permission/);
	assert.equal(await scope.testing(await enable(ticket, { allowPng: true }), owner), true);
	assert.match(start([0]).error, /frame sharing/);
	assert.equal(await scope.visuals(await enable(ticket), owner), true);
	const { id } = start([0]);
	assert(id);
	assert.equal(await scope.testing(await enable(ticket), owner), false);
	assert.deepEqual(await scope.begin({ ticket, id }, owner), {});
	assert.match(start().error, /permission/);
	assert.equal(await scope.testing(await enable(ticket, { allowPng: true }), owner), true);
	assert.equal(start().state, "queued");
	assert.equal(await scope.close({ ticket }, owner), true);
	const fresh = await share();
	assert.equal(await scope.testing(await enable(fresh.ticket, { ticket, allowPng: true }), owner), false);
	assert.equal(await scope.testing(await enable(fresh.ticket), owner), false);
	assert.match(start().error, /permission/);
});

test("an unused PNG neither enters the manifest nor changes text-only test approval", async (t) => {
	const { folder, put } = fixture(t);
	put(scene, '[gd_scene format=3]\n[node name="Game" type="Node"]\n');
	let reads = 0;
	const { scope, owner, share, enable, start } = await ownerScope(t, folder, async () => {
		reads++;
		return new Map();
	});
	const manifest = await share();
	assert.equal(reads, 0);
	assert(!("pngs" in manifest));
	assert.equal(await scope.testing(await enable(manifest.ticket), owner), true);
	assert.equal(start().state, "queued");
	assert.equal(await scope.close({ ticket: manifest.ticket }, owner), true);
	put(scene, sprite(texture));
	const fresh = await share();
	assert.equal(reads, 1);
	assert.deepEqual(fresh.pngs, [texture]);
	assert.equal(await scope.testing(await enable(fresh.ticket), owner), false);
	assert.match(start().error, /permission/);
});

test("owner placement in a child also has to fit the main Web package",async t=>{
    const {folder,put}=fixture(t);
    put("child.tscn",'[gd_scene format=3]\n[node name="Child" type="Node2D"]\n');
    put(scene,'[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://child.tscn" id="1"]\n[node name="Parent" type="Node2D"]\n[node name="Child" parent="." instance=ExtResource("1")]\n;'+noise(70000,"parent").toString("base64")+"\n");
    const sources=sourceCatalog();
    const image=png(200,secret,160,"badge");
    const bridge=new Map([["lens.gd",noise(1_350_000,"fixture bridge")]]);
    await projectPack(folder,scene,bridge);
    await projectPack(folder,"child.tscn",bridge,(root,files)=>sources.record("child","owner",root,files));
    const api=pngReview(sources,async()=>bridge);
    const request={folder,run:"child:1:1",key:"Badge.png",x:1,y:2,data:image.toString("base64")};
    assert.equal((await api.prepare("owner",request)).issue,"limit");
    // Remove only the parent bulk; the same child, bridge and PNG now fit.
    put(scene,readFileSync(join(folder,scene),"utf8").split(";")[0]);
    assert((await api.prepare("owner",request)).proposal);
});
