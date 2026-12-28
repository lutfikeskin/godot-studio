import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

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
	assert(await byId("asset-quote").isDisabled());
	await click("Kaldır");
	await quote.waitFor({ state: "detached" });
	assert.equal(await fields(), original);
	await search.focus();
	await page.keyboard.press("Escape");
	await drawer.waitFor({ state: "detached" });
	await toggle.click();
	await drawer.waitFor();
	await filter.selectOption({ index: 0 });
	await pick("game.gd");
	if (gallery) {
		// Capture the asset browser only. Never publish the account or project path.
		await drawer.screenshot({ path: ".cache/gallery/assets.png", animations: "disabled" });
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
	await click("Play");
	await page.waitForTimeout(250);
	await mouse(320, 180);
	await page.keyboard.press("Enter");
	await waitNode("/root/NextRoom");
	await click("Inspect");
	await waitNode("/root/NextRoom");
	assert.deepEqual(await inspect(), start);
	assert.deepEqual(errors, []);
	console.log("PASS 17 packaged resources, 12 + 5 paging, Enter → NextRoom → Inspect retains launch scene");
}
