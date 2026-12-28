import { posix } from "node:path";

// Native Godot prefers an imported UID, whereas a fresh Web pack can fall
// back to the text path. Never silently rewrite either half of a reference.
const resource = /\.(tscn|tres)$/i;
export function resourceKey(owner: string, path: string) {
	return path.startsWith("res://") ? posix.normalize(path.slice(6)) : posix.join(posix.dirname(owner), path);
}

// Only attribute tokens count. In particular, a comment containing uid="…"
// or an ext_resource on the next line is not the UID of the scene itself.
function attributes(line: string, start: number) {
	const attrs = new Map<string, string>();
	const token = /[ \t]+(\w+)[ \t]*=[ \t]*("(?:[^"\\]|\\.)*"|[-+\w.]+)/y;
	let at = start;
	while (at < line.length) {
		token.lastIndex = at;
		const match = token.exec(line);
		if (!match) break;
		if (attrs.has(match[1])) return;
		attrs.set(match[1], match[2]);
		at = token.lastIndex;
	}
	if (!/^[ \t]*\][ \t]*(?:;.*)?$/.test(line.slice(at))) return;
	const uid = attrs.get("uid");
	if (uid !== undefined && !/^"uid:\/\/[a-z0-9]+"$/.test(uid)) return;
	return { uid: uid?.slice(1, -1), path: attrs.get("path") };
}

export function headerUid(source: string) {
	const match = /^[\t \uFEFF]*\[([ \t]*(?:gd_scene|gd_resource))\b[^\r\n]*/m.exec(source);
	if (
		!match ||
		(match.index &&
			!source
				.slice(0, match.index)
				.split(/\r?\n/)
				.every((s) => !s.trim() || s.trimStart().startsWith(";")))
	)
		return;
	const line = match[0].trimStart();
	return attributes(line, match[1].length + 1)?.uid;
}

// Text Resource properties can load a file directly, without an
// ext_resource declaration. Skip quoted examples and semicolon comments.
// An ambiguous declaration is an invalid edge, never a missing edge.
export function* references(owner: string, source: string) {
	const scan = /;[^\r\n]*|"|\[(?:[ \t\r\n]|;[^\r\n]*(?=[\r\n]|$))*(ext_resource|gd_scene|gd_resource)\b|\bResource\b/g;
	const line = /[^\r\n]*/y;
	const call = /(?:\s|;[^\r\n]*(?=[\r\n]|$))*\(/y;
	const literal = /\s*"(res:\/\/[^"\\\r\n]+)"\s*\)/y;
	for (let hit = scan.exec(source); hit; hit = scan.exec(source)) {
		if (hit[0].startsWith(";")) continue;
		if (hit[0] === '"') {
			while (scan.lastIndex < source.length) {
				const char = source[scan.lastIndex++];
				if (char === '"') break;
				if (char === "\\") scan.lastIndex++;
			}
			continue;
		}
		if (hit[0] === "Resource") {
			call.lastIndex = scan.lastIndex;
			if (!call.exec(source)) continue;
			literal.lastIndex = call.lastIndex;
			const path = literal.exec(source)?.[1];
			yield { key: path && path.length <= 4096 ? resourceKey(owner, path) : "", uid: undefined };
			if (path) scan.lastIndex = literal.lastIndex;
			continue;
		}
		line.lastIndex = scan.lastIndex;
		const body = line.exec(source)?.[0] ?? "";
		scan.lastIndex = line.lastIndex;
		const entry = /[\r\n]/.test(hit[0]) ? undefined : attributes(body, 0);
		if (hit[1] !== "ext_resource") {
			if (!entry) yield { key: "", uid: undefined };
			continue;
		}
		const raw = entry?.path;
		if (!raw || raw.length > 4098 || !/^"[^"\\]+"$/.test(raw)) {
			yield { key: "", uid: undefined };
			continue;
		}
		yield { key: resourceKey(owner, raw.slice(1, -1)), uid: entry?.uid };
	}
}

const png = /\.png$/i,
	wav = /\.wav$/i,
	obj = /\.obj$/i;

// Godot 4.7 ResourceUID.text_to_id uses base 34 and keeps the low 63 bits.
// The decoder accepts z as 0 (digit 25) and 9 as ba (digit 34), as well as
// leading a's and overflow. Compare canonical identities, never rewrite text.
const digits = "abcdefghijklmnopqrstuvwxy012345678";
export function uidIdentity(uid: string): string {
	if (!/^uid:\/\/[a-z0-9]+$/.test(uid)) return uid;
	let id = 0n;
	// 34^63 is divisible by 2^63. Even a very long spelling needs only this suffix.
	for (const c of uid.slice(Math.max(6, uid.length - 63))) {
		const digit = c === "z" ? 25 : c === "9" ? 34 : digits.indexOf(c);
		id = BigInt.asUintN(63, id * 34n + BigInt(digit));
	}
	let text = "";
	do {
		text = digits[Number(id % 34n)] + text;
		id /= 34n;
	} while (id);
	return `uid://${text}`;
}

// A single saved media reference reserves its UID across the whole snapshot,
// even if a draft later removes that reference or edits an unrelated scene.
export function importedUids(files: ReadonlyMap<string, { text: string }>) {
	const imports = new Map<string, string>();
	for (const [owner, file] of files) {
		if (!resource.test(owner)) continue;
		for (const { key, uid } of references(owner, file.text)) {
			if (!uid || !(png.test(key) || wav.test(key) || obj.test(key))) continue;
			const id = uidIdentity(uid);
			if (!imports.has(id)) imports.set(id, key);
		}
	}
	return imports;
}

// Import sidecars aren't in the snapshot. Preserve existing pairs in their
// original source only, never invent an import UID or retarget a saved one.
function changedImportUid(
	owner: string,
	before: string,
	after: string,
	kind: RegExp,
	saved?: ReadonlyMap<string, string>,
) {
	if (!resource.test(owner)) return false;
	const pairs = new Set<string>();
	const imported = new Set<string>();
	for (const { key, uid } of references(owner, before)) {
		if (!uid) continue;
		const id = uidIdentity(uid);
		pairs.add(`${id}\0${key}`);
		if (kind.test(key)) imported.add(id);
	}
	const reserved = (id: string) => imported.has(id) || kind.test(saved?.get(id) ?? "");
	// The header claims an identity too, even when the project launches by path.
	const header = uidIdentity(headerUid(after) ?? "");
	if (header && reserved(header) && header !== uidIdentity(headerUid(before) ?? "")) return true;
	for (const { key, uid } of references(owner, after)) {
		if (!uid) continue;
		const id = uidIdentity(uid);
		if (pairs.has(`${id}\0${key}`)) continue;
		if (kind.test(key) || reserved(id)) return true;
	}
	return false;
}
export function changedPngUid(owner: string, before: string, after: string, saved?: ReadonlyMap<string, string>) {
	return changedImportUid(owner, before, after, png, saved);
}
export function changedWavUid(owner: string, before: string, after: string, saved?: ReadonlyMap<string, string>) {
	return changedImportUid(owner, before, after, wav, saved);
}
export function changedObjUid(owner: string, before: string, after: string, saved?: ReadonlyMap<string, string>) {
	return changedImportUid(owner, before, after, obj, saved);
}

// Text scenes/resources have embedded identities. Without reading import or
// script sidecars, other references can still be checked against each other.
export function checkResources(
	files: ReadonlyMap<string, string>,
	main: string,
	mainUid?: string,
	otherHeaders?: ReadonlyMap<string, string>,
) {
	const ids = new Map<string, string | null>();
	const conflicts = new Map<string, Set<string>>();
	let issue: string | undefined;
	// Read other headers for identity only; do not walk a second closure.
	for (const collection of [files, otherHeaders]) {
		if (!collection) continue;
		for (const [key, body] of collection) {
			if (!resource.test(key)) continue;
			const uid = headerUid(body);
			if (!uid) continue;
			const id = uidIdentity(uid);
			if (ids.has(id)) {
				issue ??= `Duplicate resource UID: ${ids.get(id)} / ${key}.`;
				ids.set(id, null);
			} else ids.set(id, key);
		}
	}
	if (mainUid && ids.get(uidIdentity(mainUid)) !== main)
		issue ??= `Preserve the configured main scene UID in ${main}.`;
	// Collect claims before checking edges: both ends of a collision must be
	// unresolved regardless of traversal order, including across media types.
	const claims: { owner: string; key: string; id: string }[] = [];
	for (const [owner, body] of files) {
		if (!resource.test(owner)) continue;
		for (const { key, uid } of references(owner, body)) {
			if (!key) {
				issue ??= `Unsupported ext_resource path or UID in ${owner}. Use one plain header per line.`;
			} else if (uid) {
				const id = uidIdentity(uid);
				claims.push({ owner, key, id });
				// Never let a reference stand in for a missing resource header.
				if (resource.test(key)) continue;
				const previous = ids.get(id);
				if (previous === undefined) ids.set(id, key);
				else if (previous !== key) ids.set(id, null);
			}
		}
	}
	for (const { owner, key, id } of claims) {
		if (ids.get(id) === key) continue;
		issue ??= `UID/path mismatch in ${owner} for ${key.slice(0, 230)}. Match the target header or explicitly use a path-only reference.`;
		const bad = conflicts.get(owner) ?? new Set<string>();
		bad.add(key);
		conflicts.set(owner, bad);
	}
	return { issue, conflicts };
}
