import { createHash } from "node:crypto";
import { type ObjInfo, validateObj } from "./obj.ts";
import { validatePng } from "./png.ts";
import { resourceKey } from "./resource-ids.ts";
import { scriptDependencies } from "./script-paths.ts";
import { validateWav, type WaveInfo } from "./wav.ts";

export type ResourceCard = {
	key: string;
	bytes: number;
	sha256: string;
	kind: "scene" | "script" | "resource" | "shader" | "image" | "sound" | "model";
	model?: ObjInfo;
	sampleRate?: number;
	channels?: number;
	frames?: number;
	width?: number;
	height?: number;
	root?: string;
	nodes?: number;
	colors: string[];
	links: string[];
};
export type ResourceShelf = { cards: ResourceCard[]; total: number };

const kinds = new Map<string, ResourceCard["kind"]>([
	["tscn", "scene"],
	["png", "image"],
	["wav", "sound"],
	["obj", "model"],
	["gd", "script"],
	["tres", "resource"],
	["gdshader", "shader"],
	["gdshaderinc", "shader"],
]);
const reserved = /^[. ]|[. ]$|^(?:__studio|addons|node_modules|build|dist)$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
function assetKind(key: string) {
	if (key.length > 230 || /\p{Default_Ignorable_Code_Point}/u.test(key)) return;
	const parts = key.split("/");
	if (!parts.every((p) => p.length <= 180 && /^[\p{L}\p{M}\p{N}_. -]+$/u.test(p) && !reserved.test(p))) return;
	return kinds.get(/\.(\w+)$/.exec(key)?.[1].toLowerCase() ?? "");
}

// Optional hints: omit unknown classes rather than copy arbitrary identifiers,
// node names or user script names into this projection.
const builtins = new Set(
	`Object RefCounted Resource Node CanvasItem CanvasLayer CanvasGroup Node2D Node3D Control Window Viewport SubViewport
	Sprite2D Sprite3D AnimatedSprite2D AnimatedSprite3D Area2D Area3D Camera2D Camera3D Marker2D Marker3D TileMap TileMapLayer
	CharacterBody2D CharacterBody3D StaticBody2D StaticBody3D RigidBody2D RigidBody3D AnimatableBody2D AnimatableBody3D
	CollisionShape2D CollisionShape3D CollisionPolygon2D CollisionPolygon3D RayCast2D RayCast3D Path2D Path3D PathFollow2D PathFollow3D
	MeshInstance2D MeshInstance3D MultiMeshInstance2D MultiMeshInstance3D DirectionalLight3D WorldEnvironment GridMap Label3D
	Polygon2D Line2D PointLight2D Parallax2D ParallaxBackground GPUParticles2D GPUParticles3D CPUParticles2D CPUParticles3D
	AnimationPlayer AnimationTree Timer AudioStreamPlayer AudioStreamPlayer2D AudioStreamPlayer3D RemoteTransform2D RemoteTransform3D
	Container Panel PanelContainer VBoxContainer HBoxContainer GridContainer MarginContainer CenterContainer ScrollContainer
	Label RichTextLabel Button TextureButton TextureRect ColorRect ProgressBar LineEdit TextEdit Popup PopupPanel ItemList
	PackedScene GDScript Shader ShaderMaterial StandardMaterial3D ORMMaterial3D CanvasItemMaterial ParticleProcessMaterial Material
	Texture2D Gradient GradientTexture1D GradientTexture2D NoiseTexture2D AtlasTexture ImageTexture FastNoiseLite SpriteFrames TileSet
	Theme StyleBoxFlat StyleBoxTexture LabelSettings Environment Animation AnimationLibrary AnimationNodeStateMachine
	Curve Curve2D Curve3D ArrayMesh BoxMesh SphereMesh PlaneMesh QuadMesh CylinderMesh RectangleShape2D CircleShape2D
	CapsuleShape2D BoxShape3D SphereShape3D CapsuleShape3D AudioStreamRandomizer InputEventKey`.split(/\s+/),
);

function swatch(args: string) {
	const hex = /^(["'])#?([a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})\1$/i.exec(args)?.[2];
	if (hex) {
		const rgb = hex.length <= 4 ? hex.slice(0, 3).replace(/./g, "$&$&") : hex.slice(0, 6);
		return `#${rgb.toUpperCase()}`;
	}
	const parts = args.split(",").map((s) => s.trim());
	if (parts.length !== 3 && parts.length !== 4) return;
	if (!parts.every((s) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && Number.isFinite(Number(s))))
		return;
	const channel = (s: string) =>
		Math.round(Math.max(0, Math.min(1, Number(s))) * 255)
			.toString(16)
			.padStart(2, "0");
	return `#${parts.slice(0, 3).map(channel).join("").toUpperCase()}`;
}

// Consume strings (including multiline text and GDScript docstrings) in one
// pass. Don't search inside them for apparent headers, comments or calls.
function afterString(text: string, at: number, script: boolean) {
	const quote = text[at];
	const delimiter = script && text.startsWith(quote.repeat(3), at) ? quote.repeat(3) : quote;
	for (let i = at + delimiter.length; i < text.length; i++) {
		if (text[i] === "\\") i++;
		else if (text.startsWith(delimiter, i)) return i + delimiter.length;
	}
	return text.length;
}

function describe(card: ResourceCard, text: string, eligible: ReadonlyMap<string, ResourceCard["kind"]>) {
	const script = card.kind === "script";
	const shader = card.kind === "shader";
	if (card.kind === "scene") card.nodes = 0;
	function hint(type?: string) {
		if (type && builtins.has(type)) card.root ??= type;
	}
	function link(path?: string) {
		if (!path || card.links.length >= 6) return;
		const relative = path.startsWith("res://") ? path.slice(6) : path;
		if (relative.startsWith("/") || /[:\\]/.test(relative)) return;
		const key = resourceKey(card.key, path);
		if (key !== card.key && eligible.has(key) && !card.links.includes(key)) card.links.push(key);
	}
	const token =
		/^[ \t\uFEFF]*(?:\[(node|gd_resource|ext_resource)\b|extends\b|#include\b)|\b(?:Color|preload|load|change_scene_to_file)\b|["'#;]|=(?=[ \t]*["'])|\/[/*]/gm;
	const line = /[^\r\n]*/y;
	for (let m = token.exec(text); m; m = token.exec(text)) {
		const word = m[0].trimStart();
		const at = token.lastIndex;
		if (word === '"' || word === "'") {
			token.lastIndex = afterString(text, m.index, script);
		} else if (shader && word === "/*") {
			const end = text.indexOf("*/", at);
			if (end < 0) break;
			token.lastIndex = end + 2;
		} else if (
			(script && word.startsWith("#")) ||
			(shader && word === "//") ||
			(!script && !shader && word === ";")
		) {
			line.lastIndex = at;
			line.exec(text);
			token.lastIndex = line.lastIndex;
		} else if (!script && !shader && m[1]) {
			line.lastIndex = at;
			const rest = line.exec(text)![0];
			token.lastIndex = line.lastIndex;
			const close = rest.indexOf("]");
			if (close < 0) continue;
			const header = rest.slice(0, close);
			if (m[1] === "ext_resource") {
				link(/[ \t]path[ \t]*=[ \t]*"([^"\\]{1,256})"/.exec(header)?.[1]);
				continue;
			}
			if (m[1] === "node" && card.nodes !== undefined) {
				card.nodes++;
				if (card.nodes !== 1) continue;
			} else if (m[1] !== "gd_resource" || card.kind !== "resource") continue;
			hint(/[ \t]type[ \t]*=[ \t]*"(\w{1,48})"/.exec(header)?.[1]);
		} else if (word === "Color" && card.colors.length < 5) {
			const args = /^[ \t]*\(([^()]{1,120})\)/.exec(text.slice(at, at + 144))?.[1];
			const color = args && swatch(args.trim());
			if (color && !card.colors.includes(color)) card.colors.push(color);
		} else if ((script && word === "extends") || (shader && word === "#include")) {
			const rest = text.slice(at, at + 300);
			// Indented extends belongs to an inner class, not the file.
			if (script && !/^[\uFEFF]*[ \t]/.test(m[0])) hint(/^[ \t]+(\w{1,48})[ \t]*(?:#|\r|\n|$)/.exec(rest)?.[1]);
			if (shader) link(/^[ \t]+(["'])([^"'\\\r\n]{1,256})\1/.exec(rest)?.[2]);
		}
	}
	if (script) {
		for (const key of scriptDependencies(card.key, text)) {
			link(`res://${key}`);
			if (card.links.length >= 6) break;
		}
	}
}

// projectPack's bounded map also contains generated config, cache and bridge
// entries. Only an eligible key in that exact map can become a card or link.
export function resourceShelf(files: ReadonlyMap<string, Buffer>, scene: string): ResourceShelf {
	const eligible = new Map<string, ResourceCard["kind"]>();
	const dimensions = new Map<string, { width: number; height: number }>();
	const waves = new Map<string, WaveInfo>();
	const models = new Map<string, ObjInfo>();
	let modelBytes = 0;
	let modelTriangles = 0;
	for (const key of files.keys()) {
		const kind = assetKind(key);
		if (kind === "image") {
			try {
				if (dimensions.size >= 16) continue;
				const { width, height } = validatePng(files.get(key)!);
				dimensions.set(key, { width, height });
			} catch {
				continue;
			}
		}
		if (kind === "sound") {
			try {
				if (waves.size >= 8) continue;
				const { sampleRate, channels, frames } = validateWav(files.get(key)!);
				waves.set(key, { sampleRate, channels, frames });
			} catch {
				continue;
			}
		}
		if (kind === "model") {
			const bytes = files.get(key)!;
			if (models.size >= 4 || modelBytes + bytes.length > 262_144) continue;
			try {
				const { vertices, triangles, size } = validateObj(bytes).info;
				if (modelTriangles + triangles > 4096) continue;
				models.set(key, { vertices, triangles, size });
				modelBytes += bytes.length;
				modelTriangles += triangles;
			} catch {
				continue;
			}
		}
		if (kind) eligible.set(key, kind);
	}
	const keys = [...eligible.keys()].sort();
	if (eligible.get(scene) === "scene") keys.unshift(...keys.splice(keys.indexOf(scene), 1));
	const shelf: ResourceShelf = { cards: [], total: keys.length };
	let remaining = 160 * 1024 - Buffer.byteLength(JSON.stringify(shelf));
	for (const key of keys.slice(0, 512)) {
		const data = files.get(key)!;
		const card: ResourceCard = {
			key,
			bytes: data.length,
			sha256: createHash("sha256").update(data).digest("hex"),
			kind: eligible.get(key)!,
			colors: [],
			links: [],
		};
		if (card.kind === "image") Object.assign(card, dimensions.get(key));
		else if (card.kind === "sound") Object.assign(card, waves.get(key));
		else if (card.kind === "model") card.model = models.get(key);
		else describe(card, data.toString("utf8"), eligible);
		remaining -= Buffer.byteLength(JSON.stringify(card)) + (shelf.cards.length ? 1 : 0);
		if (remaining < 0) break;
		shelf.cards.push(card);
	}
	if (shelf.cards.length < shelf.total) {
		const shown = new Set(shelf.cards.map((card) => card.key));
		for (const card of shelf.cards) card.links = card.links.filter((key) => shown.has(key));
	}
	return shelf;
}
