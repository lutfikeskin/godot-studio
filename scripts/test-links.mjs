// Test process only: Pi 1.12.0 uses "dir" symlinks in its throwaway test roots.
// A directory junction works on Windows profiles without Developer Mode.
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { relative, isAbsolute } from "node:path";
if (process.platform === "win32") {
	const symlink = fs.symlink;
	fs.symlink = async function (target, path, kind) {
		const local =
			typeof path === "string" && /^pi-roam-(test-|tested-|repository-)/.test(relative(tmpdir(), path));
		if (local && kind === "dir" && typeof target === "string" && isAbsolute(target))
			return symlink(target, path, "junction");
		return symlink(target, path, kind);
	};
	syncBuiltinESMExports();
}
