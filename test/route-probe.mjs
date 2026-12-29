import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { until, withTicks } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { FrameKind } from "../roam/frame-access.ts";
import { enablePictures } from "./visual-probe.mjs";

const check = (path, property, value, cmp = "eq", ms = 150) => ({ op: "check", path, property, value, cmp, ms });
const drive = (keys, expectation, ms) => ({ ...expectation, op: "drive", keys, ms });
const right = ["ArrowRight"];
const text = (value) => check("HUD/Status", "text", value);
const x = (value, cmp) => check("Ferry", "x", value, cmp);
const visible = (key, on) => check(key, "visible", on);
const key = (name) => ({ op: "press", key: name, ms: 90 });
const pass = "Pass ready · E at barrier";
const goal = "Ferry home";
const start = "Collect the gold pass";
const locked = [
	text(start),
	drive(right, x(0, "gte"), 1800),
	key("E"),
	text("Locked · pass required"),
	visible("Barrier", true),
];
// A deliberate wrong strategy, not a passing route. The ferry should stop at
// the barrier despite real player input. No check should run after failure.
const blocked = [...locked, drive(right, x(2, "gte"), 650), text(goal)];
const route = [
	...locked,
	drive(["ArrowLeft"], x(-4, "lte"), 1800),
	drive(["ArrowRight", "ArrowUp"], text(pass), 2000),
	visible("Ticket", false),
	drive(right, x(0, "gte"), 900),
	key("E"),
	visible("Barrier", false),
	drive(["ArrowRight", "ArrowDown"], text(goal), 2000),
	x(2, "gte"),
	check("Ferry", "z", 0.4, "gte"),
	text(goal),
	key("R"),
	x(-4, "eq"),
	check("Ferry", "z", 2),
	visible("Ticket", true),
	visible("Barrier", true),
	text(start),
];
const frames = [3, 7, 14];

function verify(report) {
	assert.equal(report.state, "passed", JSON.stringify(report).slice(-1250));
	assert.deepEqual(report.steps, route);
	const seen = report.observations;
	assert.equal(seen.length, 21);
	assert.equal(seen[1].before, -4);
	assert(seen[1].actual >= 0);
	assert.equal(seen[4].actual, true);
	assert.equal(seen[6].before, "Locked · pass required");
	assert.equal(seen[6].actual, pass);
	assert.equal(seen[7].actual, false);
	assert.equal(seen[10].actual, false);
	assert.equal(seen[11].before, "Cross to the teal dock");
	assert.equal(seen[11].actual, goal);
	assert.deepEqual(
		seen.slice(16).map((item) => item.actual),
		[-4, 2, true, true, start],
	);
	console.log(
		"PASS 21 steps: locked, diagonal to pass, unlock, diagonal home, real R reset",
		JSON.stringify(seen.map((s) => [s.index, s.elapsed, s.actual])),
	);
}

// Verify the real captured game, not the host page. Count the bright
// ticket and boom below the HUD in the 640 x 360 browser frames.
async function pixels(page, bytes) {
	return page.evaluate(async (b64) => {
		const input = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
		const image = await createImageBitmap(new Blob([input], { type: "image/png" }));
		const surface = document.createElement("canvas");
		surface.width = image.width;
		surface.height = image.height;
		const ctx = surface.getContext("2d");
		ctx.drawImage(image, 0, 0);
		image.close();
		const count = (x, y, w, h, predicate) => {
			const src = ctx.getImageData(x, y, w, h).data;
			let n = 0;
			for (let i = 0; i < src.length; i += 4) if (predicate(src[i], src[i + 1], src[i + 2])) n++;
			return n;
		};
		return {
			ticket: count(250, 105, 55, 60, (r, g, b) => r > 175 && g > 132 && b < 100),
			barrier: count(355, 72, 16, 208, (r, g, b) => r > 174 && g < 141 && b < 145),
			boatHome: count(376, 165, 95, 100, (r, g, b) => r > 174 && g < 141 && b < 145),
		};
	}, bytes.toString("base64"));
}

// Remote calls run in a scripted worker role on an isolated Pi. This never
// calls a model or invents observations. The game runs in real Godot Web.
export async function checkRoute({ page, dir, find, click, open, waitNode, errors, pi, ctx }) {
	const folder = join(dir, "Ferry");
	mkdirSync(folder);
	for (const file of ["project.godot", "main.tscn", "harbor.gd"])
		copyFileSync(join("examples/night-ferry", file), join(folder, file));
	const disk = () =>
		Object.fromEntries(
			readdirSync(folder)
				.sort()
				.map((f) => [f, readFileSync(join(folder, f), "utf8")]),
		);
	const initial = disk();
	await find("#game-folder").fill(folder);
	await find("[data-scan]").click();
	await open();
	await waitNode("/root/Harbor/Ferry");
	if (process.env.STUDIO_ROUTE_GALLERY) {
		mkdirSync(".cache/gallery", { recursive: true });
		const { inspectFerry } = await import("./gallery-english.mjs");
		await inspectFerry(page);
	}
	await click("Boş oturum aç");
	await find("[data-project-access]").waitFor();
	const session = await find('[aria-label="Proje oturumu"]').inputValue();
	assert(session);
	await click("Erişimi incele");
	const chooser = page.getByRole("dialog", { name: "Proje kaynakları" });
	await chooser.getByRole("checkbox").check();
	await click("Proje Review’ı başlat · 15 dk");
	await chooser.getByText("Agent ile oyun testi · kapalı", { exact: true }).click();
	await click("3 oyun testine izin ver");
	await chooser.getByText("Agent ile oyun testi · izin açık", { exact: true }).waitFor();
	const close = () => chooser.getByRole("button", { name: "Kapat", exact: true }).click();
	await close();
	const { thing, at } = await pi.host.root(async (c) => {
		const store = await thingsStore(pi.host, c);
		const marker = (await store.placesIn(session, c)).find((row) => row.kind === FrameKind.name);
		assert(marker?.thing);
		const one = await c.get(OneThing, { kind: ThisDevice.name });
		return { thing: marker.thing, at: { machine: await until(one.thing, Boolean, c), folder } };
	}, ctx);
	const parse = (r) => {
		assert(r.available);
		return JSON.parse(r.data);
	};
	await pi.host.root(
		async (c) => {
			const ref = withTicks(await c.get(FrameKind.contract, { workspace: session, thing }), "use");
			const project = async () => parse(await ref.project({ at, query: { key: "harbor.gd" } }, c));
			const baseline = await project();
			assert.equal(baseline.text, initial["harbor.gd"]);
			let revision = baseline.revision;
			await enablePictures({ page, click, ref, c, at, parse, revision });
			const run = async (steps, shots) => {
				const job = parse(
					await ref.playtest(
						{ at, edit: { revision, scene: baseline.scene, plan: JSON.stringify(steps), frames: shots } },
						c,
					),
				);
				assert(job.id, job.error);
				for (let i = 0; i < 18; i++) {
					const report = parse(await ref.report({ at, id: job.id }, c));
					if (["queued", "running"].includes(report.state)) continue;
					assert.equal(report.revision, revision);
					assert.deepEqual(disk(), initial);
					return report;
				}
				assert.fail("Test did not complete");
			};
			const failure = await run(blocked, [3, 6]);
			assert.equal(failure.state, "failed", JSON.stringify(failure).slice(-1000));
			assert.equal(failure.observations.length, 6);
			const last = failure.observations[5];
			assert(Number.isFinite(last.before) && last.before >= 0);
			assert(Number.isFinite(last.actual) && last.actual >= 0.44 && last.actual <= 0.46);
			assert(last.elapsed - failure.observations[4].elapsed >= 650);
			assert.deepEqual(
				failure.pictures.map((p) => p.index),
				[3],
			);
			assert(!(await ref.picture({ at, id: failure.id, index: 6 }, c)).available);
			console.log("PASS failed approach stopped at closed barrier", last);
			const original = await run(route);
			verify(original);
			// A regular game change: sail faster without changing the route,
			// checks, gate rules or fixture to manufacture a passing score.
			const before = "const SPEED := 4.2",
				after = "const SPEED := 5.3";
			const staged = parse(
				await ref.stage(
					{ at, edit: { revision, key: "harbor.gd", mode: "replace", body: JSON.stringify({ before, after }) } },
					c,
				),
			);
			assert.equal(staged.status, "staged-in-memory", staged.error);
			revision = staged.revision;
			assert.notEqual(revision, original.revision);
			await click("İzni yönet");
			await page.getByTestId("auto-details").locator("summary").click();
			await page.getByTestId("auto-consent").click();
			await page.getByTestId("auto-enable").click();
			await page.getByTestId("auto-active").waitFor();
			await close();
			const authorized = await project();
			assert(authorized.auto);
			assert.equal(authorized.testing.remaining, 1);
			const passed = await run(route, frames);
			verify(passed);
			assert.deepEqual(
				passed.pictures.map((p) => p.index),
				frames,
			);
			const counts = [];
			for (const meta of passed.pictures) {
				const pic = await ref.picture({ at, id: passed.id, index: meta.index }, c);
				assert(pic.available && pic.revision === revision && pic.width === 640 && pic.height === 360);
				const bytes = Buffer.from(pic.image.data, "base64");
				assert.equal(createHash("sha256").update(bytes).digest("hex"), meta.sha256);
				counts.push(await pixels(page, bytes));
				writeFileSync(".cache/route-" + meta.index + ".png", bytes);
				if (meta.index === 14 && process.env.STUDIO_ROUTE_GALLERY) {
					writeFileSync(".cache/gallery/route.png", bytes);
				}
			}
			console.log("RGB checks", counts);
			assert(counts[0].ticket > 185 && counts[0].barrier > 500);
			assert(counts[1].ticket === 0 && counts[1].barrier > 500);
			assert(counts[2].ticket === 0 && counts[2].barrier === 0 && counts[2].boatHome > 55);
			const result = parse(
				await ref.submit(
					{
						at,
						edit: {
							revision,
							auto: authorized.auto,
							summary: "Increase ferry speed; verify the same harbor route.",
						},
					},
					c,
				),
			);
			assert.equal(result.status, "applied-auto", result.error);
			assert.equal(result.test, passed.id);
			assert.deepEqual(disk(), { ...initial, "harbor.gd": initial["harbor.gd"].replace(before, after) });
			assert(!(await ref.picture({ at, id: passed.id, index: 14 }, c)).available);
		},
		ctx,
		{ principal: { kind: "worker", session } },
	);
	await click("Kayıt ve geri alma");
	const receipt = page.getByTestId("auto-receipt");
	const evidence = receipt.locator('[data-trial-state="passed"]');
	await evidence.locator("summary").click();
	const detail = await evidence.textContent();
	for (const term of [
		"Önce:",
		"Gözlenen:",
		"ArrowRight",
		"ArrowUp",
		"ArrowDown",
		"Pass ready",
		"Ferry home",
		"Locked",
	])
		assert(detail.includes(term), term);
	await click("Dosya değişikliğini geri al");
	await receipt.waitFor({ state: "detached" });
	assert.deepEqual(disk(), initial);
	assert.deepEqual(errors, []);
	console.log("PASS one staged speed edit, exact fresh trial, reviewed Auto receipt, independent file Undo");
}
