import type { Trial } from "./trial.ts";

export type TaskEvent = {
	elapsed: number; // seconds since the original project grant
	revision: string;
} & (
	| { kind: "edit"; key: string }
	| { kind: "test"; scene: string; state: Trial["state"] }
	| { kind: "renew" | "reset" }
);

export type TaskRun = {
	epoch: string;
	window: string;
	revision: string;
	remainingMs: number;
	limitMs: number; // remaining to hard cap, including current window
	edits: number;
	runs: number;
	renewals: number;
	changed: string[];
	events: TaskEvent[]; // newest first
};
