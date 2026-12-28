import { createHash, randomUUID } from "node:crypto";
import { link, lstat, mkdtemp, open, readFile, realpath, rename, rmdir, unlink } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { ReviewPreview, Suggestion } from "./frame-access.ts";
import { dependencies, packedScript, projectPack, textFile } from "./library.ts";

export type Proof = { folder: string; key: string; hash: string; scene: string; stamp: string; version: string };
export type Patch = { file: Proof; view: ReviewPreview; oldText: string; newText: string };
export const hash = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

// Compare the exact dependency closure, including generated preview settings,
// but not Studio's bridge. No agent-supplied filesystem arguments.
export function projectStamp(files: ReadonlyMap<string, Buffer>) {
	const pairs: string[][] = [];
	for (const [name, content] of files) if (!name.startsWith("__studio/")) pairs.push([name, hash(content)]);
	return hash(JSON.stringify(pairs));
}
const unsafe = (s: string) =>
	/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(s.replace(/[\n\t]/g, "")) || Buffer.from(s).toString() !== s;

// A single-script grant can't check a new dependency's transitive PNG
// closure. Keep the edges within the approved source instead of looking up
// guessed paths; adding dependencies belongs to explicit Project Review.
function retainsDependencies(key: string, before: string, after: string) {
	const approved = new Set(dependencies(key, before));
	for (const dep of dependencies(key, after)) if (!approved.has(dep)) return false;
	return true;
}
// Literal whole lines only. No regular expressions, diff headers, file
// names or fuzzy matching. CRLF and the original final newline survive.
export function prepare(file: Proof, node: string, text: string, edit: Suggestion): Patch | undefined {
	const { before, after, summary } = edit;
	if (
		!before.trim() ||
		before === after ||
		before.endsWith("\n") ||
		after.endsWith("\n") ||
		before.length > 6000 ||
		after.length > 6000 ||
		unsafe(before) ||
		unsafe(after) ||
		!summary.trim() ||
		summary.length > 300 ||
		unsafe(summary) ||
		/[\t\n]/.test(summary) ||
		edit.sha256 !== file.hash ||
		hash(text) !== file.hash
	)
		return;
	const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
	const source = text.slice(bom.length);
	const eol = source.includes("\r\n") ? "\r\n" : "\n";
	const clean = source.replaceAll(eol, "\n");
	if (unsafe(clean) || clean.replaceAll("\n", eol) !== source) return;
	const trailing = clean.endsWith("\n");
	const original = trailing ? clean.slice(0, -1) : clean;
	const search = `\n${original}\n`,
		match = `\n${before}\n`;
	const start = search.indexOf(match);
	if (start === -1 || start !== search.lastIndexOf(match)) return;
	const line = search.slice(0, start + 1).split("\n").length - 1;
	const rows = original.split("\n");
	rows.splice(line - 1, before.split("\n").length, ...(after ? after.split("\n") : []));
	const newText = bom + rows.join(eol) + (trailing ? eol : "");
	if (
		!rows.join("").trim() ||
		newText === text ||
		Buffer.byteLength(newText) > 24576 ||
		!retainsDependencies(file.key, text, newText)
	)
		return;
	return {
		file,
		oldText: text,
		newText,
		view: {
			id: randomUUID(),
			script: `res://${file.key}`,
			node,
			base: file.hash,
			next: hash(newText),
			summary,
			line,
			before,
			after,
		},
	};
}

export const busy = new Set<string>();
const conflict = "Dosya veya sahne değişti. Üzerine yazılmadı. Sahneyi yeniden aç.";
const denied = "İşlem doğrulanamadı. Konumu ve dosya izinlerini kontrol et.";
const expired = "Onay veya kaynak izni artık geçerli değil.";
const identity = async (path: string) => {
	const st = await lstat(path, { bigint: true });
	if (
		!st.isFile() ||
		st.nlink !== 1n ||
		st.size > 24576n ||
		(st.mode & 0o7000n) !== 0n ||
		(st.mode & 0o200n) === 0n ||
		relative(path, await realpath(path)) !== "" ||
		(process.getuid && st.uid !== BigInt(process.getuid()))
	)
		throw Error();
	return { mode: Number(st.mode & 0o777n), version: [st.dev, st.ino, st.size, st.mtimeNs, st.mode].join(":") };
};
export async function writeProof(source: Omit<Proof, "version">): Promise<Proof> {
	const { version } = await identity(join(source.folder, source.key));
	return { ...source, version };
}
export type Outcome = { error: string; version?: string; warning?: string };

// Serialize Studio commits. Stage on the same filesystem. A no-replace
// link installs the prepared bytes only into an empty slot. If another
// writer appears during the swap, keep both versions, never clobber it.
export async function commit(patch: Patch, valid: () => boolean, undoVersion?: string): Promise<Outcome> {
	const { folder, key, scene, stamp } = patch.file;
	const path = join(folder, key),
		parent = dirname(path);
	const lock = process.platform === "win32" ? path.toLowerCase() : path;
	const directoryLock = process.platform === "win32" ? folder.toLowerCase() : folder;
	if (busy.has(lock) || busy.has(directoryLock)) return { error: "Dosya başka bir işlemde. Tekrar dene." };
	busy.add(lock);
	busy.add(directoryLock);
	const expected = undoVersion ? patch.view.next : patch.view.base;
	const body = undoVersion ? patch.oldText : patch.newText;
	let temp = "",
		moved = false,
		installed = false;
	let result: Outcome = { error: denied };
	try {
		if (!valid()) return { error: expired };
		if (!undoVersion && !retainsDependencies(key, patch.oldText, patch.newText)) return { error: denied };
		if (hash(await packedScript(folder, key, 24576)) !== expected) return { error: conflict };
		const initial = await identity(path);
		if (initial.version !== (undoVersion ?? patch.file.version)) return { error: conflict };
		if (!undoVersion) {
			let current = "";
			await projectPack(folder, scene, new Map(), (_, files) => {
				current = projectStamp(files);
			});
			if (current !== stamp) return { error: conflict };
		}
		if (!valid()) return { error: expired };
		temp = await mkdtemp(join(parent, ".studio-review-"));
		const next = join(temp, "new"),
			backup = join(temp, "original");
		const file = await open(next, "wx", 0o600);
		try {
			await file.writeFile(body, "utf8");
			await file.chmod(initial.mode);
			await file.sync();
		} finally {
			await file.close();
		}
		// Reject filesystems without no-replace hard links before moving anything.
		const probe = join(temp, "probe");
		await link(next, probe);
		await unlink(probe);
		const written = await identity(next);
		// packedScript already admitted this exact key under the lock. Recheck
		// its bytes and identity without counting our staging directory as a user entry.
		if (
			hash(await readFile(next)) !== hash(body) ||
			hash(await textFile(folder, key, 24576)) !== expected ||
			(await identity(path)).version !== initial.version ||
			relative(temp, await realpath(temp)) !== ""
		)
			return { error: conflict };
		if (!valid()) return { error: expired };
		await rename(path, backup);
		moved = true;
		// Check the actual object removed, not only the path checked before the move.
		if ((await identity(backup)).version !== initial.version || hash(await readFile(backup)) !== expected) {
			result = { error: conflict };
		} else if (!valid()) {
			result = { error: expired };
		} else {
			await link(next, path);
			installed = true;
			result = { error: "", version: written.version };
		}
	} catch {
		result = { error: denied };
	} finally {
		if (temp) {
			const backup = join(temp, "original");
			if (moved && !installed) {
				try {
					await link(backup, path);
				} catch {
					result = { error: `Başka bir yazma veya disk hatası. Kurtarma kopyası: ${backup}` };
					temp = "";
				}
			}
			if (temp) {
				try {
					if (moved) await unlink(backup);
					await unlink(join(temp, "new"));
					await rmdir(temp);
				} catch {
					result.warning = `Geçici klasörü kontrol et: ${temp}`;
				}
			}
		}
		busy.delete(lock);
		busy.delete(directoryLock);
	}
	return result;
}
