import { randomUUID } from "node:crypto";
import type { FacetHost, PiRoamPrincipal, SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { ReviewDesk, type ReviewStatus, type Suggestion } from "./frame-access.ts";
import { commit, type Patch, type Proof, prepare } from "./transaction.ts";

import { type Bundle, saveBundle } from "./workbench.ts";

type Change = Bundle | Patch;
const transact = (patch: Change, valid: () => boolean, version?: string) =>
	"changes" in patch ? saveBundle(patch, valid, version) : commit(patch, valid, version);
type Desk = {
	id: string;
	at: Location;
	signIn: string;
	person: string;
	busy: boolean;
	project?: { lease: string; folder: string; expires: number; close: () => void; reset: () => void };
	pending?: { lease: string; patch: Change };
	applied?: { version: string; patch: Change };
};
type Approved = {
	at: Location;
	signIn: string;
	person: string;
	source: string;
	node: string;
	grant: string;
	proof?: Proof;
};
const stale = "Öneri veya izin artık geçerli değil.";
const same = (a: Location, b: { machine: string; folder: string }) => a.machine === b.machine && a.folder === b.folder;

// The guard may outlive a grant, or be held by a project. Use the very
// same eligibility check for owner prompts and worker proposals.
function ready(d: Desk, source: Approved) {
	return (
		!!source.proof &&
		!d.busy &&
		!d.pending &&
		!d.applied &&
		!d.project &&
		same(d.at, source.at) &&
		d.person === source.person
	);
}
export function serveReviews(
	host: FacetHost<PiRoamPrincipal>,
	approved: (s: SessionId) => Approved | undefined,
	invalidate: (folder: string, keys: string[]) => void,
) {
	function replaced(patch: Change) {
		if ("changes" in patch)
			invalidate(
				patch.folder,
				patch.changes.map((c) => c.key),
			);
		else invalidate(patch.file.folder, [patch.file.key]);
	}
	const desks = new Map<SessionId, Desk>();
	const listeners = new Map<SessionId, Set<() => void>>();
	function update(session: SessionId) {
		for (const fn of listeners.get(session) ?? []) fn();
	}
	host.serve(
		ReviewDesk,
		({ session, machine, folder }, who, _admission, self) => {
			function own(principal: PiRoamPrincipal | undefined) {
				const desk = desks.get(session);
				if (
					!desk ||
					principal?.kind !== "person" ||
					!principal.signIn ||
					principal.person !== desk.person ||
					((desk.busy || desk.pending || desk.project) && principal.signIn !== desk.signIn) ||
					!same(desk.at, { machine, folder })
				)
					return;
				return desk;
			}
			function state(): ReviewStatus {
				const desk = own(who);
				const source = approved(session);
				const script =
					who.kind === "person" &&
					source &&
					who.signIn === source.signIn &&
					who.person === source.person &&
					same(source.at, { machine, folder })
						? { script: { editable: !!source.proof, ready: !!desk && ready(desk, source) } }
						: {};
				if (!desk) return { armed: desks.has(session), busy: false, ...script };
				const v = desk.applied?.patch.view;
				return {
					armed: true,
					busy: desk.busy,
					...script,
					desk: desk.id,
					...(desk.project ? { project: desk.project.lease } : {}),
					...(desk.pending ? { pending: desk.pending.patch.view } : {}),
					...(v ? { undo: { id: v.id, base: v.base, next: v.next, node: v.node, script: v.script } } : {}),
				};
			}
			const status = self.writable(state());
			const notify = () => status.set(state());
			self.open(
				async () => {
					const set = listeners.get(session) ?? new Set();
					listeners.set(session, set);
					set.add(notify);
					notify();
					return null;
				},
				() => {
					const set = listeners.get(session);
					set?.delete(notify);
					if (!set?.size) listeners.delete(session);
				},
			);
			return {
				status: self.derive([status], ([value]) => value),
				reject: async ({ id }, ctx) => {
					const d = own(ctx.principal);
					if (!d || d.busy || d.pending?.patch.view.id !== id) return false;
					d.project?.reset();
					d.pending = undefined;
					update(session);
					return true;
				},
				apply: async ({ id, next }, ctx) => {
					const d = own(ctx.principal),
						p = d?.pending;
					if (!d || !p || d.busy || d.applied || p.patch.view.id !== id || p.patch.view.next !== next)
						return stale;
					const valid = () =>
						d.pending === p &&
						("changes" in p.patch
							? d.project?.lease === p.lease && d.project.expires > Date.now()
							: approved(session)?.grant === p.lease);
					d.busy = true;
					update(session);
					try {
						const result = await transact(p.patch, valid);
						if (result.version) {
							d.applied = { version: result.version, patch: p.patch };
							d.project?.close();
							d.project = undefined;
							d.pending = undefined;
							replaced(p.patch);
						}
						return result.error || result.warning || "";
					} finally {
						d.busy = false;
						update(session);
					}
				},
				undo: async ({ id, base }, ctx) => {
					const d = own(ctx.principal),
						a = d?.applied;
					if (!d || !a || d.busy || a.patch.view.id !== id || a.patch.view.base !== base) return stale;
					d.busy = true;
					update(session);
					try {
						const result = await transact(a.patch, () => d.applied === a, a.version);
						if (result.version) {
							d.applied = undefined;
							replaced(a.patch);
						}
						return result.error || result.warning || "";
					} finally {
						d.busy = false;
						update(session);
					}
				},
				finish: async ({ desk, discard }, ctx) => {
					const d = own(ctx.principal);
					if (!d || d.id !== desk || d.busy || d.pending || d.applied?.patch.view.id !== discard) return false;
					d.project?.close();
					desks.delete(session);
					update(session);
					return true;
				},
			};
		},
		{ admit: admitOwner },
	);
	return {
		update,
		guarded: (session: SessionId) => desks.has(session),
		enable(session: SessionId, grant: string) {
			const source = approved(session);
			if (!source?.proof || source.grant !== grant || desks.has(session) || desks.size >= 32) return false;
			const { at, signIn, person } = source;
			desks.set(session, { at, signIn, person, id: randomUUID(), busy: false });
			update(session);
			return true;
		},
		openProject(
			session: SessionId,
			at: Location,
			person: string,
			signIn: string,
			project: NonNullable<Desk["project"]>,
		) {
			let d = desks.get(session);
			if (!d) {
				if (desks.size >= 32) return false;
				d = { at, person, signIn, id: randomUUID(), busy: false };
				desks.set(session, d);
			}
			if (d.busy || d.pending || d.applied || d.project || !same(d.at, at) || d.person !== person) return false;
			d.signIn = signIn;
			d.project = project;
			update(session);
			return true;
		},
		available(session: SessionId, lease: string) {
			const d = desks.get(session);
			return (
				!!d && d.project?.lease === lease && d.project.expires > Date.now() && !d.busy && !d.pending && !d.applied
			);
		},
		submit(session: SessionId, lease: string, patch: Bundle) {
			const d = desks.get(session);
			if (
				!d ||
				d.project?.lease !== lease ||
				d.project.expires <= Date.now() ||
				d.busy ||
				d.pending ||
				d.applied ||
				patch.folder !== d.project.folder
			)
				return false;
			d.pending = { lease, patch };
			update(session);
			return true;
		},
		cancel(session: SessionId, lease: string) {
			const d = desks.get(session);
			if (d?.project?.lease === lease) d.project = undefined;
			if (d?.pending?.lease === lease) d.pending = undefined;
			update(session);
		},
		propose(session: SessionId, edit: Suggestion) {
			const d = desks.get(session);
			const source = approved(session);
			if (!d || !source?.proof || !ready(d, source)) return;
			const snapshot = JSON.parse(source.source);
			const t = edit.target;
			if (
				t.id !== snapshot.id ||
				t.run !== snapshot.run ||
				t.frame !== snapshot.frame ||
				snapshot.sha256 !== edit.sha256
			)
				return;
			const patch = prepare(source.proof, source.node, snapshot.text, edit);
			if (!patch) return;
			// Only the login that shared this source sees or approves the pending diff.
			d.signIn = source.signIn;
			d.pending = { lease: source.grant, patch };
			update(session);
			return { status: "pending-owner-review", script: patch.view.script, line: patch.view.line };
		},
	};
}
