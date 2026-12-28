import { arr, bool, int, lit, method, obj, opt, str, union } from "@earendil-works/pi-roam/v1";
import { versionLabelLimit, versionLimit } from "./versions.ts";

const key = str({ min: 1, max: 1024 });
const proof = str({ min: 64, max: 64 });
const opaque = str({ min: 1, max: 100 });
export const versionFile = obj({ key, bytes: int({ min: 0, max: 4194304 }), sha256: proof });
const files = arr(versionFile, { min: 1, max: 513 });
const source = {
	folder: key,
	scene: key,
	main: key,
	digest: proof,
	bytes: int({ min: 1, max: 4194304 }),
	count: int({ min: 1, max: 513 }),
};
const preview = obj({ ...source, ticket: opaque, files });
const label = str({ min: 1, max: versionLabelLimit });
export const versionSummary = obj({ ...source, id: opaque, label, created: int({ min: 0 }) });
const zip = str({ min: 1, max: 5592408 });
export const storedVersion = obj({ summary: versionSummary, files, zip });
const issue = opt(
	union([
		lit("access"),
		lit("invalid"),
		lit("unavailable"),
		lit("stale"),
		lit("expired"),
		lit("busy"),
		lit("missing"),
		lit("duplicate"),
		lit("limit"),
		lit("damaged"),
		lit("failed"),
	]),
);
const ticket = obj({ ticket: opaque });
const id = obj({ id: opaque });

// Narrow replies by operation. In particular, only a deliberate owner
// download can receive an archive. No methods on an agent-facing contract.
export const versionMethods = {
	listVersions: method(obj({}), obj({ issue, history: opt(arr(versionSummary, { max: versionLimit })) })),
	prepareVersion: method(obj({ folder: key, scene: key }), obj({ issue, preview: opt(preview) })),
	saveVersion: method(obj({ ticket: opaque, label }), obj({ issue, saved: opt(versionSummary) })),
	discardVersion: method(ticket, bool()),
	inspectVersion: method(id, obj({ issue, detail: opt(obj({ summary: versionSummary, files })) })),
	downloadVersion: method(id, obj({ issue, zip: opt(zip) })),
	removeVersion: method(obj({ id: opaque, digest: proof }), obj({ issue, done: opt(bool()) })),
};
