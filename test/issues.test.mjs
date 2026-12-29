import assert from "node:assert/strict";
import { test } from "node:test";
import { localizeIssue } from "../roam/issues.ts";
import { createProject, libraryError } from "../roam/library.ts";
import { checkResources } from "../roam/resource-ids.ts";

test("renderer lab failures use the same UI-only error boundary", () => {
	fromTurkish("WebCodecs desteği gerekiyor.", "WebCodecs support is required.");
	fromTurkish("Yerel deney bağlantısı kapandı.", "The local experiment disconnected.");
	fromTurkish("Yerel görüntü bağlantısı kesildi.", "The local video stream disconnected.");
});

function fromTurkish(raw, english) {
	assert.equal(localizeIssue(raw, "en"), english);
	assert.equal(localizeIssue(raw, "tr"), raw);
}

test("library validation keeps the wire errors in Turkish and translates them for display", async () => {
	// Invalid names and an empty parent are rejected before any disk access.
	for (const [name, english] of [
		[" Liman", "Game names cannot start or end with a space."],
		["Gün?", 'Game names cannot contain < > : " / \\ | ? * or control characters.'],
		[".Kıyı", "Game names cannot start or end with a period."],
		["Kıyı", "Enter the full path to a folder on this device."],
	]) {
		await assert.rejects(createProject("", name, "2d"), (error) => {
			const raw = libraryError(error);
			assert.notEqual(raw, english);
			fromTurkish(raw, english);
			return true;
		});
	}
	fromTurkish(
		libraryError(new Error("private info")),
		"Could not read the folder. Check the location and access permissions.",
	);
	fromTurkish("project.godot: yinelenen alan: run/main_scene", "project.godot: duplicate field: run/main_scene");
	fromTurkish("Bu klasörde project.godot bulunamadı.", "No project.godot file was found in this folder.");
	fromTurkish(
		"Bu adla bir dosya veya klasör zaten var. Başka bir oyun adı veya üst klasör seçin.",
		"A file or folder with this name already exists. Choose a different game name or parent folder.",
	);
	fromTurkish("Sıkıştırılmış önizleme 1,5 MB sınırını aşıyor.", "The compressed preview exceeds the 1.5 MB limit.");
});

test("launch, frame, scene tree and saved trial failures use exact Studio messages", () => {
	fromTurkish("Proje kapalı.", "The project is closed.");
	fromTurkish("Oturum bulunamadı.", "Session not found.");
	fromTurkish("Godot sahne ağacı doğrulanamadı.", "Could not verify the Godot scene tree.");
	fromTurkish("WebGL bağlantısı kesildi. Sahneyi yenileyin.", "WebGL context lost. Reload the scene.");
	fromTurkish("Error: Bilinmeyen Godot kaynağı.", "Error: Unknown Godot resource.");
	fromTurkish("Godot kapandı: -1", "Godot exited with code -1.");
	fromTurkish("Test zaman aşımı.", "The test timed out.");
	for (const [raw, turkish] of [
		["Frame sharing was revoked.", "Kare paylaşımı izni kaldırıldı."],
		["Malformed test evidence.", "Test verileri geçersiz."],
		["Playtest frame unavailable.", "Oyun testi karesi alınamadı."],
		["Drive requires an observable, unmet condition.", "Hedef gözlemlenebilir olmalı ve tuşlara basmadan önce koşul henüz karşılanmamış olmalı."],
	]) {
		assert.equal(localizeIssue(raw, "tr"), turkish);
		assert.equal(localizeIssue(raw, "en"), raw);
	}
});

test("review receipts and recovery notices preserve complete Windows and POSIX paths", () => {
	fromTurkish("1 dosya", "1 file");
	fromTurkish("24 dosya", "24 files");
	fromTurkish("Önizleme süresi doldu.", "The preview expired.");
	fromTurkish("Öneri veya izin artık geçerli değil.", "The proposal or permission is no longer valid.");
	const folder = String.raw`C:\İlk dünya\2 dosya\.studio-review-r8FY3P`;
	fromTurkish(`Geçici klasörü kontrol et: ${folder}`, `Check the temporary folder: ${folder}`);
	const copy = "/tmp/Şehir/$&/.studio-review-j78ks2/original";
	fromTurkish(
		`Başka bir yazma veya disk hatası. Kurtarma kopyası: ${copy}`,
		`Concurrent write or disk error. Recovery copy: ${copy}`,
	);
	const paths = `C:\\İlk dünya\\Gökyüzü.gd → ${folder}; C:\\İlk dünya\\主.tscn → ${folder}B`;
	const raw = `Kurtarma gerekebilir. Dosyaları ve geçici klasörleri kontrol et: ${paths}`;
	const english = `Recovery may be needed. Check these files and temporary folders: ${paths}`;
	fromTurkish(raw, english);
	fromTurkish(
		`Onay veya proje izni artık geçerli değil. ${raw}`,
		`The approval or project permission is no longer valid. ${english}`,
	);
	assert.equal(localizeIssue(`Other: ${raw}`, "en"), `Other: ${raw}`);
});

test("resource errors preserve both filenames, including words that resemble message delimiters", () => {
	const owner = "Liman/Map for Two.tscn";
	const target = "Kıyı/$& for İki.tres";
	fromTurkish(
		`${owner}: desteklenmeyen veya eksik kaynak: ${target}`,
		`${owner}: unsupported or missing resource: ${target}`,
	);
	const scene = '[gd_scene uid="uid://a"]';
	const resource = '[gd_resource uid="uid://a"]';
	const ref = `[ext_resource path="res://${target}" uid="uid://b"]`;
	const issue = (content, mainUid) =>
		checkResources(
			new Map([
				[owner, content],
				[target, resource],
			]),
			owner,
			mainUid,
		).issue;
	for (const [raw, start, files] of [
		[issue(scene), "Yinelenen kaynak UID’si", [owner, target]],
		[issue("", "uid://b"), "Ana sahne için ayarlanan UID", [owner]],
		[issue("[ext_resource]"), "Şu dosyadaki ext_resource", [owner]],
		[issue(ref), "UID ile yol eşleşmiyor", [owner, target]],
	]) {
		assert.ok(raw);
		assert.equal(localizeIssue(raw, "en"), raw);
		const turkish = localizeIssue(raw, "tr");
		assert.ok(turkish.startsWith(start), turkish);
		for (const file of files) assert.ok(turkish.includes(file), turkish);
	}
});

test("diagnostics, worker-only results, malformed templates and user text pass through verbatim", () => {
	for (const raw of [
		"",
		"__proto__",
		"constructor",
		"toString",
		"res://2 dosya.gd",
		"res://Proje kapalı.",
		"Önizleme kapandı. ",
		"Godot kapandı: 0 (user)",
		"SCRIPT ERROR: Proje kapalı.",
		"Önizleme: Parse Error: res://ş.gd:12",
		"Test zaman aşımı. ERROR: user diagnostic",
		"Malformed test evidence.\nmore",
		"Wait for owner review.",
		"Not in this project snapshot.",
		"pending-owner-review",
		"ambiguous_2d",
		"project.godot: yinelenen alan: custom",
		"Geçici klasörü kontrol et: not a path",
		"Geçici klasörü kontrol et: /tmp/a\nSCRIPT ERROR: bad",
		`Geçici klasörü kontrol et: /tmp/${"x".repeat(4096)}`,
		`main.tscn: desteklenmeyen veya eksik kaynak: ${"x".repeat(111)}`,
		`${"a".repeat(226)}.tscn: desteklenmeyen veya eksik kaynak: file.png`,
		"Duplicate resource UID: a.tscn / b.tscn. ERROR.",
		"UID/path mismatch in a.tscn for b.tscn for c.tres. Match the target header or explicitly use a path-only reference.",
	]) {
		for (const lang of ["en", "tr"]) assert.equal(localizeIssue(raw, lang), raw);
	}
});
