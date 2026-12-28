// Node 26, Godot 4.7.2. No live Pi or real project; both engines headless.
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { pack } from "../../roam/archive.ts";
import { isolatedFrame } from "../../roam/isolated.ts";
import { drive, aggregate } from "./drive.mjs";
import { launch } from "../../scripts/browser.mjs";
const here = "lab/tree-study",
	read = (f) => readFileSync(f, "utf8");
const reps = Number(process.env.REPS ?? 25);
assert(Number.isInteger(reps) && reps > 0 && reps <= 100);
const source = read(here + "/reference/lens.gd");
const mark = "var snapshot := Probe.snapshot(current,run)";
assert.equal(source.split(mark).length, 2);
const lens =
	source.replace(mark, mark + "\n    collected=Time.get_ticks_usec()") +
	"\nvar started:=0\nvar collected:=0\nvar finished:=0\n";
const files = new Map(
	Object.entries({
		"project.godot":
			'config_version=5\n[application]\nconfig/name="StudioStudy"\nrun/main_scene="res://study.tscn"\n[autoload]\nStudy="*res://probe.gd"\n[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=360\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n',
		"study.tscn": '[gd_scene format=3]\n[node name="StudyScene" type="Node2D"]\n',
		"probe.gd": read(here + "/probe.gd"),
		"fixture.gd": "extends Node\nsignal changed_in_study\n",
		"__studio/lens.gd": lens,
		"__studio/scene_probe.gd": read("bridge/scene_probe.gd"),
		".godot/global_script_class_cache.cfg": "list=Array[Dictionary]([])\n",
	}).map(([k, v]) => [k, Buffer.from(v)]),
);
const check = (x) => {
	for (const k of ["initial", "positionSilent", "ancestorRename", "reparent", "reorder", "replacement"])
		assert(x[k], JSON.stringify(x));
	for (const k of ["add", "remove", "order", "rename"]) assert(x.events[k] > 0);
};
function native() {
	const dir = mkdtempSync(resolve(".cache/study-"));
	try {
		for (const [file, data] of files) {
			const path = join(dir, file);
			mkdirSync(join(path, ".."), { recursive: true });
			writeFileSync(path, data);
		}
		const godot =
			process.env.GODOT_BIN ??
			(process.platform === "win32"
				? "C:/Program Files (x86)/Godot/Godot 4.7.exe"
				: process.platform === "darwin"
					? "/Applications/Godot.app/Contents/MacOS/Godot"
					: "godot");
		const p = spawnSync(
			godot,
			[
				"--headless",
				"--audio-driver",
				"Dummy",
				"--path",
				dir,
				"--quit-after",
				"6",
				"--log-file",
				join(dir, "test.log"),
				"--",
				String(reps),
			],
			{ encoding: "utf8", maxBuffer: 4e6, timeout: 185000, windowsHide: true },
		);
		if (p.error || p.status || /ERROR:/.test(p.stderr + p.stdout))
			throw Error(p.error?.message ?? (p.stderr + p.stdout).slice(0, 1100));
		const lines = p.stdout.split(/\r?\n/);
		const checks = JSON.parse(lines.find((l) => l.startsWith("CHECK ")).slice(6));
		check(checks);
		const rows = lines.filter((l) => l.startsWith("SAMPLES ")).flatMap((l) => JSON.parse(l.slice(8)));
		return { version: lines[0], checks, rows };
	} finally {
		rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
	}
}
async function web(clicks = false) {
	const secret = "/" + randomUUID() + "/";
	const zip = pack(
		clicks
			? new Map([
					...files,
					["clicks.gd", Buffer.from(read(here + "/clicks.gd"))],
					[
						"project.godot",
						Buffer.from(files.get("project.godot").toString().replace("res://probe.gd", "res://clicks.gd")),
					],
				])
			: files,
	);
	const js = read("frame/isolated.js").replace(
		"window.StudioTransport = {",
		`let decodeMs,postMs;
 window.StudioTransport = {
    bench_ready(value){post({type:"study-ready",checks:JSON.parse(value)});},
    deliver(text){
        const a=performance.now();
        const packet=JSON.parse(text);
        const b=performance.now();
        post(packet);
        decodeMs=b-a; postMs=performance.now()-b;
    },
    report(text){post({type:"study-report",report:JSON.parse(text),decodeMs,postMs});},`,
	);
	const stamp = clicks
		? js
				.replace(
					"window.StudioTransport = {",
					`let down=0; canvas.addEventListener("pointerdown",()=>{down=performance.timeOrigin+performance.now()},true); window.StudioTransport = {`,
				)
				.replace("post(packet);", "post({...packet,down});")
		: js;
	const frame = isolatedFrame(read("roam/dist/stage.js"), read("frame/stage.css"), stamp);
	const ui = await build({
		entryPoints: [here + "/ui.tsx"],
		bundle: true,
		write: false,
		jsx: "automatic",
		outfile: ".cache/ui.js",
		minify: true,
		define: { "process.env.NODE_ENV": '"production"' },
	});
	const assets = new Map([
		[
			"",
			[
				"text/html; charset=utf-8",
				'<meta charset=utf-8><link rel=icon href="data:,"><link rel=stylesheet href=ui.css><div id=target style="width:320px;height:560px;overflow:auto"></div><script src=ui.js></script>',
			],
		],
		["sandbox", ["text/html; charset=utf-8", frame.body, frame.headers]],
		["zip", ["application/zip", zip]],
		["wasm", ["application/wasm", readFileSync("roam/dist/stage.wasm")]],
	]);
	for (const file of ui.outputFiles) {
		const isCss = file.path.endsWith(".css");
		assets.set(isCss ? "ui.css" : "ui.js", [isCss ? "text/css" : "text/javascript", file.contents]);
	}
	let address;
	const http = createServer((req, res) => {
		const asset = req.url.startsWith(secret) && assets.get(req.url.slice(secret.length));
		if (!asset || req.headers.host !== address || req.method !== "GET") return res.writeHead(404).end();
		res.writeHead(200, { "Content-Type": asset[0], "Cache-Control": "no-store", ...asset[2] }).end(asset[1]);
	});
	http.listen(0, "127.0.0.1");
	await once(http, "listening");
	address = "127.0.0.1:" + http.address().port;
	let browser;
	try {
		browser = await launch();
		const page = await browser.newPage({ viewport: { width: 1120, height: 740 } });
		const errors = [];
		page.on("pageerror", (e) => {
			errors.push(e.message);
			console.error(e.message.slice(0, 440));
		});
		page.on("console", (m) => {
			if (m.type() === "error" || m.text().includes("Godot Engine")) console.log(m.type(), m.text().slice(0, 320));
		});
		await page.goto("http://" + address + secret);
		const result = clicks ? await drive(page, reps) : await page.evaluate((n) => window.runStudy(n), reps);
		assert.deepEqual(errors, []);
		check(result.checks);
		return { version: browser.version(), ...result };
	} finally {
		await browser?.close();
		http.closeAllConnections();
		http.close();
	}
}
function summary(rows, kind) {
	assert.equal(rows.length, reps * 50);
	const groups = {};
	for (const r of rows) {
		const key = r.key + "/" + r.op;
		(groups[key] ??= []).push(r);
	}
	return Object.fromEntries(
		Object.entries(groups).map(([key, list]) => {
			assert.equal(list.length, reps);
			const stats = {};
			for (const field of [
				"read",
				"map",
				"encode",
				"handoff",
				"cleanup",
				"total",
				"size",
				"decodeMs",
				"postMs",
				"parentMs",
				"modelMs",
				"commitMs",
				"readyMs",
				"gapMs",
				"rendered",
			]) {
				if (list[0][field] == null) continue;
				const a = list
					.map(
						(r) =>
							r[field] / (["read", "map", "encode", "handoff", "cleanup", "total"].includes(field) ? 1000 : 1),
					)
					.sort((a, b) => a - b);
				stats[field] = [0.5, 0.95].map((q) => +a[Math.ceil(q * a.length) - 1].toFixed(3));
			}
			console.log(
				kind,
				key,
				"gd",
				stats.total.join("/"),
				"payload",
				stats.size[0],
				stats.readyMs ? "ready " + stats.readyMs.join("/") : "",
			);
			return [key, stats];
		}),
	);
}
mkdirSync(".cache/turn", { recursive: true });
for (const kind of process.argv.slice(2).length ? process.argv.slice(2) : ["native", "web"]) {
	assert(["native", "web", "clicks"].includes(kind));
	const result = await (kind === "native" ? native() : web(kind === "clicks"));
	const { rows, ...about } = result;
	const data = {
		kind,
		reps,
		...about,
		summary: kind === "clicks" ? aggregate(rows, reps) : summary(rows, kind),
		rows,
	};
	writeFileSync(".cache/turn/" + kind + "-" + reps + ".json", JSON.stringify(data));
}
