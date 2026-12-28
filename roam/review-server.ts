import { randomUUID } from "node:crypto";
import type { FacetHost, PiRoamPrincipal, Self, SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ReviewDesk, type ReviewStatus, type Suggestion } from "./frame-access.ts";
import { commit, type Patch, type Proof, prepare } from "./transaction.ts";

import { type Bundle, saveBundle } from "./workbench.ts";

// A Chord remote belongs to a person and may outlive one of that
// person's browser sign-ins. Follow committed login rows independently.
// Never treat a truncated or not-yet-loaded result as proof of logout.
export function followLogins(self: Self<PiRoamPrincipal>, who: PiRoamPrincipal, changed: () => void) {
	if (who.kind !== "person") throw Error("Owner required");
	let known: Set<string> | undefined;
	let complete = false;
	const rows = self.liveQuery(self.get(SignIns, {}).rows.ofPersonByLastUse, { person: who.person }, { first: 256 });
	self.on(rows, ({ value }) => {
		const next = new Set<string>(value.rows.map((r) => r.signIn));
		if (known?.size === next.size && complete === !value.more && [...next].every((id) => known?.has(id))) return;
		known = next;
		complete = !value.more;
		changed();
	});
	return (id: string) => {
		// Read committed state, not the last delivered notification.
		const { rows: current, more } = rows.value;
		return current.some((r) => r.signIn === id) ? true : more ? undefined : false;
	};
}
type Change = Bundle | Patch;
const transact = (patch: Change, valid: () => boolean, version?: string) =>
	"changes" in patch ? saveBundle(patch, valid, version) : commit(patch, valid, version);
type Project = { lease: string; folder: string; expires: number; close: () => void; reset: () => void };
type Desk = {
	id: string;
	at: Location;
	signIn: string;
	person: string;
	busy: boolean;
	project?: Project;
	auto?: { token: string; consumed: boolean };
	autoIssue?: string;
	pending?: { lease: string; patch: Change };
	applied?: { version: string; patch: Change; automatic: boolean };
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

function available(d: Desk | undefined, lease: string): d is Desk & { project: Project } {
	return !!d && d.project?.lease === lease && d.project.expires > Date.now() && !d.busy && !d.pending && !d.applied;
}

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
	function applied(d: Desk, patch: Change, version: string, automatic: boolean) {
		const project = d.project;
		d.applied = { version, patch, automatic };
		d.pending = undefined;
		d.project = undefined;
		d.auto = undefined;
		project?.close();
		replaced(patch);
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
					!live(principal.signIn) ||
					principal.person !== desk.person ||
					((desk.busy || desk.pending || desk.project || desk.applied?.automatic) &&
						principal.signIn !== desk.signIn) ||
					!same(desk.at, { machine, folder })
				)
					return;
				return desk;
			}
			function state(who: PiRoamPrincipal | undefined): ReviewStatus {
				const desk = own(who);
				const source = approved(session);
				const script =
					who?.kind === "person" &&
					who.signIn &&
					live(who.signIn) &&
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
					...(desk.auto && !desk.auto.consumed && desk.project && desk.project.expires > Date.now()
						? { auto: true }
						: {}),
					...(desk.applied?.automatic ? { automatic: desk.applied.patch.view } : {}),
					...(desk.autoIssue && who?.kind === "person" && who.signIn === desk.signIn
						? { autoIssue: desk.autoIssue }
						: {}),
					...(desk.pending ? { pending: desk.pending.patch.view } : {}),
					...(v ? { undo: { id: v.id, base: v.base, next: v.next, node: v.node, script: v.script } } : {}),
				};
			}
			// Pi shares this remote across a person's logins. Publish only an
			// invalidation; each read must check the actual calling login.
			const status = self.writable<string>(randomUUID());
			// Never transfer an Auto receipt or Undo to another login.
			// Keep the guard until the owner explicitly finishes it.
			function notify() {
				const d = desks.get(session);
				if (
					d &&
					who.kind === "person" &&
					who.person === d.person &&
					!d.busy &&
					d.applied?.automatic &&
					live(d.signIn) === false
				) {
					d.applied = undefined;
					d.autoIssue = undefined;
				}
				status.set(randomUUID());
			}
			const live = followLogins(self, who, notify);
			self.open(
				async () => {
					const set = listeners.get(session) ?? new Set();
					listeners.set(session, set);
					set.add(notify);
					status.set(randomUUID());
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
				readStatus: async (_, ctx) => state(ctx.principal),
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
						if (result.version) applied(d, p.patch, result.version, false);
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
						// Admission already bound the Auto receipt to its granting
						// login. A manual receipt can be undone by another login of
						// the same owner; don't re-apply busy admission to itself.
						const caller = ctx.principal;
						const result = await transact(
							a.patch,
							() => d.applied === a && caller?.kind === "person" && !!caller.signIn && !!live(caller.signIn),
							a.version,
						);
						if (result.version) {
							d.applied = undefined;
							d.autoIssue = undefined;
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
					desks.delete(session);
					d.project?.close();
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
		openProject(session: SessionId, at: Location, person: string, signIn: string, project: Project) {
			let d = desks.get(session);
			if (!d) {
				if (desks.size >= 32) return false;
				d = { at, person, signIn, id: randomUUID(), busy: false };
				desks.set(session, d);
			}
			if (d.busy || d.pending || d.applied || d.project || !same(d.at, at) || d.person !== person) return false;
			d.signIn = signIn;
			d.project = project;
			d.autoIssue = undefined;
			update(session);
			return true;
		},
		available(session: SessionId, lease: string) {
			return available(desks.get(session), lease);
		},
		automation(session: SessionId, lease: string, enable: boolean): boolean {
			const d = desks.get(session);
			if (!d || d.project?.lease !== lease) return false;
			if (enable) {
				if (!available(d, lease) || d.auto) return false;
				d.auto = { token: randomUUID(), consumed: false };
				d.autoIssue = undefined;
			} else d.auto = undefined;
			update(session);
			return true;
		},
		auto(session: SessionId, lease: string): string | undefined {
			const d = desks.get(session);
			return available(d, lease) && !d.auto?.consumed ? d.auto?.token : undefined;
		},
		async automate(
			session: SessionId,
			lease: string,
			token: string,
			patch: Bundle,
			valid: () => boolean,
		): Promise<boolean> {
			const d = desks.get(session);
			if (!available(d, lease) || !d.auto || d.auto.consumed || d.auto.token !== token || !("changes" in patch))
				return false;
			const { project, auto } = d;
			// Consume before notifying listeners or entering the transaction. Keep
			// the identity only so revocation can still abort a write in progress.
			auto.consumed = true;
			d.busy = true;
			try {
				update(session);
				const authorized = () =>
					desks.get(session) === d &&
					d.project === project &&
					project.lease === lease &&
					project.folder === patch.folder &&
					valid() &&
					d.auto === auto &&
					project.expires > Date.now();
				const result = await transact(patch, authorized);
				d.autoIssue = result.error || result.warning;
				if (!result.version) return false;
				applied(d, patch, result.version, true);
				return true;
			} finally {
				d.auto = undefined;
				d.busy = false;
				update(session);
			}
		},
		submit(session: SessionId, lease: string, patch: Bundle) {
			const d = desks.get(session);
			if (!available(d, lease) || d.auto || patch.folder !== d.project.folder) return false;
			d.autoIssue = undefined;
			d.pending = { lease, patch };
			update(session);
			return true;
		},
		cancel(session: SessionId, lease: string) {
			const d = desks.get(session);
			if (d?.project?.lease === lease) {
				d.project = undefined;
				d.auto = undefined;
			}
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
			d.autoIssue = undefined;
			d.pending = { lease: source.grant, patch };
			update(session);
			return { status: "pending-owner-review", script: patch.view.script, line: patch.view.line };
		},
	};
}
