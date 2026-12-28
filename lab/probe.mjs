import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { launch } from "../scripts/browser.mjs";
import { runFixture } from "./runtime.mjs";
import { viewport } from "./relay.mjs";
import { serve } from "../scripts/serve.mjs";
import { buildMeteredPack } from "./web-pack.mjs";

const mode = process.argv[2] ?? "forward";
const picks = 30;
const [width, height] = process.argv.includes("--hd") ? [1280, 720] : [704, 672];
assert.ok(["gl", "forward", "web"].includes(mode));
mkdirSync(".cache", { recursive: true });
const target = ".cache/lab-" + mode + "-" + width;
const pct = (a, p) => a.toSorted((x, y) => x - y)[Math.ceil(a.length * p) - 1];
const round = (v) => Math.round(v * 10) / 10;
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
async function measure(url, stats, lab, pack) {
	const browser = await launch();
	const page = await browser.newPage({ locale:"tr-TR", viewport: { width: width + 660, height: height + 211 } });
	const errors = [];
	page.on("pageerror", (e) => errors.push(String(e)));
	page.on("console", (msg) => {
		if (msg.type() === "error" && !msg.text().includes("404")) errors.push(msg.text().slice(0, 240));
	});
	try {
		if (pack)
			await page.route("**/stage.pck", (route) =>
				route.fulfill({ body: pack, contentType: "application/octet-stream" }),
			);
		await page.addInitScript(
			({ width, height }) => {
				if (window === top) {
					const observer = new MutationObserver(() => {
						const f = document.querySelector("iframe");
						if (f) {
							f.style.width = width + "px";
							f.style.height = height + "px";
							observer.disconnect();
						}
					});
					observer.observe(document, { childList: true, subtree: true });
					window.samples = [];
					window.uiTimes = [];
					window.addEventListener("message", (e) => {
						if (e.data?.channel !== "studio.1" || e.origin !== location.origin) return;
						if (e.data.type === "scene") window.scene = e.data;
						if (e.data.type === "metrics") window.samples.push(e.data);
					});
				} else {
					// This callback exists only in our temporary QA Web pack. Read one
					// known pixel after Godot submits. It is not a monitor scan-out time.
					window.lab = { marks: [] };
					window.StudioLab = {
						sample() {
							const data = window.lab;
							if (!data.measure) return;
							const gl = document.querySelector("canvas").getContext("webgl2");
							const pixel = new Uint8Array(4);
							gl.readPixels(
								gl.drawingBufferWidth - 18,
								gl.drawingBufferHeight - 19,
								1,
								1,
								gl.RGBA,
								gl.UNSIGNED_BYTE,
								pixel,
							);
							data.last = pixel[0];
							if ((data.measure.white && pixel[0] > 205) || (!data.measure.white && pixel[0] < 47)) {
								data.marks.push(performance.now() - data.measure.start);
								data.measure = null;
							}
						},
					};
					if (location.pathname.endsWith("/frame.html"))
						window.addEventListener(
							"pointerdown",
							() => {
								const d = window.lab;
								if (typeof d.nextWhite === "boolean") {
									d.measure = { white: d.nextWhite, start: performance.now() };
									delete d.nextWhite;
								}
							},
							true,
						);
				}
			},
			{ width, height },
		);
		await page.goto(url);
		await page.waitForFunction(() => window.scene && window.samples.length >= 3, null, { timeout: 25000 });
		const canvas = page.frameLocator("iframe").locator("canvas");
		const size = await canvas.evaluate((c) => [c.width, c.height]);
		assert.deepEqual(size, [width, height]);
		const setup = await page.evaluate(() => {
			const f = document.querySelector("iframe"),
				inspector = document.querySelector("[data-testid=inspector]");
			let start, previous;
			f.contentDocument.querySelector("canvas").addEventListener(
				"pointerdown",
				() => {
					previous = inspector.textContent;
					start = performance.now();
				},
				true,
			);
			new MutationObserver(() => {
				if (start === undefined || previous === inspector.textContent) return;
				window.uiTimes.push(performance.now() - start);
				start = undefined;
			}).observe(inspector, { childList: true, subtree: true, characterData: true });
			const c = document.createElement("canvas"),
				gl = c.getContext("webgl2");
			return gl?.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
		});
		const snapshot = () =>
			page.evaluate(() => {
				const d = document.querySelector("iframe").contentWindow.lab;
				return {
					at: performance.now(),
					count: d.count,
					bytes: d.bytes,
					skips: d.skips,
					peak: d.peakQueue,
					codec: d.method,
					windows: window.samples.length,
				};
			});
		const before = await snapshot();
		await page.waitForFunction((n) => window.samples.length >= n, before.windows + 8, { timeout: 21000 });
		const after = await snapshot();
		const samples = await page.evaluate((n) => window.samples.slice(n, n + 8), before.windows);
		const result = {
			mode,
			size,
			driver: lab?.info.driver || "WebGL 2",
			chrome: browser.version(),
			adapter: setup,
			encoder: stats?.encoder,
			codec: after.codec,
			seconds: round((after.at - before.at) / 1000),
			engineFps: round(avg(samples.map((s) => s.engine ?? s.fps))),
			canvasFps: lab ? round((1000 * (after.count - before.count)) / (after.at - before.at)) : undefined,
			perSecond: samples.map((s) => s.fps),
			perSecondP95ms: samples.map((s) => s.p95),
			...(lab
				? {
						avcMbps: round((0.008 * (after.bytes - before.bytes)) / (after.at - before.at)),
						discarded: after.skips - before.skips,
						skippedServer: stats.skipped,
						peakQueue: after.peak,
					}
				: {}),
		};
		console.log("render", result);
		const box = await canvas.boundingBox();
		const targets = await page.evaluate(() =>
			window.scene.items.filter((n) => n.id === "Beacon" || n.id === "Courier").map((n) => n.screen),
		);
		for (let i = 0; i < picks; i++) {
			await page.evaluate(
				(white) => {
					window.expectedNode = white ? "Beacon" : "Courier";
					document.querySelector("iframe").contentWindow.lab.nextWhite = white;
				},
				i % 2 === 0,
			);
			const [x, y] = targets[i % 2];
			await page.mouse.click(box.x + x, box.y + y);
			await page.waitForFunction(
				(i) =>
					window.uiTimes.length > i &&
					window.scene.selected === window.expectedNode &&
					document.querySelector("iframe").contentWindow.lab.marks.length > i,
				i,
				{ timeout: 3000 },
			);
			await page.waitForTimeout(44);
		}
		const { ui, pixels } = await page.evaluate(() => {
			return { ui: window.uiTimes, pixels: document.querySelector("iframe").contentWindow.lab.marks };
		});
		assert.equal(ui.length, picks);
		assert.equal(pixels.length, picks);
		const distribution = (a) => ({
			n: a.length,
			p50: round(pct(a, 0.5)),
			p95: round(pct(a, 0.95)),
			max: round(Math.max(...a)),
			samples: a.map(round),
		});
		result.inspectorMs = distribution(ui);
		result.canvasMarkerMs = distribution(pixels);
		console.log(
			"input -> inspector",
			result.inspectorMs.p50,
			result.inspectorMs.p95,
			"input -> sampled canvas",
			result.canvasMarkerMs.p50,
			result.canvasMarkerMs.p95,
		);
		const button = (name) => page.getByRole("button", { name, exact: true });
		await button("Alıntıla").click();
		assert.match(await page.getByTestId("draft").innerText(), /Courier/);
		await page.screenshot({ path: target + ".png" });
		const input = page.getByLabel("X konumu");
		await input.fill("2.2");
		await input.press("Enter");
		await page.waitForFunction(() => window.scene.items[2].position[0] === 2.2);
		await button("Son konumu geri al").click();
		await page.waitForFunction(() => window.scene.items[2].position[0] === 1.35);
		await page.mouse.click(box.x + 55, box.y + 34);
		await page.waitForFunction(() => window.scene.selected === "HUD/Objective", null, { timeout: 3000 });
		await button("Play").click();
		await page.waitForFunction(() => window.scene.mode === "play");
		await page.keyboard.down("w");
		await page.waitForTimeout(450);
		await page.keyboard.up("w");
		await page.waitForFunction(() => window.scene.items[2].position[2] < 2.7, null, { timeout: 3000 });
		await page.waitForTimeout(240);
		const z = await page.evaluate(() => window.scene.items[2].position[2]);
		await button("Inspect").click();
		await page.waitForFunction(() => window.scene.mode === "inspect");
		assert.equal(await page.evaluate(() => window.scene.items[2].position[2]), z);
		console.log("PASS 3D + 2D, draft, transform + undo, Play keyboard, Inspect", z);
		assert.equal(stats?.error || "", "");
		assert.deepEqual(errors, []);
		writeFileSync(target + ".json", JSON.stringify(result, null, 2) + "\n");
	} catch (e) {
		console.error(errors, stats?.error?.slice(-650));
		console.error(
			await page.evaluate(() => {
				const w = document.querySelector("iframe")?.contentWindow;
				const { config, ...rest } = w?.lab || {};
				return {
					state: window.scene?.selected,
					info: rest,
					ui: window.uiTimes?.slice(-3),
					text: document.body.innerText.slice(-185),
				};
			}),
		);
		await page.screenshot({ path: target + "-error.png" });
		throw e;
	} finally {
		await browser.close();
	}
}
if (mode === "web") {
	const pack = buildMeteredPack();
	const server = await serve();
	try {
		await measure("http://127.0.0.1:" + server.address().port + "/", null, null, pack);
	} finally {
		server.close();
	}
} else {
	await runFixture({ width, height, forward: mode === "forward", stamp: true }, (lab) =>
		viewport(lab, (url, stats) => measure(url, stats, lab)),
	);
}
