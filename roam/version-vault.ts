import { createHash } from "node:crypto";
import {
	arr,
	bool,
	eq,
	type FacetHost,
	json,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	query,
	type Static,
	str,
	type Tx,
	union,
} from "@earendil-works/pi-roam/v1";
import { studioPlugin } from "./plugin.ts";
import { complete } from "./version-files.ts";
import { verifiedVersion, versionProof } from "./version-proof.ts";
import { storedVersion, versionFile, versionSummary } from "./version-schema.ts";
import { type StoredVersion, versionBytes, versionLimit } from "./versions.ts";

const person = str({ min: 1 });
const id = str({ min: 1, max: 100 });
const putResult = oneOf("ok", "duplicate", "invalid", "limit");

// Server only. Library admits the owner and supplies the Pi person ID, never a browser-provided owner or sign-in ID.
export const VersionVault = studioPlugin.local("version-vault", {
	version: 1,
	params: {},
	members: {
		list: method(obj({ person }), arr(versionSummary, { max: versionLimit })),
		get: method(obj({ person, id }), union([storedVersion, nul()])),
		put: method(obj({ person, version: storedVersion }), putResult),
		remove: method(obj({ person, id, digest: str({ min: 64, max: 64 }) }), bool()),
		forgetPersons: method(obj({ persons: arr(person) }), nul()),
	},
});

// History and quota checks read only the owner's bounded set of summaries, never the manifests or ZIPs.
const Summaries = studioPlugin.table("version-summaries", {
	version: 1,
	columns: { person: str(), id: str(), summary: json(versionSummary, { version: 1 }) },
	key: ["person", "id"],
});
const Archives = studioPlugin.table("version-archives", {
	version: 1,
	columns: { person: str(), id: str(), files: json(arr(versionFile), { version: 1 }), proof: str(), zip: str() },
	key: ["person", "id"],
});

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const line = (text: string) => !/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(text);
// Table text keys replace unpaired surrogates. Reject them rather than looking up a different person.
const validPerson = (value: string) => line(value) && value.trim().length > 0;
const relativeKey = (key: string) =>
	line(key) && !/[:\\]/.test(key) && key.split("/").every((part) => part && part !== "." && part !== "..");

// Chord checks the argument schema. Check the relations between fields and charge only verified, decoded bytes.
function validVersion({ summary, files, zip }: StoredVersion): boolean {
	const { id, created, label, folder, bytes, digest } = summary;
	if (!uuid.test(id) || !Number.isFinite(new Date(created).getTime()) || !line(label) || !label.trim()) return false;
	if (!line(folder) || !/^(?:[a-z]:[\\/]|\/(?!\/))/i.test(folder)) return false;
	if (!complete(summary, files) || files.some((file) => !relativeKey(file.key))) return false;
	if (bytes < 4 || bytes > 4 * 1024 * 1024 || zip.length !== 4 * Math.ceil(bytes / 3)) return false;
	const data = Buffer.from(zip, "base64");
	return (
		data.length === bytes &&
		data.readUInt32LE(0) === 0x04034b50 && // Local file header written by pack().
		data.toString("base64") === zip &&
		createHash("sha256").update(data).digest("hex") === digest
	);
}

export function serveVersionVault(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(VersionVault, (_params, self) => {
		const summaries = self.table(Summaries);
		const archives = self.table(Archives);
		const history = async (tx: Tx, person: string) => {
			const owned = query(Summaries).where((row) => eq(row.person, person));
			return (await tx.page(summaries, owned, versionLimit)).items;
		};
		return {
			list: ({ person }, ctx) =>
				self.tx(async (tx) => {
					if (!validPerson(person)) return [];
					return (await history(tx, person)).map((row) => row.summary).sort((a, b) => b.created - a.created);
				}, ctx),
			get: ({ person, id }, ctx) =>
				self.tx(async (tx) => {
					if (!validPerson(person) || !uuid.test(id)) return null;
					const row = await tx.get(summaries, { person, id });
					if (!row) return null;
					const archive = await tx.get(archives, { person, id });
					return archive ? verifiedVersion(person, row.summary, archive) : null;
				}, ctx),
			put: async ({ person, version }, ctx) => {
				// Local arguments are passed by reference. Snapshot the mutable fields before awaiting our write turn.
				const summary = { ...version.summary };
				const files = version.files.map((file) => ({ ...file }));
				const zip = version.zip;
				if (!validPerson(person) || !validVersion({ summary, files, zip })) return "invalid";
				return self.tx<Static<typeof putResult>>(async (tx) => {
					const rows = await history(tx, person);
					let bytes = summary.bytes;
					for (const row of rows) {
						if (row.summary.folder === summary.folder && row.summary.digest === summary.digest)
							return "duplicate";
						if (row.id === summary.id) return "invalid"; // tx.put would overwrite an existing version.
						bytes += row.summary.bytes;
					}
					if (rows.length >= versionLimit || bytes > versionBytes) return "limit";
					tx.check(() => ctx.abortSignal?.throwIfAborted());
					tx.put(summaries, { person, id: summary.id, summary });
					tx.put(archives, { person, id: summary.id, files, zip, proof: versionProof(person, summary, files) });
					return "ok";
				}, ctx);
			},
			forgetPersons: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					for (const who of new Set(persons)) {
						if (!validPerson(who)) continue;
						tx.deleteWhere(archives, (row) => eq(row.person, who));
						tx.deleteWhere(summaries, (row) => eq(row.person, who));
					}
					return null;
				}, ctx),
			remove: ({ person, id, digest }, ctx) =>
				self.tx(async (tx) => {
					if (!validPerson(person) || !uuid.test(id)) return false;
					const row = await tx.get(summaries, { person, id });
					if (!row || row.summary.digest !== digest) return false;
					tx.check(() => ctx.abortSignal?.throwIfAborted());
					tx.delete(archives, { person, id });
					tx.delete(summaries, { person, id });
					return true;
				}, ctx),
		};
	});
}
