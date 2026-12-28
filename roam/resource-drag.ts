import { type DragEvent, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ResourceCard } from "./resource-cards.ts";

const FORMAT = "application/x-studio-local-reference";
type Lift = {
	element: HTMLButtonElement;
	nonce: string;
	card: ResourceCard;
	run: string;
	session: string | undefined;
	placing: boolean;
};

// Do not put a path, a File or text/plain in the system drag store. Only the
// same live card may redeem this one-gesture marker inside this Studio.
export function useResourceDrag(
	run: string | undefined,
	session: string | undefined,
	quote: (card: ResourceCard) => void,
	place?: (card: ResourceCard, u: number, v: number) => void,
	eligible?: (card: ResourceCard) => boolean,
) {
	const [lift, setLift] = useState<Lift | null>(null);
	// Consume the nonce synchronously, even before React removes the targets.
	const current = useRef<string | null>(null);
	const clear = useCallback(() => {
		current.current = null;
		setLift(null);
	}, []);
	function live(held: Lift) {
		return (
			held.nonce === current.current &&
			held.run === run &&
			held.session === session &&
			held.element.isConnected &&
			held.element.dataset.key === held.card.key &&
			(!held.placing || (place && eligible?.(held.card)))
		);
	}
	useLayoutEffect(() => {
		// Changing launch, mode, binding or availability cancels the gesture.
		if (lift && !live(lift)) clear();
	});
	const dragging = !!lift;
	useLayoutEffect(() => {
		if (!dragging) return;
		// A removed source may receive no dragend. Clear on the next physical
		// interaction too; a stale hint must never obscure the native composer.
		const finish = (event: Event) => {
			if (event instanceof KeyboardEvent && event.key !== "Escape") return;
			clear();
		};
		const abort = new AbortController();
		for (const type of ["dragend", "pointerdown", "keydown", "pagehide"])
			window.addEventListener(type, finish, { capture: true, signal: abort.signal });
		return () => abort.abort();
	}, [dragging, clear]);
	function start(e: DragEvent<HTMLButtonElement>, card: ResourceCard) {
		const placing = !!place && !!eligible?.(card);
		if (!e.isTrusted || !run || (!session && !placing) || !e.currentTarget.isConnected) {
			e.preventDefault();
			return;
		}
		const nonce = crypto.randomUUID();
		e.dataTransfer.clearData();
		e.dataTransfer.setData(FORMAT, nonce);
		e.dataTransfer.effectAllowed = "copy";
		current.current = nonce;
		setLift({ element: e.currentTarget, nonce, card, session, run, placing });
	}
	function accept(e: DragEvent) {
		if (!lift || !e.isTrusted || !e.dataTransfer.types.includes(FORMAT)) return;
		e.preventDefault();
		e.stopPropagation();
		if (
			!live(lift) ||
			!e.currentTarget.isConnected ||
			e.dataTransfer.types.length !== 1 ||
			e.dataTransfer.files.length
		) {
			e.dataTransfer.dropEffect = "none";
			return;
		}
		e.dataTransfer.dropEffect = "copy";
		return lift;
	}
	function redeem(e: DragEvent) {
		const held = accept(e);
		clear();
		if (held && e.dataTransfer.getData(FORMAT) === held.nonce) return held;
	}
	const target = {
		onDragEnterCapture: accept,
		onDragOverCapture: accept,
		onDropCapture(e: DragEvent) {
			const held = redeem(e);
			if (held && session) quote(held.card);
		},
	};
	const sceneTarget = {
		onDragEnterCapture: accept,
		// Screen-space reticle only. Keep the drag hot path off React and
		// ask the actual engine for one projection, on release.
		onDragOverCapture(e: DragEvent<HTMLDivElement>) {
			if (!accept(e)?.placing) return;
			const surface = e.currentTarget;
			const { left, top } = surface.getBoundingClientRect();
			surface.style.setProperty("--aim-x", `${e.clientX - left}px`);
			surface.style.setProperty("--aim-y", `${e.clientY - top}px`);
		},
		onDragLeaveCapture(e: DragEvent<HTMLDivElement>) {
			e.currentTarget.style.removeProperty("--aim-x");
			e.currentTarget.style.removeProperty("--aim-y");
		},
		onDropCapture(e: DragEvent<HTMLDivElement>) {
			const held = redeem(e);
			if (!held?.placing || !place) return;
			const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
			if (!(width > 0 && height > 0)) return;
			const u = (e.clientX - left) / width;
			const v = (e.clientY - top) / height;
			if (u >= 0 && u <= 1 && v >= 0 && v <= 1) place(held.card, u, v);
		},
	};
	return { dragging, placing: !!lift?.placing, start, clear, target, sceneTarget };
}
