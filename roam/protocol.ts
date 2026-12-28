import { hierarchy } from "./hierarchy.ts";
import type { Language } from "./language.ts";
import { quoteCopy } from "./quote-copy.ts";
import { type VisualChanges, validChanges } from "./visual.ts";
export type Mode = "inspect" | "play";
export type Vector = [number, number] | [number, number, number];
export interface SceneItem {
	id: string;
	name: string;
	type: string;
	source: string;
	script: string;
	parent: string;
	controller: string;
	rect?: [number, number, number, number];
	path: string;
	position?: Vector;
	local?: Vector;
	layer?: "2d" | "3d" | "ui" | "other";
	owner?: string;
	origin?: string;
	relative?: string;
	links?: string[];
	visible?: boolean;
	readOnly?: boolean;
	slot?: number;
	count?: number;
	runtimeOnly?: boolean;
}
// Local Inspector metadata is deliberately outside SceneItem: it must not
// become part of a quote, a hierarchy record, or a structured frame grant.
export interface InspectorValues {
	pose?: { stamp: number; rotation: [number] | [number, number, number]; scale: Vector };
	visibility?: { stamp: number; visible: boolean; effective: boolean };
	tint?: { stamp: number; hex: string; kind: "self" | "surface" };
}
interface BaseScene {
	changes?: VisualChanges;
	changeRequest?: number;
	inspector?: InspectorValues;
	move?: boolean;
	undo?: boolean;
	redo?: boolean;
	type: "scene";
	frame: number;
	mode: Mode;
	selected: string;
	items: SceneItem[];
}
interface Demo extends BaseScene {
	run?: undefined;
	structure?: SceneItem[];
	status?: "hit" | "conflict" | "gone";
	powered: boolean;
	opened: boolean;
}
export interface Runtime extends BaseScene {
	request?: number;
	childCount?: number;
	run: string;
	resource: string;
	undo: boolean;
	truncated: boolean;
	status: string;
	camera: "2d" | "3d";
}
export type Scene = Demo | Runtime;
export type Message = Scene | { type: "metrics"; fps: number; p95: number } | { type: "failure"; message: string };
export type Command =
	| { op: "select"; id: string; frame?: boolean }
	| { op: "move"; id: "on" | "off" }
	| { op: "revert"; key: number; stamp: number }
	| { op: "check_changes"; request: number }
	| { op: "place_point"; request: number; u: number; v: number }
	| { op: "page"; id: string; offset: number }
	| { op: "index" }
	| { op: "quote"; id: string; request: number }
	| { op: "mode"; id: Mode }
	| { op: "home" | "reset" | "focus" | "undo" | "redo" }
	| {
			op: "property";
			id: string;
			stamp: number;
			field: "rotation" | "scale" | "visible" | "tint";
			index: number;
			value: number | string | boolean;
	  }
	| { op: "set"; id: string; axis: "x" | "y" | "z"; value: number; expected?: number };

export function field(x: unknown): x is string {
	return typeof x === "string" && x.length <= 1024 && !/[\r\n\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(x);
}
function vector(x: unknown, dim: number) {
	return Array.isArray(x) && x.length === dim && Array.from(x).every(Number.isFinite);
}
function validInspector(values: InspectorValues, selected: SceneItem | undefined, runtime: boolean) {
	if (
		!values ||
		typeof values !== "object" ||
		!selected?.position ||
		(selected.readOnly && (runtime || values.pose || values.visibility))
	)
		return false;
	const { pose, visibility, tint } = values;
	const validStamp = (stamp: number) => Number.isSafeInteger(stamp) && stamp > 0;
	const dim = selected.position.length;
	if (
		pose !== undefined &&
		(!pose ||
			!validStamp(pose.stamp) ||
			!vector(pose.rotation, dim === 2 ? 1 : 3) ||
			!vector(pose.scale, dim) ||
			!pose.rotation.every((angle) => Math.abs(angle) <= 360) ||
			!pose.scale.every((scale) => scale >= 0.01 && scale <= 100))
	)
		return false;
	if (
		visibility !== undefined &&
		(!visibility ||
			!validStamp(visibility.stamp) ||
			typeof visibility.visible !== "boolean" ||
			typeof visibility.effective !== "boolean" ||
			(!visibility.visible && visibility.effective) ||
			(runtime && selected.visible !== visibility.effective))
	)
		return false;
	if (
		tint !== undefined &&
		(!tint ||
			!validStamp(tint.stamp) ||
			typeof tint.hex !== "string" ||
			!/^#[0-9a-f]{6}$/i.test(tint.hex) ||
			tint.kind !== (dim === 2 ? "self" : "surface"))
	)
		return false;
	const stamps = [pose, visibility, tint].flatMap((group) => (group ? [group.stamp] : []));
	return stamps.length > 0 && new Set(stamps).size === stamps.length;
}
function validNode(o: unknown, runtime: boolean): o is SceneItem {
	if (!o || typeof o !== "object") return false;
	const n = o as SceneItem;
	if (
		!n.id ||
		![n.id, n.name, n.path, n.type, n.source, n.script, n.parent, n.controller].every(field) ||
		(n.readOnly !== undefined && typeof n.readOnly !== "boolean") ||
		(n.rect !== undefined && !vector(n.rect, 4))
	)
		return false;
	if (!runtime) return n.position === undefined || vector(n.position, 3);
	const dim = n.layer === "2d" ? 2 : n.layer === "3d" ? 3 : 0;
	return (
		/^-?\d{1,21}$/.test(n.id) &&
		[n.owner, n.origin, n.relative].every(field) &&
		(n.visible === undefined || typeof n.visible === "boolean") &&
		(n.runtimeOnly === undefined || typeof n.runtimeOnly === "boolean") &&
		Array.isArray(n.links) &&
		n.links.length <= 8 &&
		n.links.every(field) &&
		(dim
			? vector(n.position, dim) && vector(n.local, dim)
			: n.position === undefined && n.local === undefined && (n.layer === "ui" || n.layer === "other"))
	);
}
export function decode(data: unknown, token?: string): Message | undefined {
	if (!data || typeof data !== "object" || !("channel" in data) || data.channel !== "studio.1") return;
	const packet = data as unknown as Message;
	if (packet.type === "metrics" && Number.isFinite(packet.fps) && Number.isFinite(packet.p95)) return packet;
	if (packet.type === "failure" && typeof packet.message === "string" && packet.message.length <= 512) return packet;
	if (
		packet.type !== "scene" ||
		!Array.isArray(packet.items) ||
		packet.items.length > (token ? 2000 : 100) ||
		!Number.isSafeInteger(packet.frame) ||
		!field(packet.selected) ||
		[packet.move, packet.undo, packet.redo].some((v) => v !== undefined && typeof v !== "boolean") ||
		!["play", "inspect"].includes(packet.mode)
	)
		return;
	const ids = new Set<string>();
	const paths = new Set<string>();
	for (const item of packet.items) {
		if (!validNode(item, !!token) || ids.has(item.id) || !item.path || paths.has(item.path)) return;
		ids.add(item.id);
		paths.add(item.path);
	}
	if (packet.selected && !ids.has(packet.selected)) return;
	if (packet.changes !== undefined && (packet.mode !== "inspect" || !validChanges(packet.changes))) return;
	if (
		packet.changeRequest !== undefined &&
		(packet.mode !== "inspect" || !Number.isSafeInteger(packet.changeRequest) || packet.changeRequest <= 0)
	)
		return;
	if (
		packet.inspector !== undefined &&
		(packet.mode !== "inspect" ||
			!validInspector(
				packet.inspector,
				packet.items.find((item) => item.id === packet.selected),
				packet.run !== undefined,
			))
	)
		return;
	if (packet.run !== undefined) {
		if (
			token &&
			field(packet.run) &&
			packet.run.startsWith(`${token}:`) &&
			field(packet.resource) &&
			field(packet.status) &&
			typeof packet.undo === "boolean" &&
			typeof packet.truncated === "boolean" &&
			(packet.camera === "2d" || packet.camera === "3d")
		)
			return packet;
	} else if (!token && packet.selected && typeof packet.powered === "boolean" && typeof packet.opened === "boolean") {
		if (packet.status !== undefined && !["hit", "gone", "conflict"].includes(packet.status)) return;
		if (packet.structure !== undefined) {
			if (!Array.isArray(packet.structure) || packet.structure.length > 2000) return;
			const known = new Set<string>();
			const byPath = new Set<string>();
			for (const n of packet.structure) {
				if (!validNode(n, false) || !n.path || known.has(n.id) || byPath.has(n.path)) return;
				known.add(n.id);
				byPath.add(n.path);
			}
		}
		return packet;
	}
	return;
}
export function quote(scene: Scene, item: SceneItem, project?: string, lang: Language = "tr"): string {
	const t = quoteCopy[lang];
	const live = scene.run !== undefined;
	const tree = hierarchy(scene.items);
	const children = tree.children.get(item.id) ?? [];
	const parent = tree.parents.get(item.id);
	const count = live ? (scene.childCount ?? children.length) : children.length;
	// Match the same relative child of *other* instantiations of a PackedScene.
	// Never infer shared identity merely from a node label or class.
	const peers =
		live && item.source && item.relative
			? scene.items.filter(
					(n) => n.origin !== item.origin && n.source === item.source && n.relative === item.relative,
				)
			: [];
	const controller = tree
		.trail(item.id)
		.slice(0, -1)
		.reverse()
		.find((n) => n.script);
	const parts = children.slice(0, 12).map((n) => {
		const label = n.path.split("/").at(-1);
		return `${label} (${n.type})${n.script ? ` · ${n.script}` : ""}`;
	});
	return [
		live
			? `[Godot Studio · ${project} · Inspect · ${t.frame} ${scene.frame}]`
			: `[Godot Studio · Relay Point · Demo · ${t.runtime} · ${t.frame} ${scene.frame}]`,
		`${item.name} (${item.type}) · ${item.path}`,
		live ? `${t.open}: ${scene.resource} · ${t.run}: ${scene.run} · ${t.object}: ${item.id}` : null,
		item.runtimeOnly ? t.temp : `${t.scene}: ${item.source || t.generated}`,
		item.origin && !item.runtimeOnly ? `${t.instance}: ${item.origin} · ${t.source}: ${item.relative}` : null,
		item.owner ? `${t.owner}: ${item.owner}` : null,
		item.parent ? `${t.parent}: ${item.parent}${parent ? ` (${parent.type})` : ""}` : null,
		controller?.script ? `${t.ancestor}: ${controller.path} · ${controller.script}` : null,
		peers.length
			? `${t.peers} (${peers.length}, ${t.notSelected}): ${peers
					.slice(0, 4)
					.map((n) => n.path)
					.join("; ")}${peers.length > 4 ? "…" : ""}`
			: null,
		children.length
			? `${t.children} (${count}): ${parts.join("; ")}${count > parts.length ? `; +${count - parts.length} ${t.more}` : ""}`
			: null,
		live && scene.truncated ? t.partial : null,
		item.controller ? `${t.controller}: ${item.controller}` : null,
		item.script ? `${t.script}: ${item.script}` : null,
		item.rect ? `${t.rect}: (${item.rect.join(", ")}) px` : null,
		item.position ? `${t.world}: (${item.position.join(", ")})` : null,
		item.local ? `${t.local}: (${item.local.join(", ")})` : null,
		item.visible !== undefined ? `${t.visible}: ${item.visible ? t.yes : t.no}` : null,
		item.links?.length ? `${t.signals}: ${item.links.join(" · ")}` : null,
		!live
			? `${t.crystal}: ${scene.powered ? t.taken : t.notTaken} · ${t.gate}: ${scene.opened ? t.opened : t.closed}`
			: null,
	]
		.filter(Boolean)
		.join("\n");
}
