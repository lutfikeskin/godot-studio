type Value = string | number | boolean;
type Condition = {
	path: string;
	property: "exists" | "text" | "visible" | "x" | "y" | "z";
	cmp: "eq" | "gte" | "lte" | "contains";
	value: Value;
	ms: number;
};
export type Step =
	| { op: "press"; key: string; ms: number }
	| { op: "wait"; ms: number }
	| { op: "click"; x: number; y: number }
	| ({ op: "drive"; keys: string[] } & Condition)
	| ({ op: "check" } & Condition);
export type Observation = { index: number; elapsed: number; before?: Value; actual?: Value | null };

export const planGuide: string = `Use plan: JSON.stringify(steps), where steps is an ordered array of 1–24 steps ending in a check. Example:
[{"op":"click","x":320,"y":180},
 {"op":"wait","ms":150},
 {"op":"press","key":"ArrowRight","ms":400},
 {"op":"check","path":"Player","property":"x","cmp":"gte","value":100,"ms":500},
 {"op":"check","path":"HUD/Status","property":"text","cmp":"contains","value":"Ready","ms":1000},
 {"op":"drive","keys":["ArrowRight","ArrowUp"],"path":"Ferry","property":"x","cmp":"gte","value":0,"ms":2000},
 {"op":"check","path":"HUD/Status","property":"text","cmp":"eq","value":"Docked","ms":500}]
Use exactly the fields shown. Integer ms: press holds 40–5000 (ArrowLeft, ArrowRight, ArrowUp, ArrowDown, Space, Enter, A–Z or 0–9); wait 1–5000; drive timeout 40–5000; check polls until first match or timeout 0–5000 (0 checks once). Total ms <=15000. Click is a left click at integer logical viewport coordinates 0–4095. Only check steps can have screenshots.
Drive is one step with 1–3 distinct, case-sensitive press keys and a check condition. If the initial value (before) is unobservable or already matches, the plan aborts without input. Otherwise all keys go down on the same game frame. Drive polls on subsequent frames until a match, an unobservable value or timeout, then releases all keys before reporting before and actual. On timeout actual is the last non-match before the deadline. Use player inputs only, never state writes or hidden hooks.
Path: . for scene root or exact relative names separated by / (letters, numbers, spaces, _ or -; <=240 chars). No /root, .. or property traversal. For check and drive use exists (boolean), visible (global boolean on CanvasItem/Node3D), text (Label/RichTextLabel/Button, <=300 chars), or x/y/z (world origin on Node2D/Node3D; z only in 3D; absolute value <=1e8). No script getters. Use eq for exact typed equality, contains for a non-empty text substring, gte/lte for numbers only. Use exists for missing nodes (exists=false); unobservable actual values fail. The first failed check or drive stops the plan.`;

function record(value: unknown): value is Record<string, unknown> {
	if (!value || typeof value !== "object") return false;
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
}

function dataField(data: object, key: string | number) {
	const field = Object.getOwnPropertyDescriptor(data, key);
	return field?.enumerable && "value" in field;
}

function fields(data: object, ...keys: string[]) {
	return Reflect.ownKeys(data).length === keys.length && keys.every((key) => dataField(data, key));
}

function entriesOnly(data: unknown[]) {
	if (Reflect.ownKeys(data).length !== data.length + 1) return false; // entries and length only
	for (let i = 0; i < data.length; i++) if (!dataField(data, i)) return false;
	return true;
}

function pressKey(value: unknown): value is string {
	return typeof value === "string" && /^(?:ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Space|Enter|[A-Z0-9])$/.test(value);
}

function integer(value: unknown, min: number, max: number): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function text(value: unknown, limit: number): value is string {
	return typeof value === "string" && value.length <= limit && !/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(value);
}

function path(value: unknown) {
	return (
		text(value, 240) &&
		(value === "." || value.split("/").every((part) => part === part.trim() && /^[\p{L}\p{M}\p{N}_ -]+$/u.test(part)))
	);
}

// Expectations and non-null observations must have the same native property type.
function propertyValue(property: unknown, value: unknown): value is Value {
	switch (property) {
		case "exists":
		case "visible":
			return typeof value === "boolean";
		case "text":
			return text(value, 300);
		case "x":
		case "y":
		case "z":
			return typeof value === "number" && Math.abs(value) <= 1e8;
		default:
			return false;
	}
}

function validateStep(step: unknown, index: number): asserts step is Step {
	function ensure(ok: unknown, message: string): asserts ok {
		if (!ok) throw Error(`Step ${index + 1}: ${message}`);
	}
	ensure(record(step) && dataField(step, "op"), "Provide a step object.");
	switch (step.op) {
		case "press":
			ensure(fields(step, "op", "key", "ms"), "Specify only op, key and ms.");
			ensure(pressKey(step.key), "Use an arrow key, Space, Enter, A–Z or 0–9.");
			ensure(integer(step.ms, 40, 5000), "Hold for 40–5000 integer ms.");
			break;
		case "wait":
			ensure(fields(step, "op", "ms"), "Specify only op and ms.");
			ensure(integer(step.ms, 1, 5000), "Wait for 1–5000 integer ms.");
			break;
		case "click":
			ensure(fields(step, "op", "x", "y"), "Specify only op, x and y.");
			ensure(integer(step.x, 0, 4095) && integer(step.y, 0, 4095), "Use integer click coordinates 0–4095.");
			break;
		case "drive":
		case "check": {
			if (step.op === "drive") {
				ensure(
					fields(step, "op", "keys", "path", "property", "cmp", "value", "ms"),
					"Specify only op, keys, path, property, cmp, value and ms.",
				);
				const { keys } = step;
				ensure(
					Array.isArray(keys) &&
						integer(keys.length, 1, 3) &&
						entriesOnly(keys) &&
						keys.every(pressKey) &&
						new Set(keys).size === keys.length,
					"Use 1–3 distinct, case-sensitive press keys.",
				);
				ensure(integer(step.ms, 40, 5000), "Use a timeout of 40–5000 integer ms.");
			} else {
				ensure(
					fields(step, "op", "path", "property", "cmp", "value", "ms"),
					"Specify only op, path, property, cmp, value and ms.",
				);
				ensure(integer(step.ms, 0, 5000), "Use a timeout of 0–5000 integer ms.");
			}
			const { property, cmp, value } = step;
			ensure(path(step.path), "Use . or an exact relative node path like HUD/Status (up to 240 characters).");
			ensure(
				propertyValue(property, value),
				"Use a boolean for exists/visible, plain text up to 300 characters for text, or a number within ±1e8 for x/y/z.",
			);
			ensure(
				cmp === "eq" ||
					(cmp === "contains" && typeof value === "string" && value.length > 0) ||
					((cmp === "gte" || cmp === "lte") && typeof value === "number"),
				"Use eq, contains with non-empty text, or gte/lte with numbers.",
			);
			break;
		}
		default:
			throw Error(`Step ${index + 1}: Use press, wait, click, drive or check.`);
	}
}

function validatePlan(steps: unknown): asserts steps is Step[] {
	if (!Array.isArray(steps) || steps.length < 1 || steps.length > 24 || !entriesOnly(steps))
		throw Error("Provide an array of 1–24 playtest steps.");
	let total = 0;
	for (const [index, step] of steps.entries()) {
		validateStep(step, index);
		if (step.op !== "click") total += step.ms;
	}
	if (total > 15000) throw Error("Keep holds, waits and drive/check timeouts within 15000 ms total.");
	if (steps.at(-1).op !== "check") throw Error("End the plan with a check.");
}

export function parsePlan(json: string): Step[] {
	if (typeof json !== "string" || json.length > 131072) throw Error("Provide a JSON plan up to 131072 characters.");
	let steps: unknown;
	try {
		steps = JSON.parse(json);
	} catch {
		throw Error("Invalid JSON for playtest plan.");
	}
	validatePlan(steps);
	return steps;
}

function matches(step: Condition, actual: Value | null) {
	const { cmp, value } = step;
	if (cmp === "eq") return actual === value;
	if (cmp === "contains") return typeof actual === "string" && typeof value === "string" && actual.includes(value);
	if (typeof actual !== "number" || typeof value !== "number") return false;
	return cmp === "gte" ? actual >= value : actual <= value;
}

function observationFields(step: Step, observation: object) {
	switch (step.op) {
		case "drive":
			return fields(observation, "index", "elapsed", "before", "actual");
		case "check":
			return fields(observation, "index", "elapsed", "actual");
		default:
			return fields(observation, "index", "elapsed");
	}
}

// Only completed steps belong here, never intermediate samples from a check or drive.
export function assess(steps: Step[], observations: unknown): "passed" | "failed" | "incomplete" {
	validatePlan(steps);
	if (!Array.isArray(observations) || observations.length > steps.length || !entriesOnly(observations))
		throw Error("Expected observations for a prefix of the plan.");
	let elapsed = 0;
	for (let i = 0; i < observations.length; i++) {
		const step = steps[i];
		const observation: unknown = observations[i];
		if (
			!record(observation) ||
			!observationFields(step, observation) ||
			observation.index !== i ||
			!integer(observation.elapsed, elapsed, 60000)
		) {
			throw Error(`Step ${i + 1}: Invalid observation fields, order or elapsed time.`);
		}
		elapsed = observation.elapsed;
		if (step.op !== "check" && step.op !== "drive") continue;
		const { before, actual } = observation;
		if (step.op === "drive" && (!propertyValue(step.property, before) || matches(step, before)))
			throw Error(`Step ${i + 1}: Drive requires an observable, non-matching before value.`);
		if (actual !== null && !propertyValue(step.property, actual))
			throw Error(`Step ${i + 1}: Invalid observed value.`);
		if (!matches(step, actual)) {
			if (i + 1 !== observations.length) throw Error(`Unexpected observations after a failed ${step.op}.`);
			return "failed";
		}
	}
	return observations.length === steps.length ? "passed" : "incomplete";
}
