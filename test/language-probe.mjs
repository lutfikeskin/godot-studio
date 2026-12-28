import { strict as assert } from "node:assert";
import { serve } from "../scripts/serve.mjs";

// Only called from project-test against testServer's disposable owner.
// Use the real Pi preference and real browser languagechange subscriptions.
export async function checkLanguage({ page, dir, browser, origin }) {
	const byId = (id) => page.getByTestId(id);
	const button = (name) => page.getByRole("button", { name, exact: true });
	const label = (name) => page.getByLabel(name, { exact: true });
	const text = (value) => page.getByText(value, { exact: true });
	const project = page.locator("#game-name");
	const location = page.locator("#game-folder");
	const name = "Güneş Harbour";
	const languages = async (choice, host, studio = host) => {
		await page.locator("a[aria-label$='your settings']").click();
		await text("Preferences").click();
		await page.locator("[data-preference-choice$=language]").click();
		await page.getByText(choice, { exact: true }).last().click();
		await page.locator("html:lang(" + host + ")").waitFor();
		await page
			.locator("[lang=" + studio + "][dir=ltr]")
			.last()
			.waitFor();
		await page.keyboard.press("Escape");
		await page.locator("[role=dialog]:visible").waitFor({ state: "hidden" });
	};
	await page.goto(origin + "/");
	await text("Godot Studio").click();
	// Exercise a real non-Studio Pi catalog without changing the preferred
	// language on any account. The host follows German; Studio falls back.
	await button("New game").waitFor();
	await page.evaluate(() => {
		Object.defineProperty(navigator, "languages", { configurable: true, value: ["de-DE"] });
		window.dispatchEvent(new Event("languagechange"));
	});
	await page.locator("html:lang(de)").waitFor();
	assert(await button("New game").isVisible());
	assert.equal(await byId("project-library").evaluate((el) => el.closest("[lang]").lang), "en");
	await page.evaluate(() => {
		delete navigator.languages;
		window.dispatchEvent(new Event("languagechange"));
	});
	await page.locator("html:lang(en)").waitFor();
	await button("New game").click();
	assert.equal(await page.evaluate(() => navigator.language), "en-GB");
	await page.setViewportSize({ width: 390, height: 844 });
	assert(await byId("project-library").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
	await page.setViewportSize({ width: 1496, height: 950 });
	await location.fill(dir);
	await project.fill("bad?");
	await button("Create project files").click();
	await page.getByText("Game names cannot contain", { exact: false }).waitFor();
	await languages("Türkçe", "tr");
	await button("Proje dosyalarını oluştur").waitFor();
	assert.equal(await project.inputValue(), "bad?");
	assert.equal(await location.inputValue(), dir);
	assert(!(await byId("project-library").innerText()).includes("Game names cannot"));
	await project.fill(name);
	await page.locator("[data-scan]").click();
	const trust = page.getByRole("checkbox");
	await trust.waitFor();
	assert.equal(await trust.isChecked(), false);
	await trust.click();
	await languages("English", "en");
	assert(await trust.isChecked());
	await button("Open in Studio").click();
	const pilot = page.locator('[data-path="/root/Bay/Pilot"]');
	await pilot.click({ timeout: 40000 });
	await button("Start empty session").click();
	await button("Inspect project").waitFor();
	await button("Quote").click();
	const preview = byId("quote-preview");
	await preview.waitFor();
	const node = await preview.textContent();
	assert(node.includes("Open scene: res://main.tscn"));
	assert(node.includes(name));
	assert(node.includes("World position: (320, 180)"));
	await byId("assets-toggle").click();
	const search = byId("asset-search");
	await search.fill("pilot");
	await byId("asset-card").click();
	await byId("asset-quote").click();
	await preview.filter({ hasText: "Asset reference" }).waitFor();
	const frozen = await preview.textContent();
	const session = await page.locator("iframe[title^='Godot ·']").elementHandle();
	const drafts = () =>
		page
			.locator("[contenteditable=true],textarea")
			.evaluateAll((els) => els.map((el) => el.innerText || el.value).join(""));
	await languages("Türkçe", "tr");
	assert.equal(await search.inputValue(), "pilot");
	assert.equal(await preview.textContent(), frozen);
	assert.equal(await label("X konumu").inputValue(), "320");
	assert(!(await drafts()).includes("res://pilot.gd"));
	await byId("assets-toggle").click();
	await button("Kaldır").click();
	await languages("Browser language", "en");
	assert(await session.evaluate((el) => el.isConnected));
	assert.equal(await label("X position").inputValue(), "320");
	await label("Search nodes").waitFor();
	await button("Quote").click();
	await preview.waitFor();
	assert.equal((await preview.textContent()).match(/Run: (\S+)/)[1], node.match(/Run: (\S+)/)[1]);
	await text("Share with agent tools…").click();
	await button("Share frame · 2 min").click();
	await button("Revoke access").waitFor();
	await languages("Türkçe", "tr");
	await button("Erişimi kapat").waitFor();
	await languages("English", "en");
	await button("Preview GDScript").click();
	await byId("script-preview").waitFor();
	assert((await byId("script-preview").innerText()).includes("extends Area2D"));
	// A translated duplicate warning must not reset the outer scroll area
	// that keeps the preview or a running playtest visible.
	await button("Quote").click();
	const refs = byId("reference-list");
	await refs.getByText(/already in the preview/).waitFor();
	const top = await refs.evaluate((el) => {
		const area = el.parentElement;
		area.scrollTop = area.scrollHeight;
		return area.scrollTop;
	});
	assert(top > 0);
	await languages("Türkçe", "tr");
	await refs.getByText(/zaten önizlemede/).waitFor();
	assert(await refs.evaluate((el) => el.parentElement.scrollTop > 0));
	assert(await byId("script-preview").isVisible());
	await languages("English", "en");
	await button("Close preview").click();
	await button("Revoke access").click();
	await button("Inspect project").click();
	const dialog = page.locator("dialog[open]");
	await dialog.getByRole("checkbox").click();
	await button("Start Project Review · 15 min").click();
	await button("Manage permission").waitFor();
	await page.keyboard.press("Escape");
	await dialog.waitFor({ state: "hidden" });
	await languages("Türkçe", "tr");
	await button("İzni yönet").waitFor();
	await languages("Browser language", "en");
	await button("Manage permission").click();
	await text("Playtest with the agent · off").click();
	await button("Allow 3 playtests").waitFor();
	await button("Add game brief to draft").click();
	await page.waitForFunction(() =>
		[...document.querySelectorAll("[contenteditable=true],textarea")].some((el) =>
			(el.innerText || el.value || "").includes("My game brief:"),
		),
	);
	const brief = await drafts();
	await languages("Türkçe", "tr");
	assert.equal(await drafts(), brief);
	assert(await session.evaluate((el) => el.isConnected));
	console.log(
		"PASS Pi en-GB, Home, library state/errors/trust, scene, quotes, permission continuity, unsubmitted draft",
	);

	// Host-free: an unsupported device defaults to English, then Turkish
	// without touching the canvas, selection, typed note or previous snapshot.
	const server = await serve();
	const standalone = await browser.newPage({ locale: "es-MX", viewport: { width: 1340, height: 900 } });
	try {
		await standalone.goto("http://127.0.0.1:" + server.address().port);
		await standalone.locator('[data-node="Beacon"]').click({ timeout: 35000 });
		const canvas = await standalone.locator("iframe").elementHandle();
		await standalone.getByLabel("Note", { exact: true }).fill("Keep · bağla");
		await standalone.getByRole("button", { name: "Quote", exact: true }).click();
		const result = standalone.getByTestId("draft");
		await result.waitFor();
		const old = await result.textContent();
		assert(old.includes("runtime · frame"));
		for (const [tag, locale, caption] of [
			["tr-TR", "tr", "Not"],
			["en-US", "en", "Note"],
		]) {
			await standalone.evaluate((tag) => {
				Object.defineProperty(navigator, "languages", { configurable: true, value: [tag] });
				window.dispatchEvent(new Event("languagechange"));
			}, tag);
			const note = standalone.getByLabel(caption, { exact: true });
			await note.waitFor();
			assert.equal(await note.inputValue(), "Keep · bağla");
			assert.equal(await standalone.locator("html").getAttribute("lang"), locale);
			assert.equal(await result.textContent(), old);
			assert(await canvas.evaluate((el) => el.isConnected));
		}
		console.log("PASS standalone fallback + languagechange, retained Godot frame, frozen draft and typed note");
	} finally {
		await standalone.close();
		server.close();
	}
}
