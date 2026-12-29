import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import type { FacetHost, PiRoamPrincipal, SessionId, ThingId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { type AutoPack, autoCheck } from "./auto-proof.ts";
import { ProjectScope, type Result, type SubmitProject } from "./frame-access.ts";
import { dependencies } from "./library.ts";
import { framePath } from "./plugin.ts";
import { followLogins, type serveReviews } from "./review-server.ts";
import type { sourceCatalog } from "./source-server.ts";
import { lifetime, taskRun, windowMs } from "./task-server.ts";
import type { Testing } from "./trial.ts";
import { trials } from "./trial-server.ts";
import { archive, capture, inventory, unchanged, workbench } from "./workbench.ts";

type Workshop = ReturnType<typeof workbench>;
type Scope = {
	task: ReturnType<typeof taskRun>;
	thing: ThingId;
	at: Location;
	grant: string;
	expires: number;
	draft: Workshop;
	tests: ReturnType<typeof trials>;
	tested?: AutoPack;
	current: () => boolean;
};
const seconds = windowMs / 1000;
const refused = { available: false };
export function serveProjects(
	host: FacetHost<PiRoamPrincipal>,
	sources: ReturnType<typeof sourceCatalog>,
	reviews: ReturnType<typeof serveReviews>,
	lensFiles: () => Promise<ReadonlyMap<string, Buffer>> = async () => new Map(),
) {
	const active = new Map<SessionId, Scope>();
	const holds = new Set<string>();
	function projectAt(session: SessionId, thing: ThingId, at: Location) {
		const s = active.get(session);
		return s &&
			s.thing === thing &&
			at.folder === s.at.folder &&
			at.machine === s.at.machine &&
			s.expires > Date.now() &&
			s.current()
			? s
			: undefined;
	}
	host.serve(
		ProjectScope,
		({ session, view }, who, _admitted, self) => {
			// Pi keys remote state by person, not by browser sign-in. Never
			// publish trial details through a shared state subscription.
			const events = self.writable(randomUUID() as string);
			let lastTrial: Testing | undefined;
			const device = self.get(OneThing, { kind: ThisDevice.name });
			const signIns = self.get(SignIns, {});
			let stored:
				| {
						at: Location;
						ticket: string;
						signIn: string;
						until: number;
						s: Awaited<ReturnType<typeof capture>>;
						launchBridge: ReadonlyMap<string, Buffer> | undefined;
						scope?: Scope;
				  }
				| undefined;
			let timer: ReturnType<typeof setTimeout> | undefined;
			let hardStop: ReturnType<typeof setTimeout> | undefined;
			let reservation: string | undefined;
			function clear() {
				if (hardStop) clearTimeout(hardStop);
				if (timer) clearTimeout(timer);
				if (stored?.scope && active.get(session) === stored.scope) {
					active.delete(session);
					stored.scope.tests.cancel();
				}
				lastTrial = undefined;
				events.set(randomUUID());
				if (reservation) holds.delete(reservation);
				reservation = undefined;
				stored = undefined;
			}
			function cancel() {
				const lease = stored?.scope?.grant;
				clear();
				if (lease) reviews.cancel(session, lease);
			}
			self.open(async () => null, cancel);
			// A second device may keep the same object held. Neither a
			// dropped link nor a revoked sign-in may leave that grant alive.
			const holdsForProject = host.references(ProjectScope);
			const current = (id: string) =>
				live(id) &&
				holdsForProject.value.some(
					({ params, principal: p }) =>
						params.session === session && params.view === view && p?.kind === "person" && p.signIn === id,
				);
			function checkOwner() {
				if (stored && !current(stored.signIn)) cancel();
			}
			const live = followLogins(self, who, checkOwner);
			self.on(holdsForProject, checkOwner);
			function makeTests(task: Scope["task"], until = task.expires) {
				return trials(until, (data) => {
					if (stored?.scope?.task !== task) return;
					lastTrial = data;
					task.trial(data);
				});
			}
			function lookup(ticket: string, p: PiRoamPrincipal | undefined) {
				if (!stored || stored.ticket !== ticket || p?.kind !== "person" || p.signIn !== stored.signIn) return;
				if (
					!current(stored.signIn) ||
					stored.until <= Date.now() ||
					(stored.scope && stored.scope.expires <= Date.now())
				) {
					cancel();
					return;
				}
				return stored;
			}
			return {
				trial: self.derive([events], ([value]) => value),
				readTrial: async ({ ticket }, ctx) => {
					const s = lookup(ticket, ctx.principal)?.scope;
					if (!s) return "";
					return JSON.stringify({
						...(lastTrial ?? { enabled: false, remaining: 0, visuals: false }),
						task: s.task.snapshot(s.draft.revision(), s.draft.changed()),
					});
				},
				renew: async ({ ticket, epoch, revision }, ctx) => {
					const v = lookup(ticket, ctx.principal);
					const s = v?.scope;
					if (!s || !v) return false;
					return s.task.renew(
						epoch,
						revision,
						() =>
							!ctx.abortSignal?.aborted &&
							lookup(ticket, ctx.principal)?.scope === s &&
							s.draft.revision() === revision &&
							reviews.available(session, s.grant) &&
							!reviews.auto(session, s.grant) &&
							!s.tests.info().enabled,
						() => unchanged(v.s),
						(deadline) => {
							const fresh = makeTests(s.task, deadline);
							const stop = setTimeout(cancel, Math.max(0, deadline - Date.now()));
							clearTimeout(timer);
							timer = stop;
							s.tested = undefined;
							lastTrial = undefined;
							s.tests = fresh;
							v.until = deadline;
						},
					);
				},
				automation: async ({ ticket, enable, window }, ctx) => {
					const scope = lookup(ticket, ctx.principal)?.scope;
					if (!scope || (enable && !scope.task.permits(window))) return false;
					const { tests, grant } = scope;
					const { enabled, remaining } = tests.info();
					if (enable && (!enabled || !remaining || tests.busy() || ctx.abortSignal?.aborted)) return false;
					const changed = reviews.automation(session, grant, enable);
					if (changed) {
						scope.tested = undefined;
						scope.task.rotate();
					}
					return changed;
				},
				testing: async ({ ticket, enable, window, allowPng, allowWav, allowObj }, ctx) => {
					const v = lookup(ticket, ctx.principal);
					if (!v?.scope || (enable && !v.scope.task.permits(window))) return false;
					const { tests, grant } = v.scope;
					// Spend this consent token before any permission change.
					v.scope.task.rotate();
					// Renewing a test budget never silently renews write access.
					if (!enable || tests.info().enabled) {
						reviews.automation(session, grant, false);
						v.scope.tested = undefined;
					}
					// Every trial grant covers one fixed snapshot. A stale client cannot
					// start or keep a trial that could read pixels, samples or geometry.
					if (
						enable &&
						((v.s.images.size && allowPng !== true) ||
							(v.s.sounds.size && allowWav !== true) ||
							(v.s.models.size && allowObj !== true))
					) {
						tests.cancel();
						return false;
					}
					if (enable && !reviews.available(session, grant)) return false;
					return tests.permit(enable);
				},
				visuals: async ({ ticket, enable, window }, ctx) => {
					const s = lookup(ticket, ctx.principal)?.scope;
					if (!s || (enable && (!s.task.permits(window) || !reviews.available(session, s.grant)))) return false;
					s.task.rotate();
					return s.tests.visuals(enable);
				},
				picture: async ({ ticket, id, index }, ctx) =>
					lookup(ticket, ctx.principal)?.scope?.tests.picture(id, index) ?? refused,
				begin: async ({ ticket, id }, ctx) => {
					const v = lookup(ticket, ctx.principal);
					const s = v?.scope;
					if (!v || !s || !reviews.available(session, s.grant)) return {};
					const signIn = ctx.principal?.kind === "person" ? ctx.principal.signIn : undefined;
					if (!signIn) return {};
					const request = s.tests.begin(id);
					if (!request) return {};
					const { token, job } = request;
					try {
						const bridge = await readFile(pluginFile("dist/bridge/playtest.gd"));
						if (!s.tests.valid(id, token)) return {};
						let mix = false;
						const auto = reviews.auto(session, s.grant);
						s.tested = undefined;
						const zip = s.draft
							.playPack(
								job.revision,
								job.scene,
								bridge,
								(enabled) => {
									mix = enabled;
								},
								auto
									? (sources) => {
											s.tested = { token: auto, job: id, sources };
										}
									: undefined,
							)
							.toString("base64");
						const url = await signIns.urlToken({ signIn, path: `${framePath}/sandbox.html` }, ctx);
						const wasm = await signIns.urlToken({ signIn, path: `${framePath}/stage.wasm` }, ctx);
						if (!s.tests.valid(id, token)) return {};
						return { frame: { url: url.url, wasm: wasm.url, token, zip, mix } };
					} catch {
						s.tests.complete(id, token, "[]", "Draft could not be packaged. Check scene dependencies and size.");
						return {};
					}
				},
				upload: async ({ ticket, id, token, capture }, ctx) =>
					lookup(ticket, ctx.principal)?.scope?.tests.upload(id, token, capture) ?? false,
				finishTest: async ({ ticket, id, token, observations, error }, ctx) => {
					const s = lookup(ticket, ctx.principal)?.scope;
					return s?.tests.complete(id, token, observations, error) ?? false;
				},
				preview: async ({ at, run }, ctx) => {
					const p = ctx.principal;
					if (
						p?.kind !== "person" ||
						!p.signIn ||
						!current(p.signIn) ||
						(stored && stored.signIn !== p.signIn) ||
						at.machine !== device.thing.value ||
						stored?.scope ||
						(reservation && !stored) ||
						holds.size >= 12
					)
						return { error: "Önizleme şu anda kullanılamıyor." };
					clear();
					const ticket = randomUUID();
					reservation = ticket;
					holds.add(ticket);
					try {
						const root = await sources.entry(p.signIn, at.folder, run);
						if (reservation !== ticket) throw Error();
						if (!root) {
							clear();
							return { error: "Açılış izni bulunamadı. Sahneyi yeniden aç." };
						}
						// Retain the exact session location for authorization. Only the
						// server's packaged, canonical path may reach disk or a bundle.
						const s = await capture(root.folder, root.scene);
						if (reservation !== ticket || s.rootId !== root.rootId) throw Error();
						const launchBridge = s.images.size || s.sounds.size || s.models.size ? await lensFiles() : undefined;
						if (reservation !== ticket || !current(p.signIn)) throw Error();
						stored = { s, launchBridge, signIn: p.signIn, ticket, at, until: Date.now() + 300000 };
						timer = setTimeout(cancel, 300000);
						return { manifest: inventory(s, ticket) };
					} catch {
						if (reservation === ticket) clear();
						return {
							error: "Proje okunamadı. Geçerli UTF-8 metin veya desteklenen PNG/WAV/OBJ, bağlantısız dosyalar, dosya başına 128 KiB ve toplam 3 MiB sınırları gerekli.",
						};
					}
				},
				peek: async ({ ticket, key }, ctx) => {
					const files = lookup(ticket, ctx.principal)?.s.files;
					const row = files?.get(key);
					if (!row || !files) return {};
					const uses = [...new Set(dependencies(key, row.text))].filter((d) => files.has(d));
					const usedBy: string[] = [];
					for (const [name, source] of files)
						if (new Set(dependencies(name, source.text)).has(key)) usedBy.push(name);
					return { text: row.text, uses, usedBy };
				},
				download: async ({ ticket }, ctx) => {
					const v = lookup(ticket, ctx.principal);
					if (!v) return { error: "Önizleme süresi doldu." };
					try {
						return { zip: archive(v.s) };
					} catch {
						return { error: "Paketlenemeyen bağımlılık var. Kaynakları kontrol et." };
					}
				},
				allow: async ({ ticket, thing }, ctx) => {
					const p = ctx.principal,
						v = lookup(ticket, p);
					if (!v || p?.kind !== "person" || !p.signIn || v.scope || active.has(session)) return { seconds: 0 };
					const grant = randomUUID(),
						task = taskRun(() => events.set(randomUUID()));
					if (
						!reviews.openProject(session, v.at, p.person, p.signIn, {
							lease: grant,
							folder: v.s.folder,
							get expires() {
								return task.expires;
							},
							close: clear,
							reset: () => {
								if (v.scope) {
									v.scope.tests.cancel();
									v.scope.draft = workbench(v.s, v.launchBridge);
									v.scope.task.reset(v.scope.draft.revision());
								}
							},
						})
					)
						return { seconds: 0 };
					v.scope = {
						thing,
						current: () => !!current(v.signIn),
						at: v.at,
						grant,
						task,
						get expires() {
							return task.expires;
						},
						draft: workbench(v.s, v.launchBridge),
						tests: makeTests(task),
					};
					v.until = task.expires;
					active.set(session, v.scope);
					if (timer) clearTimeout(timer);
					timer = setTimeout(cancel, seconds * 1000);
					hardStop = setTimeout(cancel, lifetime);
					return { grant, seconds };
				},
				close: async ({ ticket }, ctx) => {
					if (!lookup(ticket, ctx.principal)) return false;
					cancel();
					return true;
				},
			};
		},
		{ admit: admitOwner },
	);
	return {
		picture(session: SessionId, thing: ThingId, at: Location, id: string, index: number) {
			const s = projectAt(session, thing, at);
			if (!s) return refused;
			return s.tests.picture(id, index);
		},
		async report(session: SessionId, thing: ThingId, at: Location, id: string): Promise<Result> {
			const s = projectAt(session, thing, at);
			if (!s) return refused;
			await s.tests.wait(id);
			const data = s.tests.current(id);
			if (active.get(session) !== s || !data) return refused;
			return { available: true, data: JSON.stringify(data) };
		},
		async submit(
			session: SessionId,
			thing: ThingId,
			at: Location,
			edit: SubmitProject,
			signal?: AbortSignal,
		): Promise<Result> {
			const s = projectAt(session, thing, at);
			if (!s || signal?.aborted) return refused;
			const say = (body: unknown) => ({ available: true, data: JSON.stringify(body) });
			const fail = (error: string) => say({ error });
			if (!reviews.available(session, s.grant)) return fail("Wait for owner review.");
			if (s.tests.busy()) return fail("Test in progress. Read report first.");
			const auto = reviews.auto(session, s.grant);
			if (edit.auto !== auto)
				return fail("Write permission changed. Check project({}) and the owner's intent before submitting.");
			const patch = s.draft.submit(edit);
			if ("error" in patch) return say(patch);
			const trial = s.tests.evidence(edit.revision);
			if (trial) patch.view.trial = trial;
			const files = patch.changes.map((c) => c.key);
			if (!auto) {
				return reviews.submit(session, s.grant, patch)
					? say({ status: "pending-owner-review", files })
					: fail("Review unavailable.");
			}
			const pack = s.tested;
			const job = pack ? s.tests.current(pack.job) : undefined;
			const error = autoCheck(pack, auto, job, edit.revision, patch);
			if (error || !trial || !pack) return fail(error ?? "Test report unavailable.");
			// The one-shot write is about to be claimed synchronously.
			// Consume the owner's consent generation even on a disk conflict.
			s.task.rotate();
			const applied = await reviews.automate(
				session,
				s.grant,
				auto,
				patch,
				() =>
					!signal?.aborted &&
					projectAt(session, thing, at) === s &&
					s.tested === pack &&
					s.draft.revision() === edit.revision &&
					s.tests.evidence(edit.revision) === trial,
			);
			return applied
				? say({ status: "applied-auto", files, revision: edit.revision, test: pack.job })
				: fail("Auto write not confirmed. Stop and ask the owner to check the receipt and disk.");
		},
		call(
			session: SessionId,
			thing: ThingId,
			at: Location,
			act: (w: Workshop, lease: string, tests: Scope["tests"], task: Scope["task"]) => unknown,
			mutating = false,
		): Result {
			const s = projectAt(session, thing, at);
			if (!s) return refused;
			if (mutating && !reviews.available(session, s.grant))
				return { available: true, data: JSON.stringify({ error: "Wait for owner review." }) };
			if (mutating && s.tests.busy())
				return { available: true, data: JSON.stringify({ error: "Test in progress. Read report first." }) };
			const data = JSON.stringify(act(s.draft, s.grant, s.tests, s.task));
			return {
				available: true,
				data: data.length <= 48000 ? data : JSON.stringify({ error: "Result too large. Request a smaller scope." }),
			};
		},
	};
}
