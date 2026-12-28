import assert from "node:assert/strict";

// Playwright marks subsequent down events as repeat until keyup. Wait for
// the changed action before repeating, as on a slow permission request.
export async function holdEnter(page, action, next) {
	const button = (name) => page.getByRole("button", { name, exact: true });
	await button(action).focus();
	await page.keyboard.down("Enter");
	try {
		const replacement = button(next);
		await replacement.waitFor();
		await page.waitForFunction(
			(name) =>
				Array.from(document.querySelectorAll("dialog[open] button")).some(
					(el) => el.textContent.trim() === name && !el.disabled && el.getAttribute("aria-busy") !== "true",
				),
			next,
		);
		assert(await replacement.evaluate((el) => document.activeElement === el));
		await page.keyboard.down("Enter");
		await page.keyboard.down("Enter");
	} finally {
		await page.keyboard.up("Enter");
	}
	await page.waitForTimeout(300);
	assert(await button(next).isVisible(), "Holding Enter activated " + next);
}

export async function compactTrial(page) {
	const size = page.viewportSize();
	await page.locator('[data-path="/root/Game"]').click();
	await page.getByTestId("inspector").getByRole("button", { name: "Alıntıla" }).click();
	const preview = page.getByTestId("quote-preview");
	await preview.waitFor();
	const text = await preview.textContent();
	await page.setViewportSize({ width: 819, height: 500 });
	await page.locator("[inert] iframe").waitFor({ state: "attached" });
	return async () => {
		assert.equal(await preview.textContent(), text);
		await page.setViewportSize(size);
		await page.getByRole("button", { name: "Kaldır", exact: true }).click();
		console.log("PASS compact visual run behind a retained quote");
	};
}
