// Owner-only version metadata. Keep the archive separate: no base64 in
// inventory, history, change previews, agent tools or Studio references.
export type VersionFile = { key: string; bytes: number; sha256: string };
export type VersionSource = {
	folder: string;
	scene: string;
	main: string;
	digest: string;
	bytes: number;
	count: number;
};
export type VersionReview = VersionSource & { ticket: string; files: VersionFile[] };
export type VersionSummary = VersionSource & { id: string; label: string; created: number };
export type StoredVersion = { summary: VersionSummary; files: VersionFile[]; zip: string };
export type VersionIssue =
	| "access"
	| "invalid"
	| "unavailable"
	| "stale"
	| "expired"
	| "busy"
	| "missing"
	| "duplicate"
	| "limit"
	| "damaged"
	| "failed";
export type VersionResult = {
	issue?: VersionIssue;
	preview?: VersionReview;
	saved?: VersionSummary;
	history?: VersionSummary[];
	detail?: { summary: VersionSummary; files: VersionFile[] };
	zip?: string;
	done?: boolean;
};
export type VersionActions = {
	list: () => Promise<VersionResult>;
	prepare: (folder: string, scene: string) => Promise<VersionResult>;
	save: (ticket: string, label: string) => Promise<VersionResult>;
	discard: (ticket: string) => Promise<void>;
	inspect: (id: string) => Promise<VersionResult>;
	download: (id: string) => Promise<VersionResult>;
	remove: (id: string, digest: string) => Promise<VersionResult>;
};
export const versionLimit = 32;
export const versionBytes = 32 * 1024 * 1024;
export const versionLabelLimit = 60;
