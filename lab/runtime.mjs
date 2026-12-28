import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { resolve, join } from "node:path";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocketServer } from "ws";

const godot = process.env.GODOT_BIN || "C:/Program Files (x86)/Godot/Godot 4.7.exe";
import { windowsDisplay } from "../scripts/display.mjs";
const host = "127.0.0.1";
export async function withTimeout(task, ms, description) {
	let timer;
	try {
		return await Promise.race([
			task,
			new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error(description)), ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}
async function stop(child) {
	if (!child || child.exitCode !== null || child.signalCode) return;
	const done = once(child, "exit").catch(() => {});
	child.stdin?.end();
	await Promise.race([done, delay(700)]);
	if (child.exitCode === null && !child.signalCode) child.kill();
	await Promise.race([done, delay(800)]);
}
export async function runFixture(
	{ embedded = false, forward = false, width = 704, height = 672, stamp = false, fps = 120 },
	run,
) {
	if (process.platform !== "win32") throw Error("This experiment requires Windows");
	mkdirSync(".cache", { recursive: true });
	const cwd = mkdtempSync(resolve(".cache/native-"));
	const log = join(cwd, "native.log"),
		src = join(cwd, "fixture");
	let wss,
		form,
		game,
		peer,
		debug = "";
	try {
		const { binary, target, args } = windowsDisplay(cwd, width, height);
		cpSync("godot", src, { recursive: true, filter: (p) => !p.endsWith(".godot") || p.endsWith("project.godot") });
		copyFileSync("lab/attach.gd", join(src, "studio_lab.gd"));
		const settings = join(src, "project.godot");
		const config = readFileSync(settings, "utf8")
			.replace('config/name="Relay Point"', 'config/name="Relay Point - native lab"')
			.replace(
				"[display]",
				'[autoload]\nStudioLab="*res://studio_lab.gd"\n\n[display]\nwindow/size/no_focus=true\nwindow/size/borderless=true',
			)
			.replace("viewport_width=1024", "viewport_width=" + width)
			.replace("viewport_height=720", "viewport_height=" + height);
		writeFileSync(
			settings,
			forward
				? config
						.replace('"GL Compatibility"', '"Forward Plus"')
						.replace('renderer/rendering_method="gl_compatibility"', 'renderer/rendering_method="forward_plus"')
				: config,
		);
		const options = [
			"--path",
			src,
			"--log-file",
			log,
			"--audio-driver",
			"Dummy",
			"--resolution",
			width + "x" + height,
			"--max-fps",
			String(fps),
		];
		let parent = "0";
		if (embedded) {
			form = spawn(binary, [width, height, target.x, target.y].map(String), { windowsHide: true });
			parent = String((await withTimeout(once(form.stdout, "data"), 7000, "Win32 host did not start"))[0]).trim();
			assert.match(parent, /^[1-9][0-9]*$/);
			// Win32 --wid sets a popup owner, not WS_CHILD. Both top-level
			// windows must independently start on the selected monitor.
			const owner = spawnSync(binary, ["check", parent, String(form.pid)], {
				windowsHide: true,
				encoding: "utf8",
				timeout: 4000,
			});
			assert.equal(owner.status, 0, "Could not verify host HWND");
			const [, left, top, right, bottom] = owner.stdout.trim().split("|").map(Number);
			assert.ok(
				left >= target.left && top >= target.top && right <= target.right && bottom <= target.bottom,
				"Host is on the wrong screen",
			);
			options.push("--wid", parent);
		}
		options.push(...args);
		const path = "/runtime/" + randomBytes(24).toString("hex");
		wss = new WebSocketServer({ host, port: 0, maxPayload: 65536, path, perMessageDeflate: false });
		await once(wss, "listening");
		const ready = Promise.withResolvers();
		const lab = {
			scene: null,
			metrics: [],
			send: (msg) => {
				if (peer?.readyState === 1) peer.send(JSON.stringify(msg));
			},
		};
		wss.on("connection", (ws, request) => {
			if (peer || request.headers.origin) {
				ws.close();
				return;
			}
			peer = ws;
			ws.on("error", (err) => ready.reject(err));
			ws.on("message", (data) => {
				const msg = JSON.parse(data);
				if (msg.type === "ready") lab.info = msg;
				if (msg.type === "metrics") lab.metrics.push(msg);
				if (msg.type === "scene") {
					lab.scene = msg;
					if (lab.info) ready.resolve();
				}
				lab.onState?.(msg);
			});
			ws.on("close", () => lab.onClose?.());
		});
		game = spawn(godot, options, {
			env: {
				...process.env,
				STUDIO_LAB_SOCKET: "ws://" + host + ":" + wss.address().port + path,
				STUDIO_LAB_STAMP: stamp ? "1" : "0",
			},
			windowsHide: true,
		});
		game.once("error", (e) => ready.reject(e));
		game.once("exit", (code) => ready.reject(Error("Godot quit " + code)));
		for (const pipe of [game.stdout, game.stderr])
			pipe.on("data", (chunk) => {
				debug = (debug + chunk.toString()).slice(-3500);
			});
		await withTimeout(ready.promise, 28000, "Godot did not connect");
		const { pid, handle, size, version, method } = lab.info;
		assert.equal(pid, game.pid);
		assert.match(version, /^4\.7\.2[.-]stable/);
		assert.match(handle, /^[1-9][0-9]*$/);
		assert.deepEqual(size, [width, height]);
		assert.equal(method, forward ? "forward_plus" : "gl_compatibility");
		lab.verify = () => {
			assert.equal(game.exitCode, null);
			const check = spawnSync(binary, ["check", handle, String(game.pid)], {
				windowsHide: true,
				encoding: "utf8",
				timeout: 4000,
			});
			assert.equal(check.status, 0, "Not our Godot HWND");
			const [owner, x, y, right, bottom] = check.stdout.trim().split("|");
			assert.equal(owner, parent, "Unexpected Godot window parent");
			assert.ok(
				+right > +x &&
					+bottom > +y &&
					+x >= target.left &&
					+y >= target.top &&
					+right <= target.right &&
					+bottom <= target.bottom,
				"Godot window escaped the designated display: " + check.stdout.trim(),
			);
			lab.placement = { display: target.device, id: target.id, x: +x, y: +y, right: +right, bottom: +bottom };
		};
		lab.verify();
		return await run(lab);
	} catch (e) {
		if (debug) console.error(debug);
		throw e;
	} finally {
		peer?.terminate();
		wss?.close();
		await stop(game);
		await stop(form);
		rmSync(cwd, { recursive: true, force: true, maxRetries: 3, retryDelay: 120 });
	}
}
