import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { acceptsPlacement, placementPoint } from "./placement-point.ts";
import type { PlacementDraft, PngTarget } from "./png-api.ts";
import type { Command } from "./protocol.ts";
import type { ResourceCard, ResourceShelf } from "./resource-cards.ts";

type Active = {
	run?: string;
	rev?: number;
	session?: string;
	cycle: number;
	target?: PngTarget;
	shelf?: ResourceShelf;
	send: (cmd: Command) => void;
	fail: () => void;
};
type Probe = {
	session?: string;
	cycle: number;
	run: string;
	rev: number;
	request: number;
	kind: PngTarget["kind"];
	until: number;
	card: ResourceCard;
};
export function useSceneDrop({ run, rev, session, cycle, target, shelf, send, fail }: Active) {
	const [ready, setReady] = useState(false);
	const [placement, open] = useState<PlacementDraft>();
	const current = useRef<Probe | undefined>(undefined);
	const [pending, wait] = useState(0);
	const serial = useRef(0);
	const cancel = useCallback(() => {
		if (!current.current) return;
		current.current = undefined;
		wait(0);
	}, []);
	const active = ready && !!run && rev !== undefined && !!target && !!shelf;
	// biome-ignore lint/correctness/useExhaustiveDependencies: Changing any part of the gesture identity must invalidate pending work.
	useLayoutEffect(() => {
		const probe = current.current;
		// A changing hierarchy can invalidate a projection without another
		// user gesture. Don't swallow the timeout and leave the drop silent.
		if (
			probe &&
			active &&
			probe.run === run &&
			probe.session === session &&
			probe.cycle === cycle &&
			probe.rev !== rev
		)
			fail();
		cancel();
	}, [active, session, cycle, run, rev, target, shelf, cancel, fail]);
	useEffect(() => {
		if (!pending || current.current?.request !== pending) return;
		const timer = setTimeout(
			() => {
				if (current.current?.request !== pending) return;
				cancel();
				fail();
			},
			Math.max(0, current.current.until - performance.now()),
		);
		const stop = (event: Event) => {
			if (event.type === "blur" && event.target !== window) return;
			cancel();
		};
		const abort = new AbortController();
		for (const name of ["pagehide", "blur", "keydown", "pointerdown"])
			window.addEventListener(name, stop, { capture: true, signal: abort.signal });
		document.addEventListener("visibilitychange", stop, { signal: abort.signal });
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	}, [pending, cancel, fail]);

	function eligible(card: ResourceCard) {
		return active && !pending && shelf.cards.includes(card) && acceptsPlacement(target, card);
	}
	function draft(card: ResourceCard, point?: PlacementDraft["point"]) {
		if (!active || !shelf.cards.includes(card) || !acceptsPlacement(target, card)) return;
		open({ id: crypto.randomUUID(), run, key: card.key, sha256: card.sha256, point });
	}
	function choose(card: ResourceCard) {
		if (!current.current && eligible(card)) draft(card);
	}
	function drop(card: ResourceCard, u: number, v: number) {
		if (!active || current.current || !eligible(card) || ![u, v].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
			return;
		const request = (serial.current % 2147483647) + 1;
		serial.current = request;
		current.current = { session, cycle, run, rev, kind: target.kind, request, until: performance.now() + 2200, card };
		wait(request);
		send({ op: "place_point", request, u, v });
	}
	function receive(data: unknown) {
		const probe = current.current;
		if (!probe || !active || probe.run !== run || probe.rev !== rev || probe.kind !== target.kind) return;
		const point = placementPoint(probe, data, performance.now());
		if (point === undefined) return;
		cancel();
		if (point === null) fail();
		else draft(probe.card, point);
	}
	return { placement, setReady, cancel, drop, choose, eligible, receive };
}
