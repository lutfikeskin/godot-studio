import { type VersionFile, type VersionSource, versionBytes } from "./versions.ts";

const sha256 = /^[a-f0-9]{64}$/;

export function sameSource(a: VersionSource, b: VersionSource) {
	return (
		a.folder === b.folder &&
		a.scene === b.scene &&
		a.main === b.main &&
		a.digest === b.digest &&
		a.bytes === b.bytes &&
		a.count === b.count
	);
}

// Never offer approval of a partial or ambiguous manifest.
export function complete(source: VersionSource, files: VersionFile[]) {
	if (!Array.isArray(files) || files.length !== source.count || !sha256.test(source.digest)) return false;
	const paths = new Set<string>();
	for (const file of files) {
		if (!file?.key || !Number.isSafeInteger(file.bytes) || file.bytes < 0 || !sha256.test(file.sha256)) return false;
		paths.add(file.key);
	}
	return (
		paths.size === source.count && paths.has("project.godot") && paths.has(source.main) && paths.has(source.scene)
	);
}

export function changes(before: VersionFile[], after: VersionFile[]) {
	const from = new Map(before.map((file) => [file.key, file]));
	const to = new Map(after.map((file) => [file.key, file]));
	const paths = new Set([...from.keys(), ...to.keys()]);
	const rows = [];
	for (const key of [...paths].sort()) {
		const old = from.get(key);
		const next = to.get(key);
		if (old?.sha256 === next?.sha256) continue;
		const kind = !old ? "added" : !next ? "removed" : "changed";
		rows.push({ key, kind, old, next } as const);
	}
	return rows;
}

// Bind the download to the inspected ZIP, not a filename or digest provided
// by the download response. Never hand an unchecked blob to the browser.
export async function checkedZip(encoded: string, { bytes, digest }: VersionSource) {
	if (!sha256.test(digest) || bytes < 1 || bytes > versionBytes || encoded.length !== Math.ceil(bytes / 3) * 4)
		throw Error();
	const raw = atob(encoded);
	if (raw.length !== bytes || !raw.startsWith("PK\x03\x04") || btoa(raw) !== encoded) throw Error();
	const data = new Uint8Array(bytes);
	for (let i = 0; i < bytes; i++) data[i] = raw.charCodeAt(i);
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
	if (Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join("") !== digest) throw Error();
	return new Blob([data], { type: "application/zip" });
}
