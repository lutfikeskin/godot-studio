import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { pack } from "./archive.ts";
import {
	type BundlePeers,
	type Change,
	commitBundle,
	directoryId,
	fileVersion,
	mediaVersion,
	type ProjectRoot,
} from "./bundle-commit.ts";
import type { Manifest, ProjectQuery, ReviewPreview, StageFile, SubmitProject } from "./frame-access.ts";
import {
	binaryFile,
	dependencies,
	isObj,
	isPng,
	isWav,
	mountWeb,
	previewSize,
	readProject,
	textFile,
	validateModels,
	validateSounds,
	validateTextures,
} from "./library.ts";
import { changedObjUid, changedPngUid, changedWavUid, checkResources, importedUids } from "./resource-ids.ts";
import { buildScene, sceneGuide } from "./scene-build.ts";
import { hash } from "./transaction.ts";

const totalLimit = 3 * 1024 * 1024,
	resourceLimit = 512,
	fileLimit = 131072,
	changeLimit = 192 * 1024;
const editable = (key: string) => /\.(gd|tscn)$/.test(key);
const canCreate = (key: string) =>
	/^[A-Za-z_][A-Za-z0-9_]{0,59}\.(tscn|gd)$/.test(key) && !/^(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(key);
const clean = (text: string) =>
	!/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(
		text
			.replace(/^\uFEFF/, "")
			.replaceAll("\r\n", "\n")
			.replace(/[\t\n]/g, ""),
	) && Buffer.from(text).toString() === text;
type File = { text: string; version: string; digest: string };
type Snapshot = ProjectRoot & {
	entries: number;
	main: string;
	mainUid?: string;
	scene: string;
	stamp: string;
	readOnlyIds: Map<string, string>;
	files: Map<string, File>;
	images: Map<string, Buffer>;
	sounds: Map<string, Buffer>;
	models: Map<string, Buffer>;
	settings: Buffer;
	config: Map<string, string[]>;
	viewport: { width: number; height: number };
};
export type Bundle = ProjectRoot & { stamp: string; scene: string; changes: Change[]; view: ReviewPreview };

function mediaGroup<T>(key: string, images: T, sounds: T, models: T) {
	if (isPng(key)) return images;
	if (isWav(key)) return sounds;
	if (isObj(key)) return models;
	throw Error();
}

// A read-only pin is not proof that a path is writable. Keep these separate
// from both editable versions and the content-based review stamp.
const readOnlyId = async (path: string) => (await mediaVersion(path)).join(":");

// The server is the only authority for existing paths. Config is included in
// the conflict stamp and owner download, never in tool results or draft edits.
export async function capture(folder: string, scene: string, staging?: ReadonlySet<string>): Promise<Snapshot> {
	const rootId = await directoryId(folder);
	const readOnlyIds = new Map<string, string>();
	async function pin<T>(key: string, read: () => Promise<T>) {
		const path = join(folder, key);
		const id = await readOnlyId(path);
		const data = await read();
		if (id !== (await readOnlyId(path))) throw Error();
		readOnlyIds.set(key, id);
		return data;
	}
	const project = await pin("project.godot", () => readProject(folder, staging, rootId));
	const { info, config, settings, mainUid, files: keys } = project;
	if (info.folder !== folder || !info.scenes.includes(scene)) throw Error();
	const files = new Map<string, File>();
	const allowed = new Set([...project.images, ...project.sounds, ...project.models]);
	const pngs = new Set<string>(),
		wavs = new Set<string>(),
		objs = new Set<string>();
	let remaining = totalLimit;
	for (const key of keys.sort()) {
		if (!clean(key)) throw Error();
		const path = join(folder, key);
		const version = editable(key) ? await fileVersion(path) : "";
		const read = () => textFile(folder, key, Math.min(remaining, fileLimit));
		const bytes = version ? await read() : await pin(key, read);
		remaining -= bytes.length;
		const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
		if (!clean(text) || (version && version !== (await fileVersion(path)))) throw Error();
		files.set(key, { text, version, digest: hash(bytes) });
		if (allowed.size) {
			for (const dep of dependencies(key, text)) {
				if (!allowed.has(dep)) continue;
				mediaGroup(dep, pngs, wavs, objs).add(dep);
				if (pngs.size > 16 || wavs.size > 8 || objs.size > 4) throw Error();
				if (keys.length + pngs.size + wavs.size + objs.size > resourceLimit) throw Error();
			}
		}
	}
	// Only dependencies of the saved text can admit media. Never resolve a
	// draft against the scan list, or retain the names of unused files.
	async function readMedia(referenced: Set<string>) {
		const media = new Map<string, Buffer>();
		for (const key of [...referenced].sort()) {
			if (!clean(key)) throw Error();
			const bytes = await pin(key, () => binaryFile(folder, key, Math.min(remaining, fileLimit)));
			remaining -= bytes.length;
			media.set(key, bytes);
		}
		return media;
	}
	const images = await readMedia(pngs);
	validateTextures(images);
	const sounds = await readMedia(wavs);
	validateSounds(sounds);
	const models = await readMedia(objs);
	validateModels(models);
	if ((await directoryId(folder)) !== rootId) throw Error();
	const stamp = hash(
		JSON.stringify([
			rootId,
			hash(settings),
			...[...files].map(([key, f]) => [key, f.digest]),
			...[...images, ...sounds, ...models].map(([key, bytes]) => [key, hash(bytes)]),
		]),
	);
	return {
		folder,
		rootId,
		entries: project.entries,
		scene,
		main: info.main,
		mainUid,
		viewport: previewSize(config),
		config,
		settings,
		readOnlyIds,
		files,
		images,
		sounds,
		models,
		stamp,
	};
}
function hasMedia(s: Snapshot, key: string) {
	return s.images.has(key) || s.sounds.has(key) || s.models.has(key);
}
function fits(s: Snapshot, data: ReadonlyMap<string, string>) {
	if (data.size + s.images.size + s.sounds.size + s.models.size > resourceLimit) return false;
	let bytes = 0;
	for (const text of data.values()) bytes += Buffer.byteLength(text);
	for (const media of [s.images, s.sounds, s.models]) for (const file of media.values()) bytes += file.length;
	return bytes <= totalLimit;
}
function mountDraft(
	s: Snapshot,
	data: ReadonlyMap<string, string>,
	scene: string,
	bridge: ReadonlyMap<string, Buffer>,
	entry: "lens" | "playtest",
	onMix?: (enabled: boolean) => void,
	onSources?: (files: ReadonlyMap<string, string>) => void,
) {
	const needed = new Set([scene]),
		pack = new Map<string, Buffer>(),
		images = new Map<string, Buffer>(),
		sounds = new Map<string, Buffer>(),
		models = new Map<string, Buffer>();
	for (const key of needed) {
		const media = s.images.get(key) ?? s.sounds.get(key) ?? s.models.get(key);
		if (media) {
			mediaGroup(key, images, sounds, models).set(key, media);
			continue;
		}
		const body = data.get(key);
		if (body === undefined) throw Error();
		pack.set(key, Buffer.from(body));
		for (const dep of dependencies(key, body)) needed.add(dep);
	}
	// Capture exactly the text files in this test scene's static closure,
	// before mountWeb adds generated settings and the private bridge.
	const tested = onSources ? new Map([...pack].map(([key, bytes]) => [key, hash(bytes)])) : undefined;
	const zip = mountWeb(pack, scene, s.config, bridge, entry, images, sounds, models);
	if (tested) onSources?.(tested);
	onMix?.(sounds.size > 0);
	return zip;
}

export class MediaResourceConflict extends Error {}

// Verify the whole saved project would still fit Project Review and the
// owner's source export, not just the chosen launch scene's smaller closure.
export function checkMediaCapacity(
	s: Snapshot,
	source: Buffer,
	key: string,
	data: Buffer,
	bridge: ReadonlyMap<string, Buffer>,
	existing = false,
) {
	if (source.length > fileLimit || data.length > fileLimit) throw Error();
	let draft = s;
	if (existing) {
		// capture already validated this set, including its combined quotas.
		// Never substitute bytes for an existing key, even during preflight.
		if (!mediaGroup(key, s.images, s.sounds, s.models).get(key)?.equals(data)) throw Error();
	} else {
		draft = { ...s, images: new Map(s.images), sounds: new Map(s.sounds), models: new Map(s.models) };
		mediaGroup(key, draft.images, draft.sounds, draft.models).set(key, data);
		validateTextures(draft.images);
		validateSounds(draft.sounds);
		validateModels(draft.models);
	}
	const files = new Map([...s.files].map(([name, f]) => [name, f.text]));
	files.set(s.scene, source.toString("utf8"));
	if (!fits(draft, files)) throw Error();
	// Existing placements can reuse an authored ExtResource UID. Another
	// scene outside both launch closures can claim that same ID by an alias.
	if (existing && checkResources(files, s.main, s.mainUid).issue) throw new MediaResourceConflict();
	if (s.main !== s.scene) mountDraft(draft, files, s.main, bridge, "lens");
}
export function inventory(s: Snapshot, ticket: string): Manifest {
	return {
		ticket,
		viewport: s.viewport,
		main: s.main,
		scene: s.scene,
		...(s.images.size ? { pngs: [...s.images.keys()] } : {}),
		...(s.sounds.size ? { wavs: [...s.sounds.keys()] } : {}),
		...(s.models.size ? { objs: [...s.models.keys()] } : {}),
		rows: [...s.files].map(([key, f]) => ({
			key,
			editable: !!f.version,
			bytes: Buffer.byteLength(f.text),
			hash: f.digest,
		})),
	};
}
export function archive(s: Snapshot) {
	const { issue } = checkResources(new Map([...s.files].map(([k, v]) => [k, v.text])), s.main, s.mainUid);
	if (issue) throw Error(issue);
	const entries = new Map<string, Buffer>([["project.godot", s.settings]]);
	for (const [key, f] of s.files) {
		for (const dep of dependencies(key, f.text)) if (!s.files.has(dep) && !hasMedia(s, dep)) throw Error();
		entries.set(key, Buffer.from(f.text));
	}
	for (const [key, bytes] of [...s.images, ...s.sounds, ...s.models]) entries.set(key, bytes);
	return pack(entries).toString("base64");
}
function sameInventory(s: Snapshot, project: Awaited<ReturnType<typeof readProject>>, targets: ReadonlySet<string>) {
	if (project.info.folder !== s.folder || !project.settings.equals(s.settings)) return false;
	const peers = new Set(project.files.filter((key) => !targets.has(key)));
	for (const key of s.files.keys()) if (!targets.has(key) && !peers.delete(key)) return false;
	if (peers.size) return false;
	const media = new Set([...project.images, ...project.sounds, ...project.models]);
	for (const group of [s.images, s.sounds, s.models]) {
		for (const key of group.keys()) if (!media.delete(key)) return false;
	}
	// A formerly missing dependency can appear without a text edit. Never
	// open these extra paths or reject unrelated, unused media.
	if (media.size) {
		for (const [key, file] of s.files) {
			for (const dep of dependencies(key, file.text)) if (media.has(dep)) return false;
		}
	}
	return true;
}
async function sameContents(s: Snapshot, targets: ReadonlySet<string>) {
	for (const [key, file] of s.files) {
		if (targets.has(key)) continue;
		if (hash(await textFile(s.folder, key, Buffer.byteLength(file.text))) !== file.digest) return false;
		if (file.version && (await fileVersion(join(s.folder, key))) !== file.version) return false;
	}
	for (const [key, bytes] of [...s.images, ...s.sounds, ...s.models]) {
		if (!bytes.equals(await binaryFile(s.folder, key, bytes.length))) return false;
	}
	return true;
}
// Recheck the exact approved inventory around publication. The transaction
// verifies target bytes and identities separately. A fresh capture of the
// installed scene alone could silently omit media it no longer references.
function retainPeers(s: Snapshot): BundlePeers {
	return async (project, targets) => sameInventory(s, project, targets) && sameContents(s, targets);
}

// Renewal never resolves new paths into the draft. Re-read only original
// peers, bracket both passes with inventory checks, then verify identities
// again in case earlier peers changed while later ones were being read.
// This is not an atomic snapshot: a writer can still race a path's last check.
export async function unchanged(s: Snapshot) {
	const targets = new Set<string>();
	const inventoryMatches = async () =>
		sameInventory(s, await readProject(s.folder, undefined, s.rootId, s.files), targets);
	try {
		if ((await directoryId(s.folder)) !== s.rootId || !(await inventoryMatches())) return false;
		for (let pass = 0; pass < 2; pass++) {
			if ((await directoryId(s.folder)) !== s.rootId || !(await sameContents(s, targets))) return false;
		}
		if (!(await inventoryMatches())) return false;
		for (const [key, file] of s.files) {
			if (file.version && (await fileVersion(join(s.folder, key))) !== file.version) return false;
		}
		for (const [key, id] of s.readOnlyIds) {
			if ((await readOnlyId(join(s.folder, key))) !== id) return false;
		}
		return (await directoryId(s.folder)) === s.rootId;
	} catch {
		return false;
	}
}
export async function saveBundle(bundle: Bundle, valid: () => boolean, version?: string) {
	const { folder, scene, stamp } = bundle;
	return commitBundle(
		bundle,
		bundle.changes,
		valid,
		async () => {
			const base = await capture(folder, scene);
			return base.stamp === stamp && retainPeers(base);
		},
		version,
	);
}

const rules =
	"Use relative file keys without res://. project({key,offset}) reads current draft by UTF-16 offset, find searches literal text across files. project({key,links:true,offset?}) pages all literal dependency and reference edges, including unresolved ones. You can reuse resolved PNG, WAV and OBJ paths from saved sources, not read, edit or add these files. stage({revision,key,mode,body}) changes memory only: mode scene with JSON.stringify(steps); file with complete .gd or .tscn UTF-8 source including final newline; replace with JSON.stringify({before,after}) for a unique literal substring; reset drops this file's draft. Use the returned revision each time. Create files only at root with simple ASCII names, e.g. player.gd. 24 files / 192 KiB before+after per proposal; each body <=48000 chars. Preserve the main scene key and scene header UIDs. When changing a scene reference, match its UID to the target or remove that reference’s uid explicitly. Resolve uidIssue before testing or submitting. Read back staged files. submit({revision,summary}) with one line of at most 300 characters once for owner review. Only for an explicitly requested Auto write, include auto from the current project response, after a fresh passing test of scene with player input and a check. Every changed file must be in that test pack. Never run code outside an explicitly permitted playtest.";
export function workbench(s: Snapshot, launchBridge: ReadonlyMap<string, Buffer> = new Map()) {
	const draft = new Map<string, Change>();
	const savedImports = importedUids(s.files);
	let revision = randomUUID();
	function files() {
		const contents = new Map([...s.files].map(([key, f]) => [key, f.text]));
		for (const c of draft.values()) contents.set(c.key, c.after);
		return contents;
	}
	let checked: { revision: string; result: ReturnType<typeof checkResources> } | undefined;
	function identities() {
		if (checked?.revision !== revision) checked = { revision, result: checkResources(files(), s.main, s.mainUid) };
		return checked.result;
	}
	const uidIssue = () => identities().issue;
	const bodyOf = (key: string) => draft.get(key)?.after ?? s.files.get(key)?.text;
	function project({ key, offset = 0, find, links }: ProjectQuery) {
		const data = files();
		const meta = {
			revision,
			main: s.main,
			scene: s.scene,
			viewport: s.viewport,
			count: data.size,
			uidIssue: uidIssue(),
			changed: [...draft.keys()],
		};
		if (find) {
			let skip = offset;
			const matches: { key: string; line: number; excerpt: string }[] = [];
			for (const [name, body] of data) {
				if (key && key !== name) continue;
				let line = 0;
				for (const row of body.split("\n")) {
					line++;
					const index = row.indexOf(find);
					if (index < 0 || skip-- > 0) continue;
					if (matches.length >= 30) return { ...meta, matches, nextOffset: offset + matches.length };
					matches.push({ key: name, line, excerpt: row.slice(Math.max(0, index - 60), index + 160) });
				}
			}
			return { ...meta, matches };
		}
		if (key) {
			const body = bodyOf(key);
			if (body === undefined) return { error: "Not in this project snapshot." };
			const references: string[] = [];
			for (const [name, source] of data) if (new Set(dependencies(name, source)).has(key)) references.push(name);
			if (links) {
				const edges = [
					...[...new Set(dependencies(key, body))].map((dep) => ({
						uses: dep.slice(0, 230),
						resolved: (data.has(dep) || hasMedia(s, dep)) && !identities().conflicts.get(key)?.has(dep),
					})),
					...references.map((usedBy) => ({ usedBy })),
				];
				return {
					...meta,
					key,
					edges: edges.slice(offset, offset + 36),
					nextOffset: offset + 36 < edges.length ? offset + 36 : null,
				};
			}
			let end = Math.min(offset + 12000, body.length);
			if (end < body.length && /[\uD800-\uDBFF]/.test(body[end - 1])) end--;
			return {
				...meta,
				key,
				sha256: hash(body),
				offset,
				text: body.slice(offset, end),
				nextOffset: end < body.length ? end : null,
				usedBy: references.slice(0, 16),
				usedByCount: references.length,
			};
		}
		const list = [...data].slice(offset, offset + 16).map(([name, body]) => {
			const deps = [...new Set(dependencies(name, body))];
			return {
				key: name,
				bytes: Buffer.byteLength(body),
				editable: !!s.files.get(name)?.version || draft.has(name),
				dependencies: deps.slice(0, 4).map((d) => d.slice(0, 230)),
				dependencyCount: deps.length,
				...(name.endsWith(".tscn")
					? {
							nodes: body.match(/^\[node\s/gm)?.length ?? 0,
							instances: body.match(/^\[node\b[^\n]*\binstance=/gm)?.length ?? 0,
						}
					: {}),
				...(name.endsWith(".gd")
					? {
							methods: [...body.matchAll(/^(?:static )?func\s+([\p{L}\p{N}_]+)/gmu)]
								.slice(0, 6)
								.map((m) => m[1].slice(0, 60)),
						}
					: {}),
			};
		});
		return {
			...meta,
			files: list,
			nextOffset: offset + list.length < data.size ? offset + list.length : null,
			...(!offset ? { rules, sceneGuide } : {}),
		};
	}
	function stage({ key, revision: expected, mode, body }: StageFile) {
		if (expected !== revision) return { error: "Stale draft. Read project({}) again." };
		const f = s.files.get(key),
			source = bodyOf(key) ?? null;
		if (!editable(key) || (f ? !f.version : !canCreate(key)))
			return { error: "Not an editable file or valid new root key." };
		if (!f && [...files().keys()].some((n) => n !== key && n.toLowerCase() === key.toLowerCase()))
			return { error: "File name collision." };
		if (mode === "reset") {
			if (!draft.has(key)) return { status: "unchanged", revision, changed: [...draft.keys()] };
			draft.delete(key);
		} else {
			if (typeof body !== "string" || body.length > 48000) return { error: "Missing or oversized body." };
			let after: string;
			try {
				if (mode === "scene" && key.endsWith(".tscn")) after = buildScene(source, JSON.parse(body));
				else if (mode === "file") after = body;
				else if (mode === "replace" && source !== null) {
					const { before, after: to } = JSON.parse(body);
					if (
						typeof before !== "string" ||
						!before ||
						typeof to !== "string" ||
						source.indexOf(before) < 0 ||
						source.indexOf(before) !== source.lastIndexOf(before)
					)
						return { error: "Expected one unique literal match." };
					after = source.replace(before, () => to);
				} else return { error: "Unsupported mode or file." };
			} catch (e) {
				return {
					error:
						e instanceof Error && !(e instanceof SyntaxError)
							? e.message.slice(0, 300)
							: "Invalid JSON for operation.",
				};
			}
			if (after === source) return { status: "unchanged", revision, changed: [...draft.keys()] };
			if (!after.trim() || !clean(after) || Buffer.byteLength(after) > fileLimit)
				return { error: "Invalid text, hidden controls or file size limit." };
			if (
				key.endsWith(".tscn") &&
				(!/^\[gd_scene\b[^\n]*\bformat=3\b/.test(after.trimStart()) || !/^\[node\s/m.test(after))
			)
				return { error: "Expected a Godot 4 text scene with a root node." };
			if (key.endsWith(".tscn")) {
				if (changedPngUid(key, f?.text ?? "", after, savedImports))
					return { error: "Unverified PNG UID. Remove the texture UID when changing PNG paths." };
				if (changedWavUid(key, f?.text ?? "", after, savedImports))
					return { error: "Unverified WAV UID. Remove the stream UID when changing WAV paths." };
				if (changedObjUid(key, f?.text ?? "", after, savedImports))
					return { error: "Unverified OBJ UID. Remove the mesh UID when changing OBJ paths." };
			}
			for (const dep of dependencies(key, after)) {
				if (isPng(dep) && !s.images.has(dep)) return { error: "PNG dependency outside this project snapshot." };
				if (isWav(dep) && !s.sounds.has(dep)) return { error: "WAV dependency outside this project snapshot." };
				if (isObj(dep) && !s.models.has(dep)) return { error: "OBJ dependency outside this project snapshot." };
			}
			const change = { key, before: f?.text ?? null, after, version: f?.version ?? "" };
			const proposed = [...draft.values()].filter((c) => c.key !== key);
			if (after !== f?.text) proposed.push(change);
			if (
				proposed.length > 24 ||
				proposed.reduce((total, c) => total + Buffer.byteLength(c.before ?? "") + Buffer.byteLength(c.after), 0) >
					changeLimit
			)
				return { error: "Proposal exceeds file or byte budget." };
			if (after === f?.text) draft.delete(key);
			else draft.set(key, change);
		}
		revision = randomUUID();
		return { status: "staged-in-memory", revision, changed: [...draft.keys()] };
	}
	function submit(edit: SubmitProject): Bundle | { error: string; key?: string; missing?: string } {
		if (edit.revision !== revision || !draft.size) return { error: "Empty or outdated draft." };
		if (!clean(edit.summary) || !edit.summary.trim() || /[\r\n\t]/.test(edit.summary))
			return { error: "A one-line summary is required." };
		const data = files();
		if (s.entries + (data.size - s.files.size) > 2048 || !fits(s, data)) return { error: "Project too large." };
		const issue = uidIssue();
		if (issue) return { error: issue };
		const visit = new Set([s.main, s.scene, ...draft.keys()]);
		const scenes = new Map<string, string[]>();
		for (const key of visit) {
			const text = data.get(key);
			if (text === undefined) return { error: "Missing dependency.", key };
			const deps = [...new Set(dependencies(key, text))];
			for (const name of deps) {
				if (hasMedia(s, name)) continue;
				if (!data.has(name))
					return { error: "Missing or unsupported dependency.", key, missing: name.slice(0, 230) };
				visit.add(name);
			}
			if (key.endsWith(".tscn"))
				scenes.set(
					key,
					deps.filter((dep) => dep.endsWith(".tscn")),
				);
		}
		const active = new Set<string>(),
			done = new Set<string>();
		function cyclic(name: string): boolean {
			if (active.has(name)) return true;
			if (done.has(name)) return false;
			active.add(name);
			if (scenes.get(name)?.some(cyclic)) return true;
			active.delete(name);
			done.add(name);
			return false;
		}
		if ([...scenes.keys()].some(cyclic)) return { error: "Circular scene dependency." };
		// The compressed limit applies to each launch, not to the entire
		// snapshot. Regenerated media and the Inspect bridge both count.
		if (s.images.size || s.sounds.size || s.models.size) {
			for (const key of new Set([s.main, s.scene])) {
				try {
					mountDraft(s, data, key, launchBridge, "lens");
				} catch {
					return { error: "Web preview could not be packaged within the 1.5 MB compressed limit.", key };
				}
			}
		}
		const changes = [...draft.values()].map((c) => ({ ...c }));
		const filesView = changes.map((c) => ({
			key: c.key,
			created: c.before === null,
			before: c.before ?? "",
			after: c.after,
			base: hash(c.before ?? ""),
			next: hash(c.after),
		}));
		const view = {
			id: randomUUID(),
			script: `${changes.length} dosya`,
			node: changes.map((c) => c.key).join(" · "),
			base: s.stamp,
			next: hash(JSON.stringify(filesView)),
			summary: edit.summary,
			line: 0,
			before: "",
			after: "",
			files: filesView,
		};
		return { folder: s.folder, rootId: s.rootId, stamp: s.stamp, scene: s.scene, changes, view };
	}
	function playPack(
		expected: string,
		scene: string,
		bridge: Buffer,
		onMix?: (enabled: boolean) => void,
		onSources?: (files: ReadonlyMap<string, string>) => void,
	) {
		if (expected !== revision || !scene.endsWith(".tscn")) throw Error();
		const issue = uidIssue();
		if (issue) throw Error(issue);
		const data = files();
		if (!fits(s, data)) throw Error();
		return mountDraft(s, data, scene, new Map([["playtest.gd", bridge]]), "playtest", onMix, onSources);
	}
	return {
		project,
		stage,
		submit,
		playPack,
		uidIssue,
		revision: () => revision,
		changed: () => [...draft.keys()],
		main: s.main,
		hasScene: (key: string) => key.endsWith(".tscn") && bodyOf(key) !== undefined,
	};
}
