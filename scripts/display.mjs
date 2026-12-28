// All visible Windows lab runners go through this preflight. Never silently
// substitute the primary monitor if a local test display was configured.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
const csc = join(process.env.SystemRoot || "C:/Windows", "Microsoft.NET/Framework64/v4.0.30319/csc.exe");

export function resolveDisplay(screens, settings, width, height) {
	const candidates = screens.filter(
		(s) =>
			(settings.monitor ? s.id === settings.monitor.toUpperCase() : s.primary) &&
			(!settings.leftOfPrimary || (!s.primary && s.right <= 0)),
	);
	if (candidates.length !== 1)
		throw Error("The configured test monitor is missing or ambiguous; refusing to open a window.");
	const s = candidates[0];
	if (width > s.workWidth || height > s.workHeight) throw Error("Test window is too large for this monitor.");
	return {
		...s,
		x: s.workX + Math.floor((s.workWidth - width) / 2),
		y: s.workY + Math.floor((s.workHeight - height) / 2),
	};
}

export function windowsDisplay(tmp, width, height) {
	const file = resolve("display.local.json");
	const config = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
	const binary = join(tmp, "window.exe");
	const opts = { encoding: "utf8", windowsHide: true, timeout: 8000 };
	const built = spawnSync(
		csc,
		[
			"/nologo",
			"/target:exe",
			"/out:" + binary,
			"/r:System.Windows.Forms.dll",
			"/r:System.Drawing.dll",
			resolve("lab/winhost.cs"),
		],
		opts,
	);
	if (built.status !== 0) throw Error(built.error?.message || built.stdout + built.stderr);
	const read = spawnSync(binary, ["screens"], opts);
	if (read.status !== 0) throw Error("Could not enumerate Windows displays");
	const screens = read.stdout
		.trim()
		.split(/\r?\n/)
		.map((line) => {
			const [index, device, id, primary, left, top, right, bottom, workX, workY, workWidth, workHeight] =
				line.split("|");
			return {
				index: +index,
				device,
				id,
				primary: primary === "1",
				left: +left,
				top: +top,
				right: +right,
				bottom: +bottom,
				workX: +workX,
				workY: +workY,
				workWidth: +workWidth,
				workHeight: +workHeight,
			};
		});
	const target = resolveDisplay(screens, config, width, height);
	const args = ["--screen", String(target.index)];
	return { binary, screens, target, args };
}
