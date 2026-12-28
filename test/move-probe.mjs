import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const center = [320, 180];
const near = (v, tolerance = 1.5) => [v - tolerance, v + tolerance];

// The caller owns the isolated browser, owner and disposable library root.
export async function checkMove({ page, dir, find, click, open, waitNode, mouse, errors }) {
	const viewport = find('iframe[title^="Godot ·"]');
	const canvas = viewport.contentFrame().locator("#scene:focus");
	const tool = page.getByTestId("move-tool");
	const move = (on) => find(`[data-testid="move-tool"][aria-pressed="${on}"]`).waitFor();
	const undo = page.getByRole("button", { name: "Düzenlemeyi geri al", exact: true });
	const redo = page.getByRole("button", { name: "Düzenlemeyi yinele", exact: true });
	const selected = async (path) => {
		await find(`[data-path="${path}"][aria-pressed=true]`).waitFor();
		await page.getByTestId("inspector").getByText(path, { exact: true }).waitFor();
	};
	const select = async (path) => {
		await find(`[data-path="${path}"]`).click();
		await selected(path);
	};
	async function start(kind, name, path) {
		await click("Yeni oyun");
		await click(kind);
		await find("#game-name").fill(name);
		await find("#game-folder").fill(dir);
		await find("[data-scan]").click();
		await find("[data-open]").waitFor();
		const folder = join(dir, name);
		const read = () => Object.fromEntries(readdirSync(folder).map((f) => [f, readFileSync(join(folder, f))]));
		const original = read();
		await open();
		await waitNode(path);
		await move(true);
		return async () => {
			assert.deepEqual(read(), original, `${name} changed while open`);
			await click("Projeler");
			await find("#game-folder").waitFor();
			assert.deepEqual(read(), original, `${name} changed on disk`);
		};
	}

	// Read all axes in the same Inspector render. Only screen-derived values
	// get pixel tolerance; snapped deltas, locked axes and history are exact.
	async function position(expected) {
		const selector = '[data-testid="inspector"] input[aria-label$=" konumu"]';
		const ranges = expected.map((v) => (Array.isArray(v) ? v : [v, v]));
		try {
			const result = await page.waitForFunction(
				({ selector, ranges }) => {
					const values = Array.from(document.querySelectorAll(selector), (el) => el.valueAsNumber);
					if (values.length !== ranges.length) return false;
					return ranges.every(([lo, hi], i) => lo <= values[i] && values[i] <= hi) && values;
				},
				{ selector, ranges },
				{ timeout: 3500 },
			);
			const values = await result.jsonValue();
			await result.dispose();
			return values;
		} catch (error) {
			const actual = await find(selector).evaluateAll((fields) => fields.map((el) => el.value));
			throw new Error(`Expected position ${JSON.stringify(expected)}, got [${actual}]`, { cause: error });
		}
	}
	const paint = () =>
		page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
	const key = async (shortcut) => {
		await canvas.waitFor();
		await page.keyboard.press(shortcut);
	};
	async function drag([x, y], [dx, dy], { modifier, cancel = false } = {}) {
		const box = await viewport.boundingBox();
		const scale = Math.min(box.width / 640, box.height / 360);
		const left = box.x + box.width / 2 + (x - 320) * scale;
		const top = box.y + box.height / 2 + (y - 180) * scale;
		await page.mouse.move(left, top);
		await paint();
		// A tiny patch inside Pilot's orange hull, clear of the gizmo. Verify
		// that Escape cancels a visible preview, not a missed pointer-down.
		// Crop after capture. A clipped CDP screenshot can transiently change the
		// sandbox focus/viewport just before the next real pointer event.
		const hull = async () =>
			Buffer.from(
				await page.evaluate(
					async ({ png, x, y }) => {
						const image = await createImageBitmap(
							new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: "image/png" }),
						);
						const ctx = new OffscreenCanvas(5, 5).getContext("2d");
						ctx.drawImage(image, Math.round(x), Math.round(y), 5, 5, 0, 0, 5, 5);
						image.close();
						return Array.from(ctx.getImageData(0, 0, 5, 5).data);
					},
					{ png: (await page.screenshot()).toString("base64"), x: left + 18 * scale, y: top + 18 * scale },
				),
			);
		const before = cancel && (await hull());
		if (cancel) {
			await paint();
			await page.mouse.move(left, top);
		}
		if (modifier) await page.keyboard.down(modifier);
		await page.mouse.down();
		try {
			await canvas.waitFor();
			await page.mouse.move(left + dx * scale, top + dy * scale, { steps: 6 });
			await paint();
			if (cancel) {
				assert(!(await hull()).equals(before), "Pilot never moved during the drag");
				await page.screenshot({ path: ".cache/handles-escape.png" });
				await key("Escape");
				await paint();
				await canvas.waitFor();
			}
		} finally {
			await page.mouse.up();
			if (modifier) await page.keyboard.up(modifier);
		}
		await paint();
		if (cancel) assert((await hull()).equals(before), "Escape did not restore the hull");
	}

	const pilot = "/root/Bay/Pilot";
	const closeBay = await start("2D · Körfez", "Move Bay", pilot);
	await select(pilot);
	await position(center);
	await page.screenshot({ path: ".cache/handles-bay.png" });
	await drag(center, [32, 16]);
	const moved = await position([near(352), near(196)]);
	await page.locator('[data-testid="undo-move"]:enabled').waitFor();
	const undoSlot = await undo.boundingBox();
	await key("Control+KeyZ");
	await position(center);
	await page.locator('[data-testid="undo-move"]:disabled').waitFor();
	await page.locator('[data-testid="redo-move"]:enabled').waitFor();
	assert.deepEqual(await undo.boundingBox(), undoSlot, "Undo moved into a different slot");
	await key("Control+Shift+KeyZ");
	await position(moved);

	await tool.click();
	await move(false);
	const search = find('[aria-label="Nesne ara"]');
	await search.click();
	await page.keyboard.press("w");
	await page.keyboard.press("f");
	assert.equal(await search.inputValue(), "wf");
	await page.keyboard.press("Control+KeyZ");
	assert.notEqual(await search.inputValue(), "wf", "native text undo was swallowed");
	await search.fill("");
	await move(false);
	await position(moved);
	await select("/root/Bay");
	await mouse(...moved);
	await selected(pilot);
	await drag(moved, [20, 12]);
	await position(moved);
	await key("w");
	await move(true);

	await drag([moved[0] + 24, moved[1]], [28, 19]);
	const alongX = await position([near(moved[0] + 28), moved[1]]);
	await drag(alongX, [70, -36], { cancel: true });
	await position(alongX);
	await undo.click();
	await position(moved);
	await redo.click();
	await position(alongX);
	await undo.click();
	await position(moved);
	await undo.click();
	await position(center);
	await page.locator('[data-testid="undo-move"]:disabled').waitFor();
	console.log("PASS Pilot center and X handle, pick-only mode, text focus, Escape and single-step Undo/Redo");

	// Y starts at 180, not a grid line. Snap the delta, not the absolute position.
	await mouse(300, 200);
	await drag(center, [22, 18], { modifier: "Control" });
	const snapped = await position([344, 196]);
	await page.locator('[data-testid="redo-move"]:disabled').waitFor();
	await drag([344, 220], [24, 50], { modifier: "Shift" });
	const fine = await position([344, near(201, 0.35)]);
	await key("f");
	await paint();
	// X=286 is outside the unframed hull (344 ± 46). Clear the selection
	// first so a successful pick proves F moved the camera, not the Pilot.
	await select("/root/Bay");
	await mouse(286, 180);
	await selected(pilot);
	await position(fine);
	await tool.click();
	await move(false);
	// Exercise each history shortcut with something to do, in separate Play
	// visits so a leaked Undo followed by a leaked Redo cannot mask the bug.
	async function playKeys(...shortcuts) {
		await click("Play");
		await find(`[data-path="${pilot}"]:disabled`).waitFor();
		await tool.waitFor({ state: "hidden" });
		await mouse(...center);
		for (const shortcut of shortcuts) await key(shortcut);
		await canvas.waitFor();
		await tool.waitFor({ state: "hidden" });
		await click("Inspect");
		await selected(pilot);
		await move(false);
	}
	await playKeys("w", "f", "Control+KeyZ", "Escape");
	await position(fine);
	await undo.click();
	await position(snapped);
	await playKeys("Control+Shift+KeyZ");
	await position(snapped);
	await redo.click();
	await position(fine);
	await closeBay();
	console.log("PASS delta snap, F focus, Shift fine Y, Play isolation and byte-exact Bay sources");

	const block = "/root/Plateau/Block";
	const closePlateau = await start("3D · Plato", "Move Plateau", block);
	await mouse(...center);
	await selected(block);
	await position([0, 0, 0]);
	// Plateau looks at the origin from (0,3.5,7), vertical FOV 48°. Camera
	// right is +X, even though the selected Block has a 32° yaw.
	const unitsPerPixel = (Math.hypot(3.5, 7) * Math.tan((24 * Math.PI) / 180)) / 180;
	await page.screenshot({ path: ".cache/handles-plateau.png" });
	await drag(center, [36, 0]);
	await position([near(36 * unitsPerPixel, 0.04), near(0, 0.02), near(0, 0.02)]);
	await undo.click();
	await position([0, 0, 0]);
	await drag([320, 156], [20, -28]);
	await position([0, [0.3, 0.9], 0]);
	await undo.click();
	await position([0, 0, 0]);
	await closePlateau();
	assert.deepEqual(errors, []);
	console.log("PASS Plateau projected center and constrained Y drags, Undo, byte-exact sources and zero page errors");
}
