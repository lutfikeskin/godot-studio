import { createContext, useEffectEvent, useLayoutEffect, useState } from "react";

// A held value can be shared between sign-ins. It only invalidates the
// private, caller-authorized result; never put the result in a shared cache.
export const ReviewCurrent = createContext(false);

export function usePrivateSnapshot<T>(
	key: string | undefined,
	tick: string | undefined,
	read: () => Promise<T | undefined>,
) {
	const [attempt, retry] = useState(0);
	const [last, save] = useState<{ key: string; tick: string; attempt: number; value: T | undefined }>();
	// useAction changes when a call starts or ends. Only identity and the
	// opaque invalidation should start another read, not those renders.
	const request = useEffectEvent(read);
	useLayoutEffect(() => {
		if (key === undefined || tick === undefined) {
			save(undefined);
			return;
		}
		let obsolete = false;
		void request()
			.catch(() => undefined)
			.then((value) => {
				if (!obsolete) save({ key, tick, attempt, value });
			});
		return () => {
			obsolete = true;
		};
	}, [key, tick, attempt]);
	// Keep the current job and controls mounted between ticks for the same
	// owner. Never use a retained result to authorize a new permission.
	const snapshot = last && last.key === key && tick !== undefined ? last : undefined;
	const settled = !!snapshot && snapshot.tick === tick && snapshot.attempt === attempt;
	return {
		value: snapshot?.value,
		current: settled && snapshot.value !== undefined,
		failed: !!snapshot && snapshot.value === undefined,
		retrying: !settled,
		retry: () => retry((n) => n + 1),
	};
}
