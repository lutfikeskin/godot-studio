import type { Language } from "./language.ts";

const tr = {
	title: "Görev ilerlemesi",
	counts: (edits: number, runs: number, renewals: number) =>
		`${edits} düzenleme · ${runs} test · ${renewals} yenileme`,
	time: (elapsed: string, remaining: string) => `Geçen süre ${elapsed} · Kalan süre ${remaining}`,
	draft: "Güncel taslak",
	changed: "Taslakta değişen dosyalar",
	recent: "Son işlemler · en yeni üstte",
	edit: "Taslak düzenlendi",
	reset: "Taslak sıfırlandı",
	renew: "Kaynak paylaşımı yenilendi",
	previous: "Önceki sürüm",
	cleared: "Görev geçmişinde yalnızca test sayısı kaldı. Bekleyen Review önerisine eklenmiş test kanıtları korunur.",
	scope: "Yalnızca bu oyun, taslak, oturum ve Pi girişi için geçerlidir. Test veya yazma izni vermez. Mesaj göndermez, agent’ı yeniden başlatmaz.",
	consent:
		"Kaynak paylaşımını şu andan itibaren en çok 15 dakika için yeniliyorum. İlk paylaşımdan itibaren toplam süre 45 dakikayı aşamaz.",
	confirm: "Kaynak paylaşımını yenile",
	unknown: "İzinler kontrol ediliyor…",
	busy: "Önce bekleyen işlemi veya öneriyi sonuçlandır.",
	tests: "Yenilemeden önce test iznini kaldır. Auto ve görüntü paylaşımı da kapanır. Test ayrıntıları görev geçmişinden silinir. Bekleyen Review önerisine eklenmiş kanıtlar korunur.",
	limit: "45 dakikalık üst sınır nedeniyle paylaşım daha fazla uzatılamaz.",
	expired: "Paylaşım süresi doldu.",
	unverified: "Yenileme doğrulanamadı. Kalan süreyi ve taslağı kontrol et. Diskteki proje değiştiyse yeniden paylaş.",
};

export const taskCopy = {
	tr,
	en: {
		title: "Task progress",
		counts: (edits, runs, renewals) =>
			`${edits} ${edits === 1 ? "edit" : "edits"} · ${runs} ${runs === 1 ? "playtest" : "playtests"} · ${renewals} ${renewals === 1 ? "renewal" : "renewals"}`,
		time: (elapsed, remaining) => `Elapsed ${elapsed} · Time left ${remaining}`,
		draft: "Current draft",
		changed: "Files changed in the draft",
		recent: "Recent activity · newest first",
		edit: "Draft edited",
		reset: "Draft reset",
		renew: "Source sharing renewed",
		previous: "Earlier revision",
		cleared:
			"Task history keeps only the playtest count. Evidence submitted with a pending Review stays with that proposal.",
		scope: "Only for this game, draft, session and Pi sign-in. No playtest or write permission is granted. This won’t send a prompt or restart the agent.",
		consent:
			"I agree to renew source sharing for up to 15 minutes from now, never past 45 minutes from the original grant.",
		confirm: "Renew source sharing",
		unknown: "Checking permissions…",
		busy: "Finish the pending action or proposal first.",
		tests: "Revoke playtest permission first. This also turns off Auto and image sharing and clears playtest details from task history. Evidence submitted with a pending Review stays with that proposal.",
		limit: "This grant already covers the full 45-minute limit.",
		expired: "Sharing has expired.",
		unverified:
			"Could not verify renewal. Check the time left and draft. If the project changed on disk, share it again.",
	},
} satisfies Record<Language, typeof tr>;
