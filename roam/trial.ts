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
export type Trial = {
	id: string;
	scene: string;
	revision: string;
	steps: Step[];
	state: "queued" | "running" | "failed" | "passed" | "error" | "timeout";
	observations: Observation[];
	error?: string;
};
export type Testing = { remaining: number; enabled: boolean; latest?: Trial; history?: Trial[]; stale?: boolean };
