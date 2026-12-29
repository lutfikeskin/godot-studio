// Chromium-only harness for isolated, generated fixtures. Never opens a Pi session.
import { readFileSync } from "node:fs";
import { isolatedFrame } from "../roam/isolated.ts";

export async function openTrial(page, zip) {
	const sandbox = isolatedFrame(
		readFileSync("roam/dist/stage.js", "utf8"),
		readFileSync("frame/stage.css", "utf8"),
		readFileSync("frame/isolated.js", "utf8"),
	);
	const origin = "https://visual-test.invalid";
	await page.route("**/*", (route) => {
		switch (route.request().url()) {
			case `${origin}/`:
				return route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" });
			case `${origin}/sandbox`:
				return route.fulfill({ contentType: "text/html", body: sandbox.body, headers: sandbox.headers });
			case `${origin}/stage.wasm`:
				return route.fulfill({ path: "roam/dist/stage.wasm" });
			case `${origin}/game.zip`:
				return route.fulfill({ body: zip });
			default:
				return route.abort();
		}
	});
	await page.goto(`${origin}/`);
}

export async function play({ includePixels = false, ...plan }) {
	const [wasm, zip] = await Promise.all(
		["/stage.wasm", "/game.zip"].map(async (url) => (await fetch(url)).arrayBuffer()),
	);
	const frame = document.createElement("iframe");
	frame.setAttribute("sandbox", "allow-scripts");
	frame.style.cssText =
		"width:640px;height:360px;border:0;transform:scale(0.4);transform-origin:0 0;pointer-events:none";
	frame.src = "/sandbox";
	const run = crypto.randomUUID();
	const observations = [];
	const captures = [];
	const diagnostics = [];
	return new Promise((resolve, reject) => {
		let port;
		const timer = setTimeout(() => finish(`Trial timed out: ${diagnostics.join(" ")}`), 20000);
		function finish(error) {
			clearTimeout(timer);
			window.removeEventListener("message", connect);
			port?.close();
			frame.remove();
			if (error) reject(Error(error));
			else resolve({ observations, captures, diagnostics });
		}
		function connect(event) {
			if (event.source !== frame.contentWindow || event.origin !== "null" || event.data?.channel !== "studio.port")
				return;
			port = event.ports[0];
			port.onmessage = ({ data }) => {
				if (data.type === "diagnostic") return diagnostics.push(data.message);
				if (data.type === "failure" || data.type === "error") return finish(data.message || "Trial failed");
				if (data.channel !== "studio.1" || data.run !== run) return finish("Unexpected trial packet");
				const { type, index, elapsed, before, actual, width, height, rgb } = data;
				if (type === "ready") port.postMessage({ channel: "host.1", op: "start", run, ...plan });
				else if (type === "step") {
					observations.push({
						index,
						elapsed,
						...(Object.hasOwn(data, "before") ? { before } : {}),
						...(Object.hasOwn(data, "actual") ? { actual } : {}),
					});
				} else if (type === "capture") {
					if (
						index !== observations.length ||
						width !== 640 ||
						height !== 360 ||
						rgb?.length !== width * height * 4
					)
						return finish(`Unexpected capture at step ${index}: ${width}x${height}`);
					// RGB8 uses exactly four base64 characters per pixel. Sample (64,64) inside the reference patch.
					const offset = 4 * (64 * width + 64);
					captures.push({ index, sample: rgb.slice(offset, offset + 4), ...(includePixels ? { rgb } : {}) });
				} else if (type === "done") finish();
				else finish(`Unexpected packet: ${type}`);
			};
			port.postMessage({ op: "load", trial: true, mix: plan.mix === true, wasm, zip, token: run }, [wasm, zip]);
		}
		window.addEventListener("message", connect);
		document.body.appendChild(frame);
	});
}
