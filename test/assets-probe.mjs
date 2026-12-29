import { capture, english } from "./gallery-english.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// Use the actual OS/browser drag event pipeline, including drops over Pi's
// own composer. Only a transient marker may be exported from the shelf.
async function mixedPreview({ page, click, fields, gallery, original }) {
	const get = (id) => page.getByTestId(id);
	const preview = get("quote-preview");
	const panel = get("agent-panel");
	const inspector = get("inspector");
	const card = (key) => page.locator('[data-testid="asset-card"][data-key="' + key + '"]');
	const node = (name) => page.locator('[data-path="/root/Game/' + name + '"]');
	const editor = page.locator("[contenteditable=true]").first();
	const rows = get("reference-row");
	const select = async (name) => {
		await node(name).click();
		await inspector
			.locator("dd")
			.first()
			.getByText("/root/Game/" + name, { exact: true })
			.waitFor();
		await inspector.getByRole("button", { name: gallery ? "Quote" : "Alıntıla" }).click();
		await preview.filter({ hasText: "/root/Game/" + name }).waitFor();
	};
	const text = () => preview.textContent();
	const add = page.locator("[data-add-quote]");
	// Dragging across or releasing above the game must never give the
	// iframe the drop. A second gesture can target the collapsed Agent button.
	const toggle = page.getByLabel("Agent paneli", { exact: true });
	await toggle.click();
	const box = await card("pilot.gd").boundingBox();
	const game = await page.locator('iframe[title^="Godot ·"]').boundingBox();
	const header = await toggle.boundingBox();
	async function gesture(x, y) {
		await page.mouse.move(box.x + 16, box.y + 22);
		await page.mouse.down();
		await page.mouse.move(box.x + 25, box.y + 22, { steps: 4 });
		await page.locator("[data-lifting=true]").waitFor();
		await page.mouse.move(x, y, { steps: 16 });
		await page.mouse.move(x + 1, y);
		await page.mouse.up();
		await page.locator("[data-lifting=true]").waitFor({ state: "detached", timeout: 3000 });
	}
	await gesture(game.x + game.width / 2, game.y + game.height / 2);
	assert.equal(await preview.count(), 0);
	await gesture(header.x + 12, header.y + 11);
	await preview.waitFor();
	assert((await text()).includes("res://pilot.gd"));
	assert.equal(await fields(), original);
	await get("edit-quotes").click();
	await rows.first().getByLabel("Alıntıyı sil").press("Enter");
	await preview.waitFor({state: "detached"});
	assert(await toggle.evaluate((el) => el === document.activeElement), "lost focus after removing final quote");
	const active = async (button) =>
		assert(
			await button.evaluate((el) => {
				const b = el.getBoundingClientRect();
				return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
			}),
			"action initially occluded",
		);

	await card("pilot.gd").evaluate((el) => {
		window.addEventListener(
			"dragstart",
			(event) => {
				const d = event.dataTransfer;
				el.dataset.exported = JSON.stringify({
					types: Array.from(d.types),
					plain: d.getData("text/plain"),
					files: d.files.length,
				});
			},
			{ once: true },
		);
	});
	const frame = page.locator("[data-agent-access]");
	const collect = async () => {
		await card("pilot.gd").dragTo(editor);
		await preview.waitFor();
		const first = await text();
		assert(first.includes("res://pilot.gd") && !first.includes("extends"));
		assert.deepEqual(JSON.parse(await card("pilot.gd").getAttribute("data-exported")), {
			types: ["application/x-studio-local-reference"],
			plain: "",
			files: 0,
		});
		assert.equal(await fields(), original);
		assert.equal(await page.locator("[data-agent-access]").count(), 0);
		await card("pilot.gd").dragTo(panel);
		assert.equal(await text(), first);
		await panel.getByText(gallery ? /already in the preview/ : /zaten önizlemede/).waitFor();
		// A selected card has no effect until the explicit keyboard action.
		await card("hud.tscn").focus();
		await page.keyboard.press("Enter");
		assert.equal(await text(), first);
		await get("asset-quote").press("Enter");
		const pair = await text();
		assert(pair.startsWith(first + "\n\n") && pair.includes("res://hud.tscn"));
		await select("Pilot");
		const triple = await text();
		assert(triple.startsWith(pair + "\n\n"));
		await frame.locator("summary").click();
		const json = JSON.parse(await get("frame-preview").innerText());
		assert.equal(json.nodes[0].path, "/root/Game/Pilot");
		assert(!JSON.stringify(json).includes("sha256"));
		await frame.locator("summary").click();
		await select("HUD");
		await frame.waitFor({ state: "detached" });
		assert.equal(await fields(), original);
		await active(add);
		const four = await text();
		assert(four.startsWith(triple + "\n\n"));
		assert(!four.includes("extends Node2D"));
		await get("edit-quotes").click();
		assert.equal(await rows.count(), 4);
		if (gallery) await page.getByRole("dialog", { name: "Edit quotes" }).screenshot({ path: ".cache/gallery/references.png", animations: "disabled" });
		return {first, pair, triple};
	};
	const {first, pair, triple} = gallery ? await english(page, collect) : await collect();
	const dialog = page.getByRole("dialog", { name: "Alıntıları düzenle" });
	await rows.nth(2).getByLabel("Yukarı taşı").click();
	await rows.nth(1).getByLabel("Yukarı taşı").press("Enter");
	assert((await text()).startsWith(triple.slice(pair.length + 2)));
	assert.equal(await dialog.locator("pre").textContent(), await text());
	await rows.nth(3).getByLabel("Alıntıyı sil").click();
	await rows.first().getByLabel("Aşağı taşı").click();
	await page.keyboard.press("Escape");
	await dialog.waitFor({ state: "hidden" });
	await frame.waitFor();
	assert((await text()).startsWith(first));
	assert.equal(await fields(), original);
	const size = page.viewportSize();
	await page.setViewportSize({ width: 819, height: 576 });
	await page.locator("[inert] [aria-label='Kamera başlangıcı']").waitFor({ state: "attached" });
	await active(add);
	await page.setViewportSize(size);
	await page.locator("[inert] [aria-label='Kamera başlangıcı']").waitFor({ state: "detached" });
	await get("edit-quotes").click();
	await rows.nth(1).getByLabel("Alıntıyı sil").click();
	await click("Kapat");
	assert.equal(await text(), pair);
	await add.click();
	await preview.waitFor({ state: "detached" });
	const inserted = await editor.innerText();
	assert.equal(inserted.split("res://pilot.gd").length, 2, JSON.stringify(inserted.slice(-1000)));
	assert.equal(inserted.split("res://hud.tscn").length, 2);
	assert(inserted.indexOf("res://pilot.gd") < inserted.indexOf("res://hud.tscn"));
	assert(!inserted.includes("extends Node2D"));
	await node("Pilot").click();
	await card("game.gd").click();
	console.log(
		"PASS native marker-only drag, mixed 2+2 preview, duplicate suppression, frame separation, keyboard, reorder, remove, compact controls, insert once",
	);
}

export async function checkShelf({ page, fields, click, installed, gallery, studio }) {
	const byId = (id) => page.getByTestId(id);
	const toggle = byId("assets-toggle"),
		drawer = byId("asset-browser");
	const quote = byId("quote-preview");
	const cards = byId("asset-card");
	const filter = byId("asset-kind");
	const search = byId("asset-search");
	const original = await fields();
	const selectedFrame = await page.locator('iframe[title^="Godot ·"]').getAttribute("src");
	assert.equal(await drawer.count(), 0);
	await toggle.click();
	await drawer.waitFor();
	await drawer.getByText("Açılış sahnesi", { exact: false }).waitFor();
	const list = () => cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-key")).sort());
	assert.deepEqual(
		await list(),
		Object.keys(installed)
			.filter((key) => key !== "project.godot")
			.sort(),
	);
	const pick = (key) => page.locator('[data-testid="asset-card"][data-key="' + key + '"]').click();
	const first = cards.first();
	await first.focus();
	await page.keyboard.press("End");
	assert(await cards.last().evaluate((n) => document.activeElement === n));
	await page.keyboard.press("Home");
	assert(await first.evaluate((n) => document.activeElement === n));
	assert.equal(await byId("asset-quote").count(), 0);
	await pick("pilot.gd");
	assert.equal(await quote.count(), 0);
	assert.equal(await fields(), original);
	await filter.selectOption("scene");
	assert.deepEqual(await list(), ["hud.tscn", "main.tscn", "pilot.tscn"]);
	assert.equal(await byId("asset-quote").count(), 0);
	await search.fill("PILOT");
	assert.deepEqual(await list(), ["pilot.tscn"]);
	await search.fill("unrelated text");
	assert.deepEqual(await list(), []);
	await search.fill("");
	await filter.selectOption("script");
	await pick("pilot.gd");
	assert.equal(await fields(), original);
	await byId("asset-quote").click();
	const preview = await quote.innerText();
	assert.match(preview, /res:\/\/pilot\.gd/);
	assert(preview.includes(createHash("sha256").update(installed["pilot.gd"]).digest("hex")));
	assert(!preview.includes("extends Node2D"));
	assert.equal(await fields(), original);
	await pick("hud.gd");
	assert.equal(await quote.innerText(), preview);
	assert(await byId("asset-quote").isEnabled());
	await click("Kaldır");
	await quote.waitFor({ state: "detached" });
	assert.equal(await fields(), original);
	await search.focus();
	await page.keyboard.insertText("pilot");
	await page.keyboard.press("Escape");
	assert.equal(await search.inputValue(),"");
	assert(await drawer.isVisible());
	await page.keyboard.press("Escape");
	await drawer.waitFor({ state: "detached" });
	await toggle.click();
	await drawer.waitFor();
	await filter.selectOption({ index: 0 });
	await pick("game.gd");
	if (gallery) {
		// Capture the asset browser only. Never publish the account or project path.
		await capture(page, drawer, ".cache/gallery/assets.png");
	}
	await byId("asset-quote").click();
	const text = await quote.innerText();
	assert.equal(await fields(), original);
	await page.locator("[data-add-quote]").click();
	await quote.waitFor({ state: "detached" });
	const after = await fields();
	assert(text.includes("res://game.gd") && after.includes("res://game.gd") && !after.includes("res://pilot.gd"));
	assert(!after.includes("extends Node2D"));
	assert.equal(await page.locator('iframe[title^="Godot ·"]').getAttribute("src"), selectedFrame);
	assert.equal(await studio().locator('iframe[title^="Godot ·"]').count(), 1);
	await mixedPreview({ page, click, fields, gallery, original: after });
	await toggle.click();
	await drawer.waitFor({ state: "detached" });
	console.log(
		"PASS packaged resources, search, filter, immutable preview, explicit draft insertion and viewport continuity",
	);
}

export async function checkPilotShelf(page) {
	await page.getByTestId("assets-toggle").click();
	const cards = page.getByTestId("asset-card");
	await cards.first().waitFor();
	assert.deepEqual(await cards.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-key")).sort()), [
		"pilot.gd",
		"pilot.tscn",
	]);
	await page.getByTestId("assets-toggle").click();
	console.log("PASS Pilot shelf excludes unrelated main/HUD resources");
}

// The game changes its current scene without a second launch. Check that
// the browser keeps the launch package, and that pages never leak selection.
export async function checkTransition({ dir, find, open, waitNode, page, click, mouse, errors }) {
	const folder = join(dir, "shelf");
	mkdirSync(folder);
	const resources = {
		"project.godot":
			'config_version=5\n[application]\nconfig/name="Launch shelf test"\nrun/main_scene="res://main.tscn"\n[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=360\n',
		"main.tscn":
			'[gd_scene format=3]\n[ext_resource type="Script" path="res://door.gd" id="1"]\n[node name="Title" type="Node2D"]\nscript = ExtResource("1")\n',
		"next.tscn": '[gd_scene format=3]\n[node name="NextRoom" type="Node2D"]\n',
		"door.gd": `extends Node2D
${Array.from({ length: 14 }, (_, i) => `const Icon${i} = preload("res://icon${i}.gd")`).join("\n")}
const NEXT=preload("res://next.tscn")
func _input(event):
    if event is InputEventKey and event.pressed and event.keycode == KEY_ENTER:
        get_tree().change_scene_to_packed(NEXT)
`,
	};
	for (let i = 0; i < 14; i++) resources[`icon${i}.gd`] = 'extends RefCounted\nconst INK=Color("2e4657")\n';
	for (const [key, body] of Object.entries(resources)) writeFileSync(join(folder, key), body);
	await find("#game-folder").fill(folder);
	await find("[data-scan]").click();
	await open();
	await waitNode("/root/Title");
	const trigger = page.getByTestId("assets-toggle"),
		cards = page.getByTestId("asset-card"),
		drawer = page.getByTestId("asset-browser");
	async function inspect() {
		await trigger.click();
		await drawer.waitFor();
		const keys = () => cards.evaluateAll((list) => list.map((n) => n.dataset.key));
		const first = await keys();
		assert.equal(first.length, 12);
		assert.equal(first[0], "main.tscn");
		assert((await cards.first().innerText()).includes("Açılış sahnesi"));
		await cards.first().click();
		await click("Sonraki sayfa");
		assert.equal(await page.getByTestId("asset-quote").count(), 0);
		const rest = await keys();
		assert.equal(rest.length, 5);
		assert(rest.includes("next.tscn"));
		const next = page.locator('[data-key="next.tscn"]');
		assert(!(await next.innerText()).includes("Açılış sahnesi"));
		await click("Önceki sayfa");
		await trigger.click();
		return [...first, ...rest];
	}
	const start = await inspect();
	await click("Boş oturum aç");
	await page.locator('[aria-label="Proje oturumu"] option').nth(1).waitFor({ state: "attached" });
	await find('[data-path="/root/Title"]').click();
	await click("Alıntıla");
	const pre = page.getByTestId("quote-preview");
	await page.locator("[data-agent-access]").waitFor();
	await trigger.click();
	await cards.first().click();
	const add = page.getByTestId("asset-quote");
	await add.click();
	const frozen = await pre.textContent();
	await add.click();
	await page.getByText(/zaten önizlemede/).waitFor();
	await trigger.click();
	await click("Play");
	await page.waitForTimeout(250);
	await mouse(320, 180);
	await page.keyboard.press("Enter");
	await waitNode("/root/NextRoom");
	await click("Inspect");
	await waitNode("/root/NextRoom");
	await page.getByText("Önceki çalışmadan alıntı var.").waitFor();
	assert.equal(await pre.textContent(), frozen);
	assert.equal(await page.locator("[data-agent-access]").count(), 0);
	await click("Kaldır");
	assert.deepEqual(await inspect(), start);
	assert.deepEqual(errors, []);
	console.log("PASS 17 packaged resources, 12 + 5 paging, Enter → NextRoom → Inspect retains launch scene");
}
