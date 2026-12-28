import { directoryId } from "./bundle-commit.ts";
import { binaryFile, projectPack, readProject } from "./library.ts";
import type { DiskChange } from "./native.ts";
import { hash } from "./transaction.ts";

export type DiskIndex = {
	rootId: string;
	files: ReadonlyMap<string, string>;
	scenes: string;
};
type Project = Awaited<ReturnType<typeof readProject>>;
type Bridge = ReadonlyMap<string, Buffer>;
type Source = { files: ReadonlyMap<string, Buffer>; index: DiskIndex; info: Project["info"] };

export type PreviewPack = Source & { zip: Buffer };

// projectPack replaces settings for Web playback. Compare the actual settings,
// not the generated replacement. Never index runtime-only files or remaps.
export async function previewPack(
	folder: string,
	scene: string,
	bridge: Bridge,
	expectedRoot?: string,
): Promise<PreviewPack> {
	let source: Source | undefined;
	const zip = await projectPack(
		folder,
		scene,
		bridge,
		(_, files, project) => {
			const manifest = new Map<string, string>();
			for (const [name, bytes] of files) {
				if (name.startsWith(".") || name.startsWith("__studio/") || name === "project.godot") continue;
				manifest.set(name, hash(bytes));
			}
			manifest.set("project.godot", hash(project.settings));
			const index = { rootId: project.rootId, files: manifest, scenes: hash(JSON.stringify(project.info.scenes)) };
			source = { files, index, info: project.info };
		},
		undefined,
		expectedRoot,
	);
	if (!source || (await directoryId(source.info.folder)) !== source.index.rootId) throw Error();
	return { ...source, zip };
}

export function difference(from: DiskIndex, to: DiskIndex) {
	const changes: DiskChange[] = [];
	for (const [key, before] of from.files) {
		const after = to.files.get(key);
		if (after !== before) changes.push({ key, kind: after ? "changed" : "removed" });
	}
	for (const key of to.files.keys()) if (!from.files.has(key)) changes.push({ key, kind: "added" });
	return { changes, indexChanged: from.scenes !== to.scenes };
}
export function sameDisk(from: DiskIndex, to: DiskIndex) {
	if (from.rootId !== to.rootId || from.scenes !== to.scenes || from.files.size !== to.files.size) return false;
	for (const [name, sha] of from.files) if (to.files.get(name) !== sha) return false;
	return true;
}

// Used for opt-in focus notifications and final checks after packing.
// A normal scan discovers scenes. Hash the given dependencies, never
// follow new ones. No polling, previews or native imports.
export async function changedOnDisk(folder: string, from: DiskIndex) {
	const p = await readProject(folder, undefined, from.rootId);
	if (p.info.folder !== folder || p.rootId !== from.rootId) throw Error();
	if (hash(p.settings) !== from.files.get("project.godot") || hash(JSON.stringify(p.info.scenes)) !== from.scenes)
		return true;
	const known = new Set([...p.files, ...p.images, ...p.sounds, ...p.models]);
	let budget = 3 * 1024 * 1024;
	for (const [key, sha] of from.files) {
		if (key === "project.godot") continue;
		if (!known.has(key)) return true;
		const bytes = await binaryFile(folder, key, budget);
		if (hash(bytes) !== sha) return true;
		budget -= bytes.length;
	}
	if ((await directoryId(folder)) !== from.rootId) throw Error();
	return false;
}
