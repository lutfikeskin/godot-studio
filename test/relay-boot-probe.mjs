import assert from "node:assert/strict";

// Real signed Pi resources, real Godot engine. Inject only startup faults in
// this test browser; never emulate a game outcome or print a signed URL.
export async function checkRelayBoot(page) {
	const wasm = (url) => url.pathname.endsWith("/stage.wasm");
	let downloads = 0;
	page.on("request", (request) => {
		if (wasm(new URL(request.url()))) downloads++;
	});
	await page.addInitScript(() => {
		if (!location.pathname.endsWith("/frame.html")) return;
		const mode = parent.sessionStorage.getItem("relay-probe");
		if (mode === "no-gl") {
			const original = HTMLCanvasElement.prototype.getContext;
			HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
				return kind === "webgl2" ? null : original.call(this, kind, ...args);
			};
		}
		if (mode === "reject" || mode === "unsupported") {
			WebAssembly.instantiateStreaming = async (response) => {
				// Simulate a rejected, already consumed response. Never initiate a second download.
				await (await response).arrayBuffer();
				throw new TypeError("Fixture: streaming unsupported");
			};
			if (mode === "unsupported")
				WebAssembly.instantiate = async () => {
					throw new Error("private fixture failure");
				};
		}
	});
	const select = (mode) => page.evaluate((s) => sessionStorage.setItem("relay-probe", s), mode);
	const retry = page.getByRole("button", { name: "Tekrar dene", exact: true });
	await select("no-gl");
	await page.locator("[data-demo]").click();
	await page.getByText(/WebGL 2 kullanılamıyor/).waitFor();
	assert.equal(downloads, 0);
	console.log("PASS WebGL unavailable before engine download");
	await select("download");
	await page.route(wasm, (route) => route.fulfill({ status: 503, body: "Unavailable" }), { times: 1 });
	await retry.click();
	await page.getByText(/Relay Point dosyaları indirilemedi/).waitFor();
	assert.equal(downloads, 1);
	console.log("PASS no automatic retry of signed URLs after a failed download");
	await select("unsupported");
	await retry.click();
	await page.getByText(/WebAssembly başlatılamadı/).waitFor({ timeout: 25000 });
	assert.equal(downloads, 2);
	assert(!(await page.locator("body").innerText()).includes("private fixture"));
	console.log("PASS rejected stream and failed buffered startup reported without leaking signed resources");

	await select("reject");
	let waited = false;
	await page.route(
		wasm,
		async (route) => {
			const response = await route.fetch({ timeout: 20000 });
			assert.equal(response.status(), 200);
			await page.waitForTimeout(31000);
			waited = true;
			await route.fulfill({ response });
		},
		{ times: 1 },
	);
	const started = Date.now();
	await retry.click();
	await page.getByText(/Relay Point yükleniyor/).waitFor();
	await page.evaluate(() => {
		Object.defineProperty(navigator, "languages", { value: ["en-GB"], configurable: true });
		window.dispatchEvent(new Event("languagechange"));
	});
	await page.getByText(/Loading Relay Point.*MiB received/).waitFor();
	await page.locator('[data-node="Beacon"]').waitFor({ timeout: 75000 });
	assert(waited && Date.now() - started >= 31000);
	assert.equal(downloads, 3, "reused a one-use asset URL or reloaded on language change");
	assert.equal(await page.locator("iframe").count(), 1);
	await page.locator('[data-node="Beacon"]').click();
	await page.getByTestId("inspector").getByText("/root/Relay/Beacon", { exact: true }).waitFor();
	console.log(
		"PASS real demo scene and selection after delayed response, language switch and rejected streaming; one WASM request",
		Date.now() - started,
	);
}
