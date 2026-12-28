import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { link, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { commitBundle, commitPng, directoryId, fileVersion } from "../roam/bundle-commit.ts";
import { busy } from "../roam/transaction.ts";

function chunk(type, data) {
    const bytes = Buffer.alloc(12 + data.length);
    bytes.writeUInt32BE(data.length);
    bytes.write(type, 4);
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
}

// Keep metadata on disk, even though otherwise identical previews discard it.
function png(comment = "source", width = 1) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width);
    header.writeUInt32BE(1, 4);
    header[8] = 8;
    header[9] = 6;
    return Buffer.concat([
        Buffer.from("89504e470d0a1a0a", "hex"),
        chunk("IHDR", header),
        chunk("tEXt", Buffer.from(`Comment\0${comment}`)),
        chunk("IDAT", deflateSync(Buffer.alloc(1 + 4 * width))),
        chunk("IEND", Buffer.alloc(0)),
    ]);
}

const yes = () => true;
const checked = async () => true;
const locked = path => busy.has(process.platform === "win32" ? path.toLowerCase() : path);
function success(result) {
    assert.equal(result.error, "");
    assert.equal(result.warning, undefined);
    assert.ok(result.version);
    return result.version;
}
function fail(result) {
    assert.ok(result.error);
    assert.equal(result.version, undefined);
    assert.equal(result.warning, undefined);
}

async function fixture(t, key = "Sprite.png") {
    await mkdir(".cache", {recursive: true});
    const base = await mkdtemp(resolve(".cache/png-bundle-"));
    t.after(() => rm(base, {recursive: true, force: true, maxRetries: 3}));
    const folder = join(base, "game");
    const path = name => join(folder, name);
    const source = path("scenes/Level 1.tscn"), image = path(key);
    const cache = path(".godot/imported/existing.ctex");
    await mkdir(path("scenes"), {recursive: true});
    await mkdir(path(".godot/imported"), {recursive: true});
    await writeFile(cache, "native cache");
    await writeFile(path("project.godot"), "config_version=5\n[application]\n");
    const header = "\uFEFF[gd_scene format=3]\r\n";
    const node = '[node name="Stage" type="Node2D"]\r\n';
    const before = header + node;
    const after = header + `[ext_resource type="Texture2D" path="res://${key}" id="1"]\r\n` + node
        + '[node name="Art" type="Sprite2D" parent="."]\r\ntexture = ExtResource("1")\r\n';
    await writeFile(source, before);
    const scene = {key: "scenes/Level 1.tscn", before, after, version: await fileVersion(source)};
    const root = {folder, rootId: await directoryId(folder)};
    const data = png();
    const commit = ({change = scene, name = key, bytes = data, valid = yes, check = checked, receipt} = {}) =>
        commitPng(root, change, name, bytes, valid, check, receipt);
    const versions = () => Promise.all([fileVersion(source), fileVersion(image)]);
    async function verify(applied) {
        assert.equal(await readFile(source, "utf8"), applied ? after : before);
        if (applied) assert.ok((await readFile(image)).equals(data));
        else assert.ok(!existsSync(image));
        assert.equal(await readFile(cache, "utf8"), "native cache");
        for (const p of [folder, source, image]) assert.ok(!locked(p));
        for (const p of [folder, path("scenes")])
            assert.deepEqual((await readdir(p)).filter(s => s.startsWith(".studio-review-")), []);
    }
    return {root, scene, key, data, path, source, image, commit, versions, verify};
}

test("owner PNG commit snapshots original bytes, locks the whole pair and checks the base on Apply and Undo", async t => {
    const {root, scene, data, source, image, commit, versions, verify} = await fixture(t, "addons.png");
    const checks = [];
    const check = async () => {
        checks.push([locked(root.folder), locked(source), locked(image), existsSync(image)]);
        return true;
    };
    const bytes = Buffer.from(data), change = {...scene};
    const pending = commit({bytes, change, check});
    bytes.fill(0);
    change.after = "not reviewed";
    fail(await commitBundle(root, [scene], yes, checked));
    const receipt = success(await pending);
    assert.deepEqual(receipt.split(";").slice(1), await versions());
    await verify(true);
    fail(await commit({receipt, check: async () => false}));
    await verify(true);
    success(await commit({receipt, check}));
    assert.deepEqual(checks, [[true, true, true, false], [true, true, true, true]]);
    fail(await commit({receipt}));
    await verify(false);
});

test("agent bundles cannot add PNGs, pass buffers as text or opt into a binary operation at runtime", async t => {
    const {root, scene, key, data, source, image, verify} = await fixture(t);
    for (const change of [
        {key, before: null, after: data, version: ""},
        {key, before: null, after: "string", version: "", png: data},
        {...scene, after: data},
        {key: "X.gd", before: null, after: data, version: ""},
    ]) fail(await commitBundle(root, [change], yes, checked));
    const extra = {key, data};
    const receipt = success(await commitBundle(root, [{...scene, png: extra}], yes, checked, undefined, extra));
    assert.ok(!existsSync(image));
    assert.equal(await readFile(source, "utf8"), scene.after);
    success(await commitBundle(root, [scene], yes, checked, receipt));
    await verify(false);
});

test("only one existing allowlisted scene, one simple name and an ordinary valid PNG are accepted", async t => {
    const {scene, path, data, source, commit, verify} = await fixture(t, "A".repeat(60) + ".png");
    for (const name of ["../X.png", "scenes/X.png", "scenes\\X.png", "x.png:y.png", ".x.png", "x..png", "X.PNG",
        "Apng", "aXpng", "a.png.import", "2d.png", "a-b.png", "ü.png", "A".repeat(61) + ".png", "con.png",
        "cOnIn$.png", "CONOUT$.png", "NUL.png", "PRN.png", "aux.png", "com0.png", "Lpt9.png"])
        fail(await commit({name}));
    const corrupt = Buffer.from(data);
    corrupt[corrupt.length - 1] ^= 1;
    for (const bytes of [Buffer.from("fake"), corrupt, new Uint8Array(data), "not bytes", png("large", 513), Buffer.alloc(131073)])
        fail(await commit({bytes}));
    await writeFile(path("script.gd"), scene.before);
    for (const change of [
        {...scene, key: "script.gd", version: await fileVersion(path("script.gd"))},
        {...scene, key: "New.tscn", before: null, version: ""},
        {...scene, after: data}, {...scene, after: "invalid\0text"}, {...scene, before: "stale"}, [scene, scene],
    ]) fail(await commit({change}));
    fail(await commit({valid: () => false}));
    fail(await commit({check: async () => false}));
    assert.equal(await fileVersion(source), scene.version);
    assert.equal(await readFile(path("script.gd"), "utf8"), scene.before);
    assert.ok(!existsSync(path("../X.png")));
    await verify(false);
    success(await commit());
    await verify(true);
});

test("case-folded files, directories and import sidecars block creation, including a late competing writer", async t => {
    const {path, source, image, scene, commit, verify} = await fixture(t);
    for (const name of ["Sprite.png", "SPRITE.PNG", "Sprite.png.import", "sPRITE.png.IMPORT"]) {
        const p = path(name);
        await writeFile(p, "existing");
        fail(await commit());
        assert.equal(await readFile(p, "utf8"), "existing");
        await unlink(p);
        await mkdir(p);
        fail(await commit());
        assert.deepEqual(await readdir(p), []);
        await rm(p, {recursive: true});
    }
    fail(await commit({check: async () => {
        await writeFile(image, "concurrent", {flag: "wx"});
        return true;
    }}));
    assert.equal(await readFile(image, "utf8"), "concurrent");
    await unlink(image);
    assert.equal(await fileVersion(source), scene.version);
    await verify(false);
});

test("stale receipts, external edits, extra links and same-byte replacements prevent the entire Undo", async t => {
    const {root, scene, source, image, path, commit, versions, verify} = await fixture(t);
    const receipt = success(await commit());
    const installed = await versions();
    fail(await commitBundle(root, [scene], yes, checked, receipt));
    fail(await commit({receipt: receipt.split(";").slice(0, 2).join(";")}));
    fail(await commit({receipt, bytes: png("changed metadata")}));
    fail(await commit({receipt, change: {...scene, before: "wrong"}}));
    for (const p of [image, source]) {
        const backup = path(".original");
        await link(p, backup);
        fail(await commit({receipt}));
        await unlink(backup);
        await rename(p, backup);
        await writeFile(p, await readFile(backup));
        fail(await commit({receipt}));
        await writeFile(p, "external change");
        fail(await commit({receipt}));
        assert.equal(await readFile(p, "utf8"), "external change");
        await unlink(p);
        await rename(backup, p);
        assert.deepEqual(await versions(), installed);
        await verify(true);
    }
    success(await commit({receipt}));
    await verify(false);
});

test("a sidecar appearing mid-Apply or before or during Undo is never removed", async t => {
    const {image, commit, verify, versions} = await fixture(t);
    const sidecar = image + ".IMPORT";
    fail(await commit({valid: () => {
        if (existsSync(image) && !existsSync(sidecar)) writeFileSync(sidecar, "native", {flag: "wx"});
        return true;
    }}));
    assert.equal(await readFile(sidecar, "utf8"), "native");
    await verify(false);
    await unlink(sidecar);
    const receipt = success(await commit());
    const installed = await versions();
    fail(await commit({receipt, check: async () => {
        await writeFile(sidecar, "native");
        return true;
    }}));
    fail(await commit({receipt}));
    assert.deepEqual(await versions(), installed);
    assert.equal(await readFile(sidecar, "utf8"), "native");
    await verify(true);
});

test("late revocation rolls back both files and preserves a retryable Undo", async t => {
    const {image, source, scene, commit, versions, verify} = await fixture(t);
    const revoked = () => !existsSync(image) || !existsSync(source) || readFileSync(source, "utf8") !== scene.after;
    fail(await commit({valid: revoked}));
    assert.equal(await fileVersion(source), scene.version);
    await verify(false);
    const receipt = success(await commit());
    const installed = await versions();
    fail(await commit({receipt, valid: () => existsSync(image)}));
    assert.deepEqual(await versions(), installed);
    await verify(true);
    success(await commit({receipt}));
    await verify(false);
});

test("a writer filling the Undo gap wins; keep the original PNG for recovery and roll back the scene", async t => {
    const {root, data, image, source, scene, commit} = await fixture(t);
    const receipt = success(await commit());
    const installedScene = await fileVersion(source);
    const result = await commit({receipt, valid: () => {
        if (!existsSync(image)) writeFileSync(image, "concurrent", {flag: "wx"});
        return true;
    }});
    assert.ok(result.error);
    assert.equal(result.version, undefined);
    assert.equal(await readFile(image, "utf8"), "concurrent");
    assert.equal(await readFile(source, "utf8"), scene.after);
    assert.equal(await fileVersion(source), installedScene);
    const recovery = (await readdir(root.folder)).find(s => s.startsWith(".studio-review-"));
    assert.ok(recovery && result.warning?.includes(recovery));
    assert.ok((await readFile(join(root.folder, recovery, "original"))).equals(data));
    for (const p of [root.folder, source, image]) assert.ok(!locked(p));
});

test("replaced project roots and swapped or redirected scene parents are rejected", async t => {
    const {root, path, source, commit, verify} = await fixture(t);
    const moved = root.folder + "-moved";
    fail(await commit({check: async () => {
        await rename(root.folder, moved);
        await mkdir(root.folder);
        return true;
    }}));
    assert.deepEqual(await readdir(root.folder), []);
    await rm(root.folder, {recursive: true});
    await rename(moved, root.folder);
    await verify(false);
    const receipt = success(await commit());
    await rename(path("scenes"), moved);
    await mkdir(path("scenes"));
    const original = join(moved, "Level 1.tscn");
    await rename(original, source);
    fail(await commit({receipt}));
    await verify(true);
    await rename(source, original);
    await rm(path("scenes"), {recursive: true});
    await symlink(moved, path("scenes"), "junction");
    fail(await commit({receipt}));
    await verify(true);
});
