// Isolated Pi data, disposable browser profiles and a temporary copy of the demo.
// Never use the default Pi, personal Chrome profile or an external game.
import assert from "node:assert/strict";
import { windowsDisplay } from "./display.mjs";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, cpSync, rmSync, mkdtempSync } from "node:fs";
import { resolve, join } from "node:path";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { testServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { launch } from "./browser.mjs";
import { serve } from "./serve.mjs";

mkdirSync(".cache", { recursive: true });
const width = 704,
	height = 672;
const pct = (values, n) => values.toSorted((a, b) => a - b)[Math.ceil(values.length * n) - 1];
function summarize(windows) {
	assert.equal(windows.length, 11);
	const rows = windows.slice(3); // discard the initial three one-second windows
	const frames = rows.reduce((v, w) => v + w.frames, 0);
	const secs = rows.reduce((v, w) => v + w.elapsed / 1e6, 0);
	return {
		seconds: +secs.toFixed(3),
		frames,
		fps: +(frames / secs).toFixed(1),
		perSecondFps: rows.map((w) => w.fps),
		perSecondP95: rows.map((w) => w.p95),
	};
}
function native() {
	const tmp = mkdtempSync(resolve(".cache/bench-"));
	const godot =
		process.env.GODOT_BIN ??
		(process.platform === "win32"
			? "C:/Program Files (x86)/Godot/Godot 4.7.exe"
			: process.platform === "darwin"
				? "/Applications/Godot.app/Contents/MacOS/Godot"
				: "godot");
	try {
		const src = join(tmp, "project"),
			logfile = join(tmp, "native.log");
		cpSync("godot", src, { recursive: true, filter: (p) => !p.endsWith(".godot") || p.endsWith("project.godot") });
		const project = join(src, "project.godot");
		writeFileSync(
			project,
			readFileSync(project, "utf8").replace(
				"[display]",
				"[display]\nwindow/size/no_focus=true\nwindow/size/borderless=true",
			),
		);
		const screen = process.platform === "win32" ? windowsDisplay(tmp, width, height).args : [];
		const run = spawnSync(
			godot,
			[
				"--path",
				src,
				"--log-file",
				logfile,
				"--audio-driver",
				"Dummy",
				...screen,
				"--resolution",
				width + "x" + height,
				"--",
				"--studio-benchmark",
			],
			{ encoding: "utf8", timeout: 35000, windowsHide: true },
		);
		const output = (run.stdout || "") + (run.stderr || "");
		if (run.status !== 0) throw Error(run.error?.message ?? output.slice(-1000));
		let lines = readFileSync(logfile, "utf8");
		if (!lines.includes("STUDIO_FRAME ")) lines = output;
		const rows = lines
			.split(/\r?\n/)
			.filter((l) => l.startsWith("STUDIO_FRAME "))
			.map((l) => JSON.parse(l.slice(13)));
		if (!rows.length) throw Error(lines.slice(-500));
		assert.deepEqual(rows[0].size, [width, height]);
		return { gpu: rows[0].gpu, size: rows[0].size, ...summarize(rows) };
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

async function launchStudio(page, pi) {
	if (!pi) return page.goto(local);
	// As in the Pi page test fixture: a new sign-in from this disposable test server only.
	const { person, name } = await owner(pi, context);
	const auth = await pi.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{ person, name, provider: "test", subject: person, label: "studio bench", kind: "browser" },
				ctx,
			),
		context,
	);
	const origin = "http://127.0.0.1:" + pi.port;
	await page.goto(origin + "/_pi-roam/signed-in");
	await page.evaluate(([key, value]) => localStorage.setItem(key, value), [SIGN_IN_STORAGE, auth.token]);
	await page.goto(origin + "/?app=lutfy.godot.app");
	await page.locator("[data-demo]").click();
}
async function web(pi) {
	const browser = await launch();
	try {
		const page = await browser.newPage({ locale:"tr-TR", viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
		await page.addInitScript(
			({ width, height }) => {
				// Use identical internal render targets independently of the height of Pi's header.
				if (window === window.top) {
					const size = () => {
						const frame = document.querySelector('iframe[title="Godot · Relay Point"]');
						if (!frame) return;
						frame.style.setProperty("width", width + "px", "important");
						frame.style.setProperty("height", height + "px", "important");
						observer.disconnect();
					};
					const observer = new MutationObserver(size);
					observer.observe(document, { subtree: true, childList: true });
					window.probe = { rows: [], raf: [], clicks: [] };
					let last = 0;
					function sample(time) {
						if (window.probe.rows.length >= 11) return;
						if (last) window.probe.raf.push(time - last);
						last = time;
						requestAnimationFrame(sample);
					}
					window.addEventListener("message", (e) => {
						if (e.origin !== location.origin || e.data?.channel !== "studio.1") return;
						if (e.data.type === "metrics") {
							window.probe.rows.push(e.data);
							if (window.probe.rows.length === 3) requestAnimationFrame(sample);
						} else if (e.data.type === "scene") {
							window.probe.scene = e.data;
						}
					});
				}
			},
			{ width, height },
		);
		await launchStudio(page, pi);
		await page.waitForFunction(() => window.probe.scene, null, { timeout: 30000 });
		const info = await page.evaluate(() => {
			const c = document.querySelector("iframe").contentDocument.querySelector("canvas");
			const gl = c.getContext("webgl2"),
				e = gl.getExtension("WEBGL_debug_renderer_info");
			return { gpu: gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER), size: [c.width, c.height] };
		});
		assert.deepEqual(info.size, [width, height]);
		await page.waitForFunction(() => window.probe.rows.length >= 11, null, { timeout: 25000 });
		// Alternate 3D picks. From the canvas pointer event to the committed inspector text.
		const targets = await page.evaluate(() => {
			const frame = document.querySelector("iframe");
			const rect = frame.getBoundingClientRect();
			const hits = window.probe.scene.items.filter((n) => ["Beacon", "Courier"].includes(n.id));
			let start, previous;
			const inspector = document.querySelector("[data-testid=inspector]");
			frame.contentDocument.querySelector("canvas").addEventListener(
				"pointerdown",
				() => {
					previous = inspector.textContent;
					start = performance.now();
				},
				true,
			);
			new MutationObserver(() => {
				if (start === undefined || previous === inspector.textContent) return;
				window.probe.clicks.push(performance.now() - start);
				start = undefined;
			}).observe(inspector, { childList: true, characterData: true, subtree: true });
			return hits.map((n) => [rect.x + n.screen[0], rect.y + n.screen[1]]);
		});
		for (let i = 0; i < 30; i++) {
			await page.mouse.click(...targets[i % 2]);
			await page.waitForFunction((i) => window.probe.clicks.length > i, i, { timeout: 2000 });
			await page.waitForTimeout(36);
		}
		const { rows, raf, clicks } = await page.evaluate(() => window.probe);
		const result = {
			...info,
			chrome: browser.version(),
			...summarize(rows.slice(0, 11)),
			rafFps: +((1000 * raf.length) / raf.reduce((a, b) => a + b, 0)).toFixed(1),
			rafP95: +pct(raf, 0.95).toFixed(1),
			picks: clicks.length,
			pickP50: +pct(clicks, 0.5).toFixed(2),
			pickP95: +pct(clicks, 0.95).toFixed(2),
		};
		if (pi) {
			await page.locator("[data-node=Beacon]").click();
			await page.getByRole("button", { name: "Alıntıla", exact: true }).click();
			await page.waitForFunction(() =>
				Array.from(document.querySelectorAll("[contenteditable=true], textarea")).some((el) =>
					(el.innerText || el.value || "").includes("/Relay/Beacon"),
				),
			);
			await page.waitForTimeout(1400);
			await page.screenshot({ path: ".cache/pi-gpu.png" });
		}
		return result;
	} finally {
		await browser.close();
	}
}

let local;
const data = {};
function record(mode, result) {
	data[mode] = result;
	console.log(mode, JSON.stringify(result));
	writeFileSync(".cache/benchmark.json", JSON.stringify(data, null, 2) + "\n");
}
const enabled = (mode) => !process.argv[2] || process.argv.slice(2).includes(mode);
if (enabled("native")) record("native", native());
if (enabled("web")) {
	const s = await serve();
	local = "http://127.0.0.1:" + s.address().port + "/";
	try {
		record("web", await web(null));
	} finally {
		s.close();
	}
}
if (enabled("pi")) {
	const s = await testServer({ plugins: [resolve("roam")] }, context);
	try {
		record("pi", await web(s));
	} finally {
		await s.close(context);
	}
}
