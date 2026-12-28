import assert from "node:assert/strict";

// Retain the *browser* port in the disposable harness solely for delaying
// delivery during one case. Never manufacture a packet or touch the game.
export async function watchResetPort(page) {
	await page.evaluate(() => {
		function listen(e) {
			if (
				e.data?.channel !== "studio.port" ||
				e.source !== document.querySelector('iframe[title^="Godot ·"]')?.contentWindow
			)
				return;
			window.removeEventListener("message", listen);
			window.resetPort = e.ports[0];
		}
		window.addEventListener("message", listen);
	});
}

// Lamp Route, main.tscn. Use real keyboard input; do not wait for the new
// scene before clicking Inspect or the reload race disappears.
export async function checkReset(page) {
	const button = (name) => page.getByRole("button", { name, exact: true });
	const gate = page.locator('[data-path="/root/LampRoute/Level/Gate"]');
	const x = page.getByLabel("X konumu");
	const undo = button("Düzenlemeyi geri al");
	const play = async () => {
		await button("Play").click();
		await page.locator('[data-path="/root/LampRoute"]:disabled').waitFor();
	};
	await gate.click();
	assert.equal(await x.inputValue(), "452");
	await x.fill("500");
	await x.press("Enter");
	await page.locator('[data-testid="undo-move"]:enabled').waitFor();
	await play();
	await button("Inspect").click();
	assert.equal(await x.inputValue(), "500");
	await undo.click();
	await page.locator('[data-testid="undo-move"]:disabled').waitFor();
	assert.equal(await x.inputValue(), "452");

	for (let i = 0; i < 4; i++) {
		const before = await gate.getAttribute("data-node");
		await play();
		await page.frameLocator('iframe[title^="Godot · "]').locator("#scene").click();
		await page.keyboard.press("r");
		await button("Inspect").click({ force: true });
		// Both a new instance and an enabled tree are required: neither a
		// swallowed R nor pausing only the outgoing scene counts as success.
		await page.locator(`[data-path="/root/LampRoute/Level/Gate"]:not([data-node="${before}"]):enabled`).waitFor();
		assert.equal(await page.getByTestId("inspector").count(), 0);
	}
	const last = await gate.getAttribute("data-node");
	await play();
	await page.frameLocator('iframe[title^="Godot · "]').locator("#scene").click();
	const release = await page.evaluateHandle(() => {
		const port = window.resetPort;
		const incoming = port.onmessage;
		const queued = [];
		port.onmessage = (e) => queued.push(e);
		return () => {
			port.onmessage = incoming;
			for (const e of queued) incoming.call(port, e);
			return queued.filter((e) => e.data.type === "scene").length;
		};
	});
	await page.keyboard.press("r");
	await page.waitForTimeout(400);
	assert.equal(await gate.getAttribute("data-node"), last);
	await button("Inspect").click();
	await page.waitForTimeout(100);
	assert((await release.evaluate((resume) => resume())) > 0);
	await release.dispose();
	await page
		.locator(`[data-path="/root/LampRoute/Level/Gate"]:not([data-node="${last}"]):enabled`)
		.waitFor({ timeout: 3000 });
	console.log("PASS Inspect while the new run's real WebGL packets are delayed by 500ms");
	await page.locator('[data-path="/root/LampRoute"]').click();
	const inspector = page.getByTestId("inspector");
	await inspector.getByText("/root/LampRoute", { exact: true }).waitFor();
	assert.doesNotMatch(await inspector.innerText(), /Sinyaller/);
	await button("Alıntıla").click();
	const preview = page.getByTestId("quote-preview");
	assert.match(await preview.innerText(), /\/root\/LampRoute/);
	assert.doesNotMatch(await preview.innerText(), /Sinyaller:/);
	await button("Kaldır").click();
	console.log(
		"PASS Lamp Route: Undo after Play, 4 R → immediate Inspect resets, clean root signals in Inspector and quote",
	);
}
