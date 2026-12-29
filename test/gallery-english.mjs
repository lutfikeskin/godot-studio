import assert from "node:assert/strict";

// Only on the disposable browser page. Use the actual preference listener,
// not translated DOM text or an edited screenshot. Restore the test locale.
export async function english(page, capture) {
	await page.evaluate(() => {
		if (Object.hasOwn(navigator, "languages")) throw Error("Unexpected language override");
		Object.defineProperty(navigator, "languages", { value: ["en-GB"], configurable: true });
		window.dispatchEvent(new Event("languagechange"));
	});
	try {
		await page.locator("[lang=en][dir=ltr]").last().waitFor();
		return await capture();
	} finally {
		await page.evaluate(() => {
			delete navigator.languages;
			window.dispatchEvent(new Event("languagechange"));
		});
		await page.locator("[lang=tr][dir=ltr]").last().waitFor();
	}
}

export async function capture(page, target, path, options = {}) {
	const shot = async () => {
		if (path.startsWith(".cache/gallery/")) {
			for (const mask of options.mask ?? []) {
				await mask.first().waitFor();
				assert.equal(
					await mask.count(),
					path.endsWith("/native.png") ? 2 : 1,
					"Unexpected project path mask count",
				);
			}
		}
		await target.screenshot({ path, animations: "disabled", ...options });
	};
	if (path.startsWith(".cache/gallery/")) await english(page, shot);
	else await shot();
}

export async function inspectFerry(page) {
	await english(page, async () => {
		const studio = page.locator("section[aria-labelledby][lang=en]");
		const inspector = page.getByTestId("inspector");
		await page.locator('[data-path="/root/Harbor/Ferry"]').click();
		await inspector.getByText("/root/Harbor/Ferry", { exact: true }).waitFor();
		await inspector.getByRole("button", { name: "Quote", exact: true }).click();
		await page.getByTestId("quote-preview").waitFor();
		await inspector.evaluate((panel) => panel.scrollTo({ top: 0, behavior: "instant" }));
		const size = page.viewportSize();
		const scheme = await page.evaluate(() => document.documentElement.getAttribute("data-color-scheme"));
		try {
			// Fit the 16:9 harbor between the actual editor panels.
			await page.setViewportSize({ width: 1720, height: 846 });
			await studio.locator("footer").filter({ hasText: "FPS" }).waitFor();
			assert(!/[İıĞğŞşÇçÖöÜü]/.test(await studio.innerText()), "Check gallery language");
			for (const mode of ["light", "dark"]) {
				await page.evaluate((s) => (document.documentElement.dataset.colorScheme = s), mode);
				const name = mode === "light" ? "inspect" : "inspect-dark";
				await studio.screenshot({ path: ".cache/gallery/" + name + ".png", animations: "disabled" });
			}
		} finally {
			await page.setViewportSize(size);
			await page.evaluate(
				(s) =>
					s === null
						? document.documentElement.removeAttribute("data-color-scheme")
						: document.documentElement.setAttribute("data-color-scheme", s),
				scheme,
			);
		}
		await page.getByRole("button", { name: "Remove", exact: true }).click();
		await page.getByTestId("quote-preview").waitFor({ state: "detached" });
	});
}

// Translate only the display strings in the disposable Orbit Post draft.
// The checked-in game, regression fixture and normal replay stay unchanged.
export function galleryHud(source) {
	const strings = {
		"YÖRÜNGE POSTASI": "ORBIT POST",
		PUAN: "SCORE",
		İSTASYON: "STATION",
		PAKET: "PARCEL",
		"Teslimat tamam!": "Delivered!",
		"Yeniden başla": "Restart",
		"İstasyona götür": "Fly to the station",
		"Paketi al": "Pick up the parcel",
		"Önce paketi al!": "Get the parcel first!",
		"Sol / Sağ ok   Hareket": "Left / Right   Move",
	};
	for (const [from, to] of Object.entries(strings)) {
		assert(source.includes(from));
		source = source.replace(from, to);
	}
	return source;
}
