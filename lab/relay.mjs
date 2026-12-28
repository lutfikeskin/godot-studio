import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocketServer } from "ws";
import { captureLabWindow } from "./capture.mjs";
import { FrameReader } from "./flv.mjs";

const host = "127.0.0.1";
const allowed = new Set([
	"key",
	"mouse",
	"motion",
	"mode",
	"blur",
	"resume",
	"reset",
	"select",
	"home",
	"set",
	"focus",
	"sync",
]);
const assets = {
	"/": ["text/html; charset=utf-8", "frame/index.html"],
	"/live.html": ["text/html; charset=utf-8", "frame/frame.html"],
	"/live.js": ["text/javascript", "lab/live.js"],
	"/stage.css": ["text/css", "frame/stage.css"],
};
export async function viewport(lab, run, { port = 0, rate = 120 } = {}) {
	const pack = await build({
		entryPoints: ["lab/page.tsx"],
		bundle: true,
		write: false,
		minify: true,
		jsx: "automatic",
		outfile: ".cache/stream/studio.js",
		define: { "process.env.NODE_ENV": '"production"' },
	});
	const files = new Map();
	for (const file of pack.outputFiles) {
		const css = file.path.endsWith(".css");
		files.set(css ? "/studio.css" : "/studio.js", [css ? "text/css" : "text/javascript", file.contents]);
	}
	for (const [key, [mime, file]] of Object.entries(assets)) {
		let body = readFileSync(file, "utf8");
		if (key === "/")
			body = body.replace('<html lang="tr">', '<html lang="tr" data-method="' + lab.info.method + '">');
		if (key === "/live.html") {
			body = body
				.replace(
					'<script src="./stage.js"></script><script src="./link.js"></script>',
					'<script src="./live.js"></script>',
				)
				.replace("Godot yükleniyor…", "Native Godot · Görüntü bekleniyor…");
		}
		files.set(key, [mime, body]);
	}
	let address, origin;
	const http = createServer((req, res) => {
		if (
			req.headers.host !== address ||
			!["GET", "HEAD"].includes(req.method) ||
			req.headers["sec-fetch-site"] === "cross-site"
		) {
			res.writeHead(403).end();
			return;
		}
		if (!files.has(req.url)) {
			res.writeHead(404).end();
			return;
		}
		const [mime, body] = files.get(req.url);
		res.writeHead(200, {
			"Content-Type": mime,
			"Cache-Control": "no-store",
			"Referrer-Policy": "no-referrer",
			"X-Content-Type-Options": "nosniff",
			"Content-Security-Policy":
				"default-src 'none'; script-src 'self'; frame-src 'self'; frame-ancestors 'self'; style-src 'self' 'unsafe-inline'; connect-src ws://" +
				address +
				"; base-uri 'none'; form-action 'none'",
		});
		res.end(body);
	});
	http.listen(port, host);
	await once(http, "listening");
	address = host + ":" + http.address().port;
	origin = "http://" + address;
	const wss = new WebSocketServer({
		server: http,
		path: "/play",
		maxPayload: 1500,
		perMessageDeflate: false,
		verifyClient: ({ origin: from, req }) =>
			from === origin && req.headers.host === address && wss.clients.size === 0,
	});
	const stats = { frames: 0, bytes: 0, skipped: 0, encoder: "", error: "" };
	let cap, client;
	const stop = async () => {
		if (cap) {
			const old = cap;
			cap = null;
			await old.stop();
		}
	};
	wss.on("connection", (socket) => {
		client = socket;
		const event = (msg) => {
			if (socket.readyState === 1) socket.send(JSON.stringify(msg));
		};
		lab.onState = event;
		const fail = (err) => {
			stats.error = String(err);
			event({ type: "failure", message: "Yerel görüntü bağlantısı kesildi." });
		};
		socket.on("error", fail);
		socket.on("message", (bytes, binary) => {
			if (binary) return;
			let msg;
			try {
				msg = JSON.parse(bytes);
			} catch {
				return;
			}
			if (msg && allowed.has(msg.op)) lab.send(msg);
		});
		socket.once("close", () => {
			if (socket !== client) return;
			lab.onState = null;
			client = null;
			lab.send({ op: "blur" });
			void stop().catch(fail);
		});
		const reader = new FrameReader();
		let skip = false;
		try {
			const active = captureLabWindow(lab, { rate });
			cap = active;
			active.closed.then(() => {
				if (cap === active) fail(active.log());
			}, fail);
			active.child.stdout.on("data", (chunk) => {
				if (client !== socket || socket.readyState !== 1) return;
				try {
					reader.append(chunk, (message) => {
						stats.encoder = active.encoder();
						if (message[0] !== 0) {
							if (socket.bufferedAmount > 384 * 1024) skip = true;
							else if (message[0] === 1) skip = false;
							if (skip) {
								stats.skipped++;
								return;
							}
							stats.frames++;
							stats.bytes += message.length;
						}
						socket.send(message, { binary: true });
					});
				} catch (e) {
					fail(e);
					void stop().catch(fail);
				}
			});
			lab.send({ op: "resume" });
			lab.send({ op: "sync" });
		} catch (e) {
			fail(e);
		}
	});
	try {
		return await run(origin, stats);
	} finally {
		lab.onState = null;
		client?.terminate();
		await stop();
		wss.close();
		http.closeAllConnections();
		http.close();
	}
}
