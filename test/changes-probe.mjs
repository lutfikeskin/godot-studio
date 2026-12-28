import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Delay the real Relay response at the host boundary. The existing node
// reference must not become a moving target for an Add-to-draft gesture.
export async function checkPendingPreview(page) {
    const list = page.getByTestId("reference-list");
    const preview = page.getByTestId("quote-preview");
    const add=page.locator("[data-add-quote]");
    const nodeQuote = await preview.textContent();
    const canvas=page.frameLocator("iframe").locator("canvas");
    const frame=await (await canvas.elementHandle()).ownerFrame();
    async function delay(){
        await frame.evaluate(()=>{
            const send=window.StudioTransport.send;
            window.pendingReply=null;
            window.StudioTransport.send=json=>{
                if(!JSON.parse(json).changeRequest)return send(json);
                window.StudioTransport.send=send;
                window.pendingReply=()=>send(json);
            };
        });
        await page.getByTestId("changes-quote").click();
        await frame.waitForFunction(()=>!!window.pendingReply);
        assert(await add.isDisabled(),"wait for the engine before allowing a draft action");
        assert.equal(await preview.textContent(),nodeQuote);
    }
    await delay();
    await page.waitForFunction(()=>document.querySelector("[data-add-quote]")?.matches(":enabled"),null,{timeout:5500});
    await page.getByTestId("undo-move").click();
    const trigger=page.getByTestId("changes-open");
    await trigger.filter({hasText:"2"}).waitFor();
    await frame.evaluate(()=>window.pendingReply());
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await preview.textContent(),nodeQuote,"late result resumed an expired request");
    assert(await page.getByTestId("redo-move").isEnabled(),"old check packet undid the history UI");
    assert.match(await trigger.textContent(),/2/,"old check packet restored the edited tint");
    await page.getByTestId("redo-move").click();
    await trigger.filter({hasText:"3"}).click();
    assert.equal(await preview.textContent(),nodeQuote);
    await delay();
    await frame.evaluate(()=>window.pendingReply());
    await preview.filter({hasText:"Görsel değişiklikler"}).waitFor();
    const quoted = await preview.textContent();
    assert(quoted.startsWith(nodeQuote+"\n\n"),"an existing quote must survive a visual preview");
    assert(quoted.includes('"field": "surface"'));
    assert.equal(await list.locator("output").count(),0,"a fresh Relay Point preview is not from a previous run");
    assert(await add.isEnabled());
    console.log("PASS demo preview preserves the node, blocks insertion while checking, rejects late results and shows no stale-run warning");
}

// The caller owns the disposable Pi, isolated browser and temporary library.
export async function checkChanges({ page, dir, find, click, open, waitNode, mouse, errors }) {
	const inspector = page.getByTestId("inspector");
	const axis = (name) => inspector.getByLabel(`${name} konumu`, { exact: true });
	const angle = inspector.getByTestId("rotation-0");
	const scale = inspector.getByTestId("scale-0");
	const tint = inspector.getByTestId("tint-hex");
	const undo = page.getByTestId("undo-move");
	const trigger = page.getByTestId("changes-open");
	const dialog = page.getByTestId("changes-dialog");
	const quote = dialog.getByTestId("changes-quote");
	const preview = page.getByTestId("agent-panel").getByTestId("quote-preview");
	const row = (field, stale = false) =>
		dialog.locator(`[data-testid="change-row"][data-field="${field}"][data-stale="${stale}"]`);
	const checkbox = (field) => row(field).getByTestId("change-select");
	const selected = (path) => inspector.getByText(path, { exact: true }).waitFor();
	async function select(path) {
		await find(`[data-node][data-path="${path}"]`).click();
		await selected(path);
	}

	// Wait for Godot's reply, not just the draft typed into the field. A
	// float32 basis may round the displayed angle or scale on decomposition.
	async function value(input, expected) {
		const deadline = Date.now() + 4500;
		let actual;
		do {
			await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
			actual = await input.inputValue();
			if (typeof expected === "string") {
				if (actual.toLowerCase() === expected) return;
			} else if (actual && Math.abs(Number(actual) - expected) < 0.001) return;
		} while (Date.now() < deadline);
		assert.fail(`${input}: expected ${expected}, got ${actual}`);
	}
	async function enter(input, next) {
		await input.fill(String(next));
		await input.press("Enter");
		await value(input, next);
	}

	async function start(kind, name, path, initialX) {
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
		async function clean() {
			await waitNode(path);
			await select(path);
			await value(axis("X"), initialX);
			assert(await undo.isDisabled());
			assert(!(await trigger.isVisible()), `${name} opened with visual changes`);
		}
		await clean();
		return async () => {
			assert.deepEqual(read(), original, `${name} changed while open`);
			await click("Önizlemeyi yeniden başlat");
			await inspector.waitFor({ state: "detached" });
			await clean();
			await click("Projeler");
			await find("#game-folder").waitFor();
			assert.deepEqual(read(), original, `${name} changed on disk`);
		};
	}

	async function show(fields, stalePath) {
		await trigger.click();
		await dialog.waitFor();
		assert.equal(await dialog.getByTestId("change-row").count(), fields.length + (stalePath ? 1 : 0));
		for (const field of fields) {
			assert(await checkbox(field).isChecked(), `${field} not selected on open`);
			assert(await checkbox(field).isEnabled());
			assert(await row(field).getByTestId("change-revert").isEnabled());
		}
		if (stalePath) {
			const stale = row("position", true);
			await stale.getByText(stalePath, { exact: true }).waitFor();
			const box = stale.getByTestId("change-select");
			assert(await box.isDisabled());
			assert(!(await box.isChecked()));
			assert(await stale.getByTestId("change-revert").isDisabled());
		}
	}
	async function close() {
		await dialog.getByTestId("changes-close").click();
		await dialog.waitFor({ state: "hidden" });
	}
	async function quoteOnly(expected) {
		assert.equal(await preview.count(), 0, "an edit or selection created a quote");
		await quote.click();
		await dialog.waitFor({ state: "hidden" });
		await preview.waitFor();
		const text = await preview.textContent();
		assert.match(text, /Görsel değişiklikler/);
		const payload = JSON.parse(text.split("\n").slice(1, -1).join("\n"));
		assert.deepEqual(Object.keys(payload).sort(), ["changes", "run", "scene"]);
		assert.equal(payload.scene, "res://main.tscn");
		assert.match(payload.run, /\S/);
		assert.deepEqual(payload.changes.toSorted((a, b) => a.field.localeCompare(b.field)), expected);
		assert.equal(await find("[data-agent-access]").count(), 0, "visual quotes must not offer a frame");
		assert.equal(await page.getByTestId("review-bar").count(), 0);
		return text;
	}

	const pilot = "/root/Bay/Pilot";
	const boat = `${pilot}/Boat`;
	const closeBay = await start("2D · Körfez", "Changes Bay", pilot, 320);
	// A bound, empty test session makes both accidental frame offers and
	// accidental insertion observable. Do not add to the draft or send it.
	await click("Boş oturum aç");
	await find("[data-project-access]").waitFor();
	const editors = find("[contenteditable=true], textarea");
	await editors.first().waitFor();
	const draft = () => editors.evaluateAll((fields) => fields.map((el) => el.innerText || el.value || ""));
	const initial = await draft();
	await enter(axis("X"), 344);
	await trigger.waitFor();
	await undo.click();
	await value(axis("X"), 320);
	await trigger.waitFor({ state: "hidden" });
	await page.getByTestId("redo-move").click();
	await value(axis("X"), 344);

	// Move Pilot after editing Boat's world X. The old child position is
	// now stale; tinting it in its new parent space is a fresh edit.
	await select(boat);
	await enter(axis("X"), 360);
	await select(pilot);
	await enter(axis("X"), 352);
	await enter(axis("Y"), 196);
	await enter(angle, -18);
	await enter(scale, 1.5);
	await select(boat);
	const originalTint = (await tint.inputValue()).toLowerCase();
	await enter(tint, "#2ee95a");
	await select(`${pilot}/Sail`);
	await inspector.getByTestId("visible-toggle").click();
	await inspector.locator('[data-testid="visible-toggle"]:not(:checked)').waitFor();
	await select(pilot);
	const fields = ["position", "pose", "self", "visible"];
	await show(fields, boat);
	await row("pose").getByTestId("change-revert").click();
	await value(angle, 0);
	await value(scale, 1);
	await value(axis("X"), 352);
	await row("pose").waitFor({ state: "hidden" });
	if (await dialog.isVisible()) await close();
	await undo.click();
	await value(angle, -18);
	await value(scale, 1.5);
	await show(fields, boat);
	for (const field of fields) await checkbox(field).uncheck();
	assert(await quote.isDisabled(), "quote enabled without a selected row");
	await checkbox("position").check();
	await checkbox("self").check();
	await dialog.screenshot({ path: ".cache/changes-bay.png", animations: "disabled" });
	const frozen = await quoteOnly([
		{ path: pilot, field: "position", before: [320, 180], after: [352, 196] },
		{ path: boat, field: "self", before: originalTint, after: "#2ee95a" },
	]);
	await find("[data-add-quote]").waitFor();
	assert.deepEqual(await draft(), initial);
	await enter(axis("X"), 368);
	assert.equal(await preview.textContent(), frozen);
	console.log("PASS Bay merged edits, single-step pose revert, stale child guards and selected-only frozen preview");

	await click("Play");
	await find(`[data-path="${pilot}"]:disabled`).waitFor();
	for (const item of [trigger, dialog, inspector, undo]) await item.waitFor({ state: "hidden" });
	await mouse(320, 180);
	await find('iframe[title^="Godot ·"]').contentFrame().locator("#scene:focus").waitFor();
	await page.keyboard.press("Control+KeyZ");
	await click("Inspect");
	await selected(pilot);
	await value(axis("X"), 368);
	await trigger.click();
	await dialog.waitFor();
	assert.equal(await dialog.getByTestId("change-row").count(), 5, "Play lost the run-local edits");
	await close();
	assert.equal(await preview.textContent(), frozen);
	assert.deepEqual(await draft(), initial);
	assert.equal(await find("[data-agent-access]").count(), 0);
	await closeBay();
	console.log("PASS Bay Play isolation, untouched composer, restart clears edits and byte-exact files");

	const block = "/root/Plateau/Block";
	const stone = `${block}/Stone`;
	const closePlateau = await start("3D · Plato", "Changes Plateau", block, 0);
	await enter(axis("X"), 0.5);
	await select(stone);
	const surface = (await tint.inputValue()).toLowerCase();
	await enter(tint, "#4a8fed");
	await show(["position", "surface"]);
	await quoteOnly([
		{ path: block, field: "position", before: [0, 0, 0], after: [0.5, 0, 0] },
		{ path: stone, field: "surface", before: surface, after: "#4a8fed" },
	]);
	assert.equal(await find('[aria-label="Proje oturumu"]').inputValue(), "", "a quote opened a session");
	await closePlateau();
	assert.deepEqual(errors, []);
	console.log("PASS Plateau world XYZ and surface preview, no automatic session, clean restart and byte-exact files");
}
