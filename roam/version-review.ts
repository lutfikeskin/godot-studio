import { randomUUID } from "node:crypto";
import { normalize, parse, sep } from "node:path";
import { directoryId } from "./bundle-commit.ts";
import { textFile } from "./library.ts";
import { headerUid, uidIdentity } from "./resource-ids.ts";
import { hash } from "./transaction.ts";
import {
	type StoredVersion,
	type VersionFile,
	type VersionIssue,
	type VersionResult,
	type VersionSource,
	versionLabelLimit,
} from "./versions.ts";
import { archive, capture } from "./workbench.ts";

const lifetime = 180_000;
const maxZip = 4 * 1024 * 1024;
const maxReviews = 8;
const maxTasks = 3;
const hidden = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u;
const forbidden = /[<>:"|?*\\/]/;
const device = /^(?:CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|COM\d|LPT\d) *(?:\.|$)/;

type Snapshot = Awaited<ReturnType<typeof capture>>;
type Review = {
	owner: string;
	rootId: string;
	stamp: string;
	source: VersionSource;
	files: VersionFile[];
	zip: string;
	until: number;
	timer: ReturnType<typeof setTimeout>;
	busy: boolean;
};

// Reject aliases, device paths and network paths before the first stat.
// capture also verifies the physical path, each ancestor and the selected scene.
function localFolder(folder: string) {
	if (
		typeof folder !== "string" ||
		folder.length > 1024 ||
		hidden.test(folder) ||
		!(sep === "\\" ? /^[a-z]:\\/i : /^\//).test(folder) ||
		normalize(folder) !== folder ||
		folder.endsWith(sep)
	)
		return false;
	return folder
		.slice(parse(folder).root.length)
		.split(sep)
		.every(
			(part) => !forbidden.test(part) && !/[. ]$/.test(part) && !device.test(part.normalize("NFKC").toUpperCase()),
		);
}

function stringSetting(row: string): string {
	const literal = /^[^=]*=\s*("(?:[^"\\]|\\.)*")\s*(?:;.*)?$/.exec(row);
	if (!literal) throw Error();
	return JSON.parse(literal[1]);
}

function checkSettings(s: Snapshot) {
	// readProject discovers settings using a permissive UTF-8 decoder. Apply
	// the same strict text policy as the other sources, without rewriting bytes.
	const text = new TextDecoder("utf-8", { fatal: true }).decode(s.settings);
	if (hidden.test(text.replaceAll("\r\n", "\n").replace(/[\n\t]/g, ""))) throw Error();
	// A scan can suggest the first scene. A checkpoint needs one explicit
	// main, with no competing quoted keys, alternate sections or feature overrides.
	const rows = s.config.get("application")?.filter((row) => /^\s*"?run\/main_scene\b/.test(row));
	if (
		rows?.length !== 1 ||
		!/^\s*run\/main_scene\s*=/.test(rows[0]) ||
		s.config.get("")?.some((row) => /^\s*"?application\/run\/main_scene\b/.test(row)) ||
		s.config.get("application/run")?.some((row) => /^\s*"?main_scene\b/.test(row))
	)
		throw Error();
	const value = stringSetting(rows[0]);
	if (s.mainUid ? value !== s.mainUid : value !== s.main && value !== `res://${s.main}`) throw Error();

	// Settings must not expand the captured set. Only embedded scene/resource
	// headers can resolve UIDs without the missing editor cache and sidecars.
	const ids = new Set<string>();
	for (const [key, file] of s.files) {
		if (!/\.(tscn|tres)$/i.test(key)) continue;
		const uid = headerUid(file.text);
		if (uid) ids.add(uidIdentity(uid));
	}
	// Read complete quoted literals, including those inside collections, not
	// examples in comments. Reject ambiguous strings and unquoted resources.
	const tokens = /;[^\r\n]*|"(?:[^"\\\r\n]|\\.)*"|"|(?:res|uid):\/\//g;
	for (const [token] of text.matchAll(tokens)) {
		if (token.startsWith(";")) continue;
		if (!token.startsWith('"') || token.length < 2) throw Error();
		const path: string = JSON.parse(token);
		if (path.startsWith("uid://") && !ids.has(uidIdentity(path))) throw Error();
		if (!path.startsWith("res://")) continue;
		const key = path.slice(6);
		if (!s.files.has(key) && !s.images.has(key) && !s.sounds.has(key) && !s.models.has(key)) throw Error();
	}
	// The full key may also be assembled from a nested section and
	// a quoted property. Never treat an alternate spelling as permission
	// to retain a setting whose relative file would not be in the ZIP.
	for (const [section, lines] of s.config) {
		for (const row of lines) {
			const at = row.indexOf("=");
			if (at < 0) continue;
			const raw = row.slice(0, at).trim();
			const name: string = raw.startsWith('"') ? JSON.parse(raw) : raw;
			const key = section ? `${section}/${name}` : name;
			if (!/^application\/(?:run\/main_scene|boot_splash\/image|config\/icon)\b/.test(key)) continue;
			if (section !== "application" || name !== raw) throw Error();
			if (name === "run/main_scene") continue;
			const path = stringSetting(row);
			if (path && !s.images.has(path.replace(/^res:\/\//, ""))) throw Error();
		}
	}
}

// A source tree on a case-sensitive disk need not be safe to extract on
// another platform. Compare every prefix, including file/directory clashes.
// Normalize for rejection only: the manifest and ZIP use the original names.
function manifest(s: Snapshot) {
	const paths = new Map<string, string>();
	const files: VersionFile[] = [];
	function add(key: string, bytes: number, sha256: string) {
		const parts = key.split("/");
		let prefix = "";
		for (const [i, part] of parts.entries()) {
			const folded = part.normalize("NFKC").toLowerCase().toUpperCase().normalize("NFKC");
			if (
				!part ||
				Buffer.byteLength(part) > 255 ||
				part.normalize("NFD").length > 255 ||
				hidden.test(part) ||
				/[\p{Default_Ignorable_Code_Point}\uFFFD]/u.test(part) ||
				forbidden.test(folded) ||
				folded.startsWith(".") ||
				folded.endsWith(".") ||
				folded.trim() !== folded ||
				device.test(folded) ||
				/~\d+(?:\.|$)/.test(folded) ||
				folded === "__MACOSX" ||
				folded === "__STUDIO"
			)
				throw Error();
			prefix += `/${folded}`;
			const directory = i < parts.length - 1;
			const previous = paths.get(prefix);
			if (previous !== undefined && (!directory || previous !== `${part}/`)) throw Error();
			paths.set(prefix, directory ? `${part}/` : part);
		}
		files.push(Object.freeze({ key, bytes, sha256 }));
	}
	add("project.godot", s.settings.length, hash(s.settings));
	for (const [key, f] of s.files) add(key, Buffer.byteLength(f.text), f.digest);
	for (const media of [s.images, s.sounds, s.models]) {
		for (const [key, data] of media) add(key, data.length, hash(data));
	}
	Object.freeze(files);
	return files;
}

// The service keys tickets by [person, signIn]. A person-wide revocation
// must also invalidate tickets created from their other logins.
function personOf(owner: string): string {
	try {
		const pair: unknown = JSON.parse(owner);
		if (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string") return pair[0];
	} catch {
		// A standalone opaque identity has no separate login component.
	}
	return owner;
}

export function versionReview(now: () => number = Date.now) {
	const reviews = new Map<string, Review>();
	const preparing = new Set<{ owner: string; cancelled: boolean }>();
	let active = 0;
	function drop(ticket: string) {
		const item = reviews.get(ticket);
		if (item) clearTimeout(item.timer);
		return reviews.delete(ticket);
	}
	function lookup(owner: string, ticket: string, time = now()) {
		const item = reviews.get(ticket);
		if (!item || item.owner !== owner) return;
		if (time >= item.until) {
			drop(ticket);
			return;
		}
		return item;
	}
	async function prepare(owner: string, folder: string, scene: string): Promise<VersionResult> {
		if (typeof owner !== "string" || !owner) return { issue: "access" };
		if (
			!localFolder(folder) ||
			typeof scene !== "string" ||
			scene.length > 230 ||
			!scene.endsWith(".tscn") ||
			hidden.test(scene)
		)
			return { issue: "invalid" };
		for (const [id, item] of reviews) if (item.until <= now()) drop(id);
		// Reserve before yielding. Cancelled saves still count until their reads finish.
		if (active >= maxTasks || reviews.size + active >= maxReviews) return { issue: "busy" };
		const task = { owner, cancelled: false };
		preparing.add(task);
		active++;
		try {
			const s = await capture(folder, scene);
			if (task.cancelled) return { issue: "expired" };
			checkSettings(s);
			const files = manifest(s);
			const zip = archive(s); // Also checks the full dependency graph and resource UIDs.
			const data = Buffer.from(zip, "base64");
			if (data.length > maxZip) return { issue: "limit" };
			const source = { folder, scene, main: s.main, count: files.length, bytes: data.length, digest: hash(data) };
			const ticket = randomUUID();
			reviews.set(ticket, {
				owner,
				rootId: s.rootId,
				stamp: s.stamp,
				source,
				files,
				zip,
				busy: false,
				until: now() + lifetime,
				timer: setTimeout(drop, lifetime, ticket).unref(),
			});
			return { preview: { ...source, ticket, files: files.map((file) => ({ ...file })) } };
		} catch {
			return { issue: task.cancelled ? "expired" : "unavailable" };
		} finally {
			preparing.delete(task);
			active--;
		}
	}
	async function save(
		owner: string,
		ticket: string,
		input: string,
	): Promise<{ issue?: VersionIssue; version?: StoredVersion }> {
		const item = lookup(owner, ticket);
		if (!item) return { issue: "expired" };
		if (item.busy || active >= maxTasks) return { issue: "busy" };
		const label = typeof input === "string" && !hidden.test(input) ? input.trim() : "";
		if (!label || label.length > versionLabelLimit) return { issue: "invalid" };
		item.busy = true;
		active++;
		try {
			const { source, rootId, stamp, files, zip } = item;
			const { folder, scene } = source;
			if ((await directoryId(folder)) !== rootId) throw Error();
			if (lookup(owner, ticket) !== item) return { issue: "expired" };
			// The stamp covers root identity, settings and every admitted key and
			// content digest. Recheck settings last too: the scan reads them first.
			const current = await capture(folder, scene);
			if (lookup(owner, ticket) !== item) return { issue: "expired" };
			if (
				current.stamp !== stamp ||
				current.main !== source.main ||
				!(await textFile(folder, "project.godot", 131072)).equals(current.settings) ||
				(await directoryId(folder)) !== rootId
			)
				throw Error();
			const created = now();
			if (lookup(owner, ticket, created) !== item) return { issue: "expired" };
			const summary = Object.freeze({ ...source, id: randomUUID(), label, created });
			return { version: Object.freeze({ summary, files, zip }) };
		} catch {
			return { issue: lookup(owner, ticket) === item ? "stale" : "expired" };
		} finally {
			drop(ticket);
			active--;
		}
	}
	return {
		prepare,
		save,
		forgetPersons(persons: ReadonlySet<string>): void {
			for (const task of preparing) if (persons.has(personOf(task.owner))) task.cancelled = true;
			for (const [ticket, item] of reviews) if (persons.has(personOf(item.owner))) drop(ticket);
		},
		discard(owner: string, ticket: string) {
			return !!lookup(owner, ticket) && drop(ticket);
		},
	};
}
