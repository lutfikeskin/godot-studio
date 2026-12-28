import { createHash } from "node:crypto";
import { directoryId } from "./bundle-commit.ts";
import type { readFrame } from "./context.ts";
import { packedScript } from "./library.ts";
import type { DiskIndex } from "./native-index.ts";
import { type Proof, projectStamp, writeProof } from "./transaction.ts";

type Frame = NonNullable<ReturnType<typeof readFrame>>;
type Launch = {
	signIn: string;
	folder: string;
	rootId: Promise<string | undefined>;
	until: number;
	stamp: string;
	disk?: DiskIndex;
	scene: string;
	scenes: Set<string>;
	scripts: Map<string, { key: string; hash: string }>;
};
// A spelling match only permits the directory identity check. Never resolve
// unrelated locations, dot segments, UNC paths or aliases from a session.
function spelling(folder: string) {
	return process.platform === "win32" ? folder.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase() : folder;
}
const limit = 24 * 1024;
const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");

// Cache identities only. A game may report a script name, but it cannot
// select a filesystem path. Only an owner preview ever reopens a file.
export function sourceCatalog() {
	const launches = new Map<string, Launch>();
	function prune() {
		for (const [key, item] of launches) if (item.until <= Date.now()) launches.delete(key);
	}
	function record(
		token: string,
		signIn: string,
		folder: string,
		files: ReadonlyMap<string, Buffer>,
		disk?: DiskIndex,
	) {
		prune();
		const scenes = new Set<string>();
		const scripts: Launch["scripts"] = new Map();
		for (const [key, bytes] of files) {
			if (key.startsWith("__studio/") || key.startsWith(".")) continue;
			if (key.endsWith(".tscn")) scenes.add(`res://${key}`);
			if (key.endsWith(".gd") && bytes.length > 0 && bytes.length <= limit)
				scripts.set(`res://${key}`, { key, hash: digest(bytes) });
		}
		launches.set(token, {
			signIn,
			folder,
			disk,
			rootId: disk ? Promise.resolve(disk.rootId) : directoryId(folder).catch(() => undefined),
			scenes,
			scripts,
			stamp: projectStamp(files),
			scene: files.keys().next().value ?? "",
			until: Date.now() + 30 * 60 * 1000,
		});
		if (launches.size > 32) launches.delete(launches.keys().next().value ?? "");
	}
	async function lookup(signIn: string, folder: string, run: string) {
		prune();
		const match = /^([^:]+):\d+:\d+$/.exec(run);
		if (!match) return;
		const token = match[1],
			launch = launches.get(token);
		if (!launch || launch.signIn !== signIn || spelling(folder) !== spelling(launch.folder)) return;
		const rootId = await launch.rootId;
		if (!rootId || (await directoryId(folder).catch(() => undefined)) !== rootId) return;
		const live = () => launches.get(token) === launch && launch.until > Date.now();
		if (live()) return { launch, rootId, live };
	}
	async function proof(signIn: string, folder: string, frame: Frame) {
		const launch = (await lookup(signIn, folder, frame.run))?.launch;
		const target = frame.nodes[0];
		if (
			!launch ||
			!launch.scenes.has(frame.resource) ||
			!target ||
			target.relation !== "target" ||
			target.runtimeOnly ||
			!launch.scenes.has(target.source)
		)
			return;
		const script = launch.scripts.get(target.script);
		if (!script) return;
		return { folder: launch.folder, key: script.key, hash: script.hash, stamp: launch.stamp, scene: launch.scene };
	}
	async function preview(signIn: string, folder: string, frame: Frame, onProof?: (proof: Proof) => void) {
		const script = await proof(signIn, folder, frame);
		if (!script) return;
		try {
			const bytes = await packedScript(script.folder, script.key, limit);
			if (digest(bytes) !== script.hash || (await proof(signIn, folder, frame))?.hash !== script.hash) return;
			const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
			// Do not display hidden directional controls or escaped binary as reviewed source.
			if (/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(text.replace(/[\r\n\t]/g, ""))) return;
			const source = {
				run: frame.run,
				frame: frame.frame,
				id: frame.nodes[0].id,
				script: frame.nodes[0].script,
				sha256: script.hash,
				text,
			};
			if (JSON.stringify(source).length > 48000) return;
			// Read-only scripts can still be discussed. File identity and
			// edit provenance stay on the server, never in the source tool.
			if (onProof) {
				try {
					onProof(await writeProof(script));
				} catch {
					/* not eligible for file changes */
				}
			}
			return source;
		} catch {
			// Fail closed on deleted, redirected, malformed or changed files.
		}
		return;
	}
	async function entry(signIn: string, folder: string, run: string) {
		const found = await lookup(signIn, folder, run);
		if (found)
			return {
				folder: found.launch.folder,
				scene: found.launch.scene,
				rootId: found.rootId,
				stamp: found.launch.stamp,
				live: found.live,
			};
	}
	// Not part of the agent frame, project grant or source proof.
	async function disk(signIn: string, folder: string, run: string) {
		const found = await lookup(signIn, folder, run);
		if (found?.launch.folder === folder && found.launch.disk)
			return { folder, scene: found.launch.scene, index: found.launch.disk, live: found.live };
	}
	return { record, preview, proof, entry, disk };
}
