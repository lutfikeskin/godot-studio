// Only same-origin demo frames can advance this status. An actual increase
// in received bytes can extend the idle window, never the absolute deadline.
export type RelayBoot = { phase: "download" | "buffer"; mib: number };

export function relayProgress(data: unknown, previous?: RelayBoot): RelayBoot | undefined {
	if (!data || typeof data !== "object") return;
	const { channel, type, phase, mib } = data as Record<string, unknown>;
	if (channel !== "studio.1" || type !== "relayBoot" || (phase !== "download" && phase !== "buffer")) return;
	if (typeof mib !== "number" || !Number.isInteger(mib) || mib < 0 || mib > 64) return;
	if (
		previous &&
		(mib < previous.mib ||
			(phase === previous.phase && mib === previous.mib) ||
			(previous.phase === "buffer" && phase === "download"))
	)
		return;
	return { phase, mib };
}

export function relayDelay(started: number, now: number) {
	return Math.max(0, Math.min(60000, started + 180000 - now));
}
