import { hash } from "./transaction.ts";
import { complete } from "./version-files.ts";
import { versionReview } from "./version-review.ts";
import type { StoredVersion, VersionIssue, VersionSummary } from "./versions.ts";

type Caller = { person: string; signIn: string };
type Summary = { id: string; digest: string };
type Failure = { issue: VersionIssue };
const failed: Failure = { issue: "failed" };
// A short-lived review is specific to this login. Saved records, in
// contrast, must survive the owner's next login and server restarts.
function key(c: Caller) {
	if (!c?.person || !c.signIn) throw Error("Signed-in owner required");
	return JSON.stringify([c.person, c.signIn]);
}

function intact(record: StoredVersion, id: string) {
	const { summary, files, zip } = record;
	if (summary.id !== id || !complete(summary, files)) return false;
	const bytes = Buffer.from(zip, "base64");
	return bytes.byteLength === summary.bytes && bytes.toString("base64") === zip && hash(bytes) === summary.digest;
}

export function versionService() {
	const reviews = versionReview();
	type Saving = { person: string; revoked: boolean; write?: Promise<string> };
	const pending = new Set<Saving>();
	async function read(
		c: Caller,
		id: string,
		get: (params: { person: string; id: string }) => Promise<StoredVersion | null>,
	): Promise<StoredVersion | Failure> {
		key(c);
		try {
			const record = await get({ person: c.person, id });
			if (!record) return { issue: "missing" };
			if (!intact(record, id)) return { issue: "damaged" };
			return record;
		} catch {
			return failed;
		}
	}
	return {
		// Only permanent Pi account removal reaches this path. Stop
		// unfinished reviews, then let any already submitted local writes
		// settle before deleting both private tables for these people.
		async forgetPersons(persons: ReadonlySet<string>) {
			reviews.forgetPersons(persons);
			const writes: Promise<string>[] = [];
			for (const active of pending) {
				if (!persons.has(active.person)) continue;
				active.revoked = true;
				if (active.write) writes.push(active.write);
			}
			await Promise.allSettled(writes);
		},
		async list(c: Caller, list: (params: { person: string }) => Promise<VersionSummary[]>) {
			key(c);
			try {
				return { history: await list({ person: c.person }) };
			} catch {
				return failed;
			}
		},
		async prepare(c: Caller, { folder, scene }: { folder: string; scene: string }) {
			try {
				const { preview, issue } = await reviews.prepare(key(c), folder, scene);
				return preview ? { preview } : { issue: issue ?? failed.issue };
			} catch {
				return failed;
			}
		},
		discard(c: Caller, ticket: string) {
			return reviews.discard(key(c), ticket);
		},
		async save(
			c: Caller,
			{ ticket, label }: { ticket: string; label: string },
			put: (params: { person: string; version: StoredVersion }) => Promise<string>,
		) {
			const active: Saving = { person: c.person, revoked: false };
			pending.add(active);
			try {
				const { version, issue } = await reviews.save(key(c), ticket, label);
				if (active.revoked) return { issue: "access" } as const;
				if (!version) return { issue: issue ?? failed.issue };
				if (!intact(version, version.summary.id)) return { issue: "damaged" } as const;
				active.write = put({ person: c.person, version });
				const result = await active.write;
				if (active.revoked) return { issue: "access" } as const;
				if (result === "ok") return { saved: version.summary };
				if (result === "limit" || result === "duplicate" || result === "invalid")
					return { issue: result as VersionIssue };
				return failed;
			} catch {
				return failed;
			} finally {
				pending.delete(active);
			}
		},
		async inspect(
			c: Caller,
			id: string,
			get: (params: { person: string; id: string }) => Promise<StoredVersion | null>,
		) {
			const record = await read(c, id, get);
			if ("issue" in record) return record;
			return { detail: { summary: record.summary, files: record.files } };
		},
		async download(
			c: Caller,
			id: string,
			get: (params: { person: string; id: string }) => Promise<StoredVersion | null>,
		) {
			const record = await read(c, id, get);
			return "issue" in record ? record : { zip: record.zip };
		},
		async remove(
			c: Caller,
			{ id, digest }: Summary,
			remove: (params: Summary & { person: string }) => Promise<boolean>,
		) {
			key(c);
			try {
				if (await remove({ person: c.person, id, digest })) return { done: true };
				return { issue: "missing" } as const;
			} catch {
				return failed;
			}
		},
	};
}
