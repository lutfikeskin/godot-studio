import { hash } from "./transaction.ts";
import type { StoredVersion, VersionFile, VersionSummary } from "./versions.ts";

// Cross-check the two private tables before any manifest leaves the vault.
// Bind the summary and every reviewed file to the exact ZIP digest without
// reinflating untrusted bytes or relying on the current zlib version. A
// storage checksum detects damage, not deliberate tampering by a server admin.
export function versionProof(person: string, s: VersionSummary, files: readonly VersionFile[]) {
	return hash(
		JSON.stringify([
			"studio-version:1",
			person,
			s.id,
			s.created,
			s.label,
			s.folder,
			s.scene,
			s.main,
			s.count,
			s.bytes,
			s.digest,
			files.map((f) => [f.key, f.bytes, f.sha256]),
		]),
	);
}

export function verifiedVersion(
	person: string,
	summary: VersionSummary,
	body: { proof: string; files: VersionFile[]; zip: string },
): StoredVersion | null {
	// Same-version table JSON may be read without schema validation.
	// A broken archive still needs a removable history summary.
	if (
		!Array.isArray(body.files) ||
		body.files.length !== summary.count ||
		body.files.some((file) => !file || typeof file !== "object") ||
		typeof body.zip !== "string"
	)
		return null;
	if (versionProof(person, summary, body.files) !== body.proof) return null;
	return { summary, files: body.files, zip: body.zip };
}
