import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import {
	type Change,
	commitObj,
	commitPlacement,
	commitPng,
	commitWav,
	directoryId,
	fileVersion,
	mediaConflict,
	mediaVersion,
} from "./bundle-commit.ts";
import { isObj, isWav, projectPack } from "./library.ts";
import { validateObj } from "./obj.ts";
import { validatePng } from "./png.ts";
import type { PngResponse, PngTarget } from "./png-api.ts";
import { placeExisting, placeObj, placePng, placeWav, spriteKind } from "./png-placement.ts";
import { resourceShelf } from "./resource-cards.ts";
import type { sourceCatalog } from "./source-server.ts";
import { hash, projectStamp } from "./transaction.ts";
import { validateWav } from "./wav.ts";
import { capture, checkMediaCapacity, MediaResourceConflict } from "./workbench.ts";

type Input = { folder: string; run: string; key: string; x: number; y: number; z?: number };
type Request = { existing: false; data: string } | { existing: true; sha256: string };
type Media = { key: string; media: Buffer; existing: boolean };
type Origin = { folder: string; scene: string; rootId: string; stamp: string; live: () => boolean };
type Plan = Media & {
	owner: string;
	root: Origin;
	run: string;
	scene: Change & { before: string };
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
	{ key, media, existing }: Media,
	staging?: ReadonlySet<string>,
	draft?: { source: Buffer; bridge: ReadonlyMap<string, Buffer> },
) {
	const s = await capture(root.folder, root.scene, staging);
	if (s.rootId !== root.rootId) throw Error();
	if (draft) checkMediaCapacity(s, draft.source, key, media, draft.bridge, existing);
	const assets = [];
	for (const [name, bytes] of [...s.images, ...s.sounds, ...s.models]) {
		// Only a newly imported file has its own writable transaction slot.
		if (!existing && name === key) continue;
		assets.push([name, hash(bytes), await mediaVersion(join(root.folder, name))]);
	}
	return hash(
		JSON.stringify([
			hash(s.settings),
			...[...s.files].filter(([name]) => name !== root.scene).map(([name, f]) => [name, f.digest, f.version]),
			...assets,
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
	async function snapshot(
		root: Origin,
		inspect: ReadonlyMap<string, Buffer>,
		draft?: Media & { source: Buffer },
		card?: { key: string; sha256: string },
	) {
		let stamp = "",
			body: Buffer | undefined,
			approved: Buffer | undefined;
		await projectPack(
			root.folder,
			root.scene,
			inspect,
			(canonical, files) => {
				if (canonical !== root.folder) throw Error();
				stamp = projectStamp(files);
				body = files.get(root.scene);
				// The recorded stamp covers every original launch key and digest.
				// Rebuild that exact bounded shelf, not a list of files on disk.
				if (card && stamp === root.stamp) {
					const match = resourceShelf(files, root.scene).cards.find((c) => c.key === card.key);
					if (match?.sha256 === card.sha256) approved = files.get(match.key);
				}
			},
			draft,
		);
		if (!body || (await directoryId(root.folder)) !== root.rootId) throw Error();
		return { stamp, body, approved };
	}
	async function propose(owner: string, input: Input, request: Request): Promise<PngResponse> {
		const { folder, run, key, x, y, z } = input;
		const { existing } = request;
		if (!owner) return { issue: "access" };
		if (typeof key !== "string" || key.length > 230 || !/\.(?:png|wav|obj)$/i.test(key)) return { issue: "name" };
		if (existing) {
			if (typeof request.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(request.sha256)) return { issue: "invalid" };
		} else {
			if (
				!/^[A-Za-z_][A-Za-z_0-9]{0,59}\.(?:png|wav|obj)$/.test(key) ||
				/^(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(key)
			)
				return { issue: "name" };
			if (typeof request.data !== "string" || !request.data || request.data.length > 174764)
				return { issue: "invalid" };
		}
		if (!validCoord(x) || !validCoord(y) || (z !== undefined && !validCoord(z))) return { issue: "invalid" };
		for (const [id, item] of items) if (item.until <= now() && !item.busy) forget(id);
		if (items.size + pending >= 16 || pending >= 3) return limit;
		pending++;
		try {
			const root = await sources.entry(owner, folder, run);
			if (!root) return stale;
			const path = join(root.folder, root.scene);
			const version = await fileVersion(path);
			const parent = await directoryId(dirname(path));
			if (!version) return { issue: "access" };
			const inspect = await bridge();
			const initial = await snapshot(
				root,
				inspect,
				undefined,
				existing ? { key, sha256: request.sha256 } : undefined,
			);
			if (initial.stamp !== root.stamp || version !== (await fileVersion(path))) return stale;
			const media = existing ? initial.approved : Buffer.from(request.data, "base64");
			if (!media) return stale;
			if (!existing && (media.length > size || media.toString("base64") !== request.data))
				return { issue: "invalid" };
			let details: ReturnType<typeof metadata>;
			try {
				details = metadata(key, media);
			} catch {
				return { issue: "invalid" };
			}
			const conflict = await mediaConflict(root.folder, key, existing);
			if (conflict) return { issue: existing ? conflict : "collision" };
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
			const place = existing ? placeExisting : isObj(key) ? placeObj : isWav(key) ? placeWav : placePng;
			let placed: ReturnType<typeof place>;
			try {
				placed = place(before, key, { x, y, z });
			} catch (error) {
				return { issue: error instanceof Error && /already/.test(error.message) ? "collision" : "unsupported" };
			}
			const { after, node, kind } = placed;
			const source = Buffer.from(after);
			if (source.length > size) return limit;
			const asset = { key, media, existing };
			let peers: string;
			let next: Awaited<ReturnType<typeof snapshot>>;
			try {
				peers = await inventory(root, asset, undefined, { source, bridge: inspect });
				next = await snapshot(root, inspect, { source, ...asset });
			} catch (error) {
				return error instanceof MediaResourceConflict ? { issue: "collision" } : limit;
			}
			if (
				initial.stamp !== (await snapshot(root, inspect)).stamp ||
				version !== (await fileVersion(path)) ||
				parent !== (await directoryId(dirname(path))) ||
				!same(root, await sources.entry(owner, folder, run)) ||
				!root.live()
			)
				return stale;
			const scene = { key: root.scene, before, after, version };
			const ticket = retain({
				owner,
				root,
				run,
				...asset,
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
					...(existing ? { existing } : {}),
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
		const { root, scene, key, media, existing, run } = plan;
		const valid = () => get(owner, id) === plan && (undo || root.live());
		const peers = async (staging: ReadonlySet<string>) => (await inventory(root, plan, staging)) === plan.inventory;
		const check = async () => {
			if (!undo && !same(root, await sources.entry(owner, root.folder, run))) return false;
			if ((await directoryId(dirname(join(root.folder, scene.key)))) !== plan.parent) return false;
			const source = Buffer.from(undo ? scene.before : scene.after);
			const inspect = await bridge();
			const draft = undo && !existing ? undefined : { source, bridge: inspect };
			if ((await inventory(root, plan, undefined, draft)) !== plan.inventory) return false;
			const actual = await snapshot(root, inspect);
			if (actual.stamp !== (undo ? plan.afterStamp : root.stamp)) return false;
			if (!draft) return true;
			const next = await snapshot(root, inspect, { source, key, media, existing });
			return next.stamp === (undo ? root.stamp : plan.afterStamp);
		};
		try {
			const commit = isObj(key) ? commitObj : isWav(key) ? commitWav : commitPng;
			const answer = existing
				? await commitPlacement(root, scene, { key, inventory: plan.inventory }, valid, check, plan.version, peers)
				: await commit(root, scene, key, media, valid, check, plan.version, peers);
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
		prepare: (owner: string, input: Input & { data: string }) =>
			propose(owner, input, { existing: false, data: input.data }),
		preparePlacement: (owner: string, input: Input & { sha256: string }) =>
			propose(owner, input, { existing: true, sha256: input.sha256 }),
		apply: (owner: string, id: string) => execute(owner, id, false),
		undo: (owner: string, id: string) => execute(owner, id, true),
		discard(owner: string, id: string) {
			if (!get(owner, id)) return false;
			forget(id);
			return true;
		},
	};
}
