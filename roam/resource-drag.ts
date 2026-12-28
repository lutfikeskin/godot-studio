import { type DragEvent, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ResourceCard } from "./resource-cards.ts";

const FORMAT = "application/x-studio-local-reference";
type Lift = { element: HTMLButtonElement; nonce: string; card: ResourceCard; run: string; session: string };

// Do not put a path, a File or text/plain in the system drag store. Only the
// same live card may redeem this one-gesture marker inside this Studio.
export function useResourceDrag(
	run: string | undefined,
	session: string | undefined,
	quote: (card: ResourceCard) => void,
) {
	const current = useRef<Lift | null>(null);
	const [dragging, setDragging] = useState(false);
	const clear = useCallback(() => {
		current.current = null;
		setDragging(false);
	}, []);
	useLayoutEffect(() => {
		// Changing launch, mode, binding or destination cancels the gesture.
		if (current.current && (current.current.run !== run || current.current.session !== session)) clear();
	}, [run, session, clear]);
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
		if (!run || !session || !e.isTrusted) {
			e.preventDefault();
			return;
		}
		const nonce = crypto.randomUUID();
		e.dataTransfer.clearData();
		e.dataTransfer.setData(FORMAT, nonce);
		e.dataTransfer.effectAllowed = "copy";
		current.current = { element: e.currentTarget, nonce, card, session, run };
		setDragging(true);
	}
	function accept(e: DragEvent) {
		const held = current.current;
		if (!held || !e.isTrusted || !e.dataTransfer.types.includes(FORMAT)) return;
		e.preventDefault();
		e.stopPropagation();
		if (!run || held.session !== session || held.run !== run || !held.element.isConnected) return;
		e.dataTransfer.dropEffect = "copy";
		return held;
	}
	const target = {
		onDragEnterCapture: accept,
		onDragOverCapture: accept,
		onDropCapture(e: DragEvent) {
			const held = accept(e);
			clear();
			if (held && e.dataTransfer.getData(FORMAT) === held.nonce) quote(held.card);
		},
	};
	return { dragging, start, clear, target };
}
