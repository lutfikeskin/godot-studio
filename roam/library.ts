import { lstat, mkdir, open, opendir, realpath, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, normalize, parse, relative, sep } from "node:path";
import { pack } from "./archive.ts";
import { validateObj } from "./obj.ts";
import { mountMesh } from "./obj-mesh.ts";
import { validatePng } from "./png.ts";
import { mountTexture } from "./png-texture.ts";
import { checkResources, headerUid, references, resourceKey, uidIdentity } from "./resource-ids.ts";
import { scriptDependencies } from "./script-paths.ts";
import { starter } from "./starters.ts";
import { validateWav } from "./wav.ts";
import { mountStream } from "./wav-stream.ts";

const MAX_FILES = 512,
	MAX_BYTES = 3 * 1024 * 1024;
export const isPng = (key: string) => /\.png$/i.test(key);
export const isWav = (key: string) => /\.wav$/i.test(key);
export const isObj = (key: string) => /\.obj$/i.test(key);
const isMedia = (key: string) => isPng(key) || isWav(key) || isObj(key);
const extension = /\.(tscn|gd|tres|gdshader|gdshaderinc)$/i;
const bad = /[\p{Cc}<>:"|?*\\/\u202a-\u202e\u2066-\u2069]/u;
const systemName = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;
const simple = (name: string) =>
	!!name && name.length <= 180 && !bad.test(name) && !systemName.test(name) && !/[. ]$/.test(name);
function fail(message: string): never {
	throw new ProjectError(message);
}
class ProjectError extends Error {}
export function libraryError(err: unknown) {
	return err instanceof ProjectError ? err.message : "Klasör okunamadı. Konumu ve erişim izinlerini kontrol edin.";
}
async function folderAt(input: string) {
	let value = input.trim();
	if (value === "~" || /^~[\\/]/.test(value)) value = homedir() + value.slice(1);
	if (
		!isAbsolute(value) ||
		/^[\\/]{2}|[\p{Cc}]/u.test(value) ||
		(process.platform === "win32" && !/^[a-z]:[\\/]/i.test(value))
	)
		fail("Bu cihazdaki klasörün tam yolunu girin.");
	if (basename(value) === "project.godot") value = dirname(value);
	const root = parse(value).root;
	const parts = value
		.slice(root.length)
		.split(sep === "\\" ? /[\\/]/ : "/")
		.filter(Boolean);
	if (!parts.length || !parts.every(simple))
		fail("Yerel proje klasörünü belirtin, kısayol veya üst dizin kullanmayın.");
	let current = root;
	for (const part of parts) {
		current = join(current, part);
		const st = await lstat(current);
		if (st.isSymbolicLink() || !st.isDirectory()) fail("Bağlantı yerine gerçek klasörü seçin.");
	}
	const canonical = await realpath(current);
	if (relative(canonical, current) !== "") fail("Yönlendirilmiş klasör kullanılamaz.");
	return normalize(canonical);
}
async function exists(path: string) {
	try {
		await lstat(path);
		return true;
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw e;
	}
}
export async function textFile(folder: string, name: string, budget: number) {
	const bytes = await binaryFile(folder, name, budget);
	if (bytes.includes(0)) fail("Geçersiz veya değişmiş metin dosyası.");
	return bytes;
}
export async function binaryFile(folder: string, name: string, budget: number) {
	const path = join(folder, name);
	const before = await lstat(path);
	if (!before.isFile() || before.nlink !== 1 || relative(path, await realpath(path)) !== "")
		fail("Bağlantılı dosyalar önizlenemez.");
	if (before.size > 131072 && isMedia(name)) fail("PNG, WAV ve OBJ dosyaları en çok 128 KiB olabilir.");
	if (before.size > budget) fail("Önizleme boyutu aşıldı (3 MB).");
	const file = await open(path, "r");
	try {
		const st = await file.stat();
		if (!st.isFile() || st.nlink !== 1 || st.ino !== before.ino || st.dev !== before.dev || st.size !== before.size)
			fail("Dosyalar değişti. Projeyi yeniden açın.");
		const buffer = Buffer.alloc(st.size + 1);
		let total = 0;
		while (total < buffer.length) {
			const { bytesRead } = await file.read(buffer, total, buffer.length - total, null);
			if (!bytesRead) break;
			total += bytesRead;
		}
		const end = await file.stat();
		if (
			total !== st.size ||
			end.nlink !== 1 ||
			end.size !== st.size ||
			end.mtimeMs !== st.mtimeMs ||
			relative(path, await realpath(path)) !== ""
		)
			fail("Dosyalar değişti. Projeyi yeniden açın.");
		return buffer.subarray(0, total);
	} finally {
		await file.close();
	}
}
// This is intentionally not a .godot interpreter. Stop at every section
// boundary (including indented and commented headers), even an unknown one.
function sections(text: string) {
	const result = new Map<string, string[]>();
	let current: string[] = [];
	result.set("", current);
	for (const line of text.split(/\r\n?|\n/)) {
		const trimmed = line.trimStart();
		if (trimmed.startsWith("[")) {
			const match = /^\[([^\]]+)\]\s*(?:;.*)?$/.exec(trimmed);
			if (!match || !match[1].trim() || result.has(match[1].trim())) fail("Desteklenmeyen project.godot bölümü.");
			current = [];
			result.set(match[1].trim(), current);
		} else if (!trimmed.startsWith(";")) current.push(line);
	}
	return result;
}
function field(config: string, name: string) {
	const values = config.split(/\r?\n/).filter((line) => line.includes("=") && line.split("=", 1)[0].trim() === name);
	if (values.length > 1) fail(`project.godot: yinelenen alan: ${name}`);
	const line = values[0];
	if (!line) return "";
	const raw = /^\s*("(?:[^"\\]|\\.)*")\s*(?:;.*)?$/.exec(line.slice(line.indexOf("=") + 1))?.[1];
	if (!raw && name === "run/main_scene") fail("Ana sahne ayarı okunamadı.");
	try {
		const val: unknown = JSON.parse(raw ?? "");
		return typeof val === "string" ? val : "";
	} catch {
		if (name === "run/main_scene") fail("Ana sahne ayarı okunamadı.");
		return "";
	}
}
export async function readProject(
	input: string,
	staging?: ReadonlySet<string>,
	expectedRoot?: string,
	allowedSources?: ReadonlyMap<string, unknown>,
) {
	const folder = await folderAt(input);
	const root = await lstat(folder, { bigint: true });
	if (!root.isDirectory() || root.ino === 0n) fail("Bağlantılı klasör açılamaz.");
	const rootId = `${root.dev}:${root.ino}`;
	if (expectedRoot !== undefined && rootId !== expectedRoot) fail("Dosyalar değişti. Projeyi yeniden açın.");
	if (!(await exists(join(folder, "project.godot")))) fail("Bu klasörde project.godot bulunamadı.");
	const settings = await textFile(folder, "project.godot", 131072);
	const config = sections(settings.toString("utf8"));
	const app = config.get("application")?.join("\n");
	if (!config.get("")?.some((line) => /^\s*config_version\s*=\s*5\s*$/.test(line)) || app === undefined)
		fail("Godot 4 projesi gerekli.");
	if (config.has("autoload") || config.has("dotnet")) fail("Autoload veya .NET içeren projeler henüz desteklenmiyor.");
	const name = field(app, "config/name");
	const files: string[] = [];
	const images: string[] = [];
	const sounds: string[] = [];
	const models: string[] = [];
	let count = 0;
	async function walk(prefix: string, depth: number) {
		if (depth > 12) fail("Klasör ağacı çok derin.");
		const path = join(folder, prefix);
		if (relative(path, await realpath(path)) !== "" || (await lstat(path)).isSymbolicLink())
			fail("Bağlantılı klasör açılamaz.");
		if (prefix && ((await exists(join(path, "project.godot"))) || (await exists(join(path, ".gdignore"))))) return;
		for await (const entry of await opendir(path)) {
			// Ignore only this transaction's own hidden staging directories.
			if (entry.name.startsWith(".studio-review-") && entry.isDirectory() && staging?.has(join(path, entry.name)))
				continue;
			if (++count > 2048) fail("Bu sürüm küçük projeleri destekliyor (en çok 2048 giriş).");
			const key = entry.name;
			if (key.startsWith(".") || ["addons", "node_modules", "build", "dist"].includes(key)) continue;
			if (key.toLowerCase() === "__studio" || entry.isSymbolicLink())
				fail("Bağlantı veya ayrılmış __studio yolu bulundu.");
			if (!simple(key)) fail("Desteklenmeyen dosya adı.");
			const name = prefix + key;
			if (name.length > 230) fail("Kaynak yolu çok uzun.");
			if (entry.isDirectory()) await walk(`${name}/`, depth + 1);
			else if (/\.(cs|gdextension|scn|res)$/i.test(key))
				fail("Bu önizleme yalnız metin tabanlı Godot 4 / GDScript projelerini destekliyor.");
			else if (extension.test(name) && entry.isFile()) files.push(name);
			else if (isPng(name) && entry.isFile()) images.push(name);
			else if (isWav(name) && entry.isFile()) sounds.push(name);
			else if (isObj(name) && entry.isFile()) models.push(name);
			if (files.length > MAX_FILES) fail("Önizleme en çok 512 kaynak dosyasını destekler.");
		}
	}
	await walk("", 0);
	const scenes = files.filter((f) => f.endsWith(".tscn")).sort();
	if (!scenes.length) fail("Açılabilir .tscn sahnesi bulunamadı.");
	const main = field(app, "run/main_scene");
	const mainUid = main.startsWith("uid://") ? main : undefined;
	let preferred = main.replace(/^res:\/\//, "");
	// Renewal must reject new sources before UID lookup opens any scene headers.
	if (allowedSources && files.some((key) => !allowedSources.has(key))) throw Error();
	if (mainUid) {
		let match: string | undefined;
		const expected = uidIdentity(mainUid);
		for (const s of scenes) {
			const header = headerUid(await openHeader(folder, s));
			if (!header || uidIdentity(header) !== expected) continue;
			if (match) fail("Ana sahne UID’si birden çok sahneye ait.");
			match = s;
		}
		if (!match) fail("Ana sahne UID’si bulunamadı. Projeyi Godot’ta düzeltin.");
		preferred = match;
	}
	return {
		info: {
			folder,
			name:
				name.trim() && !/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(name)
					? name.slice(0, 80)
					: basename(folder),
			scenes,
			main: scenes.includes(preferred) ? preferred : scenes[0],
		},
		config,
		rootId,
		settings,
		mainUid,
		entries: count,
		sounds,
		models,
		images,
		files,
	};
}
async function openHeader(folder: string, path: string) {
	const full = join(folder, path);
	const st = await lstat(full);
	if (relative(full, await realpath(full)) !== "" || !st.isFile() || st.nlink !== 1 || st.size > MAX_BYTES)
		fail("Geçersiz sahne dosyası.");
	const fd = await open(full, "r");
	try {
		const opened = await fd.stat();
		if (
			!opened.isFile() ||
			opened.dev !== st.dev ||
			opened.ino !== st.ino ||
			opened.nlink !== 1 ||
			opened.size !== st.size
		)
			fail("Dosyalar değişti. Projeyi yeniden açın.");
		const b = Buffer.alloc(4096);
		const { bytesRead } = await fd.read(b, 0, b.length, 0);
		return b.toString("utf8", 0, bytesRead);
	} finally {
		await fd.close();
	}
}
export async function createProject(parent: string, name: string, kind: string) {
	if (!name || name.length > 64) fail("Oyun adı 1–64 karakter olmalıdır.");
	if (name.trim() !== name) fail("Oyun adının başında veya sonunda boşluk bırakmayın.");
	if (name.startsWith(".") || name.endsWith(".")) fail("Oyun adı noktayla başlayamaz veya bitemez.");
	if (systemName.test(name) || name.toLowerCase() === "project.godot")
		fail("Bu ad sistem veya Godot için ayrılmış. Başka bir oyun adı seçin.");
	if (!simple(name)) fail('Oyun adında < > : " / \\ | ? * ve denetim karakterleri kullanılamaz.');
	if (!["2d", "3d", "b2", "b3"].includes(kind)) fail("Bir proje türü seçin (2D veya 3D).");
	const base = await folderAt(parent);
	for (let at = base; at !== dirname(at); at = dirname(at)) {
		if (await exists(join(at, "project.godot")))
			fail("Yeni oyun için başka bir Godot projesinin dışında bir konum seçin.");
	}
	const folder = join(base, name);
	const files = starter(name, kind);
	try {
		await mkdir(folder, { recursive: false });
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "EEXIST")
			fail("Bu adla bir dosya veya klasör zaten var. Başka bir oyun adı veya üst klasör seçin.");
		throw e;
	}
	for (const [key, value] of Object.entries(files)) {
		if ((await folderAt(folder)) !== folder) fail("Klasör değişti. Oluşturma durduruldu.");
		await writeFile(join(folder, key), value, { flag: "wx" });
	}
	return (await readProject(folder)).info;
}
// Only literal resource paths are resolvable without running the editor.
// A match only requests a key in the previously scanned allowlist; never
// pass a project-provided dependency string directly to the file system.
export function* dependencies(path: string, input: string) {
	// Ignore a leading BOM only for discovery; package, hash and edit the
	// original bytes, including the marker and authored line endings.
	const source = input.replace(/^\uFEFF/, "");
	const resolveKey = (raw: string) => resourceKey(path, raw);
	if (/\.(tscn|tres)$/i.test(path)) {
		for (const { key } of references(path, source)) if (key) yield key;
	} else if (/\.gd$/i.test(path)) {
		yield* scriptDependencies(path, source);
	} else if (/\.gdshader(inc)?$/i.test(path)) {
		// Do not scan commented-out shader dependencies or treat binary media
		// as an include. Preserve quoted paths (including the res:// prefix).
		const code = source.replace(/"[^"\r\n]*"|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (token) =>
			token.startsWith('"') ? token : token.replace(/[^\r\n]/g, " "),
		);
		for (const match of code.matchAll(/^[ \t]*#include\s+"([^"\r\n]+)"/gm)) {
			const dep = resolveKey(match[1]);
			if (!isMedia(dep)) yield dep;
		}
	}
}
// Callers must also match an exact, previously packaged script. Do not
// resolve a path supplied by the engine, owner UI or an agent on disk.
export async function packedScript(folder: string, key: string, limit: number) {
	const p = await readProject(folder);
	if (p.info.folder !== folder || !p.files.includes(key) || !key.endsWith(".gd")) fail("Geçersiz kaynak.");
	return textFile(folder, key, limit);
}
export function previewSize(config: Map<string, string[]>) {
	const size = (axis: string, d: number) => {
		const n = Number(
			(config.get("display") ?? []).find((l) => l.startsWith(`window/size/viewport_${axis}=`))?.split("=")[1],
		);
		return Number.isInteger(n) && n >= 64 && n <= 4096 ? n : d;
	};
	return { width: size("width", 1152), height: size("height", 648) };
}
// Decode only referenced assets, never a .godot cache or a project's
// importer settings. Raw bytes remain separate from all UTF-8 sources.
function textures(images: ReadonlyMap<string, Buffer>, web?: Map<string, Buffer>) {
	if (images.size > 16) fail("PNG sınırı aşıldı: 16 dosya, toplam 1.048.576 piksel.");
	let pixels = 0;
	for (const [key, data] of images) {
		try {
			if (!isPng(key)) throw Error();
			const texture = validatePng(data);
			pixels += texture.width * texture.height;
			if (pixels > 1048576) fail("PNG sınırı aşıldı: 16 dosya, toplam 1.048.576 piksel.");
			if (web) mountTexture(web, key, texture);
		} catch (error) {
			if (error instanceof ProjectError) throw error;
			fail("Desteklenmeyen PNG. En çok 512 × 512 piksel ve 128 KiB boyutunda, geçişsiz 8 bit PNG kullan.");
		}
	}
}
export function validateTextures(images: ReadonlyMap<string, Buffer>) {
	textures(images);
}
const wavLimit = "WAV sınırı aşıldı: 8 dosya, toplam 512 KiB.";
export function validateSounds(sounds: ReadonlyMap<string, Buffer>, web?: Map<string, Buffer>) {
	let remaining = 524288;
	if (sounds.size > 8) fail(wavLimit);
	for (const [key, bytes] of sounds) {
		remaining -= bytes.length;
		if (remaining < 0) fail(wavLimit);
		try {
			if (!isWav(key)) throw Error();
			const wav = validateWav(bytes);
			if (web) mountStream(web, key, wav);
		} catch {
			fail("Desteklenmeyen WAV. 8–48 kHz, 16 bit PCM, mono veya stereo, en çok 5 saniye ve 128 KiB kullan.");
		}
	}
}
const objLimit = "OBJ sınırı aşıldı: 4 dosya, toplam 256 KiB ve 4.096 üçgen.";
export function validateModels(models: ReadonlyMap<string, Buffer>, web?: Map<string, Buffer>) {
	if (models.size > 4) fail(objLimit);
	let bytes = 0,
		triangles = 0;
	for (const [key, data] of models) {
		bytes += data.length;
		if (bytes > 262144) fail(objLimit);
		try {
			if (!isObj(key)) throw Error();
			const model = validateObj(data);
			triangles += model.info.triangles;
			if (triangles > 4096) fail(objLimit);
			if (web) mountMesh(web, key, model);
		} catch (error) {
			if (error instanceof ProjectError) throw error;
			fail("Desteklenmeyen OBJ. Malzemesiz, dokusuz tek bir model kullan: en çok 2.048 üçgen ve 128 KiB.");
		}
	}
}
export function mountWeb(
	files: Map<string, Buffer>,
	scene: string,
	config: Map<string, string[]>,
	bridge: ReadonlyMap<string, Buffer>,
	entry: "lens" | "playtest",
	images: ReadonlyMap<string, Buffer> = new Map(),
	sounds: ReadonlyMap<string, Buffer> = new Map(),
	models: ReadonlyMap<string, Buffer> = new Map(),
) {
	// No editor plugins, native imports, credentials, URL settings or other project
	// configuration in the preview. Only the display size, stretch and input map.
	const { width, height } = previewSize(config);
	const input = (config.get("input") ?? []).join("\n");
	const preview = [
		"config_version=5",
		"[application]",
		'config/name="Studio Preview"',
		`run/main_scene=${JSON.stringify(`res://${scene}`)}`,
		"[display]",
		`window/size/viewport_width=${width}`,
		`window/size/viewport_height=${height}`,
		'window/stretch/mode="canvas_items"',
		'window/stretch/aspect="keep"',
		"[rendering]",
		'renderer/rendering_method="gl_compatibility"',
		// Drive stream playback through Godot's mixer, not browser sample
		// nodes; the isolated host discards the resulting PCM without output.
		...(sounds.size ? ["[audio]", "general/default_playback_type.web=0", "driver/mix_rate.web=44100"] : []),
		"[autoload]",
		`StudioLens="*res://__studio/${entry}.gd"`,
		"[input]",
		input,
	].join("\n");
	files.set("project.godot", Buffer.from(preview));
	files.set(".godot/global_script_class_cache.cfg", Buffer.from("list=Array[Dictionary]([])\n"));
	for (const [key, data] of bridge) files.set(`__studio/${key}`, data);
	const web = images.size || sounds.size || models.size ? new Map(files) : files;
	textures(images, web);
	validateSounds(sounds, web);
	validateModels(models, web);
	const body = pack(web);
	if (body.length > 1_500_000) fail("Sıkıştırılmış önizleme 1,5 MB sınırını aşıyor.");
	return body;
}
export async function projectPack(
	folder: string,
	scene: string,
	bridge: ReadonlyMap<string, Buffer>,
	onPacked?: (
		canonical: string,
		files: ReadonlyMap<string, Buffer>,
		project: Awaited<ReturnType<typeof readProject>>,
	) => void,
	// Owner-only preflight. The reviewed bytes are already in memory; a
	// placement reuses an existing dependency without consuming a new entry.
	draft?: { source: Buffer; key: string; media: Buffer; existing?: boolean },
	expectedRoot?: string,
) {
	const p = await readProject(folder, undefined, expectedRoot);
	if (!p.info.scenes.includes(scene)) fail("Sahne bu projeye ait değil. Listeyi yenileyin.");
	// Keep the project's hard file/size/link limits. Don't give the preview
	// unrelated scripts, or make an unrelated missing import block this scene.
	let sizeLeft = MAX_BYTES;
	const sizes = new Map<string, number>();
	for (const key of p.files) {
		const stat = await lstat(join(p.info.folder, key));
		if (!stat.isFile() || stat.nlink !== 1) fail("Bağlantılı dosyalar önizlenemez.");
		const expected = draft && key === scene ? draft.source.length : stat.size;
		sizes.set(key, expected);
		sizeLeft -= expected;
		if (sizeLeft < 0) fail("Önizleme boyutu aşıldı (3 MB).");
	}
	const allowed = new Set(p.files);
	const mediaKeys = new Set([...p.images, ...p.sounds, ...p.models]);
	if (draft) {
		if (!isMedia(draft.key) || mediaKeys.has(draft.key) !== !!draft.existing)
			fail("Dosyalar değişti. Projeyi yeniden açın.");
		if (!draft.existing && p.entries >= 2048) fail("Bu sürüm küçük projeleri destekliyor (en çok 2048 giriş).");
		mediaKeys.add(draft.key);
	}
	const images = new Map<string, Buffer>();
	const sounds = new Map<string, Buffer>();
	const models = new Map<string, Buffer>();
	const files = new Map<string, Buffer>();
	const requested = new Set([scene]);
	let budget = MAX_BYTES;
	// Set iteration includes new entries, but never follows cycles twice.
	for (const path of requested) {
		if (mediaKeys.has(path)) {
			const wav = isWav(path);
			const model = isObj(path);
			if (model && models.size >= 4) fail(objLimit);
			if (wav && sounds.size >= 8) fail(wavLimit);
			if (!wav && !model && images.size >= 16) fail("PNG sınırı aşıldı: 16 dosya, toplam 1.048.576 piksel.");
			if (p.files.length + images.size + sounds.size + models.size >= MAX_FILES)
				fail("Önizleme en çok 512 kaynak dosyasını destekler.");
			const bytes = draft && path === draft.key ? draft.media : await binaryFile(p.info.folder, path, 131072);
			sizeLeft -= bytes.length;
			budget -= bytes.length;
			if (sizeLeft < 0 || budget < 0) fail("Önizleme boyutu aşıldı (3 MB).");
			(model ? models : wav ? sounds : images).set(path, bytes);
			continue;
		}
		const data = draft && path === scene ? draft.source : await textFile(p.info.folder, path, budget);
		if (data.length !== sizes.get(path)) fail("Dosyalar değişti. Projeyi yeniden açın.");
		budget -= data.length;
		if (budget < 0) fail("Önizleme boyutu aşıldı (3 MB).");
		files.set(path, data);
		for (const dep of dependencies(path, data.toString("utf8"))) {
			if (!allowed.has(dep) && !mediaKeys.has(dep))
				fail(`${path}: desteklenmeyen veya eksik kaynak: ${dep.slice(0, 110)}`);
			requested.add(dep);
		}
	}
	// Validate the selected closure; never package other scenes just to check UIDs.
	const resources = new Map<string, string>(),
		otherHeaders = new Map<string, string>();
	let hasUid = false;
	for (const [key, data] of files)
		if (/\.(tscn|tres)$/i.test(key)) {
			const text = data.toString("utf8");
			resources.set(key, text);
			if (text.includes("uid://")) hasUid = true;
		}
	if (hasUid) {
		for (const key of p.files) {
			if (resources.has(key) || !/\.(tscn|tres)$/i.test(key)) continue;
			otherHeaders.set(key, await openHeader(p.info.folder, key));
		}
	}
	const { issue } = checkResources(
		resources,
		p.info.main,
		files.has(p.info.main) ? p.mainUid : undefined,
		otherHeaders,
	);
	if (issue) fail(issue);
	if (draft && !images.has(draft.key) && !sounds.has(draft.key) && !models.has(draft.key))
		fail("Dosyalar değişti. Projeyi yeniden açın.");
	const body = mountWeb(files, scene, p.config, bridge, "lens", images, sounds, models);
	// Include originals only in the local identity map for optimistic
	// concurrency and inert resource metadata, not in the Web archive.
	for (const [key, data] of images) files.set(key, data);
	for (const [key, data] of sounds) files.set(key, data);
	for (const [key, data] of models) files.set(key, data);
	onPacked?.(p.info.folder, files, p);
	return body;
}
