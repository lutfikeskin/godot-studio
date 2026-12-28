import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
	accessSync,
	type BigIntStats,
	closeSync,
	constants,
	fstatSync,
	lstatSync,
	openSync,
	readSync,
	realpathSync,
} from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { dirname, join, parse, sep } from "node:path";

const windows = process.platform === "win32";
const flags = windows ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const block = 1024 * 1024;
const maxActive = 4;
const id = (st: BigIntStats) => `${st.dev}:${st.ino}`;
const version = (st: BigIntStats) => [id(st), st.mode, st.nlink, st.size, st.mtimeNs, st.ctimeNs].join(":");

// Require a literal local path. Even without a shell Godot transforms some
// arguments (notably %20), and a Windows drive-relative path is not absolute.
function inspect(path: string, forbidden?: string) {
	const root = parse(path).root;
	if (path.length > 4096 || (windows ? !/^[a-z]:\\$/i.test(root) : root !== "/")) throw Error();
	let current = root;
	let parent: string | undefined;
	for (const part of path.slice(root.length).split(sep)) {
		if (
			!part ||
			part.trim() !== part ||
			part.endsWith(".") ||
			/[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029<>:"|?*\\/%]/u.test(part) ||
			/^(con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9¹²³]|lpt[0-9¹²³]) *(\.|$)/i.test(part)
		)
			throw Error();
		current = join(current, part);
		const st = lstatSync(current, { bigint: true });
		if (st.isSymbolicLink() || !st.ino || id(st) === forbidden) throw Error();
		if (current === path) {
			if (realpathSync.native(path) !== path) throw Error();
			return { st, parent };
		}
		if (!st.isDirectory()) throw Error();
		parent = id(st);
	}
	throw Error();
}

// Neither tree may contain the other. Compare directory identities, not
// just string prefixes, so an alias cannot bypass the exclusion.
function project(folder: string, install: string) {
	const { st } = inspect(folder, install);
	if (!st.isDirectory()) throw Error();
	return id(st);
}

function executable(path: string, folderId?: string) {
	const { st, parent } = inspect(path, folderId);
	if (!parent || !st.isFile() || st.nlink !== 1n || st.size < 4n || st.size > 512n * 1024n * 1024n) throw Error();
	if (!windows && (st.mode & 0o6000n) !== 0n) throw Error();
	accessSync(path, constants.R_OK | constants.X_OK);
	return { stamp: version(st), install: parent };
}

// Reject scripts and launchers. The administrator's independently trusted
// digest, not the filename, header or a pre-consent --version run, pins 4.7.2.
function binary(bytes: Buffer) {
	if (windows) return bytes.readUInt16BE() === 0x4d5a;
	if (process.platform === "linux") return bytes.readUInt32BE() === 0x7f454c46;
	return (
		process.platform === "darwin" && [0xcffaedfe, 0xfeedfacf, 0xcafebabe, 0xcafebabf].includes(bytes.readUInt32BE())
	);
}

// "Available" only means provisioned. Look at four bytes at setup; the
// expensive digest check runs asynchronously only on an explicit open.
function configured(env: NodeJS.ProcessEnv) {
	const file = env.GODOT_STUDIO_EDITOR;
	const digest = env.GODOT_STUDIO_EDITOR_SHA256;
	if (typeof file !== "string" || typeof digest !== "string" || !/^[0-9a-f]{64}$/i.test(digest)) return;
	const path = windows ? file.replaceAll("/", "\\") : file;
	if (windows && (!/\.exe$/i.test(path) || /_console\.exe$/i.test(path))) return;
	try {
		const pin = executable(path);
		const fd = openSync(path, flags);
		try {
			if (version(fstatSync(fd, { bigint: true })) !== pin.stamp) return;
			const bytes = Buffer.alloc(4);
			if (readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length || !binary(bytes)) return;
			return { ...pin, path, digest: digest.toLowerCase() };
		} finally {
			closeSync(fd);
		}
	} catch {
		return;
	}
}

type Pin = NonNullable<ReturnType<typeof configured>>;

function unchanged(pin: Pin, folderId: string) {
	const current = executable(pin.path, folderId);
	return current.stamp === pin.stamp && current.install === pin.install;
}

async function verified(file: FileHandle, pin: Pin) {
	const st = await file.stat({ bigint: true });
	if (version(st) !== pin.stamp) return false;
	const hash = createHash("sha256");
	const bytes = Buffer.allocUnsafe(block);
	for (let left = Number(st.size); left > 0; ) {
		const { bytesRead } = await file.read(bytes, 0, Math.min(left, block), null);
		if (!bytesRead) return false;
		hash.update(bytes.subarray(0, bytesRead));
		left -= bytesRead;
	}
	return hash.digest("hex") === pin.digest && version(await file.stat({ bigint: true })) === pin.stamp;
}

function desktop(source: NodeJS.ProcessEnv) {
	const env: NodeJS.ProcessEnv = Object.create(null);
	const keys = windows
		? ["SystemRoot", "WINDIR", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TMP", "TEMP"]
		: [
				"HOME",
				"LANG",
				"LC_ALL",
				"LC_CTYPE",
				"TMPDIR",
				"DISPLAY",
				"XAUTHORITY",
				"WAYLAND_DISPLAY",
				"XDG_RUNTIME_DIR",
				"XDG_CONFIG_HOME",
				"XDG_CACHE_HOME",
				"XDG_DATA_HOME",
			];
	for (const key of keys) if (source[key]) env[key] = source[key];
	// libuv fills an omitted Windows PATH from the parent. Node also adds
	// NODE_V8_COVERAGE unless the environment already owns that key.
	if (windows) env.PATH = env.SystemRoot ? join(env.SystemRoot, "System32") : "";
	Object.defineProperty(env, "NODE_V8_COVERAGE", { value: undefined });
	return env;
}

type Result = "started" | "busy" | "stale" | "unavailable" | "failed";

// Server only. Share one instance across callers, never take configuration
// from a request. Recovery mode is not a sandbox: trusted projects only.
export function nativeEditor(env = process.env, run = spawn) {
	const pin = configured(env);
	const active = new Map<string, string>();
	let opening = false;

	function start(path: string, folder: string, folderId: string): Promise<"started" | "failed"> {
		const child = run(path, ["--editor", "--recovery-mode", "--single-window", "--path", folder], {
			cwd: dirname(path),
			env: desktop(env),
			shell: false,
			stdio: "ignore",
			detached: true,
		});
		return new Promise((resolve) => {
			let started = false;
			let ended = false;
			function finish() {
				if (ended) return;
				ended = true;
				if (started) active.delete(folder);
				else resolve("failed");
			}
			child.on("error", () => {
				if (!started) finish();
			});
			child.once("exit", finish);
			child.once("close", finish);
			child.once("spawn", () => {
				if (ended) return;
				started = true;
				active.set(folder, folderId);
				resolve("started");
			});
			child.unref();
		});
	}

	return {
		status(folder: string): "off" | "available" | "running" {
			if (!pin) return "off";
			if (active.has(folder)) return "running";
			try {
				const folderId = project(folder, pin.install);
				if ([...active.values()].includes(folderId)) return "running";
				return unchanged(pin, folderId) ? "available" : "off";
			} catch {
				return "off";
			}
		},
		async open(folder: string, valid: () => Promise<boolean>): Promise<Result> {
			if (!pin) return "unavailable";
			if (opening || active.size >= maxActive || active.has(folder)) return "busy";
			opening = true;
			let file: FileHandle | undefined;
			try {
				const folderId = project(folder, pin.install);
				if ([...active.values()].includes(folderId)) return "busy";
				if (!unchanged(pin, folderId)) return "unavailable";
				file = await open(pin.path, flags);
				if (!(await verified(file, pin))) return "unavailable";
				try {
					if ((await valid()) !== true || project(folder, pin.install) !== folderId) return "stale";
				} catch {
					return "stale";
				}
				// No more awaits before spawn. Node launches by path, not handle:
				// the editor and its installation directory must remain admin-trusted.
				if (version(fstatSync(file.fd, { bigint: true })) !== pin.stamp || !unchanged(pin, folderId))
					return "unavailable";
				try {
					return await start(pin.path, folder, folderId);
				} catch {
					return "failed";
				}
			} catch {
				return "unavailable";
			} finally {
				await file?.close().catch(() => {});
				opening = false;
			}
		},
	};
}
