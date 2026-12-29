import { capture } from "./gallery-english.mjs";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { saveOutside } from "./native-save.mjs";

async function heldConfirmation(page,n,name) {
    const button=n("confirm-"+name);
    await n(name).focus();
    await page.keyboard.down("Enter");
    try{
        await button.waitFor();
        await button.focus();
        assert(await button.evaluate(el=>el===document.activeElement));
        await page.keyboard.down("Enter");
        await page.keyboard.down("Enter");
    }finally{
        await page.keyboard.up("Enter");
    }
    assert(await button.isEnabled()&&await button.isVisible(),"held Enter crossed a confirmation");
}

// The entire fixture is four bytes of file signature. It cannot be a
// runnable binary, and its deliberately wrong pin must fail before spawn.
export function provisionRefusal(dir) {
    const home=join(dir,"refusal");
    mkdirSync(home);
    const inert=join(home,"NotAnEditor.exe");
    const header=process.platform==="win32"?"4d5a0000":process.platform==="darwin"?"cffaedfe":"7f454c46";
    writeFileSync(inert,Buffer.from(header,"hex"),{flag:"wx",mode:0o700});
    process.env.GODOT_STUDIO_EDITOR=realpathSync.native(inert);
    process.env.GODOT_STUDIO_EDITOR_SHA256="0".repeat(64);
}

export async function checkNative({ page, dir, find, click, open, waitNode, errors, nativeGate }) {
	const n=part=>page.getByTestId("native-"+part);
	const dialog=n("dialog");
	const name="Gull Bay";
	const folder=join(dir,name);
	const file=join(folder,"main.tscn");
	await click("Yeni oyun");
	await click("2D · Körfez");
	await find("#game-name").fill(name);
	await find("#game-folder").fill(dir);
	await find("[data-scan]").click();
	await open();
	const pilot="/root/Bay/Pilot";
	const select=async()=>{
		await waitNode(pilot);
		await find('[data-path="'+pilot+'"]').click();
	};
	await select();
	const axis=page.getByTestId("inspector").getByLabel("X konumu",{exact:true});
	const frame=find("iframe");
	const first=await frame.getAttribute("src");
	assert(first);
	assert.equal(Number(await axis.inputValue()),320);
	await axis.fill("301");
	await axis.press("Enter");
	const undo=page.getByTestId("undo-move");
	await undo.and(find(":enabled")).waitFor();
	assert.equal(Number(await axis.inputValue()),301);
	await n("open").click();
	await n("diff").waitFor();
    if(nativeGate){
        await heldConfirmation(page,n,"launch");
        assert.match(await dialog.textContent(),/kurtarma modunda/);
        await n("cancel").click();
        await n("launch").click();
        await n("confirm-launch").click();
        await n("error").filter({hasText:"Godot başlatılmadı"}).waitFor();
        assert.equal(await n("confirm-launch").count(),0);
        await n("close").click();
        assert.equal(await frame.getAttribute("src"),first);
        assert.equal(Number(await axis.inputValue()),301);
        assert(await undo.isEnabled());
        console.log("PASS launch intent, held Enter, cancel, rejection of unverified editor; preview retained");
        return;
    }
	assert.equal(await n("launch").count(),0);
	assert.equal(await n("reload").count(),0);
	assert.equal((await n("project").textContent()).replaceAll("\\","/"),join(folder,"project.godot").replaceAll("\\","/"));
	const watch=n("watch");
	await watch.click();
	await page.keyboard.press("Escape");
	await dialog.waitFor({state:"detached"});
	assert(await n("open").evaluate(el=>document.activeElement===el));
	assert.equal(await n("dot").count(),0);
	assert.equal(await frame.getAttribute("src"),first);
	console.log("PASS identical active sources despite temporary edit, manual Godot path, Escape and explicit focus opt-in");
	saveOutside(dir,folder);
	await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
	await n("dot").waitFor();
    assert.match(await n("open").getAttribute("aria-label"),/Diskte değişiklik var/);
	assert.equal(await dialog.count(),0);
	assert.equal(await frame.getAttribute("src"),first);
	assert.equal(Number(await axis.inputValue()),301);
	assert(await undo.isEnabled());
	await n("open").click();
	await n("diff").locator('[data-change=changed]').filter({hasText:"main.tscn"}).waitFor();
    await heldConfirmation(page,n,"reload");
	await n("cancel").click();
	assert.equal(await frame.getAttribute("src"),first);
	// A valid change after confirmation was offered must refuse the
	// replacement, leaving Inspect and its Undo history in place.
	const settings=join(folder,"project.godot");
	writeFileSync(settings,readFileSync(settings,"utf8")+"\n; different on disk\n");
	writeFileSync(join(folder,"market.tscn"),'[gd_scene format=3]\n[node name="Market" type="Node2D"]\n',{flag:"wx"});
	await n("reload").click();
	await n("confirm-reload").click();
	await n("error").filter({hasText:"Proje veya önizleme değişti."}).waitFor();
	assert.equal(await frame.getAttribute("src"),first);
	assert.equal(Number(await axis.inputValue()),301);
	assert(await undo.isEnabled());
	console.log("PASS real native ResourceSaver edit, focus notification, cancel and stale confirmation preserve preview and Undo");
	await n("check").click();
	await n("diff").locator('[data-change=changed]').filter({hasText:"project.godot"}).waitFor();
	await n("diff").locator('[data-change=changed]').filter({hasText:"main.tscn"}).waitFor();
	if(process.env.STUDIO_NATIVE_GALLERY){
		const mask=dialog.locator("bdi").filter({hasText:folder});
		assert.equal(await mask.count(),2);
		await capture(page, dialog, ".cache/gallery/native.png", {mask:[mask], maskColor:"#eaecee"});
	}
	await page.setViewportSize({width:390,height:844});
	await page.evaluate(()=>{
		Object.defineProperty(navigator,"languages",{value:["en-GB"],configurable:true});
		window.dispatchEvent(new Event("languagechange"));
	});
	await n("reload").filter({hasText:"Reload from disk"}).waitFor();
	assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
	const bar=n("open").locator("xpath=ancestor::header");
	assert(await bar.evaluate(d=>d.scrollWidth<=d.clientWidth+1),"Studio toolbar overflow");
	await n("reload").click();
	await page.setViewportSize({width:640,height:330});
	await n("confirm-reload").waitFor();
	assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
	await page.evaluate(()=>{
		delete navigator.languages;
		window.dispatchEvent(new Event("languagechange"));
	});
	const recorded=readFileSync(file);
	await n("confirm-reload").click();
	await dialog.waitFor({state:"detached"});
	await page.setViewportSize({width:1496,height:950});
	await n("open").waitFor();
	assert.notEqual(await frame.getAttribute("src"),first);
	await select();
	assert.equal(Number(await axis.inputValue()),208);
	assert(await undo.isDisabled());
	assert.equal(await find('option[value="market.tscn"]').count(),1);
	assert.deepEqual(readFileSync(file),recorded);
	assert.equal(await n("dot").count(),0);
	await n("open").click();
	await n("diff").waitFor();
	assert.equal(await n("reload").count(),0);
	await n("close").click();
    writeFileSync(join(folder,"wharf.tscn"),'[gd_scene format=3]\n[node name="Wharf" type="Node2D"]\n',{flag:"wx"});
    await click("Önizlemeyi yeniden başlat");
    await find('option[value="wharf.tscn"]').waitFor({state:"attached"});
    await n("open").click();
    await n("diff").waitFor();
    assert.equal(await n("reload").count(),0);
    await n("close").click();
    console.log("PASS standard Restart refreshes scene choices using the same baseline as the preview");
	assert.deepEqual(errors,[]);
	console.log("PASS compact TR/EN re-review, explicit reload of saved X=208 and refreshed scene list, original disk bytes untouched");
}
