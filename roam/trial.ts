import type { Observation, Step } from "./test-plan.ts";
// Godot writes both warnings and errors to stderr. A resource name, message
// or backtrace containing "error" is not itself an error-level diagnostic.
export function isGodotError(message: string) {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: Godot can color stderr with ANSI SGR escapes.
	const plain = message.replaceAll(/\u001b\[[0-9;]*m/g, "");
	return /^[ \t]*(?:(?:SCRIPT ERROR|ERROR|FATAL(?: ERROR)?|Parse Error|Compile Error):|Failed (?:to load|loading)\b|Cannot open file\b)/im.test(
		plain,
	);
}
// The owner transport is capped at 1 MiB. Validate *before* serializing:
// Unicode or escaped characters with the right JS length can exceed it.
export function validRgb(width: number, height: number, rgb: unknown): rgb is string {
	return (
		Number.isInteger(width) &&
		Number.isInteger(height) &&
		width > 0 &&
		height > 0 &&
		width <= 640 &&
		height <= 640 &&
		width * height <= 230400 &&
		typeof rgb === "string" &&
		rgb.length === width * height * 4 &&
		!/[^A-Za-z0-9+/]/.test(rgb)
	);
}
// Recheck synchronously after *every* reply. Revocation cannot retract a
// request already on the wire but must stop any subsequent request.
export async function deliver(
	signal: AbortSignal,
	captures: readonly string[],
	upload: (body: string) => Promise<void>,
	finish: () => Promise<void>,
) {
	for (const capture of captures) {
		if (signal.aborted) return;
		await upload(capture);
	}
	if (!signal.aborted) await finish();
}
export type Trial = {
	id: string;
	scene: string;
	revision: string;
	steps: Step[];
	frames?: number[];
	pictures?: Array<{ index: number; width: number; height: number; sha256: string }>;
	state: "queued" | "running" | "failed" | "passed" | "error" | "timeout";
	observations: Observation[];
	error?: string;
};
export type Testing = {
	task?: import("./task-run.ts").TaskRun;
	remaining: number;
	enabled: boolean;
	visuals: boolean;
	latest?: Trial;
	history?: Trial[];
	stale?: boolean;
};
