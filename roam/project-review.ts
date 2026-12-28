import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import type { FacetHost, PiRoamPrincipal, SessionId, ThingId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ProjectScope, type Result } from "./frame-access.ts";
import { dependencies } from "./library.ts";
import { framePath } from "./plugin.ts";
import type { serveReviews } from "./review-server.ts";
import type { sourceCatalog } from "./source-server.ts";
import { trials } from "./trial-server.ts";
import { archive, capture, inventory, workbench } from "./workbench.ts";

type Workshop = ReturnType<typeof workbench>;
type Scope = {
	thing: ThingId;
	at: Location;
	grant: string;
	expires: number;
	draft: Workshop;
	tests: ReturnType<typeof trials>;
};
const seconds = 900;
const refused = { available: false };
export function serveProjects(
	host: FacetHost<PiRoamPrincipal>,
	sources: ReturnType<typeof sourceCatalog>,
	reviews: ReturnType<typeof serveReviews>,
	lensFiles: () => Promise<ReadonlyMap<string, Buffer>> = async () => new Map(),
) {
	const active = new Map<SessionId, Scope>();
	const holds = new Set<string>();
	host.serve(
		ProjectScope,
		({ session }, _who, _admitted, self) => {
			const events = self.writable("");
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
			let reservation: string | undefined;
			function clear() {
				if (timer) clearTimeout(timer);
				if (stored?.scope && active.get(session) === stored.scope) {
					active.delete(session);
					stored.scope.tests.cancel();
				}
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
			function lookup(ticket: string, p: PiRoamPrincipal | undefined) {
				if (!stored || stored.ticket !== ticket || p?.kind !== "person" || p.signIn !== stored.signIn) return;
				if (stored.until <= Date.now()) {
					cancel();
					return;
				}
				return stored;
			}
			return {
				trial: self.derive([events], ([value]) => value),
				testing: async ({ ticket, enable, allowPng, allowWav, allowObj }, ctx) => {
					const v = lookup(ticket, ctx.principal);
					if (!v?.scope) return false;
					const { tests, grant } = v.scope;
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
				visuals: async ({ ticket, enable }, ctx) => {
					const s = lookup(ticket, ctx.principal)?.scope;
					if (!s || (enable && !reviews.available(session, s.grant))) return false;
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
						const zip = s.draft
							.playPack(job.revision, job.scene, bridge, (enabled) => {
								mix = enabled;
							})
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
						if (reservation !== ticket) throw Error();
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
						expires = Date.now() + seconds * 1000;
					if (
						!reviews.openProject(session, v.at, p.person, p.signIn, {
							lease: grant,
							folder: v.s.folder,
							expires,
							close: clear,
							reset: () => {
								if (v.scope) {
									v.scope.tests.cancel();
									v.scope.draft = workbench(v.s, v.launchBridge);
								}
							},
						})
					)
						return { seconds: 0 };
					v.scope = {
						thing,
						at: v.at,
						grant,
						expires,
						draft: workbench(v.s, v.launchBridge),
						tests: trials(expires, (data) => events.set(JSON.stringify(data))),
					};
					v.until = expires;
					active.set(session, v.scope);
					if (timer) clearTimeout(timer);
					timer = setTimeout(cancel, seconds * 1000);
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
			const s = active.get(session);
			if (
				!s ||
				s.thing !== thing ||
				at.folder !== s.at.folder ||
				at.machine !== s.at.machine ||
				s.expires <= Date.now()
			)
				return refused;
			return s.tests.picture(id, index);
		},
		async report(session: SessionId, thing: ThingId, at: Location, id: string): Promise<Result> {
			const s = active.get(session);
			if (
				!s ||
				s.thing !== thing ||
				at.folder !== s.at.folder ||
				at.machine !== s.at.machine ||
				s.expires <= Date.now()
			)
				return refused;
			await s.tests.wait(id);
			const data = s.tests.current(id);
			if (active.get(session) !== s || !data) return refused;
			return { available: true, data: JSON.stringify(data) };
		},
		call(
			session: SessionId,
			thing: ThingId,
			at: Location,
			act: (w: Workshop, lease: string, tests: Scope["tests"]) => unknown,
			mutating = false,
		): Result {
			const s = active.get(session);
			if (
				!s ||
				s.thing !== thing ||
				at.folder !== s.at.folder ||
				at.machine !== s.at.machine ||
				s.expires <= Date.now()
			)
				return refused;
			if (mutating && !reviews.available(session, s.grant))
				return { available: true, data: JSON.stringify({ error: "Wait for owner review." }) };
			if (mutating && s.tests.busy())
				return { available: true, data: JSON.stringify({ error: "Test in progress. Read report first." }) };
			const data = JSON.stringify(act(s.draft, s.grant, s.tests));
			return {
				available: true,
				data: data.length <= 48000 ? data : JSON.stringify({ error: "Result too large. Request a smaller scope." }),
			};
		},
	};
}
