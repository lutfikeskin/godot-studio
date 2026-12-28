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

export function assetReference(card: ResourceCard, run: string): Reference {
	const text = JSON.stringify(
		{ resource: `res://${card.key}`, kind: card.kind, bytes: card.bytes, sha256: card.sha256 },
		null,
		2,
	);
	return {
		id: JSON.stringify(["asset", run, card.key]),
		run,
		label: card.key,
		text: `Godot Studio · Varlık referansı (açılış anı)\n${text}\nYalnız referans · dosya içeriği veya erişim izni eklenmedi.`,
	};
}

export function compose(items: PreviewList) {
	return items.map((item) => item.text).join("\n\n");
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
