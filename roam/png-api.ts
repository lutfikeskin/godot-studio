import type { ObjInfo } from "./obj.ts";
// A game can replace its current scene without replacing its mounted ZIP.
// Keep the full run for draft scope but compare the launch for stale writes.
export function stalePackage(run: string | undefined, written: readonly (string | undefined)[]) {
	if (!run) return false;
	const token = run.split(":", 1)[0];
	return written.some((old) => old?.split(":", 1)[0] === token);
}

export type PngTarget = {
	kind: "Sprite2D" | "Sprite3D";
	x: number;
	y: number;
	z?: number;
};
export type PlacementDraft = {
	id: string;
	run: string;
	key: string;
	sha256: string;
	point?: { x: number; y: number; z?: number };
};
export type PngProposal = {
	existing?: boolean;
	ticket: string;
	key: string;
	scene: string;
	kind: "Sprite2D" | "Sprite3D" | "AudioStreamPlayer2D" | "AudioStreamPlayer3D" | "MeshInstance3D";
	model?: ObjInfo;
	width?: number;
	height?: number;
	wave?: { sampleRate: number; channels: number; frames: number; offset: number };
	node: string;
	sha256: string;
	bytes: number;
	before: string;
	after: string;
};
export type PngResponse = {
	issue?: string;
	warning?: string;
	proposal?: PngProposal;
	receipt?: string;
	done?: boolean;
};
export type PngActions = {
	preparePlacement: (
		run: string,
		key: string,
		sha256: string,
		x: number,
		y: number,
		z?: number,
	) => Promise<PngResponse>;
	prepare: (run: string, key: string, data: string, x: number, y: number, z?: number) => Promise<PngResponse>;
	apply: (ticket: string) => Promise<PngResponse>;
	discard: (ticket: string) => Promise<void>;
	undo: (receipt: string) => Promise<PngResponse>;
};
