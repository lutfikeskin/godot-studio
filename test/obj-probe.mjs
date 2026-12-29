import { capture } from "./gallery-english.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hash } from "../roam/transaction.ts";
import { placePng, placeWav } from "../roam/png-placement.ts";
import { encodePictures } from "../roam/pictures.ts";
import { crystal, key, marker } from "./obj-sample.mjs";
import { mediaTrial } from "./media-trial.mjs";
import { cue } from "./wav-sample.mjs";

const keys = { png: "Flag.png", wav: "Chime.wav", obj: key };
const model = crystal();
const disk = (folder) => Object.fromEntries(readdirSync(folder).map((f) => [f, readFileSync(join(folder, f))]));

// An original miniature game on the disposable Plateau: steer the cart
// into the crystal's actual mesh bounds to collect it and play the cue.
function prepare(folder) {
	const body = readFileSync(join(folder, "main.tscn"), "utf8")
		.replace("load_steps=7", "load_steps=8")
		.replace("[sub_resource", '[ext_resource type="Script" path="res://cart.gd" id="cart"]\n\n[sub_resource')
		.replace('type="StaticBody3D" parent="."]', 'type="CharacterBody3D" parent="."]\nscript = ExtResource("cart")');
	const first = placePng(body, keys.png, { x: -1.5, y: 0, z: 0 });
	const second = placeWav(first.after, keys.wav, { x: 1, y: 0, z: 0 });
	const [flag] = encodePictures(
		JSON.stringify([{ index: 0, width: 8, height: 8, rgb: Buffer.alloc(192, 189).toString("base64") }]),
		[0],
	);
	writeFileSync(join(folder, keys.png), Buffer.from(flag.image.data, "base64"));
	writeFileSync(join(folder, keys.wav), cue().wav);
	writeFileSync(join(folder, "main.tscn"), second.after);
	writeFileSync(
		join(folder, "cart.gd"),
		`extends CharacterBody3D
func _physics_process(_delta):
    velocity.x = Input.get_axis("ui_left", "ui_right") * 3.0
    move_and_slide()
    var gem := get_node_or_null("../Crystal") as MeshInstance3D
    var label := get_node("../HUD/Title") as Label
    if gem == null or gem.mesh == null:
        label.text = "No crystal"
        return
    if not gem.visible: return
    label.text = "Find the crystal"
    var box: AABB = $Stone.global_transform * $Stone.get_aabb()
    var bounds: AABB = gem.global_transform * gem.get_aabb()
    if box.intersects(bounds):
        gem.hide()
        get_node("../Chime").play()
        label.text = "Collected: %d facets" % (gem.mesh.get_faces().size() / 3)
`,
	);
}

export async function checkObj({ page, dir, find, click, open, waitNode, errors, pi, ctx }) {
	const get = (id) => page.getByTestId(id);
	const ui = (id) => get("png-" + id);
	const name = "Crystal Run",
		folder = join(dir, name);
	const root = "/root/Plateau";
	const viewport = find('iframe[title^="Godot ·"]');
	const dialog = ui("dialog");
	const preview = get("obj-preview");
	const upload = (bytes) => ui("file").setInputFiles({ name: key, mimeType: "model/obj", buffer: bytes });
	// A file picker filter is a hint, not a permission boundary.
	await click("Yeni oyun");
	await click("2D · Körfez");
	await find("#game-name").fill("Flat Bay");
	await find("#game-folder").fill(dir);
	await find("[data-scan]").click();
	await find("[data-open]").waitFor();
	const bay = join(dir, "Flat Bay");
	const untouched = disk(bay);
	await open();
	await waitNode("/root/Bay/Pilot");
	await ui("open").click();
	assert(!(await ui("file").getAttribute("accept")).includes(".obj"));
	await upload(model);
	await ui("error").filter({ hasText: "Node3D" }).waitFor();
	assert(await ui("prepare").isDisabled());
	assert.deepEqual(disk(bay), untouched);
	await ui("close").click();
	await click("Projeler");
	await find("#game-folder").waitFor();
	await click("Yeni oyun");
	await click("3D · Plato");
	await find("#game-name").fill(name);
	await find("#game-folder").fill(dir);
	await find("[data-scan]").click();
	await find("[data-open]").waitFor();
	prepare(folder);
	const before = disk(folder);
	await open();
	await waitNode(root + "/Block");
	const first = await viewport.elementHandle();
	await ui("open").click();
	assert((await ui("file").getAttribute("accept")).includes(".obj"));
	await ui("file").setInputFiles({ name: "Miss.glb", mimeType: "model/gltf-binary", buffer: model });
	await ui("error").filter({ hasText: "OBJ" }).waitFor();
	assert(await ui("prepare").isDisabled());
	await upload(Buffer.concat([Buffer.from("mtllib missing.mtl\n"), model]));
	await ui("prepare").click();
	await ui("error").waitFor();
	assert.deepEqual(disk(folder), before);
	await upload(model);
	await ui("stem").fill("Unplaced");
	await ui("prepare").click();
	await preview.waitFor();
	await ui("discard").click();
	await preview.waitFor({ state: "detached" });
	assert.deepEqual(disk(folder), before);
	await upload(model);
	assert.equal(await ui("stem").inputValue(), "Crystal");
	await ui("x").fill("2,125");
	await ui("y").fill("0");
	await ui("prepare").click();
	await preview.waitFor();
	const snapshot = () => preview.evaluate((c) => c.toDataURL());
	const written = await dialog.textContent();
	assert(written.includes(hash(model)) && !written.includes(marker) && written.includes("MeshInstance3D"));
	assert.match(await get("obj-facts").textContent(), /18.+32/);
	assert(
		await preview.evaluate((c) => {
			const p = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
			let filled = 0;
			for (let i = 3; i < p.length; i += 4) if (p[i] > 0) filled++;
			return filled > 300 && filled < c.width * c.height * 0.85;
		}),
	);
	const original = await snapshot();
	const changed = async (previous) =>
		page.waitForFunction(
			(prev) => document.querySelector('[data-testid="obj-preview"]').toDataURL() !== prev,
			previous,
		);
	await get("obj-right").click();
	await changed(original);
	await get("obj-reset").click();
	await page.waitForFunction(
		(prev) => document.querySelector('[data-testid="obj-preview"]').toDataURL() === prev,
		original,
	);
	await preview.press("ArrowUp");
	await changed(original);
	const rotated = await snapshot();
	const box = await preview.boundingBox();
	assert(box);
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	try {
		await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 5 });
	} finally {
		await page.mouse.up();
	}
	await changed(rotated);
	await preview.press("Home");
	await page.waitForFunction(
		(prev) => document.querySelector('[data-testid="obj-preview"]').toDataURL() === prev,
		original,
	);
	assert.deepEqual(disk(folder), before);
	const mask = dialog.locator("small > bdi").filter({ hasText: name });
	await mask.waitFor();
	const shot = async (path, color) =>
		capture(page, dialog, path, { mask: [mask], maskColor: color });
	await shot(
		process.env.STUDIO_OBJ_GALLERY === "1" ? ".cache/gallery/obj-review.png" : ".cache/obj-review.png",
		"#eceeed",
	);
	const size = page.viewportSize();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.evaluate(() => {
		document.documentElement.dataset.colorScheme = "dark";
		Object.defineProperty(navigator, "languages", { value: ["en-GB"], configurable: true });
		window.dispatchEvent(new Event("languagechange"));
	});
	await ui("apply").filter({ hasText: "Apply to both files" }).waitFor();
	assert.match(await get("obj-facts").textContent(), /vertices.*triangles/);
	assert(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
	await shot(".cache/obj-compact.png", "#414143");
	await page.evaluate(() => {
		document.documentElement.dataset.colorScheme = "light";
		delete navigator.languages;
		window.dispatchEvent(new Event("languagechange"));
	});
	await ui("apply").filter({ hasText: "İki dosyaya uygula" }).waitFor();
	await page.setViewportSize(size);
	const diff = ui("diff");
	await diff.locator("summary").click();
	const after = await diff.locator('pre[data-part="after"]').textContent();
	assert(after.includes('path="res://Crystal.obj"') && after.includes("Vector3(2.125, 0, 0)"));
	await ui("apply").click();
	await ui("receipt").waitFor();
	const installed = { ...before, "main.tscn": Buffer.from(after), [key]: model };
	assert.deepEqual(disk(folder), installed);
	assert(await first.evaluate((el) => el.isConnected));
	const node = find('[data-path="/root/Plateau/Crystal"]');
	assert.equal(await node.count(), 0, "unexpected automatic launch");
	await ui("reload").click();
	await waitNode(root + "/Crystal");
	await get("assets-toggle").click();
	const card = find('[data-testid="asset-card"][data-key="Crystal.obj"]');
	assert.equal(await card.getAttribute("data-kind"), "model");
	await card.click();
	const meta = await get("asset-browser").locator("[data-selectable]").innerText();
	assert(meta.includes("18") && meta.includes("32") && !meta.includes(marker));
	assert.equal(await get("quote-preview").count(), 0, "selection created a reference");
	await get("asset-quote").click();
	await get("assets-toggle").click();
	const quote = await get("quote-preview").innerText();
	assert(quote.includes("res://Crystal.obj") && quote.includes(hash(model)));
	for (const excluded of [marker, model.toString("base64"), "positions", "normals", "vertex_data"])
		assert(!quote.includes(excluded));
	assert.equal(await find("[data-agent-access]").count(), 0);
	await click("Kaldır");
	assert.equal(await find('[aria-label="Proje oturumu"]').inputValue(), "");
	console.log("PASS OBJ owner review, local rotation, compact EN/TR, metadata shelf, explicit reload");
	const hud = (value) => ({ op: "check", path: "HUD/Title", property: "text", cmp: "eq", value, ms: 700 });
	await mediaTrial({
		page,
		click,
		pi,
		ctx,
		folder,
		keys,
		plan: [
			hud("Find the crystal"),
			{ op: "check", path: "Crystal", property: "visible", cmp: "eq", value: true, ms: 200 },
			{ op: "press", key: "ArrowRight", ms: 550 },
			{ op: "check", path: "Block", property: "x", cmp: "gte", value: 1.1, ms: 350 },
			{ op: "check", path: "Crystal", property: "visible", cmp: "eq", value: false, ms: 500 },
			hud("Collected: 32 facets"),
		],
	});
	assert.deepEqual(disk(folder), installed);
	console.log("PASS OBJ mixed ZIP and independent PNG/WAV/OBJ consents, real ArrowRight collection in a WebGL trial");
	await ui("open").click();
	await ui("undo").click();
	await ui("undone").waitFor();
	assert.deepEqual(disk(folder), before);
	assert(await node.isVisible());
	await ui("reload").click();
	await node.waitFor({ state: "detached" });
	await waitNode(root + "/Block");
	assert.equal(await node.count(), 0);
	assert.deepEqual(errors, []);
	console.log("PASS OBJ byte-exact Undo after trial");
}
