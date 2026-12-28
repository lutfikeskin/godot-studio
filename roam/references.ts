import type { Language } from "./language.ts";
import { quoteCopy } from "./quote-copy.ts";
import type { ResourceCard } from "./resource-cards.ts";

// A local preview is a list of frozen snapshots, never a list of live selectors.
// Frame JSON stays out of the composed text and is only offered separately.
export type Reference = Readonly<{
	id: string;
	label: string;
	text: string;
	run?: string;
	body?: string;
}>;
export type PreviewList = readonly Reference[];
export const MAX_REFERENCES = 8;
export const MAX_TEXT = 32_000;

export function assetReference(card: ResourceCard, run: string, lang: Language = "tr"): Reference {
	const t = quoteCopy[lang];
	const text = JSON.stringify(
		{ resource: `res://${card.key}`, kind: card.kind, bytes: card.bytes, sha256: card.sha256 },
		null,
		2,
	);
	return {
		id: JSON.stringify(["asset", run, card.key]),
		run,
		label: card.key,
		text: `Godot Studio · ${t.asset}\n${text}\n${t.only}`,
	};
}

export function compose(items: PreviewList) {
	return items.map((item) => item.text).join("\n\n");
}

const reasons = new Map<string, string>([
	[
		"Bu alıntı zaten önizlemede. Yenilemek için önce kaldır.",
		"This quote is already in the preview. Remove it first to refresh it.",
	],
	["Önizlemeye en fazla 8 alıntı eklenebilir.", "The preview can hold up to 8 quotes."],
	[
		"Önizleme 32.000 karakteri aşıyor. Daha az veya daha kısa alıntı seç.",
		"The preview exceeds 32,000 characters. Choose fewer or shorter quotes.",
	],
]);
export function referenceWarning(notice: string | undefined, lang: Language) {
	return notice && lang === "en" ? (reasons.get(notice) ?? notice) : notice;
}
export function addReference(items: PreviewList, item: Reference) {
	if (items.some((existing) => existing.id === item.id))
		return "Bu alıntı zaten önizlemede. Yenilemek için önce kaldır.";
	if (items.length >= MAX_REFERENCES) return "Önizlemeye en fazla 8 alıntı eklenebilir.";
	const next = [...items, item];
	if (compose(next).length > MAX_TEXT) return "Önizleme 32.000 karakteri aşıyor. Daha az veya daha kısa alıntı seç.";
	return next;
}

export function frameCandidate(items: PreviewList, run?: string) {
	const nodes = items.filter((item) => item.body);
	return run && nodes.length === 1 && nodes[0].run === run ? nodes[0].body : undefined;
}

export function moveReference(items: PreviewList, index: number, direction: 1 | -1): PreviewList {
	const to = index + direction;
	if (!items[index] || !items[to]) return items;
	const next = [...items];
	[next[to], next[index]] = [next[index], next[to]];
	return next;
}
