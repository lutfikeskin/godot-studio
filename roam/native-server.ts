import { randomUUID } from "node:crypto";
import { directoryId } from "./bundle-commit.ts";
import type { DiskIssue, DiskReview } from "./native.ts";
import type { nativeEditor } from "./native-editor.ts";
import { changedOnDisk, type DiskIndex, difference, type PreviewPack, previewPack, sameDisk } from "./native-index.ts";
import type { sourceCatalog } from "./source-server.ts";

type Origin = { folder: string; run: string };
type Ticket = Origin & {
	signIn: string;
	until: number;
	reviewed: DiskIndex;
	canLaunch: boolean;
	live: () => boolean;
};
type Issue = { issue: DiskIssue };
type Bridges = () => Promise<ReadonlyMap<string, Buffer>>;
const limit = 8;

// No disk approval is transferable from a project grant, a version, or a
// sharing dialog. One reviewed snapshot can authorize one native opening
// OR one new sandboxed pack; neither path reads a new folder from the client.
export function nativeService(
	sources: Pick<ReturnType<typeof sourceCatalog>, "disk">,
	bridge: Bridges,
	editor: ReturnType<typeof nativeEditor>,
	now: () => number = Date.now,
) {
	const tickets = new Map<string, Ticket>();
	let tasks = 0;
	function prune() {
		for (const [id, t] of tickets) if (!t.live() || t.until <= now()) tickets.delete(id);
	}
	function discard(signIn: string, ticket: string) {
		if (tickets.get(ticket)?.signIn !== signIn) return false;
		return tickets.delete(ticket);
	}
	function take(signIn: string, ticket: string) {
		prune();
		const t = tickets.get(ticket);
		return discard(signIn, ticket) ? t : undefined;
	}
	async function task<T extends object>(fn: () => Promise<T | Issue>, error: DiskIssue): Promise<T | Issue> {
		if (tasks >= 3) return { issue: "busy" };
		tasks++;
		try {
			return await fn();
		} catch {
			return { issue: error };
		} finally {
			tasks--;
		}
	}

	function check(signIn: string, { folder, run }: Origin) {
		return task<{ changed: boolean }>(async () => {
			const entry = await sources.disk(signIn, folder, run);
			if (!entry) return { issue: "expired" };
			const changed = await changedOnDisk(folder, entry.index);
			return entry.live() ? { changed } : { issue: "expired" };
		}, "unavailable");
	}
	function review(signIn: string, { folder, run }: Origin) {
		return task<{ review: DiskReview }>(async () => {
			const entry = await sources.disk(signIn, folder, run);
			if (!entry) return { issue: "expired" };
			const lens = await bridge();
			if ((await directoryId(folder)) !== entry.index.rootId) return { issue: "stale" };
			const { index, info } = await previewPack(folder, entry.scene, lens, entry.index.rootId);
			if (!entry.live()) return { issue: "expired" };
			if (info.folder !== folder || index.rootId !== entry.index.rootId) return { issue: "stale" };
			prune();
			if (tickets.size >= limit) return { issue: "busy" };
			const ticket = randomUUID();
			const status = editor.status(folder);
			tickets.set(ticket, {
				signIn,
				folder,
				run,
				until: now() + 180000,
				reviewed: index,
				canLaunch: status === "available",
				live: entry.live,
			});
			return { review: { ticket, editor: status, ...difference(entry.index, index) } };
		}, "unavailable");
	}
	async function fresh(t: Ticket): Promise<PreviewPack | undefined> {
		const entry = await sources.disk(t.signIn, t.folder, t.run);
		if (!entry || entry.index.rootId !== t.reviewed.rootId || !t.live() || t.until <= now()) return;
		const prepared = await previewPack(t.folder, entry.scene, await bridge(), t.reviewed.rootId);
		if (prepared.info.folder !== t.folder || !sameDisk(t.reviewed, prepared.index)) return;
		// Re-read after resource validation and compression. An external
		// save during either phase must not silently pass the final check.
		if (await changedOnDisk(t.folder, t.reviewed)) return;
		if ((await directoryId(t.folder)) !== t.reviewed.rootId || !entry.live() || !t.live() || t.until <= now()) return;
		return prepared;
	}
	function reload(signIn: string, ticket: string) {
		const t = take(signIn, ticket);
		return task<{ pack: PreviewPack }>(async () => {
			if (!t) return { issue: "expired" };
			const pack = await fresh(t);
			return pack ? { pack } : { issue: "stale" };
		}, "stale");
	}
	function launch(signIn: string, ticket: string, signal?: AbortSignal) {
		const t = take(signIn, ticket);
		return task<{ started: boolean }>(async () => {
			if (!t) return { issue: "expired" };
			if (!t.canLaunch) return { issue: "unavailable" };
			if (signal?.aborted) return { issue: "stale" };
			const result = await editor.open(t.folder, async () => {
				if (signal?.aborted) return false;
				const pack = await fresh(t).catch(() => undefined);
				return !!pack && !signal?.aborted;
			});
			return result === "started" ? { started: true } : { issue: result };
		}, "failed");
	}
	return { check, review, discard, launch, reload };
}
