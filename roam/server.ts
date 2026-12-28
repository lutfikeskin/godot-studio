import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	allow,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	Http,
	type HttpRequest,
	type HttpResponse,
	PersonsRemoved,
} from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { frameFiles, frameHeaders } from "./assets.ts";
import { serveFrames } from "./frame-server.ts";
import { isolatedFrame } from "./isolated.ts";
import { StageLaunch } from "./launch.ts";
import { createProject, isWav, libraryError, readProject } from "./library.ts";
import { nativeEditor } from "./native-editor.ts";
import { type PreviewPack, previewPack } from "./native-index.ts";
import { nativeService } from "./native-server.ts";
import { framePath, studioPlugin } from "./plugin.ts";
import { pngReview, pngTarget } from "./png-review.ts";
import { Library } from "./projects.ts";
import { resourceShelf } from "./resource-cards.ts";
import { sourceCatalog } from "./source-server.ts";
import { versionService } from "./version-service.ts";
import { serveVersionVault, VersionVault } from "./version-vault.ts";

const frame = "frame.html";
const opaque = "sandbox.html";
const assetPath = (name: string) => `${framePath}/${name}`;

// Each subrequest needs its own one-use Pi URL. Never put a session credential in the game.
// The HTML and asset names are built by us; no user project or remote source enters this route.
async function serve(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const principal = ctx.principal as PiRoamPrincipal | undefined;
	if (principal?.kind !== "person" || principal.signIn === undefined) return { kind: "error", status: 403 };
	const name = request.params.file;
	if (name === opaque) {
		const [loader, css, script] = await Promise.all(
			["stage.js", "stage.css", "isolated.js"].map((key) => readFile(pluginFile(`dist/${key}`), "utf8")),
		);
		return isolatedFrame(loader, css, script);
	}
	if (!name || !Object.hasOwn(frameFiles, name)) return { kind: "error", status: 404 };
	let data: Buffer;
	try {
		data = await readFile(pluginFile(`dist/${name}`));
	} catch {
		return { kind: "error", status: 404 };
	}
	if (name === frame) {
		const signIns = await ctx.get(SignIns, {});
		try {
			let body = data.toString("utf8");
			const resources: Record<string, string> = {};
			for (const file of Object.keys(frameFiles)) {
				if (file === frame) continue;
				const { url } = await signIns.urlToken({ signIn: principal.signIn, path: assetPath(file) }, ctx);
				if (file === "stage.css" || file === "stage.js" || file === "link.js") {
					body = body.replace(`"./${file}"`, `"${url.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"`);
				} else resources[file] = url;
			}
			body = body.replace("<body>", `<body data-assets="${encodeURIComponent(JSON.stringify(resources))}">`);
			return { kind: "html", body, headers: frameHeaders };
		} finally {
			signIns.release();
		}
	}
	return {
		kind: "bytes",
		mime: frameFiles[name],
		size: data.byteLength,
		inline: true,
		download: name,
		headers: frameHeaders,
		read: async (offset, length) => data.subarray(offset, offset + length),
	};
}

async function lensFiles() {
	const bridge = new Map<string, Buffer>();
	for (const key of [
		"lens.gd",
		"scene_probe.gd",
		"outline.gd",
		"position_tool.gd",
		"move_gizmo.gd",
		"property_values.gd",
		"change_book.gd",
		"tint_value.gd",
	])
		bridge.set(key, await readFile(pluginFile(`dist/bridge/${key}`)));
	return bridge;
}
function owner(principal: PiRoamPrincipal | undefined) {
	if (principal?.kind !== "person" || !principal.signIn) throw forbidden("Sign in required");
	return principal.signIn;
}
function versionOwner(principal: PiRoamPrincipal | undefined) {
	if (principal?.kind !== "person" || !principal.signIn) throw forbidden("Sign in required");
	return { person: principal.person, signIn: principal.signIn };
}
export default defineFacet((host) => {
	serveVersionVault(host);
	const versions = versionService();
	contribute(host, studioPlugin.id("forget-versions"), (self) => {
		const vault = self.get(VersionVault, {});
		self.contribute(PersonsRemoved, async (persons, ctx) => {
			await versions.forgetPersons(new Set(persons));
			await vault.forgetPersons({ persons: [...persons] }, ctx);
		});
	});
	const sources = sourceCatalog();
	const disk = nativeService(sources, lensFiles, nativeEditor());
	const imports = pngReview(sources, lensFiles);
	serveFrames(host, sources, lensFiles);
	host.serve(
		StageLaunch,
		(_params, _principal, _admitted, self) => {
			const signIns = self.get(SignIns, {});
			return {
				start: async (_args, ctx) => {
					const caller = ctx.principal;
					if (caller?.kind !== "person" || caller.signIn === undefined)
						throw forbidden("Godot Studio: sign in to play");
					return signIns.urlToken({ signIn: caller.signIn, path: assetPath(frame) }, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "person" && principal.signIn !== undefined
						? allow({})
						: deny("Godot Studio: sign in to play"),
				),
		},
	);
	// Folder access is a separate owner-only contract, never an agent tool.
	host.serve(
		Library,
		(_params, _principal, _admitted, self) => {
			const signIns = self.get(SignIns, {});
			const vault = self.get(VersionVault, {});
			async function frameFor(signIn: ReturnType<typeof owner>, pack: PreviewPack, ctx: Ctx) {
				const { files, index, info } = pack;
				const scene = files.keys().next().value;
				if (!scene) throw Error();
				const token = randomUUID();
				const { url } = await signIns.urlToken({ signIn, path: assetPath(opaque) }, ctx);
				const wasm = await signIns.urlToken({ signIn, path: assetPath("stage.wasm") }, ctx);
				const frame = {
					url,
					wasm: wasm.url,
					zip: pack.zip.toString("base64"),
					token,
					shelf: resourceShelf(files, scene),
					target: pngTarget(files, scene),
					mix: [...files.keys()].some(isWav),
				};
				sources.record(token, signIn, info.folder, files, index);
				return frame;
			}
			return {
				checkDisk: (input, ctx) => disk.check(owner(ctx.principal), input),
				reviewDisk: (input, ctx) => disk.review(owner(ctx.principal), input),
				discardDisk: async ({ ticket }, ctx) => disk.discard(owner(ctx.principal), ticket),
				launchEditor: ({ ticket }, ctx) => disk.launch(owner(ctx.principal), ticket, ctx.abortSignal),
				reloadDisk: async ({ ticket }, ctx) => {
					const signIn = owner(ctx.principal);
					const reply = await disk.reload(signIn, ticket);
					if ("issue" in reply) return reply;
					const { pack } = reply;
					return { frame: await frameFor(signIn, pack, ctx), project: pack.info };
				},
				listVersions: (_, ctx) => versions.list(versionOwner(ctx.principal), async (args) => vault.list(args, ctx)),
				prepareVersion: (input, ctx) => versions.prepare(versionOwner(ctx.principal), input),
				discardVersion: async ({ ticket }, ctx) => versions.discard(versionOwner(ctx.principal), ticket),
				saveVersion: (input, ctx) =>
					versions.save(versionOwner(ctx.principal), input, async (args) => vault.put(args, ctx)),
				inspectVersion: ({ id }, ctx) =>
					versions.inspect(versionOwner(ctx.principal), id, async (args) => vault.get(args, ctx)),
				downloadVersion: ({ id }, ctx) =>
					versions.download(versionOwner(ctx.principal), id, async (args) => vault.get(args, ctx)),
				removeVersion: (input, ctx) =>
					versions.remove(versionOwner(ctx.principal), input, async (args) => vault.remove(args, ctx)),
				preparePlacement: async ({ x, y, z, ...input }, ctx) =>
					imports.preparePlacement(owner(ctx.principal), {
						...input,
						x: x / 1000,
						y: y / 1000,
						z: z === undefined ? undefined : z / 1000,
					}),
				prepareMedia: async ({ x, y, z, ...input }, ctx) =>
					imports.prepare(owner(ctx.principal), {
						...input,
						x: x / 1000,
						y: y / 1000,
						z: z === undefined ? undefined : z / 1000,
					}),
				applyMedia: async ({ ticket }, ctx) => imports.apply(owner(ctx.principal), ticket),
				undoMedia: async ({ ticket }, ctx) => imports.undo(owner(ctx.principal), ticket),
				discardMedia: async ({ ticket }, ctx) => imports.discard(owner(ctx.principal), ticket),
				scan: async ({ folder }, ctx) => {
					if (ctx.principal?.kind !== "person" || !ctx.principal.signIn) throw forbidden("Sign in required");
					try {
						return { project: (await readProject(folder)).info };
					} catch (e) {
						return { error: libraryError(e) };
					}
				},
				create: async ({ parent, name, kind }, ctx) => {
					if (ctx.principal?.kind !== "person" || !ctx.principal.signIn) throw forbidden("Sign in required");
					try {
						return { project: await createProject(parent, name, kind) };
					} catch (e) {
						return { error: libraryError(e) };
					}
				},
				open: async ({ folder, scene }, ctx) => {
					const caller = ctx.principal;
					if (caller?.kind !== "person" || !caller.signIn) throw forbidden("Sign in required");
					try {
						const pack = await previewPack(folder, scene, await lensFiles());
						return { frame: await frameFor(caller.signIn, pack, ctx), project: pack.info };
					} catch (e) {
						return { error: libraryError(e) };
					}
				},
			};
		},
		{ admit: admitOwner },
	);
	contribute(host, studioPlugin.id("stage"), (self) => {
		self.contribute(Http, {
			csp: { "frame-src": ["'self'"] },
			routes: { [`GET ${framePath}/:file`]: { handler: serve } },
		});
	});
});
