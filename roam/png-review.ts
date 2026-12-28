import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type Change, commitObj, commitPng, commitWav, directoryId, fileVersion, mediaName } from "./bundle-commit.ts";
import { isObj, isWav, projectPack } from "./library.ts";
import { validateObj } from "./obj.ts";
import { validatePng } from "./png.ts";
import type { PngResponse, PngTarget } from "./png-api.ts";
import { placeObj, placePng, placeWav, spriteKind } from "./png-placement.ts";
import type { sourceCatalog } from "./source-server.ts";
import { hash, projectStamp } from "./transaction.ts";
import { validateWav } from "./wav.ts";
import { capture, checkMediaCapacity } from "./workbench.ts";

type Input = { folder: string; run: string; key: string; data: string; x: number; y: number; z?: number };
type Origin = { folder: string; scene: string; rootId: string; stamp: string; live: () => boolean };
type Plan = {
	owner: string;
	root: Origin;
	run: string;
	scene: Change;
	key: string;
	media: Buffer;
	parent: string;
	inventory: string;
	afterStamp: string;
	until: number;
	version?: string;
	busy: boolean;
};

const size = 131072;
const stale = { issue: "stale" };
const expired = { issue: "expired" };
const limit = { issue: "limit" };
const validCoord = (n: number) =>
	Number.isFinite(n) && Math.abs(n) <= 1000000 && Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6;
const decode = (bytes: Buffer) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
const same = (root: Origin, other: Origin | undefined) =>
	other?.folder === root.folder &&
	other.rootId === root.rootId &&
	other.scene === root.scene &&
	other.stamp === root.stamp;

// Only a hint for the owner UI. Never trust scene names, coordinates or
// resource paths reported by an iframe to select a file to write.
export function pngTarget(files: ReadonlyMap<string, Buffer>, scene: string): PngTarget | undefined {
	const body = files.get(scene);
	if (!body || body.length > size) return;
	try {
		const kind = spriteKind(decode(body));
		if (kind === "Sprite3D") return { kind, x: 0, y: 2, z: 0 };
		const config = files.get("project.godot")!.toString();
		const center = (axis: string) => Math.floor(Number(new RegExp(`viewport_${axis}=(\\d+)`).exec(config)?.[1]) / 2);
		return { kind, x: center("width"), y: center("height") };
	} catch {
		return;
	}
}

// Compare peer source bytes, not timestamps. A same-length change in an
// unrelated script can create a new dependency on the file Undo removes.
async function inventory(
	root: Origin,
	key: string,
	staging?: ReadonlySet<string>,
	draft?: { source: Buffer; media: Buffer; bridge: ReadonlyMap<string, Buffer> },
) {
	const s = await capture(root.folder, root.scene, staging);
	if (s.rootId !== root.rootId) throw Error();
	if (draft) checkMediaCapacity(s, draft.source, key, draft.media, draft.bridge);
	return hash(
		JSON.stringify([
			hash(s.settings),
			...[...s.files].filter(([name]) => name !== root.scene).map(([name, f]) => [name, f.digest, f.version]),
			...[...s.images, ...s.sounds, ...s.models]
				.filter(([name]) => name !== key)
				.map(([name, b]) => [name, hash(b)]),
		]),
	);
}

// Copy only metadata: PCM, vertices and decoded textures must never
// be serialized into a proposal, outline, quote or agent-facing object.
function metadata(key: string, bytes: Buffer) {
	if (isObj(key)) return { model: validateObj(bytes).info };
	if (isWav(key)) {
		const { sampleRate, channels, frames, offset } = validateWav(bytes);
		return { wave: { sampleRate, channels, frames, offset } };
	}
	const { width, height } = validatePng(bytes);
	return { width, height };
}

type Bridges = () => Promise<ReadonlyMap<string, Buffer>>;
export function pngReview(sources: ReturnType<typeof sourceCatalog>, bridge: Bridges, now: () => number = Date.now) {
	const items = new Map<string, Plan>();
	let pending = 0;
	function forget(ticket: string) {
		items.delete(ticket);
	}
	function retain(plan: Plan) {
		const id = randomUUID();
		items.set(id, plan);
		setTimeout(() => forget(id), Math.max(1, plan.until - now())).unref();
		return id;
	}
	function get(owner: string, id: string) {
		const item = items.get(id);
		if (!item || !owner || item.owner !== owner || item.until <= now()) return;
		return item;
	}
	async function snapshot(root: Origin, draft?: { source: Buffer; key: string; media: Buffer }) {
		let stamp = "",
			body: Buffer | undefined;
		await projectPack(
			root.folder,
			root.scene,
			await bridge(),
			(canonical, files) => {
				if (canonical !== root.folder) throw Error();
				stamp = projectStamp(files);
				body = files.get(root.scene);
			},
			draft,
		);
		if (!body || (await directoryId(root.folder)) !== root.rootId) throw Error();
		return { stamp, body };
	}
	async function prepare(owner: string, input: Input): Promise<PngResponse> {
		const { folder, run, key, data, x, y, z } = input;
		if (!owner) return { issue: "access" };
		if (
			!/^[a-z_][a-z_0-9]{0,59}\.(?:png|wav|obj)$/i.test(key) ||
			!/\.(?:png|wav|obj)$/.test(key) ||
			/^(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(key)
		)
			return { issue: "name" };
		if (!validCoord(x) || !validCoord(y) || (z !== undefined && !validCoord(z))) return { issue: "invalid" };
		if (!data || data.length > 174764) return { issue: "invalid" };
		for (const [id, item] of items) if (item.until <= now() && !item.busy) forget(id);
		if (items.size + pending >= 16 || pending >= 3) return limit;
		pending++;
		try {
			const root = await sources.entry(owner, folder, run);
			if (!root) return stale;
			const media = Buffer.from(data, "base64");
			if (media.length > size || media.toString("base64") !== data) return { issue: "invalid" };
			let details: ReturnType<typeof metadata>;
			try {
				details = metadata(key, media);
			} catch {
				return { issue: "invalid" };
			}
			const folded = mediaName(key);
			if ((await readdir(root.folder)).some((n) => [folded, `${folded}.IMPORT`].includes(mediaName(n))))
				return { issue: "collision" };
			const path = join(root.folder, root.scene);
			const version = await fileVersion(path);
			const parent = await directoryId(dirname(path));
			if (!version) return { issue: "access" };
			const initial = await snapshot(root);
			if (initial.stamp !== root.stamp || version !== (await fileVersion(path))) return stale;
			const before = decode(initial.body);
			if (
				/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(
					before
						.replace(/^\uFEFF/, "")
						.replaceAll("\r\n", "\n")
						.replace(/[\n\t]/g, ""),
				)
			)
				return { issue: "unsupported" };
			const place = isObj(key) ? placeObj : isWav(key) ? placeWav : placePng;
			let placed: ReturnType<typeof place>;
			try {
				placed = place(before, key, { x, y, z });
			} catch (error) {
				return { issue: error instanceof Error && /already/.test(error.message) ? "collision" : "unsupported" };
			}
			const { after, node, kind } = placed;
			const source = Buffer.from(after);
			if (source.length > size) return limit;
			let peers: string;
			let next: Awaited<ReturnType<typeof snapshot>>;
			try {
				peers = await inventory(root, key, undefined, { source, media, bridge: await bridge() });
				next = await snapshot(root, { source, key, media });
			} catch {
				return limit;
			}
			if (!same(root, await sources.entry(owner, folder, run)) || initial.stamp !== (await snapshot(root)).stamp)
				return stale;
			const scene = { key: root.scene, before, after, version };
			const ticket = retain({
				owner,
				root,
				run,
				key,
				media,
				scene,
				parent,
				inventory: peers,
				afterStamp: next.stamp,
				until: now() + 180000,
				busy: false,
			});
			return {
				proposal: {
					ticket,
					scene: root.scene,
					key,
					node,
					kind,
					before,
					after,
					...details,
					sha256: hash(media),
					bytes: media.length,
				},
			};
		} catch {
			return stale;
		} finally {
			pending--;
		}
	}
	async function execute(owner: string, id: string, undo: boolean): Promise<PngResponse> {
		const plan = get(owner, id);
		if (!plan || plan.busy || Boolean(plan.version) !== undo) return expired;
		plan.busy = true;
		const { root, scene, key, media, run } = plan;
		const valid = () => get(owner, id) === plan && (undo || root.live());
		const peers = async (staging?: ReadonlySet<string>) => (await inventory(root, key, staging)) === plan.inventory;
		const check = async () => {
			if (!undo && !same(root, await sources.entry(owner, root.folder, run))) return false;
			if ((await directoryId(dirname(join(root.folder, scene.key)))) !== plan.parent) return false;
			if (!(await peers())) return false;
			const actual = await snapshot(root);
			if (actual.stamp !== (undo ? plan.afterStamp : root.stamp)) return false;
			if (undo) return true;
			return (await snapshot(root, { source: Buffer.from(scene.after), key, media })).stamp === plan.afterStamp;
		};
		try {
			const commit = isObj(key) ? commitObj : isWav(key) ? commitWav : commitPng;
			const answer = await commit(root, scene, key, media, valid, check, plan.version, peers);
			if (answer.error || !answer.version) return { issue: valid() ? "stale" : "expired", warning: answer.warning };
			forget(id);
			if (undo) return { done: true, warning: answer.warning };
			const receipt = retain({ ...plan, version: answer.version, busy: false, until: now() + 900000 });
			return { receipt, done: true, warning: answer.warning };
		} catch {
			return { issue: "failed" };
		} finally {
			plan.busy = false;
		}
	}
	return {
		prepare,
		apply: (owner: string, id: string) => execute(owner, id, false),
		undo: (owner: string, id: string) => execute(owner, id, true),
		discard(owner: string, id: string) {
			if (!get(owner, id)) return false;
			forget(id);
			return true;
		},
	};
}
