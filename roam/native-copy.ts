import type { Language } from "./language.ts";
import type { DiskIssue } from "./native.ts";

const en = {
	open: "Open in Godot or reload from disk",
	close: "Close",
	cancel: "Cancel",
	folder: "Project folder",
	scene: "Active scene",
	check: "Check again",
	checking: "Checking disk…",
	watch: "Check disk when I return to this window while this preview stays in Inspect",
	different: "Disk changes detected",
	problem: "Disk check needs attention",
	scope: "This check compares only the active scene, its source dependencies, project.godot settings and the scene list with this preview.",
	same: "No differences found in this check.",
	added: "Added",
	removed: "Removed",
	changed: "Changed",
	index: "Scene list changed",
	off: "Launch from Studio is off. If you trust this project, choose Import in Godot 4.7.2’s Project Manager on the Pi host and select:",
	setup: "To enable launch, set GODOT_STUDIO_EDITOR (absolute editor path) and GODOT_STUDIO_EDITOR_SHA256 (its SHA-256 hash) on the Pi host.",
	running: "Godot is already running. Switch to the editor on the Pi host’s desktop.",
	save: "Unsaved work isn’t synced. Save in Godot before writing from Studio.",
	valid: "One action within 3 minutes. Check again for a new review.",
	launch: "Open in Godot",
	reload: "Reload from disk",
	warning: {
		launch:
			"Only open a folder you trust. Godot 4.7.2 will start in recovery mode on the Pi host’s desktop. This is not a sandbox: Godot can run code and write files on disk outside the Studio preview.",
		reload:
			"Only reload if you trust the saved project. Studio will replace this preview and run project code from disk. You’ll lose temporary changes, Undo history and unfinished drafts. Active sharing will end.",
	},
	sent: "Launch request sent. Studio can’t verify that Godot opened. Check the Pi host’s desktop.",
	issues: {
		editor: "Godot was not started. Check the trusted editor path, installation and SHA-256 on the Pi host.",
		access: "Sign in as the Pi owner to check this project.",
		expired: "This review expired. Check again, or reopen the project if the preview is no longer available.",
		busy: "Another operation is in progress. Check again when it finishes.",
		unavailable:
			"Check the saved scene, its dependencies and project settings. If launch failed, verify the editor path and SHA-256 hash on the Pi host.",
		failed: "Couldn’t confirm the result. Check your connection and the Pi host before trying again.",
		stale: "The project or preview changed. Check again to review the current files.",
	} satisfies Record<DiskIssue | "editor", string>,
};

export const nativeCopy = {
	en,
	tr: {
		open: "Godot’ta aç veya diskten yeniden yükle",
		close: "Kapat",
		cancel: "İptal",
		folder: "Proje klasörü",
		scene: "Etkin sahne",
		check: "Tekrar kontrol et",
		checking: "Disk kontrol ediliyor…",
		watch: "Bu önizleme Inspect modunda kaldığı sürece bu pencereye döndüğümde diski kontrol et",
		different: "Diskte değişiklik var",
		problem: "Disk kontrolünde sorun var",
		scope: "Önizlemeyle yalnızca etkin sahne, bağlı olduğu kaynak dosyaları, project.godot ayarları ve sahne listesi karşılaştırılır.",
		same: "Bu kontrolde fark bulunamadı.",
		added: "Eklendi",
		removed: "Kaldırıldı",
		changed: "Değişti",
		index: "Sahne listesi değişti",
		off: "Studio’dan başlatma kapalı. Projeye güveniyorsan Pi’nin çalıştığı bilgisayarda Godot 4.7.2 Proje Yöneticisi’nden İçe Aktar’ı seç ve şu dosyayı aç:",
		setup: "Başlatmayı etkinleştirmek için Pi’nin çalıştığı bilgisayarda GODOT_STUDIO_EDITOR (düzenleyicinin tam yolu) ve GODOT_STUDIO_EDITOR_SHA256 (dosyanın SHA-256 özeti) değişkenlerini ayarla.",
		running: "Godot zaten çalışıyor. Pi’nin çalıştığı bilgisayarın masaüstünde Godot penceresine geç.",
		save: "Kaydedilmemiş değişiklikler eşitlenmez. Studio’dan diske yazmadan önce Godot’taki değişikliklerini kaydet.",
		valid: "3 dakika içinde tek işlem yapabilirsin. Yeni bir inceleme için tekrar kontrol et.",
		launch: "Godot’ta aç",
		reload: "Diskten yeniden yükle",
		warning: {
			launch:
				"Yalnızca güvendiğin bir klasörü aç. Godot 4.7.2, Pi’nin çalıştığı bilgisayarın masaüstünde kurtarma modunda başlar. Bu mod yalıtılmış değildir: Godot, Studio önizlemesinin dışında kod çalıştırabilir ve diske dosya yazabilir.",
			reload:
				"Yalnızca diskteki projeye güveniyorsan yeniden yükle. Studio bu önizlemeyi değiştirir ve diskteki proje kodunu çalıştırır. Geçici değişiklikler, geri alma geçmişi ve tamamlanmamış taslaklar kaybolur. Etkin paylaşım sona erer.",
		},
		sent: "Başlatma isteği gönderildi. Studio, Godot’un açıldığını doğrulayamıyor. Pi’nin çalıştığı bilgisayarın masaüstünü kontrol et.",
		issues: {
			access: "Bu projeyi kontrol etmek için Pi sahibi olarak giriş yap.",
			expired: "İnceleme süresi doldu. Tekrar kontrol et. Önizleme artık kullanılamıyorsa projeyi yeniden aç.",
			editor:
				"Godot başlatılmadı. Pi’nin çalıştığı bilgisayarda güvenilir düzenleyicinin yolunu, kurulumunu ve SHA-256 özetini kontrol et.",
			busy: "Başka bir işlem sürüyor. Bittiğinde tekrar kontrol et.",
			unavailable:
				"Kayıtlı sahneyi, bağımlılıklarını ve proje ayarlarını kontrol et. Başlatma başarısız olduysa Pi’nin çalıştığı bilgisayarda düzenleyici yolunu ve SHA-256 özetini doğrula.",
			failed: "Sonuç doğrulanamadı. Tekrar denemeden önce bağlantını ve Pi’nin çalıştığı bilgisayarı kontrol et.",
			stale: "Proje veya önizleme değişti. Güncel dosyaları incelemek için tekrar kontrol et.",
		},
	},
} satisfies Record<Language, typeof en>;
