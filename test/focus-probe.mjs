import assert from "node:assert/strict";

// Run on a fresh Inspect project with the asset drawer closed. Exercise the
// real browser tab order across the opaque frame, not synthetic key events.
export async function checkViewportFocus(page) {
	const viewport = page.locator('iframe[title^="Godot ·"]');
	const frame = viewport.contentFrame();
	const canvas = frame.locator("#scene");
	const camera = '[aria-label="Kamera başlangıcı"]';
	const home = page.locator(`${camera}:focus`);
	const stage = frame.locator("#scene:focus");
	const shelf = page.locator('[data-testid="assets-toggle"]:focus');
	const press = async (key, target) => {
		await page.keyboard.press(key);
		await target.waitFor({ timeout: 2500 });
	};
	await page.locator(camera).click();
	await press("Tab", stage);
	assert.notEqual(await canvas.evaluate((el) => getComputedStyle(el).outlineStyle), "none");
	await press("Tab", shelf);
	await press("Shift+Tab", stage);
	await press("Shift+Tab", home);
	await canvas.click();
	await stage.waitFor();
	await press("Escape", home);

	const mode = async (name) => {
		await page.getByRole("button", { name, exact: true }).click();
		await page.getByRole("button", { name, exact: true, pressed: true }).waitFor();
	};
	await mode("Play");
	assert(!(await canvas.evaluate(() => document.hasFocus())), "Play stole focus before a canvas click");
	assert(await viewport.evaluate((el) => el.tabIndex < 0), "Tab can put keyboard focus into Play without a click");
	await canvas.click();
	await stage.waitFor();
	// A focus-only assertion would also pass if we swallowed the game's keys.
	const listen = await canvas.evaluateHandle((node) => {
		const keys = [];
		const record = (e) => {
			if (e.isTrusted && e.key !== "Shift") keys.push((e.shiftKey ? "Shift+" : "") + e.key);
		};
		node.addEventListener("keydown", record);
		return () => {
			node.removeEventListener("keydown", record);
			return keys;
		};
	});
	const gameKeys = ["Tab", "Shift+Tab", "Escape", "ArrowRight"];
	for (const key of gameKeys) await press(key, stage);
	assert.equal(await canvas.evaluate((el) => getComputedStyle(el).outlineStyle), "none");
	assert.deepEqual(await listen.evaluate((finish) => finish()), gameKeys);
	await listen.dispose();
	const size = page.viewportSize();
	await page.setViewportSize({ width: 819, height: 576 });
	await page.locator('[aria-label="Agent paneli"]:focus').waitFor({ timeout: 2400 });
	assert(!(await canvas.evaluate(() => document.hasFocus())), "obscured Play still receives input");
	await page.locator("[inert] iframe").waitFor({ state: "attached" });
	await mode("Play");
	await page.locator("[inert] iframe").waitFor({ state: "detached" });
	await page.setViewportSize(size);
	await page.getByRole("button", { name: "Agent paneli", exact: true }).click();
	await mode("Inspect");
	await page.locator(camera).click();
	await press("Tab", stage);
	await press("Escape", home);
	console.log("PASS Inspect Tab, Shift+Tab and Escape leave the viewport; clicked Play keeps the game's keys");
}
