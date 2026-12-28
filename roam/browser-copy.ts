import type { Language } from "./language.ts";
import type { ObjInfo } from "./obj.ts";
import { model, sound } from "./png-copy.ts";
import type { ResourceCard } from "./resource-cards.ts";

const tr = {
	clearSearch: "Aramayı temizle",
	searchNodes: "Nesne ara",
	sceneTree: "Sahne ağacı",
	selectedPath: "Seçili düğüm yolu",
	directChildren: "Doğrudan alt düğümler",
	children: (count: number) => `${count} alt düğüm`,
	previous: "Önceki",
	next: "Sonraki",
	collapseBranches: "Dalları topla",
	collapseBranch: "Dalını kapat",
	expandBranch: "Dalını aç",
	searchingBranches: "Diğer dallar taranıyor…",
	searchLimited: "İlk 20.000 düğüm arandı.",
	noNodes: "Bu aramayla eşleşen düğüm yok.",

	assets: "Varlıklar",
	launchResources: "Açılış paketindeki kaynaklar",
	localOnly: "Yalnızca yerel",
	searchAssets: "Varlık ara",
	assetType: "Varlık türü",
	allTypes: "Tüm türler",
	kinds: {
		scene: "Sahne",
		script: "Betik",
		resource: "Kaynak",
		shader: "Gölgelendirici",
		image: "Görsel",
		sound: "Ses",
		model: "Statik model",
	} satisfies Record<ResourceCard["kind"], string>,
	audio: (rate: number, channels: number, frames: number) => sound("tr", rate, channels, frames),
	model: (info: ObjInfo) => model("tr", info),
	results: (count: number) => `${count} sonuç`,
	previousPage: "Önceki sayfa",
	nextPage: "Sonraki sayfa",
	launchScene: "Açılış sahnesi",
	dragToAgent: "Agent’a sürükle",
	dragToSceneOrAgent: "Yerleştirmek için sahneye, alıntılamak için Agent’a sürükle",
	nodes: (count: number) => `${count} düğüm`,
	bytes: (count: number) => `${count.toLocaleString("tr")} bayt`,
	colors: "Renkler",
	links: "Bağlantılar",
	preparingSession: "Oturum hazırlanıyor.",
	quote: "Alıntıla",
	quoteHint: "Agent’a göndermeden alıntıyı önizle.",
	place: "Sahneye yerleştir",
	placeHint: "Konumu belirle ve kaydetmeden önce sahne değişikliğini gözden geçir.",
	assetHint: "Bir varlık seç veya alıntı için Agent paneline sürükle.",
	assetPlaceHint: "Bir varlık seç. Alıntı için Agent’a, destekleniyorsa sahneye sürükle.",
	noAssets: "Eşleşen varlık yok.",

	quotePreview: "Alıntı önizlemesi",
	quoteTitle: (count: number, names: string) => (count > 1 ? `${count} alıntı · ${names}` : `Alıntı · ${names}`),
	staleQuote: "Önceki çalışmadan alıntı var.",
	singleNode: "Kare paylaşımı için tek düğüm bırak.",
	edit: "Düzenle",
	expand: "Genişlet",
	target: (name: string) => `Hedef: ${name}`,
	bindHint: "Alıntı için boş oturum aç. Mevcut yazı taşınmaz.",
	remove: "Kaldır",
	openProjectSession: "Projeye bağlı oturum aç",
	addToDraft: "Taslağa ekle",
	editQuotes: "Alıntıları düzenle",
	quotes: "Alıntılar",
	close: "Kapat",
	previousRun: "Önceki çalışma",
	moveUp: "Yukarı taşı",
	moveDown: "Aşağı taşı",
	removeQuote: "Alıntıyı sil",
	draftText: "Taslağa eklenecek metin",
	textOnly: "Yalnızca metin eklenir. Mesaj gönderilmez, erişim izni verilmez.",
};

export type BrowserCopy = typeof tr;
export const browserCopy = {
	tr,
	en: {
		clearSearch: "Clear search",
		searchNodes: "Search nodes",
		sceneTree: "Scene tree",
		selectedPath: "Selected node path",
		directChildren: "Direct children",
		children: (count: number) => `${count} ${count === 1 ? "child node" : "child nodes"}`,
		previous: "Previous",
		next: "Next",
		collapseBranches: "Collapse branches",
		collapseBranch: "Collapse branch",
		expandBranch: "Expand branch",
		searchingBranches: "Searching other branches…",
		searchLimited: "Searched the first 20,000 nodes.",
		noNodes: "No matching nodes.",

		assets: "Assets",
		launchResources: "Resources in the launch package",
		localOnly: "Local only",
		searchAssets: "Search assets",
		assetType: "Asset type",
		allTypes: "All types",
		kinds: {
			scene: "Scene",
			script: "Script",
			resource: "Resource",
			shader: "Shader",
			image: "Image",
			sound: "Sound",
			model: "Static model",
		},
		audio: (rate: number, channels: number, frames: number) => sound("en", rate, channels, frames),
		model: (info: ObjInfo) => model("en", info),
		results: (count: number) => `${count} ${count === 1 ? "result" : "results"}`,
		previousPage: "Previous page",
		nextPage: "Next page",
		launchScene: "Launch scene",
		dragToAgent: "Drag to Agent",
		dragToSceneOrAgent: "Drag to the scene to place it or to Agent to quote it",
		nodes: (count: number) => `${count} ${count === 1 ? "node" : "nodes"}`,
		bytes: (count: number) => `${count.toLocaleString("en")} ${count === 1 ? "byte" : "bytes"}`,
		colors: "Colors",
		links: "Links",
		preparingSession: "Preparing session.",
		quote: "Quote",
		quoteHint: "Preview the quote without sending it to Agent.",
		place: "Place in scene",
		placeHint: "Set the position and review the scene change before saving.",
		assetHint: "Select an asset or drag it to the Agent panel to quote it.",
		assetPlaceHint: "Select an asset. Drag to Agent to quote it, or to the scene if supported.",
		noAssets: "No matching assets.",

		quotePreview: "Quote preview",
		quoteTitle: (count: number, names: string) => (count > 1 ? `${count} quotes · ${names}` : `Quote · ${names}`),
		staleQuote: "This preview includes a quote from a previous run.",
		singleNode: "Keep only one node to share a frame.",
		edit: "Edit",
		expand: "Expand",
		target: (name: string) => `Target: ${name}`,
		bindHint: "Open an empty session to add quotes. Existing text won’t be copied.",
		remove: "Remove",
		openProjectSession: "Open project session",
		addToDraft: "Add to draft",
		editQuotes: "Edit quotes",
		quotes: "Quotes",
		close: "Close",
		previousRun: "Previous run",
		moveUp: "Move up",
		moveDown: "Move down",
		removeQuote: "Remove quote",
		draftText: "Text to add to draft",
		textOnly: "Only text is added. No message is sent and no access is granted.",
	},
} satisfies Record<Language, BrowserCopy>;

// Match dotted and dotless I in Turkish labels and ASCII Godot identifiers.
function fold(text: string, language: Language) {
	return text.normalize("NFC").toLocaleLowerCase(language).replaceAll("ı", "i").replaceAll("\u0307", "");
}

export function filterCards(cards: readonly ResourceCard[], kind: string, query: string, language: Language) {
	const term = fold(query.trim(), language);
	return cards.filter((card) => {
		if (kind && kind !== card.kind) return false;
		if (!term) return true;
		// Both labels stay searchable so switching languages keeps the current page and selection.
		const prefix = `${card.key} ${card.root ?? ""} `;
		return (
			fold(prefix + browserCopy.tr.kinds[card.kind], language).includes(term) ||
			fold(prefix + browserCopy.en.kinds[card.kind], language).includes(term)
		);
	});
}
