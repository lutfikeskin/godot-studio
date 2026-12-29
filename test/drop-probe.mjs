import { english } from "./gallery-english.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { placeObj, placePng, placeWav } from "../roam/png-placement.ts";
import { encodePictures } from "../roam/pictures.ts";
import { hash } from "../roam/transaction.ts";
import { crystal } from "./obj-sample.mjs";
import { cue } from "./wav-sample.mjs";

const disk = (folder) => Object.fromEntries(readdirSync(folder).map((f) => [f, readFileSync(join(folder, f))]));
const [flag] = encodePictures(
	JSON.stringify([{ index: 0, width: 20, height: 20, rgb: Buffer.alloc(1200, 220).toString("base64") }]),
	[0],
);
const media = { "Flag.png": Buffer.from(flag.image.data, "base64"), "Chime.wav": cue().wav, "Crystal.obj": crystal() };
function fill(folder, flat) {
	const scene = join(folder, "main.tscn");
	let source = readFileSync(scene, "utf8");
	if (!flat && process.env.STUDIO_DROP_GALLERY === "1") source = source.replace("01   /   Plato", "01   /   Plateau");
	if (flat)
		source = source.replace(
			'[node name="Bay" type="Node2D"]',
			'[node name="Bay" type="Node2D"]\nposition = Vector2(24, 12)',
		);
	const initial = flat ? { x: 100, y: 50 } : { x: -2.5, y: 0, z: 1 };
	for (const [key, put] of [
		["Flag.png", placePng],
		["Chime.wav", placeWav],
		["Crystal.obj", placeObj],
	]) {
		if (flat && key.endsWith("obj")) continue;
		source = put(source, key, initial).after;
		writeFileSync(join(folder, key), media[key]);
	}
	writeFileSync(scene, source);
}

export async function checkDrop({ page, dir, find, click, open, waitNode, errors }) {
	const get = (id) => page.getByTestId(id);
	const ui = (id) => get("png-" + id);
	const card = (key) => find('[data-testid="asset-card"][data-key="' + key + '"]');
	const viewport = find('iframe[title^="Godot ·"]');
	const panel = get("asset-browser");
	const dialog = ui("dialog");
	const action = ui("prepare");
	const dest = get("placement-target");
	const screenshot = async (label) =>
		page
			.locator('[data-testid="asset-browser"]')
			.screenshot({ path: ".cache/drop-" + label + ".png", animations: "disabled" });
	const quiet = async () => {
		assert.equal(await get("quote-preview").count(), 0);
		assert.equal(await find("[data-agent-access]").count(), 0);
		assert.equal(await find('[aria-label="Proje oturumu"]').inputValue(), "");
	};
	async function begin(key) {
		const item = card(key);
		await item.scrollIntoViewIfNeeded();
		const b = await item.boundingBox();
		await page.mouse.move(b.x + 17, b.y + 17);
		await page.mouse.down();
		await page.mouse.move(b.x + 32, b.y + 17, { steps: 5 });
		await dest.waitFor({ timeout: 3000 });
	}
	async function release(x, y) {
		await page.mouse.move(x - 1, y, { steps: 18 });
		await page.mouse.move(x, y);
		await page.mouse.up();
		await dest.waitFor({ state: "detached", timeout: 3000 });
	}
	async function move(key, u, v) {
		await begin(key);
		const frame = await viewport.boundingBox();
		const box = await dest.boundingBox();
		assert.deepEqual(box, frame, "drop target differs from game canvas");
		if (key === "Crystal.obj") {
			await page.mouse.move(box.x + u * box.width, box.y + v * box.height, { steps: 15 });
			const surface = dest.locator("xpath=../..");
			await surface.screenshot({
				path: process.env.STUDIO_DROP_GALLERY === "1" ? ".cache/gallery/scene-drop.png" : ".cache/drop-scene.png",
				animations: "disabled",
			});
		}
		await release(box.x + u * box.width, box.y + v * box.height);
		await get("placement-asset").waitFor({ timeout: 4000 });
		assert((await dialog.innerText()).includes(key));
		assert.equal(await ui("file").count(), 0);
		assert.equal(await ui("apply").count(), 0);
		const point = [];
		for (const axis of ["x", "y", "z"])
			if (await ui(axis).count()) point.push(Number((await ui(axis).inputValue()).replace(",", ".")));
		console.log("PROJECTION", key, frame.width, frame.height, point);
		return point;
	}
	await page.evaluate(() => {
		window.addEventListener("dragstart", (e) => {
			queueMicrotask(() => {
				window.lastTransfer = {
					types: Array.from(e.dataTransfer.types),
					fileCount: e.dataTransfer.files.length,
					values: Array.from(e.dataTransfer.types, (t) => e.dataTransfer.getData(t)),
				};
			});
		});
	});
	async function project(flat) {
		const name = flat ? "Harbor Markers" : "Crystal Garden";
		const folder = join(dir, name);
		await click("Yeni oyun");
		await click(flat ? "2D · Körfez" : "3D · Plato");
		await find("#game-name").fill(name);
		await find("#game-folder").fill(dir);
		await find("[data-scan]").click();
		await find("[data-open]").waitFor();
		fill(folder, flat);
		const before = disk(folder);
		const root = flat ? "/root/Bay/" : "/root/Plateau/";
		await open();
		await waitNode(root + "Flag");
		await get("assets-toggle").click();
		await panel.waitFor();
		const key = flat ? "Flag.png" : "Crystal.obj";
		const copy = flat ? "Flag2" : "Crystal2";
		const kind = flat ? "Sprite2D" : "MeshInstance3D";
		const original = await viewport.elementHandle();
		// Simulate a foreign file over the real game canvas, not a local
		// shelf drag. No desktop data or filesystem permission is needed.
		const frame = await original.contentFrame();
		assert.deepEqual(
			await frame.evaluate(() => {
				const canvas = document.querySelector("#scene");
				let hits = 0;
				const events = ["dragenter", "dragover", "drop"].map((type) => {
					const dataTransfer = new DataTransfer();
					dataTransfer.items.add(new File(["fixture"], "outside.txt"));
					canvas.addEventListener(
						type,
						() => {
							hits++;
						},
						{ capture: true, once: true },
					);
					const event = new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true });
					canvas.dispatchEvent(event);
					return event.defaultPrevented && dataTransfer.dropEffect === "none";
				});
				return { events, hits };
			}),
			{ events: [true, true, true], hits: 0 },
		);
		await card(key).click();
		await get("asset-place").waitFor();
		await quiet();
		if (flat) {
			await screenshot("shelf");
			const dimensions = page.viewportSize();
			const toggles = ["Agent paneli", "Inspector paneli"].map((text) => page.getByLabel(text, { exact: true }));
			for (const button of toggles) await button.click();
			await page.setViewportSize({ width: 390, height: 844 });
			await get("asset-place").waitFor();
			assert(await panel.evaluate((p) => p.scrollWidth <= p.clientWidth + 1));
			await page.waitForFunction(() => {
				const el = document.querySelector('[data-testid="asset-place"]');
				if (!el) return false;
				const b = el.getBoundingClientRect();
				return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
			});
			await screenshot("compact");
			await page.setViewportSize(dimensions);
			for (const button of toggles.slice().reverse()) await button.click();
			// A system/synthetic drop cannot initiate a placement, including one
			// with the same MIME type. Only a live card owns a one-use token.
			await card(key).evaluate((el) => {
				const dataTransfer = new DataTransfer();
				dataTransfer.setData("application/x-studio-local-reference", crypto.randomUUID());
				el.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true }));
			});
			assert.equal(await dest.count(), 0);
			await begin(key);
			const box = await viewport.boundingBox();
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
			await page.keyboard.press("Escape");
			await page.mouse.up();
			await dest.waitFor({ state: "detached", timeout: 3000 });
			assert.equal(await dialog.count(), 0);
			const transfer = await page.evaluate(() => window.lastTransfer);
			assert.deepEqual(transfer.types, ["application/x-studio-local-reference"]);
			assert.match(transfer.values[0], /^[0-9a-f-]{36}$/);
			assert.equal(transfer.fileCount, 0);
			await card("Chime.wav").click();
			await get("asset-place").press("Enter");
			await get("placement-asset").filter({ hasText: "Chime.wav" }).waitFor();
			await ui("x").fill("130,75");
			await ui("y").fill("20");
			await action.click();
			await ui("diff").waitFor();
			assert((await ui("diff").innerText()).includes("Vector2(130.75, 20)"));
			await ui("close").click();
			assert(
				await card("Chime.wav").evaluate((el) => document.activeElement === el),
				"lost keyboard focus after placement",
			);
			const p = await move("Chime.wav", 0.5, 0.5);
			assert(Math.abs(p[0] - 296) < 4 && Math.abs(p[1] - 168) < 4);
			await action.click();
			await ui("diff").waitFor();
			assert((await ui("diff").innerText()).includes('name="Chime2" type="AudioStreamPlayer2D"'));
			await ui("discard").click();
			if (await dialog.isVisible()) await ui("close").click();
			await quiet();
			assert.deepEqual(disk(folder), before);
			console.log("PASS private nonce, cancellation, keyboard fallback, WAV drag, transformed root, discard");
		}
		// Switching the UI language cancels an active drag. Switch before lifting the card.
		const place = () => move(key, flat ? 0.56 : 0.62, flat ? 0.55 : 0.5);
		const point = !flat && process.env.STUDIO_DROP_GALLERY === "1" ? await english(page, place) : await place();
		if (flat) {
			const b = await viewport.boundingBox();
			const ratio = Math.min(b.width / 640, b.height / 360);
			assert.equal(point.length, 2);
			assert(Math.abs(point[0] - 296 - (b.width * 0.06) / ratio) < 4);
			assert(Math.abs(point[1] - 168 - (b.height * 0.05) / ratio) < 4);
		} else {
			assert.equal(point.length, 3);
			assert(point[0] > 0.2 && point[0] < 10 && point[1] === 0 && Math.abs(point[2]) < 0.25);
		}
		assert((await dialog.textContent()).includes(hash(media[key])));
		await action.click();
		await ui("diff").waitFor();
		const getText = (part) =>
			ui("diff")
				.locator('pre[data-part="' + part + '"]')
				.textContent();
		const after = await getText("after");
		assert.equal(await getText("before"), before["main.tscn"].toString());
		assert(after.includes('name="' + copy + '" type="' + kind + '"'));
		assert(after.includes("Vector" + point.length + "(" + point.join(", ") + ")"));
		assert.equal(after.split("res://" + key).length, 2);
		assert.equal(await ui("preview").count(), 0);
		assert.equal(await get("obj-preview").count(), 0);
		assert.equal(await get("wav-listen").count(), 0);
		await quiet();
		assert.deepEqual(disk(folder), before);
		if (flat) {
			const size = page.viewportSize();
			await page.setViewportSize({ width: 390, height: 844 });
			await page.evaluate(() => {
				Object.defineProperty(navigator, "languages", { value: ["en-GB"], configurable: true });
				window.dispatchEvent(new Event("languagechange"));
			});
			await ui("apply").filter({ hasText: "Apply to scene" }).waitFor();
			assert(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
			await page.evaluate(() => {
				delete navigator.languages;
				window.dispatchEvent(new Event("languagechange"));
			});
			await page.setViewportSize(size);
		}
		await ui("apply").filter({ hasText: "Sahneye uygula" }).waitFor();
		await ui("apply").click();
		await ui("receipt").waitFor();
		assert.deepEqual(disk(folder), { ...before, "main.tscn": Buffer.from(after) });
		assert.equal(await get("asset-place").count(), 0);
		assert(await original.evaluate((el) => el.isConnected));
		await ui("reload").click();
		await waitNode(root + copy);
		assert.equal(await get("asset-place").count(), 0);
		await ui("open").click();
		await ui("undo").click();
		await ui("undone").waitFor();
		assert.deepEqual(disk(folder), before);
		await ui("reload").click();
		await waitNode(root + "Flag");
		await find('[data-path="' + root + copy + '"]').waitFor({ state: "detached" });
		await quiet();
		assert.deepEqual(errors, []);
		console.log("PASS", kind, "real drop, scene-only review, explicit reload, byte-exact Undo");
	}
	await project(true);
	await click("Projeler");
	await find("#game-folder").waitFor();
	await project(false);
}
