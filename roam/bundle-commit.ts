import type { BigIntStats } from "node:fs";
import { link, lstat, mkdtemp, open, opendir, realpath, rename, rmdir, unlink } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { binaryFile, readProject, textFile } from "./library.ts";
import { validatePng } from "./png.ts";
import { busy, hash, type Outcome } from "./transaction.ts";
import { validateWav } from "./wav.ts";

export type ProjectRoot = { folder: string; rootId: string };
export type Change = { key: string; before: string | null; after: string; version: string };
const formats = {
	png: { validate: validatePng, files: "images" },
	wav: { validate: validateWav, files: "sounds" },
} as const;
type Asset = { format: keyof typeof formats; key: string; data: Buffer };
type Operation = Change | { format: Asset["format"]; key: string; before: null; after: Buffer; version: "" };
type Image = { data: string | Buffer; version: string };
type Slot = {
	root: ProjectRoot;
	path: string;
	parentId: string;
	temp: string;
	tempId: string;
	from: Image | null;
	to: Image | null;
	mode: number;
	staged: Image | null;
	moved: boolean;
	installed: boolean;
};

const conflict = "Proje veya dosya değişti. Değişiklikleri yeniden incele.";
const denied = "İşlem doğrulanamadı. Konumu ve dosya izinlerini kontrol et.";
const expired = "Onay veya proje izni artık geçerli değil.";
const lockKey = (path: string) => (process.platform === "win32" ? path.toLowerCase() : path);
const newName = /^[A-Za-z_][A-Za-z0-9_]{0,59}\.(gd|tscn)$/;
const assetName = /^[A-Za-z_][A-Za-z0-9_]{0,59}\.(png|wav)$/;
const reserved = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])\./i;
const text = (s: string) =>
	typeof s === "string" && Buffer.byteLength(s) <= 131072 && !s.includes("\0") && Buffer.from(s).toString() === s;

class Refused extends Error {}
function requireMatch(ok: boolean, message = conflict): asserts ok {
	if (!ok) throw new Refused(message);
}

const stamp = (st: BigIntStats) => [st.dev, st.ino, st.size, st.mtimeNs, st.mode].join(":");
async function identity(path: string, links = 1n) {
	const st = await lstat(path, { bigint: true });
	requireMatch(
		st.isFile() &&
			st.nlink === links &&
			st.size <= 131072n &&
			(st.mode & 0o7000n) === 0n &&
			(st.mode & 0o200n) !== 0n &&
			(!process.getuid || st.uid === BigInt(process.getuid())) &&
			relative(path, await realpath(path)) === "",
	);
	return st;
}
export async function fileVersion(path: string): Promise<string> {
	try {
		return stamp(await identity(path));
	} catch {
		return "";
	}
}

export async function directoryId(path: string) {
	const st = await lstat(path, { bigint: true });
	requireMatch(st.isDirectory() && st.ino !== 0n && relative(path, await realpath(path)) === "");
	return `${st.dev}:${st.ino}`;
}
async function guardRoot({ folder, rootId }: ProjectRoot) {
	try {
		requireMatch((await directoryId(folder)) === rootId);
	} catch (e) {
		const code = (e as NodeJS.ErrnoException).code;
		if (code === "ENOENT" || code === "ENOTDIR") throw new Refused(conflict);
		throw e;
	}
}
async function guard(slot: Slot) {
	// A whole subtree can move into a different project with its IDs intact.
	await guardRoot(slot.root);
	const parent = dirname(slot.path);
	if (parent !== slot.root.folder) requireMatch((await directoryId(parent)) === slot.parentId);
	if (slot.temp) requireMatch((await directoryId(slot.temp)) === slot.tempId);
}
async function missing(path: string) {
	try {
		await lstat(path);
		return false;
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "ENOENT") return true;
		throw e;
	}
}

// Check the opened object, not just its path. Never read past the approved size.
async function verify(path: string, image: Image | null) {
	if (!image) {
		requireMatch(await missing(path));
		return 0o600;
	}
	const st = await identity(path);
	const expected = typeof image.data === "string" ? Buffer.from(image.data) : image.data;
	requireMatch(stamp(st) === image.version && st.size === BigInt(expected.length));
	const read = typeof image.data === "string" ? textFile : binaryFile;
	const bytes = await read(dirname(path), basename(path), expected.length);
	requireMatch(bytes.equals(expected) && (await fileVersion(path)) === image.version);
	return Number(st.mode & 0o777n);
}

// Apply the same Unicode case folding during owner review and commit.
export const mediaName = (name: string) => name.normalize("NFC").toLowerCase().toUpperCase();
// A native Godot import sidecar is never ours. Check *all* directory entries,
// including folders and case aliases that aren't in the resource allowlist.
async function verifyPublic(slot: Slot, image: Image | null) {
	await guard(slot);
	if (Buffer.isBuffer(slot.from?.data) || Buffer.isBuffer(slot.to?.data)) {
		const name = basename(slot.path);
		const folded = mediaName(name);
		let found = false;
		for await (const entry of await opendir(slot.root.folder)) {
			// Catch non-ASCII aliases in either direction (e.g. K → k and ſ → S).
			const other = mediaName(entry.name);
			requireMatch(other !== `${folded}.IMPORT`);
			if (other === folded) {
				requireMatch(entry.name === name && entry.isFile());
				found = true;
			}
		}
		requireMatch(found === !!image);
	}
	return verify(slot.path, image);
}

// Never rename over a public name. Publish/restore by linking into a vacant
// slot, and verify both names before dropping the private link.
async function dropLink(source: string, target: string, version: string) {
	requireMatch(stamp(await identity(target, 2n)) === version && stamp(await identity(source, 2n)) === version);
	await unlink(source);
}
async function stage(slot: Slot) {
	await guard(slot);
	slot.temp = await mkdtemp(join(dirname(slot.path), ".studio-review-"));
	slot.tempId = await directoryId(slot.temp);
	await guard(slot);
	const next = join(slot.temp, "new");
	const file = await open(next, "wx", 0o600);
	const staged = slot.to ?? { data: "", version: "" };
	try {
		await file.writeFile(staged.data);
		await file.chmod(slot.mode);
		staged.version = stamp(await file.stat({ bigint: true }));
		slot.staged = staged;
		await file.sync();
	} finally {
		await file.close();
	}
	// Probe no-replace links even for undo of a creation: rollback needs them.
	const probe = join(slot.temp, "probe");
	await guard(slot);
	await link(next, probe);
	await dropLink(probe, next, staged.version);
	await verify(next, staged);
	if (!slot.to) {
		await unlink(next);
		slot.staged = null;
	}
}

async function install(slot: Slot, authorize: () => void) {
	const backup = join(slot.temp, "original"),
		next = join(slot.temp, "new");
	authorize();
	await verifyPublic(slot, slot.from);
	if (slot.from) {
		await verify(backup, null);
		await guard(slot);
		await rename(slot.path, backup);
		slot.moved = true;
		await verify(backup, slot.from);
		authorize();
		await guard(slot);
	}
	if (slot.to) {
		await verify(next, slot.to);
		await guard(slot);
		await link(next, slot.path);
		slot.installed = true;
		await dropLink(next, slot.path, slot.to.version);
		slot.staged = null;
	}
	await verifyPublic(slot, slot.to);
	authorize();
}

// Roll back in reverse order. Never unlink an installed public path directly:
// move it aside and verify what actually moved before discarding anything.
async function finish(slot: Slot, committed: boolean) {
	if (!slot.temp) return;
	const backup = join(slot.temp, "original"),
		next = join(slot.temp, "new");
	if (committed) {
		await verifyPublic(slot, slot.to);
		if (slot.moved) {
			await verify(backup, slot.from);
			await unlink(backup);
		}
	} else {
		await guard(slot);
		if (slot.moved) await verify(backup, slot.from);
		if (slot.installed && slot.to && !(await missing(slot.path))) {
			if (slot.staged) await dropLink(next, slot.path, slot.to.version);
			await verify(slot.path, slot.to);
			await verify(next, null);
			await rename(slot.path, next);
			slot.staged = slot.to;
			await verify(next, slot.to);
		}
		if (slot.moved && slot.from) {
			await guard(slot);
			await link(backup, slot.path);
			await dropLink(backup, slot.path, slot.from.version);
			await verify(slot.path, slot.from);
		}
		if (slot.staged) {
			await verify(next, slot.staged);
			await unlink(next);
		}
	}
	await rmdir(slot.temp);
}

// Do not forward extra arguments or fields from an agent-facing bundle. Only
// a separate owner review can pair a scene edit with one fixed-format asset.
export function commitBundle(
	root: ProjectRoot,
	changes: Change[],
	valid: () => boolean,
	check: () => Promise<boolean>,
	undoVersion?: string,
): Promise<Outcome> {
	return commit(root, changes, valid, check, undoVersion);
}

export function commitPng(
	root: ProjectRoot,
	scene: Change,
	key: string,
	png: Buffer,
	valid: () => boolean,
	check: () => Promise<boolean>,
	undoVersion?: string,
	peers?: (staging: ReadonlySet<string>) => Promise<boolean>,
): Promise<Outcome> {
	return commit(root, [scene], valid, check, undoVersion, { format: "png", key, data: png }, peers);
}

export function commitWav(
	root: ProjectRoot,
	scene: Change,
	key: string,
	wav: Buffer,
	valid: () => boolean,
	check: () => Promise<boolean>,
	undoVersion?: string,
	peers?: (staging: ReadonlySet<string>) => Promise<boolean>,
): Promise<Outcome> {
	return commit(root, [scene], valid, check, undoVersion, { format: "wav", key, data: wav }, peers);
}

async function commit(
	{ folder, rootId }: ProjectRoot,
	changes: Change[],
	valid: () => boolean,
	check: () => Promise<boolean>,
	undoVersion?: string,
	asset?: Asset,
	peers?: (staging: ReadonlySet<string>) => Promise<boolean>,
): Promise<Outcome> {
	const root = { folder, rootId };
	const undo = undoVersion !== undefined;
	const slots: Slot[] = [],
		locks = new Set<string>();
	const authorize = () => requireMatch(valid(), expired);
	let result: Outcome = { error: denied };
	try {
		authorize();
		// Snapshot before yielding. Acquire all locks synchronously, including the
		// project lock so disjoint bundles cannot pass the same base concurrently.
		const plan: Operation[] = [];
		requireMatch(Array.isArray(changes));
		for (const { key, before, after, version } of changes) {
			requireMatch(
				typeof key === "string" &&
					/\.(gd|tscn)$/.test(key) &&
					key.split("/").every((part) => !!part && !part.startsWith(".") && !/[\\:]/.test(part)),
			);
			requireMatch(typeof version === "string" && text(after));
			requireMatch(
				before === null ? newName.test(key) && !reserved.test(key) : text(before) && !!version && before !== after,
			);
			plan.push({ key, before, after, version });
		}
		requireMatch(plan.length > 0);
		if (asset) {
			requireMatch(plan.length === 1 && plan[0].key.endsWith(".tscn") && plan[0].before !== null);
			const { format, key, data } = asset;
			requireMatch(typeof key === "string" && assetName.exec(key)?.[1] === format && !reserved.test(key));
			requireMatch(Buffer.isBuffer(data) && data.length <= 131072);
			const after = Buffer.from(data);
			formats[format].validate(after);
			plan.push({ format, key, before: null, after, version: "" });
		}
		const paths = [folder, ...plan.map((c) => join(folder, c.key))].map(lockKey);
		requireMatch(new Set(paths).size === paths.length);
		requireMatch(!paths.some((path) => busy.has(path)), "Dosya başka bir işlemde. Tekrar dene.");
		for (const path of paths) {
			busy.add(path);
			locks.add(path);
		}
		await guardRoot(root);
		if (!undo || asset) {
			const project = await readProject(folder);
			requireMatch(project.info.folder === folder);
			for (const c of plan) {
				if ("format" in c) requireMatch(project[formats[c.format].files].includes(c.key) === undo);
				else requireMatch(project.files.includes(c.key) === (c.before !== null));
			}
		}
		// The server keeps this receipt private. Bind both installed identities
		// and the original asset digest, never a preview encoding or serialized bytes.
		const sceneParent = asset ? await directoryId(dirname(join(folder, plan[0].key))) : undefined;
		const reviewed = plan.map((c) => ("format" in c ? { key: c.key, [c.format]: hash(c.after), sceneParent } : c));
		const receipt = (versions: string[]) => [hash(JSON.stringify([root, reviewed, versions])), ...versions].join(";");
		const versions = undoVersion?.split(";").slice(1) ?? [];
		if (undo) requireMatch(versions.length === plan.length && receipt(versions) === undoVersion);
		for (const [i, { key, before, after, version }] of plan.entries()) {
			const path = join(folder, key);
			const old = before === null ? null : { data: before, version };
			const edited = { data: after, version: versions[i] ?? "" };
			const [from, to] = undo ? [edited, old] : [old, edited];
			const parentId = dirname(path) === folder ? rootId : (sceneParent ?? (await directoryId(dirname(path))));
			const slot: Slot = {
				root,
				path,
				parentId,
				from,
				to,
				mode: 0o600,
				temp: "",
				tempId: "",
				staged: null,
				moved: false,
				installed: false,
			};
			slot.mode = await verifyPublic(slot, from);
			slots.push(slot);
		}
		if (!undo || asset) {
			authorize();
			requireMatch(await check());
		}
		for (const slot of slots) {
			authorize();
			await stage(slot);
		}
		const version = receipt(slots.map((slot) => slot.to?.version ?? ""));
		// Publish the asset before its reference, and undo in the opposite
		// order. Recheck both slots after the owner's callback and staging.
		const checkPeers = async () => {
			if (peers) requireMatch(await peers(new Set(slots.map((slot) => slot.temp))));
		};
		if (asset) {
			await checkPeers();
			for (const slot of slots) await verifyPublic(slot, slot.from);
			if (!undo) slots.reverse();
		}
		for (const slot of slots) await install(slot, authorize);
		// Retain every original until the entire installed set passes together.
		if (asset) await checkPeers();
		for (const slot of slots) {
			await verifyPublic(slot, slot.to);
			if (slot.moved) await verify(join(slot.temp, "original"), slot.from);
		}
		await guardRoot(root);
		authorize();
		result = { error: "", version };
	} catch (e) {
		if (e instanceof Refused) result.error = e.message;
	} finally {
		const recovery: string[] = [];
		for (const slot of slots.reverse()) {
			try {
				await finish(slot, !result.error);
			} catch {
				recovery.push(`${slot.path} → ${slot.temp}`);
			}
		}
		for (const path of locks) busy.delete(path);
		if (recovery.length) {
			result.warning = `Kurtarma gerekebilir. Dosyaları ve geçici klasörleri kontrol et: ${recovery.join("; ")}`;
			if (result.error) result.error += ` ${result.warning}`;
		}
	}
	return result;
}
