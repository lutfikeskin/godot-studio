import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {OneThing} from "@earendil-works/pi-roam/v1/server";
import {ThisDevice} from "@earendil-works/pi-roam/v1/environments";
import {until,withTicks} from "@earendil-works/pi-roam/v1";
import {thingsStore} from "@earendil-works/pi-roam/v1/testing";
import {FrameKind} from "../roam/frame-access.ts";
import { encodePictures } from "../roam/pictures.ts";

// RGB, not the regenerated RGBA preview. Applying must preserve the upload.
const rgb = Buffer.alloc(48 * 48 * 3, Buffer.from([251, 8, 181])).toString("base64");
const [picture] = encodePictures(JSON.stringify([{ index: 0, width: 48, height: 48, rgb }]), [0]);
const emblem = Buffer.from(picture.image.data, "base64");
const key = "Signal.png";

function checkFiles(folder, expected) {
	assert.deepEqual(readdirSync(folder).sort(), Object.keys(expected).sort());
	for (const [name, bytes] of Object.entries(expected)) {
		assert(readFileSync(join(folder, name)).equals(bytes), `${name} differs on disk`);
	}
}

// The caller owns the disposable Pi, browser profile and fixture directory.
export async function checkPng({ page, dir, find, click, open, waitNode, mouse, errors, pi, ctx }) {
	const get = (id) => page.getByTestId(id);
	const png = (id) => get(`png-${id}`);
	const enabled = (id) => find(`[data-testid="png-${id}"]:enabled`);
	const viewport = find('iframe[title^="Godot ·"]');
	const dialog = png("dialog");
	const session = find('[aria-label="Proje oturumu"]');
	const editors = get("agent-panel").locator("[contenteditable=true], textarea");
	const draft = () =>
		editors.evaluateAll((fields) =>
			fields
				.map((el) => el.innerText || el.value || "")
				.join("")
				.trim(),
		);

	// Capture the composited page, then crop in game coordinates. A clipped
	// screenshot can resize WebGL; a blank frame must not count as a clean Undo.
	async function pixels(placed) {
		await page.mouse.move(1, 1);
		const deadline = Date.now() + 6000;
		let counts;
		do {
			const box = await viewport.boundingBox();
			const shot = (await page.screenshot({ scale: "css" })).toString("base64");
			counts = await page.evaluate(
				async ({ box, shot }) => {
					const image = await createImageBitmap(
						new Blob([Uint8Array.from(atob(shot), (c) => c.charCodeAt(0))], { type: "image/png" }),
					);
					const scale = Math.min(box.width / 640, box.height / 360);
					// Include the boat, the block, and the sprite above the block in Plateau.
					const width = 300,
						height = 300;
					const x = box.x + (box.width - width * scale) / 2;
					const y = box.y + (box.height - height * scale) / 2;
					const ctx = new OffscreenCanvas(width, height).getContext("2d");
					ctx.imageSmoothingEnabled = false;
					ctx.drawImage(image, x, y, width * scale, height * scale, 0, 0, width, height);
					image.close();
					const data = ctx.getImageData(0, 0, width, height).data;
					let magenta = 0,
						orange = 0;
					for (let i = 0; i < data.length; i += 4) {
						const r = data[i],
							g = data[i + 1],
							b = data[i + 2];
						if (r > 155 && b > 105 && g < 80) magenta++;
						if (r > 75 && r > g + 24 && g > b + 12) orange++;
					}
					return { magenta, orange };
				},
				{ box, shot },
			);
			if (counts.orange > 500 && (placed ? counts.magenta > 200 : counts.magenta === 0)) return counts;
		} while (Date.now() < deadline);
		assert.fail(`Expected a painted game ${placed ? "with" : "without"} the PNG, got ${JSON.stringify(counts)}`);
	}

	async function shelf(placed) {
		const card = (name) => find(`[data-testid="asset-card"][data-key="${name}"]`);
		const details = get("asset-browser").locator("[data-selectable]");
		await get("assets-toggle").click();
		await card("main.tscn").click();
		assert.equal((await details.innerText()).includes(key), placed, "scene → PNG shelf link");
		assert.equal(await card(key).count(), placed ? 1 : 0);
		if (placed) {
			assert.equal(await card(key).getAttribute("data-kind"), "image");
			await card(key).click();
			const text = await details.innerText();
			assert(text.includes(key) && text.includes("48 × 48 px"), "missing PNG metadata");
			assert(text.includes(`${emblem.length.toLocaleString("tr")} bayt`), "shelf must describe the original");
		}
		await get("assets-toggle").click();
		await get("asset-browser").waitFor({ state: "hidden" });
	}

	async function upload(buffer) {
		await png("file").setInputFiles({ name: "Emblem.png", mimeType: "image/png", buffer });
		await enabled("prepare").waitFor();
		assert.equal(await png("stem").inputValue(), "Emblem");
	}

	// Playwright marks subsequent downs as repeat until keyup. Even with
	// focus moved onto the next action, holding Enter must not activate it.
	async function holdEnter(action, next) {
		await enabled(action).focus();
		await page.keyboard.down("Enter");
		try {
			await enabled(next).waitFor();
			await png(next).focus();
			assert(await png(next).evaluate((el) => el === document.activeElement), `${next} did not receive focus`);
			await page.keyboard.down("Enter");
			await page.keyboard.down("Enter");
		} finally {
			await page.keyboard.up("Enter");
		}
		assert(await enabled(next).isVisible(), `Holding Enter on ${action} activated ${next}`);
	}

	async function review(bay) {
		await upload(emblem);
		assert.equal(await png("x").inputValue(), bay ? "320" : "0");
		assert.equal(await png("y").inputValue(), bay ? "180" : "2");
		if (bay) assert.equal(await png("z").count(), 0);
		else assert.equal(await png("z").inputValue(), "0");
		await png("stem").fill("Signal");
		if (bay) {
			await png("prepare").click();
			await png("discard").click();
			await png("x").fill("416"); // Keep the boat visible as a control.
		}
		await holdEnter("prepare", "apply");
		await png("preview").waitFor();
		const painted = await png("preview").evaluate((canvas) => {
			if (canvas.width !== 48 || canvas.height !== 48) return false;
			const [r, g, b, a] = canvas.getContext("2d").getImageData(24, 24, 1, 1).data;
			return r > 245 && g < 15 && b > 175 && b < 190 && a === 255;
		});
		assert(painted, "review must show the uploaded image before enabling Apply");
		assert((await dialog.textContent()).includes(picture.sha256), "review identifies the original upload");
		if (bay) {
			const folder = dialog.locator("small > bdi").filter({ hasText: "PNG Bay" });
			await folder.waitFor();
			await dialog.screenshot({
				path: process.env.STUDIO_PNG_GALLERY==="1"?".cache/gallery/png-review.png":".cache/png-review.png",
				animations: "disabled",
				mask: [folder],
				maskColor: "#eceeed",
			});
		}
        if(!bay){
            const scheme=await page.evaluate(()=>document.documentElement.getAttribute("data-color-scheme"));
            const language=tag=>page.evaluate(tag=>{
                document.documentElement.dataset.colorScheme=tag==="en-GB"?"dark":"light";
                Object.defineProperty(navigator,"languages",{value:[tag],configurable:true});
                window.dispatchEvent(new Event("languagechange"));
            },tag);
            await page.setViewportSize({width:390,height:844});
            await language("en-GB");
            await png("apply").filter({hasText:"Apply to both files"}).waitFor();
            assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1),"PNG review overflow at 390px");
            const folder=dialog.locator("small > bdi").filter({hasText:"PNG Plateau"});
            await folder.waitFor();
            await dialog.screenshot({path:".cache/png-compact.png",mask:[folder],maskColor:"#414143",animations:"disabled"});
            await language("tr-TR");
            await png("apply").filter({hasText:"İki dosyaya uygula"}).waitFor();
            await page.evaluate(original=>{if(original===null)document.documentElement.removeAttribute("data-color-scheme");else document.documentElement.dataset.colorScheme=original},scheme);
            await page.setViewportSize({width:1496,height:950});
            assert((await dialog.textContent()).includes(picture.sha256));
        }
		const diff = png("diff");
		if (!(await diff.evaluate((el) => el.open))) await diff.locator("summary").click();
		const part = (name) => diff.locator(`pre[data-part="${name}"]`).textContent();
		const before = await part("before");
		const after = await part("after");
		const id = /\[ext_resource type="Texture2D" path="res:\/\/Signal\.png" id="([^"]+)"\]/.exec(after)?.[1];
		assert(id, "missing native Texture2D reference");
		assert(after.includes(`[node name="Signal" type="${bay ? "Sprite2D" : "Sprite3D"}" parent="."]`));
		assert(after.includes(`position = ${bay ? "Vector2(416, 180)" : "Vector3(0, 2, 0)"}`));
		assert(after.includes(`texture = ExtResource("${id}")`));
		return { before, after };
	}

	async function exercise(scene, kind, anchor) {
		const bay = scene === "Bay";
		const name = `PNG ${scene}`;
		const path = `/root/${scene}/Signal`;
		const sprite = find(`[data-path="${path}"]`);
		await click("Yeni oyun");
		await click(kind);
		await find("#game-name").fill(name);
		await find("#game-folder").fill(dir);
		await find("[data-scan]").click();
		await find("[data-open]").waitFor();
		const folder = join(dir, name);
		const original = Object.fromEntries(readdirSync(folder).map((file) => [file, readFileSync(join(folder, file))]));
		await open();
		await waitNode(anchor);
		await pixels(false);
		const initial = await draft();
		async function noAgentAction() {
			assert.equal(await get("quote-preview").count(), 0);
			assert.equal(await session.inputValue(), "");
			assert.equal(await session.locator("option").count(), 1, "import opened a session");
			assert((await draft()) === initial, "import changed the composer");
		}
		const first = await viewport.elementHandle();
		const assets = await get("assets-toggle").boundingBox();
		const trigger = await png("open").boundingBox();
		assert(trigger.x >= assets.x + assets.width - 1, "Import PNG must be to the right of Assets");
		await png("open").click();
		await dialog.waitFor();
		if (bay) {
			await upload(emblem.subarray(0, -1));
			await png("prepare").click();
			await png("error").filter({ hasText: "PNG" }).waitFor();
			assert(!(await png("apply").isVisible()));
			checkFiles(folder, original);
			await page.keyboard.press("Escape");
			await dialog.waitFor({ state: "hidden" });
			await png("open").click();
			await upload(emblem);
			await png("stem").fill("Pilot");
			await png("prepare").click();
			await png("error").filter({ hasText: "düğüm" }).waitFor();
			assert(!(await png("apply").isVisible()));
			checkFiles(folder, original);
			await png("close").click();
			await png("open").click();
		}
		const { before, after } = await review(bay);
		assert(original["main.tscn"].equals(Buffer.from(before)), "review did not start from disk");
		checkFiles(folder, original);
		await noAgentAction();
		await holdEnter("apply", "undo");
		await png("receipt").waitFor();
		assert.equal(await png("warning").count(), 0);
		const installed = { ...original, "main.tscn": Buffer.from(after), [key]: emblem };
		checkFiles(folder, installed);
		assert(await first.evaluate((el) => el.isConnected), "Apply restarted the game");
		assert.equal(await sprite.count(), 0);
		await noAgentAction();

        const paused=Promise.withResolvers(),resume=Promise.withResolvers();
        const wasm=/\/stage\.wasm(?:\?|$)/;
        if(bay) await page.route(wasm,async route=>{
            paused.resolve();
            await resume.promise;
            await route.continue();
        },{times:1});
        await png("reload").click();
        await dialog.waitFor({state:"hidden"});
        if(bay){
            try{
                await Promise.race([paused.promise,page.waitForTimeout(10000).then(()=>{throw Error("no pending replacement pack")})]);
                assert(!await png("open").isVisible(),"Undo available during replacement launch");
            }finally{resume.resolve()}
        }
        await waitNode(path);
		const current = await viewport.elementHandle();
		const rendered = await pixels(true);
		if (bay) await page.screenshot({ path: ".cache/png-bay.png", scale: "css" });
		await shelf(true);
		assert(await get("undo-move").isDisabled(), "PNG receipt leaked into visual history");
		await click("Play");
		await find(`[data-path="${path}"]:disabled`).waitFor();
		for (const item of [png("open"), dialog, get("assets-toggle")]) await item.waitFor({ state: "hidden" });
		await mouse(320, 180);
		await viewport.contentFrame().locator("#scene:focus").waitFor();
		await page.keyboard.press("Control+KeyZ");
		await click("Inspect");
		await png("open").click();
		await png("receipt").waitFor();
		if (bay) {
			await holdEnter("finish", "confirm-finish");
			await png("close").click();
			await png("open").click();
		}
		checkFiles(folder, installed);
		await noAgentAction();
		await png("undo").click();
		await png("undone").waitFor();
		assert.equal(await png("warning").count(), 0);
		checkFiles(folder, original);
		assert(await current.evaluate((el) => el.isConnected), "Undo restarted the game");
		assert(await sprite.isVisible(), "Undo changed the live tree");
        if(bay){
            await png("close").click();
            await png("open").click();
            await png("stale").waitFor();
            assert.equal(await png("file").count(),0);
        }
        await png("reload").click();
        await dialog.waitFor({state:"hidden"});
        await sprite.waitFor({ state: "detached" });
		await waitNode(anchor);
		await pixels(false);
		assert.equal(await sprite.count(), 0);
		await shelf(false);
		await png("open").click();
		await png("file").waitFor();
		assert.equal(await png("undo").count(), 0, "Undo receipt survived restoration");
		await png("close").click();
		await noAgentAction();
		await click("Projeler");
		await find("#game-folder").waitFor();
		checkFiles(folder, original);
		console.log(
			`PASS ${scene}: PNG review, explicit reload, rendered sprite, shelf, Play isolation and byte-exact Undo`,
			rendered,
		);
	}

	await exercise("Bay", "2D · Körfez", "/root/Bay/Pilot");
	await exercise("Plateau", "3D · Plato", "/root/Plateau/Block");

    // A separate disposable project. Only this flow explicitly creates a
    // session and authorizes local draft execution. No model or frame grant.
    const name="PNG Trial";
    await click("Yeni oyun");
    await click("2D · Körfez");
    await find("#game-name").fill(name);
    await find("#game-folder").fill(dir);
    await find("[data-scan]").click();
    await open();
    await waitNode("/root/Bay/Pilot");
    await png("open").click();
    await upload(emblem);
    await png("stem").fill("Signal");
    await png("x").fill("416,5");
    await png("prepare").click();
    await png("apply").click();
    await png("receipt").waitFor();
    await png("finish").click();
    await png("confirm-finish").click();
    await dialog.waitFor({state:"hidden"});
    await png("open").click();
    await png("stale").waitFor();
    assert.equal(await png("file").count(),0,"a stale launch accepted a second upload");
    assert.equal(await png("undo").count(),0);
    await png("reload").click();
    await waitNode("/root/Bay/Signal");
    const folder=join(dir,name);
    const original=Object.fromEntries(readdirSync(folder).map(file=>[file,readFileSync(join(folder,file))]));
    await click("Boş oturum aç");
    await click("Projeyi incele");
    const chooser=page.getByRole("dialog",{name:"Proje kaynakları"});
    const pngs=get("project-pngs");
    await pngs.locator("summary").click();
    assert((await pngs.textContent()).includes(key));
    await chooser.getByText("Godot’a aktar",{exact:true}).click();
    const downloading=page.waitForEvent("download");
    await click("Godot kaynak ZIP’ini indir");
    const archive=readFileSync(await (await downloading).path());
    assert(archive.includes(Buffer.from(key)));
    for(const marker of [".import","__studio",".ctex"])assert(!archive.includes(Buffer.from(marker)));
    await chooser.getByRole("checkbox").check();
    await click("Proje Review’ı başlat · 15 dk");
    await chooser.getByText("Agent ile oyun testi · kapalı",{exact:true}).click();
    const tests=chooser.getByRole("button",{name:"3 oyun testine izin ver",exact:true});
    const consent=get("png-test-consent").getByRole("checkbox");
    assert(!(await consent.isChecked())&&await tests.isDisabled());
    await consent.check();
    await tests.click();
    await chooser.getByText("Agent ile oyun testi · izin açık",{exact:true}).waitFor();
    await page.keyboard.press("Escape");
    await chooser.waitFor({state:"hidden"});
    const sid=await session.inputValue();
    assert(sid);
    await pi.host.root(async c=>{
        const store=await thingsStore(pi.host,c);
        const thing=(await store.placesIn(sid,c)).find(row=>row.kind===FrameKind.name)?.thing;
        assert(thing);
        const one=await c.get(OneThing,{kind:ThisDevice.name});
        const at={folder,machine:await until(one.thing,v=>!!v,c)};
        const ref=withTicks(await c.get(FrameKind.contract,{workspace:sid,thing}),"use");
        const parse=result=>{assert(result.available);return JSON.parse(result.data)};
        const info=parse(await ref.project({at,query:{}},c));
        assert(!JSON.stringify(info).includes(picture.image.data));
        assert(parse(await ref.project({at,query:{key}},c)).error,"binary readable as source");
        const plan=JSON.stringify([
            {op:"check",path:"Signal",property:"x",cmp:"eq",value:416.5,ms:350},
            {op:"press",key:"ArrowRight",ms:550},
            {op:"check",path:"Pilot",property:"x",cmp:"gte",value:340,ms:450},
        ]);
        const edit={revision:info.revision,plan};
        const frames=parse(await ref.playtest({at,edit:{...edit,frames:[0]}},c));
        assert.match(frames.error,/separate/i);
        const {id}=parse(await ref.playtest({at,edit},c));assert(id);
        let report;
        for(let n=0;n<15;n++){
            report=parse(await ref.report({at,id},c));
            if(!["queued","running"].includes(report.state))break;
        }
        assert.equal(report.state,"passed",JSON.stringify(report).slice(0,600));
        assert(!report.pictures);
        assert.equal(report.observations.length,3);
    },ctx,{principal:{kind:'worker',session:sid}});
    checkFiles(folder,original);
    console.log("PASS owner ZIP, explicit PNG-in-test consent, no binary or visual grant, real isolated ArrowRight trial");
	assert.deepEqual(errors, []);
}
