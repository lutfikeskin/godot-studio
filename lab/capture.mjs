import { spawn } from "node:child_process";
import { once } from "node:events";
import { withTimeout } from "./runtime.mjs";
import assert from "node:assert/strict";

export function captureLabWindow(
	lab,
	{
		rate = 120,
		bitrate = "18M",
		sinkArgs = ["-f", "flv", "-flvflags", "no_duration_filesize", "-flush_packets", "1", "pipe:1"],
	} = {},
) {
	// Only this exact fixture's OS-verified HWND. There is no monitor capture path.
	const handle = lab.info.handle;
	assert.match(handle, /^[1-9][0-9]*$/);
	lab.verify();
	const args = [
		"-hide_banner",
		"-nostdin",
		"-loglevel",
		"verbose",
		"-init_hw_device",
		"d3d11va=gpu:0",
		"-filter_hw_device",
		"gpu",
		"-filter_complex",
		"gfxcapture=hwnd=" + handle + ":capture_cursor=0:capture_border=0:max_framerate=" + rate + "[video]",
		"-map",
		"[video]",
		"-fps_mode",
		"passthrough",
		"-an",
		"-c:v",
		"h264_mf",
		"-hw_encoding",
		"1",
		"-scenario",
		"display_remoting",
		"-g",
		String(rate),
		"-bf",
		"0",
		"-b:v",
		bitrate,
		...sinkArgs,
	];
	const child = spawn("ffmpeg", args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
	let log = "",
		mft = "";
	child.stderr.on("data", (data) => {
		log = (log + data.toString()).slice(-6500);
		if (!mft) mft = log.match(/MFT name: '([^']+)'/)?.[1] || "";
	});
	child.on("error", (e) => {
		log = String(e);
	});
	const cleanup = () => {
		if (child.exitCode === null && !child.signalCode) child.kill();
	};
	lab.onClose = cleanup;
	const closed = once(child, "close");
	return {
		child,
		log: () => log,
		encoder: () => mft,
		closed,
		stop: async () => {
			cleanup();
			await withTimeout(closed, 4500, "FFmpeg still running");
		},
	};
}
