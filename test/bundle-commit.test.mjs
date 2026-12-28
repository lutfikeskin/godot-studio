import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { chmod, link, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { commitBundle, directoryId, fileVersion } from "../roam/bundle-commit.ts";
import { busy } from "../roam/transaction.ts";

const yes = () => true;
const checked = async () => true;
const create = (key, after = "extends Node\n") => ({key, before: null, version: "", after});
const lockKey = path => process.platform === "win32" ? path.toLowerCase() : path;
const temporary = dir => readdirSync(dir).filter(name => name.startsWith(".studio-review-"));
const success = result => {
    assert.equal(result.error, "");
    assert.equal(result.warning, undefined);
    assert.ok(result.version);
    return result.version;
};
const fail = result => {
    assert.ok(result.error);
    assert.equal(result.version, undefined);
    return result;
};

async function fixture(t) {
    await mkdir(".cache", {recursive: true});
    const base = await mkdtemp(resolve(".cache/bundle-"));
    t.after(() => rm(base, {recursive: true, force: true, maxRetries: 3}));
    const folder = join(base, "game");
    const path = key => join(folder, key);
    await mkdir(path("scripts"), {recursive: true});
    await writeFile(path("project.godot"), 'config_version=5\n[application]\nconfig/name="City"');
    const update = async (key, before, after) => {
        await writeFile(path(key), before);
        return {key, before, after, version: await fileVersion(path(key))};
    };
    const scene = await update("main.tscn", "[gd_scene format=3]\n", "[gd_scene format=3]\n; new\n");
    const script = await update("scripts/Kapı test.gd", "\uFEFFextends Node\r\n# şehir\r\n", "extends Node\n# şehir 2\n");
    const fresh = create("_Player1.gd");
    const changes = [scene, script, fresh, create("NewLevel.tscn", "[gd_scene format=3]\n")];
    async function verify(applied, {clean = true, initial = false} = {}) {
        for (const change of changes) {
            const p = path(change.key);
            const content = applied ? change.after : change.before;
            if (content === null) assert(!existsSync(p), p);
            else {
                assert.deepEqual(await readFile(p), Buffer.from(content));
                assert.equal((await stat(p)).nlink, 1);
                if (initial) assert.equal(await fileVersion(p), change.version);
            }
            assert(!busy.has(lockKey(p)));
        }
        if (clean) for (const dir of [folder, path("scripts")]) assert.deepEqual(temporary(dir), []);
    }
    const project = { folder, rootId: await directoryId(folder) };
    return {project, path, changes, scene, script, fresh, verify};
}

test("locked base check before staging; exact mixed round trip; undo ignores unrelated files", async t => {
    const {project, path, changes, script, verify} = await fixture(t);
    const mode = (await stat(path(script.key))).mode;
    let calls = 0, locked;
    const check = async () => {
        calls++;
        locked = changes.every(c => busy.has(lockKey(path(c.key)))) && !temporary(project.folder).length;
        return true;
    };
    const [a, b] = await Promise.all([commitBundle(project, changes, yes, check), commitBundle(project, changes, yes, check)]);
    const receipt = success(a);
    fail(b);
    assert(locked);
    assert.equal(calls, 1);
    await verify(true);
    assert.equal((await stat(path(script.key))).mode, mode);
    await writeFile(path("external.cs"), "unrelated edit");
    success(await commitBundle(project, changes, yes, check, receipt));
    assert.equal(calls, 1);
    await verify(false);
    assert.equal((await stat(path(script.key))).mode, mode);
    assert.equal(await readFile(path("external.cs"), "utf8"), "unrelated edit");
    fail(await commitBundle(project, changes, yes, check, receipt));
});

test("an existing single-file lock blocks the entire plan without releasing someone else's lock", async t => {
    const {project, path, changes, script, verify} = await fixture(t);
    const key = lockKey(path(script.key));
    busy.add(key);
    try {
        let calls = 0;
        fail(await commitBundle(project, changes, yes, async () => { calls++; return true; }));
        assert.equal(calls, 0);
        assert(busy.has(key));
    } finally { busy.delete(key); }
    await verify(false, {initial:true});
});

test("read-only, linked, oversized and missing files have no version; same-text replacement refuses", async t => {
    const {project, path, changes, script, verify} = await fixture(t);
    const p = path(script.key), alias = path("other.gd");
    assert.equal(await fileVersion(alias), "");
    await writeFile(alias, Buffer.alloc(131072));
    assert(await fileVersion(alias));
    await writeFile(alias, Buffer.alloc(131073));
    assert.equal(await fileVersion(alias), "");
    await unlink(alias);
    await chmod(p, 0o444);
    try {
        assert.equal(await fileVersion(p), "");
        fail(await commitBundle(project, changes, yes, checked));
    } finally { await chmod(p, 0o644); }
    await link(p, alias);
    assert.equal(await fileVersion(p), "");
    fail(await commitBundle(project, changes, yes, checked));
    await unlink(alias);
    await rename(p, alias);
    await writeFile(p, script.before);
    fail(await commitBundle(project, changes, yes, checked));
    await verify(false);
});

test("exact allowlist for existing keys and simple, non-reserved root names for additions", async t => {
    const {project, path, scene, verify} = await fixture(t);
    const bad = async change => fail(await commitBundle(project, [scene, change], yes, checked));
    for (const name of ["../escape.gd", "scripts/nested.gd", "scripts\\nested.gd", "_1.gd:ads.gd", "aux.gd", "nUl.tscn",
        "lpt1.gd", "COM0.gd", "con.gd", "New.GD", "x.tres", "üp.gd", "a.b.gd", "a-.gd", "1start.gd", "a".repeat(61)+".gd"])
        await bad(create(name));
    await bad(scene);
    await bad(create("Large.gd", "ğ".repeat(65537)));
    await bad(create("nulByte.gd", "x\0"));
    for (const key of ["../outside.gd", ".hidden.gd", "Wrong.GD", "res.tres", "existing.gd"]) {
        await writeFile(path(key), "do not touch");
        if (key === "existing.gd") await bad(create(key));
        else await bad({key, before:"do not touch", after:"replace", version:await fileVersion(path(key))});
        assert.equal(await readFile(path(key), "utf8"), "do not touch");
    }
    assert(!existsSync(path("../escape.gd")));
    await verify(false, {initial:true});
});

test("false base, expired approval and wrong before bytes all fail before making any changes", async t => {
    const {project, changes, scene, verify} = await fixture(t);
    let active = true;
    fail(await commitBundle(project, changes, yes, async () => false));
    fail(await commitBundle(project, changes, () => false, checked));
    fail(await commitBundle(project, changes, () => active, async () => { active = false; return true; }));
    fail(await commitBundle(project, [{...scene, before:scene.before.replace("3", "2")}], yes, checked));
    fail(await commitBundle(project, [{...scene, version:""}], yes, checked));
    await verify(false, {initial:true});
});

test("undo preflights every installed identity and byte sequence; no partial undo on an edit", async t => {
    const {project, path, changes, script, fresh, verify} = await fixture(t);
    const receipt = success(await commitBundle(project, changes, yes, checked));
    const undo = (plan = changes, token = receipt) => commitBundle(project, plan, yes, checked, token);
    fail(await undo(changes.slice(1)));
    fail(await undo(changes.map(c => c === script ? {...c, before:"wrong"} : c)));
    fail(await undo(changes, ""));
    const p = path(fresh.key), original = path(".kept");
    await rename(p, original);
    await writeFile(p, fresh.after);
    fail(await undo());
    await verify(true);
    await writeFile(p, "external edit");
    fail(await undo());
    assert.equal(await readFile(p, "utf8"), "external edit");
    await unlink(p);
    await rename(original, p);
    await verify(true);
    success(await undo());
    await verify(false);
});

test("late revocation rolls back replacements and additions; revoked undo can be retried", async t => {
    const {project, path, changes, fresh, verify} = await fixture(t);
    const p = path(fresh.key);
    let revoked = false;
    const revoke = applied => () => {
        if (existsSync(p) === applied) revoked = true;
        return !revoked;
    };
    fail(await commitBundle(project, changes, revoke(true), checked));
    assert(revoked);
    await verify(false, {initial:true});
    const receipt = success(await commitBundle(project, changes, yes, checked));
    revoked = false;
    fail(await commitBundle(project, changes, revoke(false), checked, receipt));
    assert(revoked);
    await verify(true);
    success(await commitBundle(project, changes, yes, checked, receipt));
    await verify(false);
});

test("late add collision leaves the other writer alone and restores all earlier slots", async t => {
    const {project, path, changes, fresh, verify} = await fixture(t);
    const last = path(changes.at(-1).key);
    const result = await commitBundle(project, changes, () => {
        if (existsSync(path(fresh.key)) && !existsSync(last)) writeFileSync(last, "concurrent", {flag:"wx"});
        return true;
    }, checked);
    assert.equal(fail(result).warning, undefined);
    assert.equal(await readFile(last,"utf8"), "concurrent");
    await unlink(last);
    await verify(false, {initial:true});
});

test("another writer filling the swap gap wins; original remains in the reported recovery folder", async t => {
    const {project, path, changes, script, scene} = await fixture(t);
    const p = path(script.key);
    const result = fail(await commitBundle(project, changes, () => {
        if (!existsSync(p)) writeFileSync(p, "external", {flag:"wx"});
        return true;
    }, checked));
    assert.equal(await readFile(p, "utf8"), "external");
    assert.equal(await fileVersion(path(scene.key)), scene.version);
    const [dir] = temporary(path("scripts"));
    assert(result.warning?.includes(dir));
    assert.equal(await readFile(path(`scripts/${dir}/original`), "utf8"), script.before);
});

test("post-install edit before final verification is not deleted by rollback", async t => {
    const {project, path, changes, script, scene, fresh} = await fixture(t);
    const result = fail(await commitBundle(project, changes, () => {
        if (existsSync(path(fresh.key)) && readFileSync(path(scene.key), "utf8") === scene.after)
            writeFileSync(path(scene.key), "concurrent");
        return true;
    }, checked));
    assert(result.warning);
    assert.equal(await readFile(path(scene.key), "utf8"), "concurrent");
    assert.equal(await fileVersion(path(script.key)), script.version);
    assert(!existsSync(path(fresh.key)));
    const [dir] = temporary(project.folder);
    assert.equal(await readFile(path(`${dir}/original`), "utf8"), scene.before);
});

test("replacing the parent during the locked check aborts even if the same file is put back", async t => {
    const {project, path, changes, verify} = await fixture(t);
    const result = await commitBundle(project, changes, yes, async () => {
        await rename(path("scripts"), path("moved"));
        await mkdir(path("scripts"));
        await rename(path("moved/Kapı test.gd"), path("scripts/Kapı test.gd"));
        return true;
    });
    assert.equal(fail(result).warning, undefined);
    await verify(false, {initial:true});
});

test("undo rejects a redirected parent even when the target object is unchanged", async t => {
    const {project, path, changes, scene, script} = await fixture(t);
    const receipt = success(await commitBundle(project, changes, yes, checked));
    const outside = path("../outside");
    await rename(path("scripts"), outside);
    await symlink(outside, path("scripts"), "junction");
    assert.equal(await fileVersion(path(script.key)), "");
    fail(await commitBundle(project, changes, yes, checked, receipt));
    assert.equal(await readFile(path(scene.key), "utf8"), scene.after);
    assert.equal(await readFile(path(script.key), "utf8"), script.after);
    assert.deepEqual(await readdir(outside), ["Kapı test.gd"]);
});
