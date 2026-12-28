// Owner-only. A review covers the active scene's source closure,
// original project settings and scene index, not every native import.
export type DiskIssue = "access" | "expired" | "busy" | "unavailable" | "failed" | "stale";
export type DiskChange = { key: string; kind: "added" | "removed" | "changed" };
export type DiskReview = {
	ticket: string;
	editor: "off" | "available" | "running";
	changes: DiskChange[];
	indexChanged: boolean;
};
export type NativeActions = {
	// Lightweight, read-only focus check; never prepares or executes.
	check(run: string): Promise<{ issue?: DiskIssue; changed?: boolean }>;
	review(run: string): Promise<{ issue?: DiskIssue; review?: DiskReview }>;
	discard(ticket: string): Promise<void>;
	launch(ticket: string): Promise<{ issue?: DiskIssue; started?: boolean }>;
};
export type NativeProps = {
	api: NativeActions;
	folder: string;
	scene: string;
	run: string;
	locked: boolean;
	// Owner-confirmed exact revision only. Keeps the current frame on
	// failure to validate or prepare the requested replacement pack.
	reload: (ticket: string) => Promise<DiskIssue | undefined>;
};
