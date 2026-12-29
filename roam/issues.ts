import type { Language } from "./language.ts";

// The review server can append a recovery warning to any of these four errors.
const bundle = new Map([
	[
		"Proje veya dosya değişti. Değişiklikleri yeniden incele.",
		"The project or file changed. Review the changes again.",
	],
	[
		"İşlem doğrulanamadı. Konumu ve dosya izinlerini kontrol et.",
		"Could not verify the operation. Check the location and file permissions.",
	],
	["Onay veya proje izni artık geçerli değil.", "The approval or project permission is no longer valid."],
	["Dosya başka bir işlemde. Tekrar dene.", "The file is in use. Try again."],
]);

// Keys are the original Studio messages, not translations of arbitrary text.
const fixed: Record<Language, ReadonlyMap<string, string>> = {
	en: new Map([
		// Library: scan, create and package.
		["Ses için Sample değil Stream oynatmayı seçin.", "Choose Stream rather than Sample playback for game audio."],
		["Sessiz ses çıkışı kullanılamıyor.", "The muted game audio backend is unavailable."],
		["PNG, WAV ve OBJ dosyaları en çok 128 KiB olabilir.", "PNG, WAV and OBJ files must not exceed 128 KiB each."],
		[
			"OBJ sınırı aşıldı: 4 dosya, toplam 256 KiB ve 4.096 üçgen.",
			"OBJ limit exceeded: 4 files, 256 KiB and 4,096 triangles in total.",
		],
		[
			"Desteklenmeyen OBJ. Malzemesiz, dokusuz tek bir model kullan: en çok 2.048 üçgen ve 128 KiB.",
			"Unsupported OBJ. Use one mesh without materials or textures, up to 2,048 triangles and 128 KiB.",
		],
		["WAV sınırı aşıldı: 8 dosya, toplam 512 KiB.", "WAV limit exceeded: 8 files, 512 KiB in total."],
		[
			"Desteklenmeyen WAV. 8–48 kHz, 16 bit PCM, mono veya stereo, en çok 5 saniye ve 128 KiB kullan.",
			"Unsupported WAV. Use 8–48 kHz, 16-bit PCM, mono or stereo, up to 5 seconds and 128 KiB.",
		],
		[
			"PNG sınırı aşıldı: 16 dosya, toplam 1.048.576 piksel.",
			"PNG limit exceeded: 16 files, 1,048,576 pixels in total.",
		],
		[
			"Desteklenmeyen PNG. En çok 512 × 512 piksel ve 128 KiB boyutunda, geçişsiz 8 bit PNG kullan.",
			"Unsupported PNG. Use a non-interlaced 8-bit PNG up to 512 × 512 pixels and 128 KiB.",
		],
		[
			"Klasör okunamadı. Konumu ve erişim izinlerini kontrol edin.",
			"Could not read the folder. Check the location and access permissions.",
		],
		["Bu cihazdaki klasörün tam yolunu girin.", "Enter the full path to a folder on this device."],
		[
			"Yerel proje klasörünü belirtin, kısayol veya üst dizin kullanmayın.",
			"Specify the local project folder without shortcuts or parent directory references.",
		],
		["Bağlantı yerine gerçek klasörü seçin.", "Select the actual folder instead of a link."],
		["Yönlendirilmiş klasör kullanılamaz.", "Redirected folders are not supported."],
		["Bağlantılı dosyalar önizlenemez.", "Linked files cannot be previewed."],
		["Önizleme boyutu aşıldı (3 MB).", "The preview exceeds the 3 MB limit."],
		["Dosyalar değişti. Projeyi yeniden açın.", "The files changed. Reopen the project."],
		["Geçersiz veya değişmiş metin dosyası.", "A text file is invalid or has changed."],
		["Desteklenmeyen project.godot bölümü.", "Unsupported section in project.godot."],
		["project.godot: yinelenen alan: config/name", "project.godot: duplicate field: config/name"],
		["project.godot: yinelenen alan: run/main_scene", "project.godot: duplicate field: run/main_scene"],
		["Ana sahne ayarı okunamadı.", "Could not read the main scene setting."],
		["Bu klasörde project.godot bulunamadı.", "No project.godot file was found in this folder."],
		["Godot 4 projesi gerekli.", "A Godot 4 project is required."],
		[
			"Autoload veya .NET içeren projeler henüz desteklenmiyor.",
			"Projects that use Autoload or .NET are not yet supported.",
		],
		["Klasör ağacı çok derin.", "Folders are nested too deeply."],
		["Bağlantılı klasör açılamaz.", "Linked folders cannot be opened."],
		[
			"Bu sürüm küçük projeleri destekliyor (en çok 2048 giriş).",
			"This version supports small projects (up to 2,048 entries).",
		],
		["Bağlantı veya ayrılmış __studio yolu bulundu.", "Found a link or the reserved __studio path."],
		["Desteklenmeyen dosya adı.", "Unsupported file name."],
		["Kaynak yolu çok uzun.", "The resource path is too long."],
		[
			"Bu önizleme yalnız metin tabanlı Godot 4 / GDScript projelerini destekliyor.",
			"This preview only supports text-based Godot 4 projects using GDScript.",
		],
		["Önizleme en çok 512 kaynak dosyasını destekler.", "The preview supports up to 512 resource files."],
		["Açılabilir .tscn sahnesi bulunamadı.", "No .tscn scenes are available to open."],
		["Ana sahne UID’si birden çok sahneye ait.", "More than one scene has the main scene UID."],
		[
			"Ana sahne UID’si bulunamadı. Projeyi Godot’ta düzeltin.",
			"Main scene UID not found. Fix the project in Godot.",
		],
		["Geçersiz sahne dosyası.", "Invalid scene file."],
		["Oyun adı 1–64 karakter olmalıdır.", "Game names must be 1–64 characters long."],
		["Oyun adının başında veya sonunda boşluk bırakmayın.", "Game names cannot start or end with a space."],
		["Oyun adı noktayla başlayamaz veya bitemez.", "Game names cannot start or end with a period."],
		[
			"Bu ad sistem veya Godot için ayrılmış. Başka bir oyun adı seçin.",
			"This name is reserved by the system or Godot. Choose a different game name.",
		],
		[
			'Oyun adında < > : " / \\ | ? * ve denetim karakterleri kullanılamaz.',
			'Game names cannot contain < > : " / \\ | ? * or control characters.',
		],
		["Bir proje türü seçin (2D veya 3D).", "Choose a project type (2D or 3D)."],
		["2D veya 3D seçin.", "Choose 2D or 3D."],
		[
			"Yeni oyun için başka bir Godot projesinin dışında bir konum seçin.",
			"Choose a location outside any other Godot project for the new game.",
		],
		[
			"Bu adla bir dosya veya klasör zaten var. Başka bir oyun adı veya üst klasör seçin.",
			"A file or folder with this name already exists. Choose a different game name or parent folder.",
		],
		["Klasör değişti. Oluşturma durduruldu.", "The folder changed. Game creation stopped."],
		["Geçersiz kaynak.", "Invalid resource."],
		["Sıkıştırılmış önizleme 1,5 MB sınırını aşıyor.", "The compressed preview exceeds the 1.5 MB limit."],
		[
			"Sahne bu projeye ait değil. Listeyi yenileyin.",
			"This scene does not belong to the project. Refresh the list.",
		],

		// Project Review, single-file Review and undo.
		...bundle,
		["Öneri veya izin artık geçerli değil.", "The proposal or permission is no longer valid."],
		[
			"Dosya veya sahne değişti. Üzerine yazılmadı. Sahneyi yeniden aç.",
			"The file or scene changed. Nothing was overwritten. Reopen the scene.",
		],
		["Onay veya kaynak izni artık geçerli değil.", "The approval or source permission is no longer valid."],
		["Önizleme şu anda kullanılamıyor.", "The preview is currently unavailable."],
		["Açılış izni bulunamadı. Sahneyi yeniden aç.", "Launch permission not found. Reopen the scene."],
		[
			"Proje okunamadı. Geçerli UTF-8 metin veya desteklenen PNG/WAV/OBJ, bağlantısız dosyalar, dosya başına 128 KiB ve toplam 3 MiB sınırları gerekli.",
			"Could not read the project. Use valid UTF-8 text or supported PNG/WAV/OBJ files without links, up to 128 KiB per file and 3 MiB in total.",
		],
		["Önizleme süresi doldu.", "The preview expired."],
		["Paketlenemeyen bağımlılık var. Kaynakları kontrol et.", "Could not package a dependency. Check the resources."],

		// Launch, scene tree and frame bootstrap failures.
		["Proje kapalı.", "The project is closed."],
		["Proje hazırlanamadı.", "Could not prepare the project."],
		["Sahne yüklenemedi.", "Could not load the scene."],
		["Oturum bulunamadı.", "Session not found."],
		["Sahneye erişilemedi.", "Could not access the scene."],
		["Godot motoru yüklenemedi.", "Could not load the Godot engine."],
		[
			"Relay Point dosyaları indirilemedi. Bağlantını kontrol edip tekrar dene.",
			"Could not download Relay Point. Check your connection and try again.",
		],
		[
			"WebAssembly başlatılamadı. Relay Point’i güncel bir tarayıcıda açmayı dene.",
			"WebAssembly could not start. Try opening Relay Point in an up-to-date browser.",
		],
		["Relay Point başlatılamadı. Tekrar dene.", "Could not start Relay Point. Try again."],
		["Godot yükleyicisi açılamadı. Sayfayı yenile.", "The Godot loader could not start. Refresh the page."],
		[
			"WebGL 2 kullanılamıyor. Donanım hızlandırmalı bir tarayıcıda açmayı dene.",
			"WebGL 2 is unavailable. Try a browser with hardware acceleration enabled.",
		],
		[
			"Relay Point zaman aşımına uğradı. Bağlantını kontrol edip tekrar dene.",
			"Relay Point timed out. Check your connection and try again.",
		],
		[
			"Relay Point yükleyicisi yanıt vermedi. Sayfayı yenile.",
			"The Relay Point loader did not respond. Refresh the page.",
		],
		["Godot sahnesine erişilemedi.", "Could not access the Godot scene."],
		[
			"Motor yanıt vermedi. WebGL 2 ve sahne dosyalarını kontrol edin.",
			"The engine did not respond. Check WebGL 2 and the scene files.",
		],
		[
			"Sahne ağacı kaydı geçersiz veya bu sürümün sınırlarını aşıyor.",
			"The scene tree entry is invalid or exceeds the limits of this version.",
		],
		["Godot sahne ağacı doğrulanamadı.", "Could not verify the Godot scene tree."],
		["WebCodecs desteği gerekiyor.", "WebCodecs support is required."],
		["Yerel deney bağlantısı kapandı.", "The local experiment disconnected."],
		["Yerel görüntü bağlantısı kesildi.", "The local video stream disconnected."],
		["WebGL bağlantısı kesildi.", "WebGL context lost."],
		["WebGL bağlantısı kesildi. Sahneyi yenileyin.", "WebGL context lost. Reload the scene."],
		["Önizleme kapandı.", "The preview closed."],
		["Bu kaynak önizlemede kullanılamıyor.", "This resource is unavailable in the preview."],
		["Error: Bu kaynak önizlemede kullanılamıyor.", "Error: This resource is unavailable in the preview."],
		["Bilinmeyen Godot kaynağı.", "Unknown Godot resource."],
		["Error: Bilinmeyen Godot kaynağı.", "Error: Unknown Godot resource."],

		// TrialRunner saves these messages in the report, independent of the UI language.
		["Geçersiz veya beklenmeyen oyun görüntüsü.", "Invalid or unexpected game frame."],
		["İstenen oyun görüntüsü alınamadı.", "Could not capture the requested game frame."],
		["Geçersiz test gözlemi.", "Invalid test observation."],
		["Test sekmesi arka plana alındı.", "The test tab moved to the background."],
		["Test için Studio görünür olmalı.", "Studio must be visible during the test."],
		["Test zaman aşımı.", "The test timed out."],
		["Test başlatılamadı.", "Could not start the test."],
	]),
	tr: new Map([
		["Godot Studio: sign in to play", "Godot Studio: Oynamak için giriş yap"],
		["Sign in required", "Giriş yapman gerekiyor"],
		["Session already has a shared frame", "Bu oturumda zaten paylaşılan bir kare var"],
		["Too many shared frames", "Çok fazla kare paylaşılıyor"],
		["Invalid Godot frame", "Geçersiz Godot karesi"],
		["Invalid Godot launch", "Geçersiz Godot açılışı"],
		["Cancelled frame share", "Kare paylaşımı iptal edildi"],
		["No complete Godot report within the time limit.", "Süre dolmadan Godot’tan eksiksiz bir rapor alınamadı."],
		["Frame sharing was revoked.", "Kare paylaşımı izni kaldırıldı."],
		["Invalid playtest picture.", "Geçersiz oyun testi görüntüsü."],
		["Incomplete test.", "Test tamamlanmadı."],
		["Malformed test evidence.", "Test verileri geçersiz."],
		[
			"Draft could not be packaged. Check scene dependencies and size.",
			"Taslak paketlenemedi. Sahne bağımlılıklarını ve boyutunu kontrol et.",
		],
		[
			"Drive requires an observable, unmet condition.",
			"Hedef gözlemlenebilir olmalı ve tuşlara basmadan önce koşul henüz karşılanmamış olmalı.",
		],
		["Unsupported playtest steps.", "Desteklenmeyen oyun testi adımları."],
		["Unsupported playtest frames.", "Desteklenmeyen oyun testi kareleri."],
		["Click outside the game viewport.", "Tıklama oyun alanının dışında."],
		["Playtest frame unavailable.", "Oyun testi karesi alınamadı."],
	]),
};

// Only match the bounded templates emitted by library.ts and resource-ids.ts.
// Treat every captured path as opaque text, even if it contains another message.
const resource = /^(?![./])[^<>:"|?*\\]+\.(?:tscn|tres)$/i;
const packed = /^(?![./])[^<>:"|?*\\]+\.(?:tscn|tres|gd|gdshader(?:inc)?|png|wav|obj)$/i;
function uidIssue(value: string) {
	const duplicate = /^Duplicate resource UID: (.{1,230}) \/ (.{1,230})\.$/.exec(value);
	if (duplicate && resource.test(duplicate[1]) && resource.test(duplicate[2]))
		return `Yinelenen kaynak UID’si: ${duplicate[1]} / ${duplicate[2]}.`;
	const main = /^Preserve the configured main scene UID in (.{1,230})\.$/.exec(value);
	if (main && resource.test(main[1]) && main[1].endsWith(".tscn"))
		return `Ana sahne için ayarlanan UID’yi şu dosyada koru: ${main[1]}.`;
	const header = /^Unsupported ext_resource path or UID in (.{1,230})\. Use one plain header per line\.$/.exec(value);
	if (header && resource.test(header[1]))
		return `Şu dosyadaki ext_resource yolu veya UID’si desteklenmiyor: ${header[1]}. Her satırda tek bir sade başlık kullan.`;
	const pair =
		/^UID\/path mismatch in (.{1,465})\. Match the target header or explicitly use a path-only reference\.$/.exec(
			value,
		)?.[1];
	if (!pair) return value;
	// " for " can occur in either filename. Don't guess if the boundary is ambiguous.
	let result: string | undefined;
	for (const separator of pair.matchAll(/ for /g)) {
		const owner = pair.slice(0, separator.index);
		const target = pair.slice(separator.index + separator[0].length);
		if (owner.length > 230 || target.length > 230 || !resource.test(owner) || !packed.test(target)) continue;
		if (result) return value;
		result = `UID ile yol eşleşmiyor: ${owner} → ${target}. Hedefin başlığındaki UID’yi kullan veya yalnızca yola başvur.`;
	}
	return result ?? value;
}

const backup = "Başka bir yazma veya disk hatası. Kurtarma kopyası: ";
const temporary = "Geçici klasörü kontrol et: ";
const recovery = "Kurtarma gerekebilir. Dosyaları ve geçici klasörleri kontrol et: ";
const absolute = /^(?:[A-Za-z]:[\\/]|\/)./;
function reviewWarning(value: string) {
	if (value.startsWith(backup) && value.length <= 4096 && absolute.test(value.slice(backup.length)))
		return `Concurrent write or disk error. Recovery copy: ${value.slice(backup.length)}`;
	if (value.startsWith(temporary) && value.length <= 4096 && absolute.test(value.slice(temporary.length)))
		return `Check the temporary folder: ${value.slice(temporary.length)}`;
	const at = value.indexOf(recovery);
	if (at < 0) return value;
	const cause = at === 0 ? "" : bundle.get(value.slice(0, at - 1));
	const paths = value.slice(at + recovery.length);
	if (cause === undefined || (at > 0 && value[at - 1] !== " ")) return value;
	if (!/^(?:[A-Za-z]:[\\/]|\/).{1,4096} → (?:[A-Za-z]:[\\/]|\/)./.test(paths)) return value;
	return `${cause ? `${cause} ` : ""}Recovery may be needed. Check these files and temporary folders: ${paths}`;
}

// Render only. Never rewrite stored errors, diagnostics, worker results or paths.
export function localizeIssue(value: string, lang: Language): string {
	// Allow a full 24-file recovery list, but never scan multiline diagnostics.
	if (value.length > 65_536 || /[\p{Cc}\u2028\u2029]/u.test(value)) return value;
	const known = fixed[lang].get(value);
	if (known) return known;
	if (lang === "tr") return uidIssue(value);
	const count = /^([0-9]+) dosya$/.exec(value);
	if (count) return `${count[1]} ${count[1] === "1" ? "file" : "files"}`;
	const exit = /^Godot kapandı: (-?\d{1,10})$/.exec(value);
	if (exit) return `Godot exited with code ${exit[1]}.`;
	const missing = /^([^:]{1,230}): desteklenmeyen veya eksik kaynak: (.{1,110})$/.exec(value);
	if (missing && packed.test(missing[1])) return `${missing[1]}: unsupported or missing resource: ${missing[2]}`;
	return reviewWarning(value);
}
