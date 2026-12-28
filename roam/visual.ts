import type { Language } from "./language.ts";
import type { Reference } from "./references.ts";

// Only the local Inspector receives this bounded projection. In particular,
// never forward engine receipts, material objects, scripts or user metadata.
export type ChangeValue = number[] | { rotation: number[]; scale: number[] } | boolean | string;
export type ChangeRow = {
	key: number;
	stamp: number;
	id: string;
	path: string;
	field: "position" | "pose" | "visible" | "self" | "surface";
	before: ChangeValue;
	after: ChangeValue;
	stale: boolean;
};
export type VisualChanges = { rows: ChangeRow[]; overflow: boolean };

const serial = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
function numbers(value: unknown, count: number) {
	return Array.isArray(value) && value.length === count && Array.from(value).every(Number.isFinite);
}
function shape(field: ChangeRow["field"], value: ChangeValue) {
	switch (field) {
		case "visible":
			return typeof value === "boolean" ? 1 : 0;
		case "self":
		case "surface":
			return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? 1 : 0;
		case "position":
			return numbers(value, 2) ? 2 : numbers(value, 3) ? 3 : 0;
		case "pose":
			if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2) return 0;
			return numbers(value.rotation, 1) && numbers(value.scale, 2)
				? 2
				: numbers(value.rotation, 3) && numbers(value.scale, 3)
					? 3
					: 0;
		default:
			return 0;
	}
}
export function validChanges(data: VisualChanges) {
	if (!data || typeof data.overflow !== "boolean" || !Array.isArray(data.rows) || data.rows.length > 30) return false;
	const keys = new Set<number>();
	for (const row of data.rows) {
		if (
			!row ||
			!serial(row.key) ||
			keys.has(row.key) ||
			!serial(row.stamp) ||
			typeof row.stale !== "boolean" ||
			typeof row.id !== "string" ||
			!/^-?\d{1,21}$/.test(row.id) ||
			typeof row.path !== "string" ||
			!row.path.startsWith("/") ||
			row.path.length > 1024 ||
			/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(row.path)
		)
			return false;
		const dim = shape(row.field, row.before);
		if (!dim || dim !== shape(row.field, row.after)) return false;
		keys.add(row.key);
	}
	return true;
}

function clean(value: ChangeValue): ChangeValue {
	if (Array.isArray(value)) return [...value];
	if (typeof value === "object") return { rotation: [...value.rotation], scale: [...value.scale] };
	return value;
}

function project({ path, field, before, after }: ChangeRow) {
	return { path, field, before: clean(before), after: clean(after) };
}

// A quote is a copy of what the user chose, never a subscription. Recheck
// against a new engine snapshot to reject a Play/script race without quietly
// adding, dropping or replacing any of the reviewed rows.
export function changeReference(
	source: string,
	run: string,
	chosen: ChangeRow[],
	current: VisualChanges | undefined,
	lang: Language,
): Reference | undefined {
	if (!chosen.length || !current || !validChanges(current) || !validChanges({ rows: chosen, overflow: false })) return;
	for (const row of chosen) {
		const fresh = current.rows.find((r) => r.key === row.key);
		if (
			!fresh ||
			fresh.stale ||
			row.stale ||
			row.stamp !== fresh.stamp ||
			row.id !== fresh.id ||
			JSON.stringify(project(row)) !== JSON.stringify(project(fresh))
		)
			return;
	}
	const title = lang === "tr" ? "Görsel değişiklikler" : "Visual changes";
	const info =
		lang === "tr"
			? "Geçici Inspect değerleri. Konum dünya uzayında; dönüş (°), ölçek ve görünürlük yereldir. Renkler #rrggbb biçiminde. Bu bir dosya değişikliği veya yazma izni değildir."
			: "Temporary Inspect values. Position is in world space; rotation (°), scale and visibility are local. Tints are #rrggbb. This is not a file patch or permission to write.";
	const payload = JSON.stringify({ scene: source, run, changes: chosen.map(project) }, null, 2);
	return {
		id: JSON.stringify(["changes", run, chosen.map(({ key, stamp }) => [key, stamp])]),
		label: `${title} · ${chosen.length}`,
		text: `Godot Studio · ${title}\n${payload}\n${info}`,
		run,
	};
}
