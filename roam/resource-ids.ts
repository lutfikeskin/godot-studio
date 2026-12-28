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
	const match = /^[\t \uFEFF]*\[(gd_scene|gd_resource)\b[^\r\n]*/m.exec(source);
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

export function* references(owner: string, source: string) {
	for (const match of source.matchAll(/^[\t \uFEFF]*\[ext_resource\b[^\r\n]*/gm)) {
		const line = match[0].trimStart();
		const entry = attributes(line, "[ext_resource".length);
		const raw = entry?.path;
		if (!raw || !/^"[^"\\]+"$/.test(raw)) {
			yield { key: "", uid: undefined };
			continue;
		}
		yield { key: resourceKey(owner, raw.slice(1, -1)), uid: entry?.uid };
	}
}

// PNG import sidecars aren't in the snapshot. Preserve existing pairs, but
// don't let a draft invent a PNG UID or reuse one for a different target.
export function changedPngUid(owner: string, before: string, after: string): boolean {
	if (!resource.test(owner)) return false;
	const png = /\.png$/i;
	const pairs = new Set<string>();
	const pngUids = new Set<string>();
	for (const { key, uid } of references(owner, before)) {
		if (!uid) continue;
		pairs.add(`${uid}\0${key}`);
		if (png.test(key)) pngUids.add(uid);
	}
	for (const { key, uid } of references(owner, after)) {
		if (uid && (png.test(key) || pngUids.has(uid)) && !pairs.has(`${uid}\0${key}`)) return true;
	}
	return false;
}

// Text scenes/resources have embedded identities. Script/shader sidecar
// files are outside the shared snapshot; those dependencies stay path-based.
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
			if (ids.has(uid)) {
				issue ??= `Duplicate resource UID: ${ids.get(uid)} / ${key}.`;
				ids.set(uid, null);
			} else ids.set(uid, key);
		}
	}
	if (mainUid && ids.get(mainUid) !== main) issue ??= `Preserve the configured main scene UID in ${main}.`;
	for (const [owner, body] of files) {
		if (!resource.test(owner)) continue;
		for (const { key, uid } of references(owner, body)) {
			if (!key) {
				issue ??= `Unsupported ext_resource path or UID in ${owner}. Use one plain header per line.`;
			} else if (uid && (resource.test(key) || ids.has(uid)) && ids.get(uid) !== key) {
				issue ??= `UID/path mismatch in ${owner} for ${key.slice(0, 230)}. Match the target header or explicitly use a path-only reference.`;
				const bad = conflicts.get(owner) ?? new Set<string>();
				bad.add(key);
				conflicts.set(owner, bad);
			}
		}
	}
	return { issue, conflicts };
}
