import { randomUUID } from "node:crypto";
import type { TaskEvent, TaskRun } from "./task-run.ts";
import type { Testing } from "./trial.ts";

export const windowMs = 15 * 60 * 1000;
export const lifetime = 3 * windowMs;

// Transient facts, not an agent-authored plan. Never store file bodies,
// observations, execution tokens, error text, or image references here.
export function taskRun(
	notify: () => void,
	now: () => number = Date.now,
	monotonic: () => number = () => Math.floor(performance.now()),
) {
	// A backward wall-clock adjustment must never add real authorization time.
	// Count down both limits independently and stop at the first one reached.
	const origin = monotonic(),
		ceiling = origin + lifetime;
	let stop = origin + windowMs;
	const start = now(),
		limit = start + lifetime;
	let expires = start + windowMs;
	let window = randomUUID(),
		epoch = randomUUID();
	let edits = 0,
		runs = 0,
		renewals = 0;
	let events: TaskEvent[] = [];
	let pending = false;
	let lastJob: string | undefined;
	function elapsed() {
		return Math.max(0, Math.floor(Math.max(now() - start, monotonic() - origin) / 1000));
	}
	function update(event?: TaskEvent) {
		if (event) events = [event, ...events].slice(0, 12);
		epoch = randomUUID();
		notify();
	}
	function clock() {
		const time = now(),
			tick = monotonic();
		const remainingMs = Math.max(0, Math.min(stop - tick, expires - time));
		const limitMs = Math.max(0, Math.min(ceiling - tick, limit - time));
		return { remainingMs, limitMs, edits, runs, renewals };
	}
	return {
		get expires() {
			return monotonic() >= stop ? 0 : expires;
		},
		permits(expected: string | undefined) {
			return expected === window;
		},
		rotate() {
			window = randomUUID();
			update();
		},
		agent() {
			const { remainingMs, limitMs, ...counts } = clock();
			return { ...counts, seconds: Math.ceil(remainingMs / 1000), limitSeconds: Math.ceil(limitMs / 1000) };
		},
		snapshot(revision: string, changed: string[]): TaskRun {
			return { ...clock(), revision, epoch, window, changed, events: events.map((e) => ({ ...e })) };
		},
		edit(revision: string, key: string) {
			edits++;
			update({ elapsed: elapsed(), revision, kind: "edit", key });
		},
		reset(revision: string) {
			window = randomUUID();
			events = [];
			lastJob = undefined;
			update({ elapsed: elapsed(), revision, kind: "reset" });
		},
		trial(state: Testing) {
			const job = state.latest;
			if (!state.enabled) {
				lastJob = undefined;
				events = events.filter((e) => e.kind !== "test");
			} else if (job) {
				if (lastJob !== job.id) {
					lastJob = job.id;
					runs++;
					update({ elapsed: elapsed(), kind: "test", revision: job.revision, scene: job.scene, state: job.state });
					return;
				}
				// A trial cannot be edited or renewed while queued/running.
				const recent = events[0];
				if (recent?.kind === "test" && recent.revision === job.revision) recent.state = job.state;
			}
			update();
		},
		// Revalidate synchronously after the disk check. A grant, draft edit,
		// overlapping request or cancellation can race that asynchronous read.
		async renew(
			expected: string,
			revision: string,
			valid: () => boolean,
			disk: () => Promise<boolean>,
			install: (deadline: number) => void,
		) {
			const eligible = () =>
				epoch === expected && now() < expires && monotonic() < stop && stop < ceiling && expires < limit && valid();
			if (pending || !eligible()) return false;
			pending = true;
			try {
				if (!(await disk()) || !eligible()) return false;
				const time = now(),
					tick = monotonic();
				const duration = Math.min(windowMs, limit - time, ceiling - tick);
				const next = time + duration;
				if (next <= expires || time >= expires || tick >= stop) return false;
				const fresh = randomUUID();
				install(next);
				stop = tick + duration;
				expires = next;
				window = fresh;
				renewals++;
				update({ elapsed: elapsed(), kind: "renew", revision });
				return true;
			} catch {
				return false;
			} finally {
				pending = false;
			}
		},
	};
}
