import type { ObjInfo } from "./obj.ts";

export function model(locale: "en" | "tr", info: ObjInfo) {
	const vertices = info.vertices.toLocaleString(locale);
	const triangles = info.triangles.toLocaleString(locale);
	const size = info.size.map((v) => v.toLocaleString(locale, { maximumSignificantDigits: 6 })).join(" × ");
	return locale === "tr"
		? `${vertices} köşe · ${triangles} üçgen · Boyut (XYZ): ${size}`
		: `${vertices} vertices · ${triangles} ${info.triangles === 1 ? "triangle" : "triangles"} · Size (XYZ): ${size}`;
}

export function sound(locale: "en" | "tr", rate: number, channels: number, frames: number) {
	const seconds = frames / rate;
	const duration = (seconds < 0.01 ? seconds * 1000 : seconds).toLocaleString(locale, { maximumFractionDigits: 3 });
	const unit = seconds < 0.01 ? "ms" : locale === "tr" ? "sn" : "s";
	return `PCM16 · ${channels === 1 ? "Mono" : "Stereo"} · ${rate} Hz · ${duration} ${unit}`;
}

const en = {
	open: "Import asset",
	title: "Import asset",
	close: "Close",
	folder: "Project folder",
	destination: "Destination · 2 files",
	assetHash: "Asset checksum (SHA-256)",
	scene: "Scene",
	file: "PNG image or WAV sound effect · up to 128 KiB",
	file3D: "PNG image, WAV sound effect or OBJ mesh · up to 128 KiB",
	limits: "PNG · Static, 8-bit, non-interlaced · 1–512 px per side",
	wavLimits: "WAV · PCM16 mono or stereo · 8,000–48,000 Hz · up to 5 s",
	objLimits: "OBJ · One static mesh · No materials or UVs · Up to 2,048 triangles",
	objFormat:
		"Up to 4,096 vertices and 4,096 normals. Faces: v or v//vn with positive indices. Reference up to 4 OBJ files (256 KiB and 4,096 triangles total).",
	stem: "File name without extension",
	nameHint: "1–60 characters: A–Z, a–z, 0–9 or _. Start with a letter or _.",
	position: "Local position under the scene root",
	axisHint: "From −1,000,000 to 1,000,000 · up to 3 decimal places (dot or comma)",
	consent:
		"Review sends a copy to the project machine and checks the saved sources and referenced assets there. It doesn’t write files, run the project or share anything with the agent.",
	prepare: "Review import",
	review: "Review · 2 files",
	create: "New PNG",
	createWav: "New WAV",
	createObj: "New OBJ",
	model: (info: ObjInfo) => model("en", info),
	meshView: "Local mesh preview",
	meshHint: "Local preview · No scripts. Drag or use arrow keys. Home resets the view.",
	meshControls: {
		left: "Rotate left",
		right: "Rotate right",
		up: "Tilt up",
		down: "Tilt down",
		reset: "Reset view",
	},
	sound: (rate: number, channels: number, frames: number) => sound("en", rate, channels, frames),
	waveform: "Waveform",
	listen: "Listen",
	stop: "Stop",
	listenFailed: "Couldn’t play this preview.",
	muted: "No autoplay. Game audio is muted in the web preview and tests. Only the project owner can listen here, at reduced volume.",
	update: "Update scene",
	bytes: (n: number) => `${n.toLocaleString("en")} bytes`,
	diff: "Scene changes · before and after",
	terms: "Apply saves the original file (including metadata) and updates the scene on disk. This can make an active Project Review or draft out of date. Apply doesn’t run the project or share anything with the agent. Reload the preview to see the changes. This review expires in 3 minutes.",
	discard: "Discard preview",
	apply: "Apply to both files",
	saving: "Saving changes…",
	applied: "PNG saved and sprite added",
	wavApplied: "WAV saved and audio player added",
	objApplied: "OBJ saved and mesh added",
	undone: "Asset removed and scene restored",
	applyFailed: "Couldn’t confirm the import",
	undoFailed: "Couldn’t confirm Undo",
	attention: "Check the last import",
	refresh:
		"Reload before importing or placing another asset. Reload runs project code, resets temporary edits, ends active sharing and discards unfinished Project Review drafts.",
	acknowledge: "I’ve noted the recovery details",
	reload: "Reload preview",
	otherScene: "This import belongs to another scene. Reopen the indicated scene to see the result.",
	undoTerms:
		"Keep this project open. You have 15 minutes to undo the last import from Import asset. File changes can block Undo, including an .import file created by the Godot editor.",
	undo: "Undo import",
	undoEffect:
		"Undo deletes the new asset and restores the previous scene on disk. This can make an active Project Review or draft out of date.",
	finish: "Finish…",
	forget: "Finish keeps the files and gives up Undo for this import. Close instead to keep Undo.",
	confirm: "Finish and give up Undo",
	cancel: "Cancel",
	warning: "Local warning · check the files on the project machine",
	placement: {
		title: "Place asset in scene",
		asset: "Existing asset",
		node: "New node",
		projected: "The drop suggests a point on the scene root’s local Y = 0 plane. You can edit all three coordinates.",
		consent:
			"Review checks the saved scene and the existing asset on the project machine. It doesn’t write files, run the project or share anything with the agent.",
		prepare: "Review placement",
		destination: "Destination · 1 file",
		review: "Review · 1 file (scene only)",
		terms: "Apply updates only the scene on disk. The asset stays unchanged. This can make an active Project Review or draft out of date. Apply doesn’t run the project or share anything with the agent. Reload the preview to see the changes. This review expires in 3 minutes.",
		apply: "Apply to scene",
		applied: "Node added to the scene · asset unchanged",
		undone: "Scene restored · asset unchanged",
		applyFailed: "Couldn’t confirm the placement",
		attention: "Check the last placement",
		otherScene: "This placement belongs to another scene. Reopen the indicated scene to see the result.",
		undoTerms:
			"Keep this project open. You have 15 minutes to undo this placement from Import asset. Changes to project files can block Undo.",
		undo: "Undo placement",
		undoEffect:
			"Undo restores the previous scene on disk without changing the asset. This can make an active Project Review or draft out of date.",
		forget: "Finish keeps the scene change and gives up Undo for this placement. Close instead to keep Undo.",
		issues: {
			invalid: "Couldn’t verify the existing asset or position. Check the project files and coordinates.",
			name: "This asset path isn’t supported for placement.",
			collision: "The scene has a conflicting resource or node. Check the scene before trying again.",
			limit: "This placement exceeds a project limit. Check the scene size and resource references.",
			undoExpired: "Undo has expired. Finish to import or place another asset.",
		},
	},
	issues: {
		format2D: "Unsupported file type. Choose a PNG or WAV file.",
		format3D: "Unsupported file type. Choose a PNG, WAV or OBJ file.",
		invalid: "Choose a valid static PNG or PCM16 WAV within the listed limits.",
		invalidObj:
			"Choose an ASCII OBJ within the listed limits. Use v, optional vn and triangular f records. Only an initial o name, s off or s 0 and comments are also allowed.",
		objRoot: "An OBJ mesh needs a scene with a Node3D root.",
		name: "Use a valid file name. Reserved device names such as CON aren’t allowed.",
		collision: "A file or node already uses this name. Choose another name.",
		unsupported: "Use a simple Node2D or Node3D scene. OBJ meshes require a Node3D root.",
		limit: "This import exceeds a project limit. Check scene references: up to 16 PNGs (1,048,576 pixels total), 8 WAVs (524,288 bytes total) and 4 OBJs (256 KiB and 4,096 triangles total).",
		sidecar: "This asset has a native .import file. Studio can’t verify its import settings.",
		stale: "The project or preview changed. Check the files on disk before trying again.",
		expired: "This review has expired. Prepare a new review.",
		undoExpired: "Undo has expired. Finish to start a new import.",
		access: "Only the project owner can do this. Check project access.",
		failed: "Couldn’t verify the result. Check the project files before trying again.",
	},
};

const tr: typeof en = {
	open: "Varlık ekle",
	title: "Varlık ekle",
	close: "Kapat",
	folder: "Proje klasörü",
	destination: "Hedef · 2 dosya",
	assetHash: "Varlık sağlama toplamı (SHA-256)",
	scene: "Sahne",
	file: "PNG görseli veya WAV ses efekti · en fazla 128 KiB",
	file3D: "PNG görseli, WAV ses efekti veya OBJ modeli · en fazla 128 KiB",
	limits: "PNG · Hareketsiz, 8 bit, geçişsiz · her kenar 1–512 piksel",
	wavLimits: "WAV · PCM16 mono veya stereo · 8.000–48.000 Hz · en fazla 5 sn",
	objLimits: "OBJ · Tek bir statik model · Malzeme ve UV yok · En fazla 2.048 üçgen",
	objFormat:
		"En fazla 4.096 köşe ve 4.096 normal. Yüzler: pozitif indislerle v veya v//vn. En fazla 4 OBJ dosyasına başvurulabilir (toplam 256 KiB ve 4.096 üçgen).",
	stem: "Dosya adı (uzantısız)",
	nameHint: "1–60 karakter: A–Z, a–z, 0–9 veya _. Harfle veya _ ile başla.",
	position: "Sahne köküne göre yerel konum",
	axisHint: "−1.000.000 ile 1.000.000 arası · nokta veya virgülden sonra en fazla 3 basamak",
	consent:
		"İnceleme için dosyanın bir kopyası proje makinesine gönderilir. Kayıtlı kaynaklar ve projede kullanılan varlıklar orada denetlenir. Dosya yazılmaz, proje çalıştırılmaz, Agent ile hiçbir şey paylaşılmaz.",
	prepare: "Eklemeden önce incele",
	review: "İnceleme · 2 dosya",
	create: "Yeni PNG",
	createWav: "Yeni WAV",
	createObj: "Yeni OBJ",
	model: (info: ObjInfo) => model("tr", info),
	meshView: "Yerel model önizlemesi",
	meshHint: "Yerel önizleme · Betik çalışmaz. Sürükle veya ok tuşlarını kullan. Home ile sıfırla.",
	meshControls: {
		left: "Sola döndür",
		right: "Sağa döndür",
		up: "Yukarı eğ",
		down: "Aşağı eğ",
		reset: "Görünümü sıfırla",
	},
	sound: (rate: number, channels: number, frames: number) => sound("tr", rate, channels, frames),
	waveform: "Dalga biçimi",
	listen: "Dinle",
	stop: "Durdur",
	listenFailed: "Ses önizlemesi çalınamadı.",
	muted: "Ses otomatik çalınmaz. Web önizlemesinde ve testlerde oyun sesi kapalıdır. Burada yalnızca proje sahibi düşük sesle dinleyebilir.",
	update: "Güncellenecek sahne",
	bytes: (n: number) => `${n.toLocaleString("tr")} bayt`,
	diff: "Sahne değişiklikleri · önce ve sonra",
	terms: "Uyguladığında özgün dosya üst verileriyle kaydedilir ve diskteki sahne güncellenir. Açık Proje Review veya taslak güncelliğini yitirebilir. Proje çalıştırılmaz, Agent ile paylaşım yapılmaz. Değişiklikleri görmek için önizlemeyi yenile. İnceleme 3 dakika geçerlidir.",
	discard: "Önizlemeyi sil",
	apply: "İki dosyaya uygula",
	saving: "Değişiklikler kaydediliyor…",
	applied: "PNG kaydedildi ve sahneye eklendi",
	wavApplied: "WAV kaydedildi ve sahneye ses oynatıcı eklendi",
	objApplied: "OBJ kaydedildi ve sahneye model eklendi",
	undone: "Varlık silindi ve sahne önceki hâline döndü",
	applyFailed: "Ekleme işlemi doğrulanamadı",
	undoFailed: "Geri alma işlemi doğrulanamadı",
	attention: "Son ekleme işlemini kontrol et",
	refresh:
		"Başka bir varlık eklemeden veya yerleştirmeden önce önizlemeyi yenile. Bu işlem proje kodunu çalıştırır, geçici değişiklikleri sıfırlar, etkin paylaşımı sonlandırır ve tamamlanmamış Proje Review taslaklarını siler.",
	acknowledge: "Kurtarma bilgilerini not ettim",
	reload: "Önizlemeyi yenile",
	otherScene: "Bu ekleme başka bir sahneye ait. Sonucu kontrol etmek için belirtilen sahneyi yeniden aç.",
	undoTerms:
		"Projeyi açık tut. Son eklemeyi geri almak için 15 dakika içinde Varlık ekle’yi yeniden aç. Godot düzenleyicisinin oluşturabileceği .import dosyası dâhil, dosya değişiklikleri geri almayı engelleyebilir.",
	undo: "Eklemeyi geri al",
	undoEffect:
		"Geri aldığında yeni varlık silinir ve diskteki sahne önceki hâline döner. Açık Proje Review veya taslak güncelliğini yitirebilir.",
	finish: "Bitir…",
	forget:
		"Bitir, dosyaları korur ancak bu eklemeyi geri alma hakkını siler. Geri alma seçeneğini korumak için pencereyi kapat.",
	confirm: "Bitir ve geri almaktan vazgeç",
	cancel: "Vazgeç",
	warning: "Yerel uyarı · proje makinesindeki dosyaları kontrol et",
	placement: {
		title: "Varlığı sahneye yerleştir",
		asset: "Mevcut varlık",
		node: "Yeni düğüm",
		projected:
			"Bıraktığın noktaya göre sahne kökünün yerel Y = 0 düzleminde bir konum önerildi. Üç koordinatı da değiştirebilirsin.",
		consent:
			"İnceleme sırasında kayıtlı sahne ve mevcut varlık proje makinesinde denetlenir. Dosya yazılmaz, proje çalıştırılmaz, Agent ile hiçbir şey paylaşılmaz.",
		prepare: "Yerleştirmeyi incele",
		destination: "Hedef · 1 dosya",
		review: "İnceleme · 1 dosya (yalnızca sahne)",
		terms: "Uyguladığında yalnızca diskteki sahne güncellenir. Varlık değişmez. Açık Proje Review veya taslak güncelliğini yitirebilir. Proje çalıştırılmaz, Agent ile paylaşım yapılmaz. Değişiklikleri görmek için önizlemeyi yenile. İnceleme 3 dakika geçerlidir.",
		apply: "Sahneye uygula",
		applied: "Sahneye düğüm eklendi · varlık değişmedi",
		undone: "Sahne önceki hâline döndü · varlık değişmedi",
		applyFailed: "Yerleştirme işlemi doğrulanamadı",
		attention: "Son yerleştirme işlemini kontrol et",
		otherScene: "Bu yerleştirme başka bir sahneye ait. Sonucu kontrol etmek için belirtilen sahneyi yeniden aç.",
		undoTerms:
			"Projeyi açık tut. Bu yerleştirmeyi geri almak için 15 dakika içinde Varlık ekle’yi yeniden aç. Proje dosyalarındaki değişiklikler geri almayı engelleyebilir.",
		undo: "Yerleştirmeyi geri al",
		undoEffect:
			"Geri aldığında diskteki sahne önceki hâline döner. Varlık değişmez. Açık Proje Review veya taslak güncelliğini yitirebilir.",
		forget:
			"Bitir, sahnedeki değişikliği korur ancak bu yerleştirmeyi geri alma hakkını siler. Geri alma seçeneğini korumak için pencereyi kapat.",
		issues: {
			invalid: "Mevcut varlık veya konum doğrulanamadı. Proje dosyalarını ve koordinatları kontrol et.",
			name: "Bu varlık yolu yerleştirme için desteklenmiyor.",
			collision: "Sahnede çakışan bir kaynak veya düğüm var. Tekrar denemeden önce sahneyi kontrol et.",
			limit: "Bu yerleştirme bir proje sınırını aşıyor. Sahne boyutunu ve kaynak bağlantılarını kontrol et.",
			undoExpired: "Geri alma süresi doldu. Başka bir varlık eklemek veya yerleştirmek için Bitir’i seç.",
		},
	},
	issues: {
		format2D: "Desteklenmeyen dosya türü. PNG veya WAV dosyası seç.",
		format3D: "Desteklenmeyen dosya türü. PNG, WAV veya OBJ dosyası seç.",
		invalid: "Belirtilen sınırlara uygun, hareketsiz bir PNG veya PCM16 WAV seç.",
		invalidObj:
			"Belirtilen sınırlara uygun bir ASCII OBJ seç. v, isteğe bağlı vn ve üçgen f kayıtlarını kullan. Bunların dışında yalnızca başta bir o adı, s off veya s 0 ve yorumlar desteklenir.",
		objRoot: "OBJ modeli için sahne kökü Node3D olmalı.",
		name: "Geçerli bir dosya adı kullan. CON gibi ayrılmış aygıt adlarına izin verilmez.",
		collision: "Bu adı kullanan bir dosya veya düğüm var. Başka bir ad seç.",
		unsupported: "Basit bir Node2D ya da Node3D sahnesi kullan. OBJ modelleri için sahne kökü Node3D olmalı.",
		limit: "Proje sınırlarından biri aşılıyor. Sahne bağlantılarını kontrol et: en fazla 16 PNG (toplam 1.048.576 piksel), 8 WAV (toplam 524.288 bayt) ve 4 OBJ (toplam 256 KiB ve 4.096 üçgen).",
		sidecar:
			"Bu varlığın Godot tarafından oluşturulmuş bir .import dosyası var. Studio içe aktarma ayarlarını doğrulayamıyor.",
		stale: "Proje veya önizleme değişti. Tekrar denemeden önce diskteki dosyaları kontrol et.",
		expired: "İnceleme süresi doldu. Yeni bir inceleme hazırla.",
		undoExpired: "Geri alma süresi doldu. Yeni bir varlık eklemek için Bitir’i seç.",
		access: "Bu işlemi yalnızca proje sahibi yapabilir. Proje erişimini kontrol et.",
		failed: "Sonuç doğrulanamadı. Tekrar denemeden önce proje dosyalarını kontrol et.",
	},
};

export const pngCopy = { en, tr };
