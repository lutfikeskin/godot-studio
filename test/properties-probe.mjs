import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The caller owns the disposable library, isolated Chrome profile and test server.
export async function checkProperties({ page, dir, find, click, open, waitNode, mouse, errors }) {
	const viewport = find('iframe[title^="Godot ·"]');
	const inspector = page.getByTestId("inspector");
	const field = (id) => inspector.getByTestId(id);
	const undo = page.getByTestId("undo-move");
	const redo = page.getByTestId("redo-move");
	const history = async (back, forward) => {
		await find(`[data-testid="undo-move"]:${back ? "enabled" : "disabled"}`).waitFor();
		await find(`[data-testid="redo-move"]:${forward ? "enabled" : "disabled"}`).waitFor();
	};
	const selected = async (path) => {
		await find(`[data-path="${path}"][aria-pressed=true]`).waitFor();
		await inspector.getByText(path, { exact: true }).waitFor();
	};
	const select = async (path) => {
		await find(`[data-path="${path}"]`).click();
		await selected(path);
	};
	const enter = async (input, value, key = "Enter") => {
		await input.fill(String(value));
		await input.press(key);
	};

	// The Inspector reply and the corresponding WebGL paint arrive separately.
	async function eventually(description, read, matches) {
		const deadline = Date.now() + 4500;
		let actual;
		do {
			await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
			actual = await read();
			if (matches(actual)) return actual;
		} while (Date.now() < deadline);
		assert.fail(`Expected ${description}, got ${JSON.stringify(actual)}`);
	}

	// Read all fields together. Godot decomposes a float32 basis, so allow
	// roundoff on the axes, not on checkboxes or the six displayed color digits.
	function values(expected) {
		return eventually(
			JSON.stringify(expected),
			() => inspector.evaluate((panel) => {
				const numbers = (selector) => Array.from(panel.querySelectorAll(selector), (input) =>
					input.value.trim() ? Number(input.value) : NaN,
				);
				return {
					position: numbers('input[aria-label$=" konumu"]'),
					rotation: numbers('input[data-testid^="rotation-"]'),
					scale: numbers('input[data-testid^="scale-"]'),
					visible: panel.querySelector('[data-testid="visible-toggle"]')?.checked,
					tint: panel.querySelector('[data-testid="tint-hex"]')?.value.toLowerCase(),
				};
			}),
			(actual) => Object.entries(expected).every(([key, value]) =>
				Array.isArray(value)
					? actual[key].length === value.length && value.every((n, i) => Math.abs(actual[key][i] - n) < 0.001)
					: actual[key] === value,
			),
		);
	}

	// Both starters have orange geometry near the center. Count it and the
	// green replacement in game coordinates, away from HUD, chrome and help.
	// Crop after capture: a clipped screenshot can disturb the sandbox viewport.
	async function colors() {
		const box = await viewport.boundingBox();
		const png = (await page.screenshot({ scale: "css" })).toString("base64");
		return page.evaluate(async ({ png, box }) => {
			const image = await createImageBitmap(
				new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: "image/png" }),
			);
			const scale = Math.min(box.width / 640, box.height / 360);
			const width = 224, height = 180;
			const x = box.x + (box.width - width * scale) / 2;
			const y = box.y + (box.height - height * scale) / 2;
			const ctx = new OffscreenCanvas(width, height).getContext("2d");
			ctx.imageSmoothingEnabled = false;
			ctx.drawImage(image, x, y, width * scale, height * scale, 0, 0, width, height);
			image.close();
			const data = ctx.getImageData(0, 0, width, height).data;
			let orange = 0, green = 0;
			for (let i = 0; i < data.length; i += 4) {
				const r = data[i], g = data[i + 1], b = data[i + 2];
				if (r > 75 && r > g + 24 && g > b + 12) orange++;
				if (g > 75 && g > r * 1.7 && g > b * 1.6) green++;
			}
			return { orange, green };
		}, { png, box });
	}
	async function pixels(description, matches) {
		await page.mouse.move(1, 1);
		return eventually(description, colors, matches);
	}
	const originalPixels = () =>
		pixels("orange geometry", ({ orange, green }) => orange > 500 && green < orange * 0.05);
	const restored = (before) =>
		pixels(`restored orange area ${before.orange}`, ({ orange, green }) =>
			Math.abs(orange - before.orange) < before.orange * 0.05 && green < before.orange * 0.05,
		);

	async function playKey(path, shortcut) {
		await click("Play");
		await find(`[data-path="${path}"]:disabled`).waitFor();
		for (const item of [inspector, undo, redo]) await item.waitFor({ state: "hidden" });
		await mouse(320, 180);
		await viewport.contentFrame().locator("#scene:focus").waitFor();
		await page.keyboard.press(shortcut);
		await click("Inspect");
		await selected(path);
	}

	async function exercise({ kind, scene, parent, child, position, rotation, turn, x, grow }) {
		const name = `Properties ${scene}`;
		const path = `/root/${scene}/${parent}`;
		const shape = `${path}/${child}`;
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
		await select(path);
		// No colored move arrows in the sampled area.
		await find('[data-testid="move-tool"][aria-pressed=true]').click();
		await find('[data-testid="move-tool"][aria-pressed=false]').waitFor();

		const initial = { position, rotation, scale: position.map(() => 1), visible: true };
		const turned = { ...initial, rotation: rotation.with(...turn) };
		const moved = { ...turned, position: position.with(0, x) };
		const scaled = { ...moved, scale: initial.scale.with(...grow) };
		const hidden = { ...scaled, visible: false };
		const angle = field(`rotation-${turn[0]}`);
		const size = field(`scale-${grow[0]}`);
		await values(initial);
		assert.equal(await field("tint-hex").count(), 0, `${parent} has no drawing or surface to tint`);
		await history(false, false);
		for (const invalid of [0, -1, 0.009, 101]) {
			await enter(size, invalid);
			await values(initial);
		}
		await enter(angle, 17, "Escape");
		await values(initial);
		await history(false, false);

		await enter(angle, turn[1]);
		await history(true, false);
		await values(turned);
		await enter(inspector.getByLabel("X konumu", { exact: true }), x);
		await values(moved);
		// Exercise both decimal separators in the Turkish UI.
		await enter(size, position.length === 2 ? grow[1].toLocaleString("tr-TR") : grow[1]);
		await values(scaled);
		const visible = await originalPixels();
		await field("visible-toggle").click();
		await values(hidden);
		await pixels(`hidden ${parent}`, ({ orange }) => orange < visible.orange * 0.05);
		// The child still has its own visibility checked under a hidden parent.
		await select(shape);
		await values({ visible: true });
		await inspector.getByText("Üst düğüm gizli", { exact: true }).waitFor();
		await undo.click();
		await selected(path);
		await values(scaled);
		await restored(visible);
		for (const expected of [moved, turned, initial]) {
			await undo.click();
			await values(expected);
		}
		await history(false, true);
		for (const expected of [turned, moved, scaled, hidden]) {
			await redo.click();
			await values(expected);
		}
		await history(true, false);
		await field("visible-toggle").click();
		await values(scaled);
		await undo.click();
		await values(hidden);
		await undo.click();
		await values(scaled);
		console.log(`PASS ${parent}: angle → position → scale → visibility, mixed Undo/Redo, rendered restoration`, visible);

		// A transformed parent must not leak into the child's local angle/scale.
		await select(shape);
		const local = { ...initial, position: moved.position, rotation: rotation.map(() => 0) };
		const { tint } = await values(local);
		assert.match(tint, /^#[0-9a-f]{6}$/);
		const hex = field("tint-hex");
		await enter(hex, "#123");
		await values({ tint });
		await hex.click();
		await page.keyboard.press("End");
		await page.keyboard.press("Backspace");
		assert.equal((await hex.inputValue()).length, 6);
		await page.keyboard.press("Control+KeyZ");
		assert.equal((await hex.inputValue()).toLowerCase(), tint, "native text undo was swallowed");
		await page.keyboard.press("Escape");
		await selected(shape);
		await history(true, true);

		const before = await originalPixels();
		const green = "#2ee95a";
		await enter(hex, green);
		await history(true, false);
		await values({ ...local, tint: green });
		const tinted = () =>
			pixels(`green ${child}`, ({ orange, green }) => orange < before.orange * 0.05 && green > before.orange * 0.6);
		const after = await tinted();
		await page.screenshot({ path: `.cache/properties-${scene.toLowerCase()}.png` });
		await playKey(shape, "Control+KeyZ");
		await values({ ...local, tint: green });
		await history(true, false);
		await undo.click();
		await values({ ...local, tint });
		await restored(before);
		await playKey(shape, "Control+Shift+KeyZ");
		await values({ ...local, tint });
		await history(true, true);
		await redo.click();
		await values({ ...local, tint: green });
		await tinted();
		await select(path);
		await values(scaled);
		assert.deepEqual(read(), original, `${name} changed during Inspect or Play`);

		await click("Önizlemeyi yeniden başlat");
		await inspector.waitFor({ state: "detached" });
		await waitNode(path);
		await select(path);
		await values(initial);
		await history(false, false);
		await select(shape);
		await values({ tint });
		await click("Projeler");
		await find("#game-folder").waitFor();
		assert.deepEqual(read(), original, `${name} changed on disk`);
		console.log(
			`PASS ${child}: rendered tint and Undo, native Ctrl+Z, Play isolation, reload and byte-exact sources`,
			{ before, after },
		);
	}

	await exercise({
		kind: "2D · Körfez", scene: "Bay", parent: "Pilot", child: "Boat",
		position: [320, 180], rotation: [0], turn: [0, -18], x: 344, grow: [0, 1.4],
	});
	await exercise({
		kind: "3D · Plato", scene: "Plateau", parent: "Block", child: "Stone",
		position: [0, 0, 0], rotation: [0, 32, 0], turn: [1, -24], x: 0.5, grow: [2, 1.3],
	});
	assert.deepEqual(errors, []);
}
