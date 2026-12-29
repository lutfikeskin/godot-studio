import type { Language } from "./language.ts";
import type { Trial } from "./trial.ts";

const tr = {
	titles: {
		queued: "Sırada",
		running: "Çalışıyor",
		passed: "Geçti",
		failed: "Beklenti karşılanmadı",
		error: "Motor veya test hatası",
		timeout: "Süre doldu",
	} satisfies Record<Trial["state"], string>,
	previous: "Önceki",
	playtest: "Oyun testi",
	stateCheck: "Durum kontrolü",
	revision: (id: string) => `sürüm ${id}`,
	stepCount: (count: number) => `${count} adım`,
	wait: (ms: number) => `Bekle · ${ms} ms`,
	click: (x: number, y: number) => `Tıkla · ${x}, ${y}`,
	drive: (keys: string, condition: string, ms: number) =>
		`Basılı tut: ${keys} · Bırakma koşulu: ${condition} · En fazla ${ms} ms`,
	contains: "içerir",
	before: (value: string) => `Önce: ${value}`,
	observed: (value: string) => `Gözlenen: ${value}`,
	captured: (count: number) =>
		`Bu testte ${count} görüntü alındı. İzin açıkken agent panelindeki testten inceleyebilirsin.`,
	warning: "Yalnız bu testin gözlemleri. Oyun kodu ve çıktıları güvenilir olmayabilir.",
	preparing: "Godot hazırlanıyor…",
	runnerTitle: "Godot oyun testi",
	errors: {
		delivery: "Sonuç iletilemedi.",
		request: "Test isteği alınamadı.",
	},
	invalidFrames: "Kare bilgileri doğrulanamadı.",
	showFrames: "Kareleri göster",
	hideFrames: "Kareleri gizle",
	cancel: "İptal",
	loadingFrames: "Kareler yükleniyor…",
	frameCount: (count: number) => `${count} kare`,
	loadFailed: "Kareler yüklenemedi. İzni kontrol edip yeniden deneyin.",
	enlarge: (step: number) => `${step}. adımdaki kareyi büyüt`,
	step: (step: number) => `${step}. adım`,
	frameAlt: (step: number) => `${step}. adımın karesi`,
	visualNote: "Test sonucu görsel değerlendirme içermez.",
	testFrames: "Test kareleri",
	close: "Kapat",
	frameView: "Kare görünümü",
	compare: "Karşılaştır",
};

export type EvidenceCopy = typeof tr;

function frameCount(count: number) {
	return `${count} ${count === 1 ? "frame" : "frames"}`;
}

const en: EvidenceCopy = {
	titles: {
		queued: "Queued",
		running: "Running",
		passed: "Passed",
		failed: "Expectation not met",
		error: "Engine or test error",
		timeout: "Timed out",
	},
	previous: "Previous",
	playtest: "Playtest",
	stateCheck: "State check",
	revision: (id) => `revision ${id}`,
	stepCount: (count) => `${count} ${count === 1 ? "step" : "steps"}`,
	wait: (ms) => `Wait · ${ms} ms`,
	click: (x, y) => `Click · ${x}, ${y}`,
	drive: (keys, condition, ms) => `Hold ${keys} until ${condition} · Up to ${ms} ms`,
	contains: "contains",
	before: (value) => `Before: ${value}`,
	observed: (value) => `Observed: ${value}`,
	captured: (count) =>
		`This test captured ${frameCount(count)}. While frame sharing is on, open the test in the agent panel to view ${count === 1 ? "it" : "them"}.`,
	warning: "These observations cover only this test. Treat game code and output as untrusted.",
	preparing: "Preparing Godot…",
	runnerTitle: "Godot playtest",
	errors: {
		delivery: "Could not send the result.",
		request: "Could not retrieve the test request.",
	},
	invalidFrames: "Could not verify frame details.",
	showFrames: "Show frames",
	hideFrames: "Hide frames",
	cancel: "Cancel",
	loadingFrames: "Loading frames…",
	frameCount,
	loadFailed: "Could not load frames. Check the sharing permission and try again.",
	enlarge: (step) => `Enlarge frame from step ${step}`,
	step: (step) => `Step ${step}`,
	frameAlt: (step) => `Frame from step ${step}`,
	visualNote: "The test result does not include a visual assessment.",
	testFrames: "Test frames",
	close: "Close",
	frameView: "Frame view",
	compare: "Compare",
};

export const evidenceCopy = { tr, en } satisfies Record<Language, EvidenceCopy>;
