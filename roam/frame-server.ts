import { randomUUID } from "node:crypto";
import {
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type SessionId,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, OneThing, thingServer } from "@earendil-works/pi-roam/v1/server";
import { readFrame } from "./context.ts";
import { FrameKind, FrameShare, type Result } from "./frame-access.ts";
import { serveProjects } from "./project-review.ts";
import { serveReviews } from "./review-server.ts";
import type { sourceCatalog } from "./source-server.ts";
import type { Proof } from "./transaction.ts";

type Sources = ReturnType<typeof sourceCatalog>;
const seconds = 120;
type Share = {
	at: Location;
	thing: ThingId;
	grant: string;
	signIn: string;
	person: string;
	review?: { ticket: string; data: string };
	source?: string;
	proof?: Proof;
	expires: number;
	frame: NonNullable<ReturnType<typeof readFrame>>;
};
const refused = { available: false };
export function serveFrames(
	host: FacetHost<PiRoamPrincipal>,
	sources: Sources,
	lensFiles?: () => Promise<ReadonlyMap<string, Buffer>>,
) {
	const shares = new Map<SessionId, Share>();
	const pending = new Map<SessionId, { hold: symbol }>();
	const reviews = serveReviews(host, approved, invalidate);
	const projects = serveProjects(host, sources, reviews, lensFiles);
	function approved(session: SessionId) {
		const g = shares.get(session);
		if (!g?.source || g.expires <= Date.now()) return;
		return {
			at: g.at,
			signIn: g.signIn,
			person: g.person,
			grant: g.grant,
			source: g.source,
			node: g.frame.nodes[0].path,
			proof: g.proof,
		};
	}
	// Apply and undo both replace files, even when the original bytes return.
	// Keep the frozen read grant, not a write proof for a retired identity.
	function invalidate(folder: string, keys: string[]) {
		for (const [session, g] of shares) {
			if (g.proof?.folder !== folder || !keys.includes(g.proof.key)) continue;
			g.proof = undefined;
			reviews.cancel(session, g.grant);
		}
	}
	function forget(session: SessionId, grant: string) {
		if (shares.get(session)?.grant === grant) shares.delete(session);
		reviews.cancel(session, grant);
	}
	function prune() {
		for (const [key, value] of shares) if (value.expires <= Date.now()) forget(key, value.grant);
	}
	host.serve(
		FrameShare,
		({ session }, _principal, _admitted, self) => {
			// A hold is per browser view. Releasing it cannot revoke a newer
			// grant from another tab. Drop the data on release or expiry.
			const device = self.get(OneThing, { kind: ThisDevice.name });
			const hold = Symbol();
			let owned: string | undefined;
			let timer: ReturnType<typeof setTimeout> | undefined;
			function drop() {
				if (pending.get(session)?.hold === hold) pending.delete(session);
				if (timer) clearTimeout(timer);
				if (owned) forget(session, owned);
				owned = undefined;
			}
			self.open(async () => null, drop);
			function checkSlot() {
				prune();
				const existing = shares.get(session);
				const checking = pending.get(session);
				if ((existing && existing.grant !== owned) || (checking && checking.hold !== hold))
					throw forbidden("Session already has a shared frame");
				if (!existing && shares.size >= 32) throw forbidden("Too many shared frames");
			}
			function current(grant: string, principal: PiRoamPrincipal | undefined) {
				prune();
				const value = shares.get(session);
				if (
					principal?.kind !== "person" ||
					!principal.signIn ||
					value?.signIn !== principal.signIn ||
					grant !== owned ||
					value.grant !== grant
				)
					return;
				return value;
			}
			return {
				share: async ({ at, thing, body }, ctx) => {
					const caller = ctx.principal;
					if (caller?.kind !== "person" || !caller.signIn) throw forbidden("Sign in required");
					const frame = readFrame(body);
					if (!frame) throw forbidden("Invalid Godot frame");
					if (at.machine !== device.thing.value) throw forbidden("Invalid Godot launch");
					checkSlot();
					// The catalog checks the packaged directory identity, not just spelling.
					// Keep the exact session location for worker reads, even on Windows.
					const request = { hold };
					pending.set(session, request);
					// A cancelled view can remain held while filesystem I/O
					// unwinds. Release only this pending slot immediately.
					const retire = () => {
						if (pending.get(session) === request) pending.delete(session);
					};
					ctx.abortSignal?.addEventListener("abort", retire, { once: true });
					try {
						if (ctx.abortSignal?.aborted) throw forbidden("Cancelled frame share");
						const launch = await sources.entry(caller.signIn, at.folder, frame.run);
						if (
							!launch ||
							at.machine !== device.thing.value ||
							ctx.abortSignal?.aborted ||
							pending.get(session) !== request
						)
							throw forbidden("Invalid Godot launch");
					} finally {
						ctx.abortSignal?.removeEventListener("abort", retire);
						retire();
					}
					checkSlot();
					drop();
					const grant = randomUUID();
					owned = grant;
					timer = setTimeout(drop, seconds * 1000);
					shares.set(session, {
						grant,
						at,
						thing,
						signIn: caller.signIn,
						person: caller.person,
						expires: Date.now() + seconds * 1000,
						frame,
					});
					return { grant, seconds };
				},
				previewScript: async ({ grant }, ctx) => {
					const value = current(grant, ctx.principal);
					if (!value || value.at.machine !== device.thing.value || value.source || value.review) return {};
					const ticket = randomUUID();
					const review = { ticket, data: "" };
					value.review = review;
					let proof: Proof | undefined;
					const snapshot = await sources.preview(value.signIn, value.at.folder, value.frame, (p) => {
						proof = p;
					});
					// A close, timeout or replacing a frame during I/O wins.
					if (value !== current(grant, ctx.principal) || value.review !== review) return {};
					if (!snapshot) {
						value.review = undefined;
						return {};
					}
					value.proof = proof;
					review.data = JSON.stringify(snapshot);
					const { script, text, sha256 } = snapshot;
					return { preview: { ticket, script, text, sha256 } };
				},
				approveScript: async ({ grant, ticket }, ctx) => {
					const value = current(grant, ctx.principal);
					if (!value || !value.review?.data || value.review.ticket !== ticket) return false;
					value.source = value.review.data;
					value.review = undefined;
					reviews.update(session);
					return true;
				},
				startReview: async ({ grant }, ctx) => {
					return !!current(grant, ctx.principal) && reviews.enable(session, grant);
				},
				revokeScript: async ({ grant }, ctx) => {
					const value = current(grant, ctx.principal);
					if (!value) return false;
					value.review = undefined;
					value.source = undefined;
					value.proof = undefined;
					reviews.cancel(session, grant);
					return true;
				},
				revoke: async ({ grant }) => {
					if (owned !== grant) return false;
					drop();
					return true;
				},
			};
		},
		{ admit: admitOwner },
	);
	thingServer(host, FrameKind, {
		implement: ({ caller, workspace, thing }) => {
			function read(at: Location, target?: { run: string; frame: number; id: string }, source = false): Result {
				if (caller.kind !== "agent" || caller.session !== workspace) return refused;
				prune();
				const g = shares.get(caller.session);
				if (!g || g.thing !== thing || at.machine !== g.at.machine || at.folder !== g.at.folder) return refused;
				const { frame } = g;
				if (!target)
					return {
						available: true,
						data: JSON.stringify({
							...frame,
							nodes: frame.nodes.map(({ relation, id, path, type }) => ({ relation, id, path, type })),
						}),
					};
				if (frame.run !== target.run || frame.frame !== target.frame) return refused;
				if (source)
					return g.source && target.id === frame.nodes[0].id ? { available: true, data: g.source } : refused;
				const node = frame.nodes.find((n) => n.id === target.id);
				return node
					? { available: true, data: JSON.stringify({ run: frame.run, frame: frame.frame, node }) }
					: refused;
			}
			return {
				tree: async ({ at }) => read(at),
				inspect: async ({ at, target }) => read(at, target),
				source: async ({ at, target }) => read(at, target, true),
				reviewing: async () =>
					caller.kind === "agent" && caller.session === workspace && reviews.guarded(caller.session),
				propose: async ({ at, edit }) => {
					if (caller.kind !== "agent" || !read(at, edit.target, true).available) return refused;
					const result = reviews.propose(caller.session, edit);
					return result ? { available: true, data: JSON.stringify(result) } : refused;
				},
				project: async ({ at, query }) => {
					if (caller.kind !== "agent" || caller.session !== workspace) return refused;
					return projects.call(caller.session, thing, at, (w, _, tests) => ({
						...w.project(query),
						testing: tests.info(),
					}));
				},
				playtest: async ({ at, edit }) => {
					if (caller.kind !== "agent" || caller.session !== workspace) return refused;
					return projects.call(caller.session, thing, at, (w, _, tests) => tests.start(w, edit), true);
				},
				picture: async ({ at, id, index }) => {
					if (caller.kind !== "agent" || caller.session !== workspace) return refused;
					return projects.picture(caller.session, thing, at, id, index);
				},
				report: async ({ at, id }) => {
					if (caller.kind !== "agent" || caller.session !== workspace) return refused;
					return projects.report(caller.session, thing, at, id);
				},
				stage: async ({ at, edit }) => {
					if (caller.kind !== "agent" || caller.session !== workspace) return refused;
					return projects.call(
						caller.session,
						thing,
						at,
						(w, _, tests) => {
							const result = w.stage(edit);
							if ("revision" in result) tests.changed();
							return result;
						},
						true,
					);
				},
				submit: async ({ at, edit }) => {
					if (caller.kind !== "agent" || caller.session !== workspace) return refused;
					return projects.call(
						caller.session,
						thing,
						at,
						(w, lease, tests) => {
							const patch = w.submit(edit);
							if ("error" in patch) return patch;
							const trial = tests.evidence(edit.revision);
							if (trial) patch.view.trial = trial;
							return reviews.submit(caller.session, lease, patch)
								? { status: "pending-owner-review", files: patch.changes.map((c) => c.key) }
								: { error: "Review unavailable." };
						},
						true,
					);
				},
				connected: async () => true,
			};
		},
	});
}
