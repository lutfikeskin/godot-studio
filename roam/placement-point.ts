import type { PlacementDraft, PngTarget } from "./png-api.ts";
import type { ResourceCard } from "./resource-cards.ts";

export function acceptsPlacement(target: PngTarget | undefined, card: ResourceCard) {
	return (
		!!target &&
		(card.kind === "image" || card.kind === "sound" || (card.kind === "model" && target.kind === "Sprite3D"))
	);
}

type Probe = { run: string; rev: number; request: number; kind: PngTarget["kind"]; until: number };
// The opaque game is an untrusted source of a position suggestion. It
// supplies neither the resource identity nor any authority to make a change.
export function placementPoint(probe: Probe, packet: unknown, now: number): PlacementDraft["point"] | null {
	if (!packet || typeof packet !== "object") return;
	const reply = packet as Record<string, unknown>;
	if (
		reply.type !== "placement" ||
		reply.channel !== "studio.1" ||
		reply.run !== probe.run ||
		reply.rev !== probe.rev ||
		reply.request !== probe.request
	)
		return;
	if (
		!Number.isFinite(now) ||
		now >= probe.until ||
		!reply.point ||
		typeof reply.point !== "object" ||
		Array.isArray(reply.point)
	)
		return null;
	const { x, y, z } = reply.point as Record<string, unknown>;
	const axis = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1000000;
	// Only transfer bounded, millimetre-precision numbers. Strip any
	// additional fields before creating a local draft.
	const round = (v: number) => Math.round(v * 1000) / 1000 || 0;
	if (!axis(x) || !axis(y)) return null;
	if (probe.kind === "Sprite2D") return z === undefined ? { x: round(x), y: round(y) } : null;
	return axis(z) && y === 0 ? { x: round(x), y: 0, z: round(z) } : null;
}
