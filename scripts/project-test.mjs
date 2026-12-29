// Runs on a disposable Pi with a clean headless Chrome profile. No model calls.
import { strict as assert } from "node:assert";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { FrameKind } from "../roam/frame-access.ts";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Workspace,until,withTicks,BACKGROUND_CONTEXT as ctx, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { testServer, owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {mission as beacon,summary as beaconSummary} from "../test/beacon.mjs";
import { checkCreate } from "../test/create-probe.mjs";
import { checkReset, watchResetPort } from "../test/reset-probe.mjs";
import { checkViewportFocus } from "../test/focus-probe.mjs";
import { checkShelf, checkPilotShelf, checkTransition } from "../test/assets-probe.mjs";
import { replayRoute } from "../test/lamp-route.mjs";
import {enablePictures,inspectPictures,inspectThumbnails,verifyRevoke} from "../test/visual-probe.mjs";
import { checkMove } from "../test/move-probe.mjs";
import { capture, english, galleryHud } from "../test/gallery-english.mjs";
import { checkLanguage } from "../test/language-probe.mjs";
import { launch } from "./browser.mjs";
import { withReviewFixtures, verifyMismatch, verifyExport } from "../test/review-play.mjs";

mkdirSync(".cache", { recursive: true });
const dir = mkdtempSync(resolve(".cache/lib-"));
const copy = join(dir, "Fixtures");
cpSync("test/scenes", copy, {
	recursive: true,
	filter: (p) => !p.endsWith(".godot") || p.endsWith("project.godot"),
});
const unchanged = () => Object.fromEntries(readdirSync(copy).map((f) => [f, readFileSync(join(copy, f), "utf8")]));
const before = unchanged();
const relayTest=process.argv[2]==="--relay-boot";
const language=process.argv[2]==="--language";
const moveTest=process.argv[2]==="--move";
const propertyTest=process.argv[2]==="--properties";
const changesTest=process.argv[2]==="--changes";
const pngTest=process.argv[2]==="--png";
const wavTest=process.argv[2]==="--wav";
const versionTest=process.argv[2]==="--versions";
const routeTest=process.argv[2]==="--route";
const autoTest=process.argv[2]==="--auto"||process.argv[2]==="--task";
const nativeGate=process.argv[2]==="--native-gate";
const nativeTest=process.argv[2]==="--native"||nativeGate;
// Integration tests must never opt a private Pi into a real desktop launch.
delete process.env.GODOT_STUDIO_EDITOR;
delete process.env.GODOT_STUDIO_EDITOR_SHA256;
if(nativeGate)(await import("../test/native-probe.mjs")).provisionRefusal(dir);
const dropTest=process.argv[2]==="--drop";
const objTest=process.argv[2]==="--obj";
const plugin=relayTest||language||moveTest||propertyTest||changesTest||pngTest||wavTest||objTest||dropTest||versionTest||nativeTest||autoTest||routeTest ? process.argv[3] : process.argv[2];
const pi = await testServer({ plugins: [resolve(plugin ?? process.env.STUDIO_TEST_PLUGIN ?? "roam")] }, ctx);
const browser = await launch();
const pageOptions = { locale: language?"en-GB":"tr-TR", viewport: { width: 1496, height: 950 } };
const page = versionTest ? await (await browser.newContext(pageOptions)).newPage() : await browser.newPage(pageOptions);
page.setDefaultTimeout(11000);
const errors = [];
page.on("pageerror", (e) => errors.push((e.stack || e.message).slice(0, 240)));
page.on("console", (m) => {
	if (m.text().includes("chord page:") && m.text().includes("plugins")) {
		void m
			.args()[1]
			?.evaluate((x) => x.failed.map((p) => String(p.error?.stack || p.error)).join("\n"))
			.then((error) => console.log("plugin failure", error.slice(0, 750)))
			.catch(() => {});
	}
	if (m.type() === "error" || m.text().includes("Godot Engine"))
		console.log(m.type(), m.text().slice(0, 230).replace(/\?\S+/g, "?…"));
});
const find = (sel) => page.locator(sel);
import { compactTrial, holdEnter } from "../test/approval-probe.mjs";
const gallery = process.env.STUDIO_GALLERY === "1";
const approval = process.env.STUDIO_APPROVAL==="1";
const studio = () => find("section[aria-labelledby]").filter({has:find('button[aria-label="Inspector paneli"]')});
async function galleryDemo() {
    // A blank, disposable library: never publish a real recent-project path.
    await click("Yeni oyun");
    const library = page.getByTestId("project-library");
    await library.locator("#game-name").fill("North Island");
    assert.equal(await library.locator("#game-folder").inputValue(), "");
    assert.equal(await library.locator("[data-project]").count(), 0);
    await library.getByText("Relay Point", {exact:true}).waitFor();
    await english(page,async()=>{
        await library.getByText("New game",{exact:true}).waitFor();
        assert.equal(await library.locator("#game-name").inputValue(),"North Island");
        const {x,y,width,height}=await library.boundingBox();
        await page.screenshot({path:".cache/gallery/projects-en.png",clip:{x:x-24,y:y-24,width:width+48,height:height+48},animations:"disabled"});
    });
    await click("Proje aç");
    await find("[data-demo]").click();
    await find('[data-node="Beacon"]').click({timeout:45000});
    await find('[data-testid=inspector]').getByText("/root/Relay/Beacon",{exact:true}).waitFor();
    await click("Alıntıla");
    await find("[data-add-quote]").waitFor();
    // Capture a real Inspector diff without ever adding it to a composer.
    const position = page.getByLabel("X konumu",{exact:true});
    await position.fill("-2.75");
    await position.press("Enter");
    await page.getByTestId("changes-open").waitFor();
    const rotate = page.getByTestId("rotation-1");
    await rotate.fill("30");
    await rotate.press("Enter");
    await page.waitForFunction(()=>Math.abs(Number(document.querySelector('[data-testid="rotation-1"]').value)-30)<0.001);
    await find('[data-path="/root/Relay/Beacon/Crystal"]').click();
    const tint = page.getByTestId("tint-hex");
    await tint.fill("#34bc97");
    await tint.press("Enter");
    await page.waitForFunction(()=>document.querySelector('[data-testid="tint-picker"]')?.value==="#34bc97");
    await page.getByTestId("changes-open").click();
    await page.getByTestId("change-row").nth(2).waitFor();
    await capture(page,page.getByTestId("changes-dialog"),".cache/gallery/changes.png");
    const {checkPendingPreview}=await import("../test/changes-probe.mjs");
    await checkPendingPreview(page);
    await click("Projeler");
    await find("#game-folder").waitFor();
}
const click = (label) => page.getByRole("button", { name: label, exact: true }).click();
const fields = () =>
	page.evaluate(() =>
		Array.from(document.querySelectorAll("[contenteditable=true], textarea"))
			.map((e) => e.innerText || e.value || "")
			.join(" "),
	);
const waitNode = (path) => find('[data-path="' + path + '"]').waitFor();
const check = async (path) =>
	page.waitForFunction(
		(s) =>
			document.querySelector("[data-testid=inspector] dd")?.textContent === s &&
			document.querySelector("[data-node][aria-pressed=true]")?.getAttribute("data-path") === s,
		path,
	);
const press = async (path) => {
	await find('[data-path="' + path + '"]').click();
	await check(path);
};
const open = async () => {
	const box = page.getByRole("checkbox", { name: /^Bu projeye güveniyorum/ });
	await box.waitFor();
	assert(!(await box.isChecked()));
	assert(await find("[data-open]").isDisabled());
	assert.equal(await find("iframe").count(), 0);
	await box.check();
	await find("[data-open]").click();
};
const mouse = async (x, y) => {
	const r = await find("iframe").boundingBox();
	const scale = Math.min(r.width / 640, r.height / 360);
	const X = r.x + r.width / 2 + (x - 320) * scale,
		Y = r.y + r.height / 2 + (y - 180) * scale;
	await page.mouse.move(X, Y);
	await page.waitForTimeout(110);
	await page.mouse.click(X, Y);
};
const makeSession = async (id, name, input = {}) =>
	pi.host.root(async (c) => {
		const store = await thingsStore(pi.host, c);
		return store.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				workspace: id,
				name,
				input,
				by: { kind: "person", person: identity.person },
			},
			c,
		);
	}, ctx);
async function buildGame(){
    const orbit=!!process.env.STUDIO_ORBIT;
    const lamp=process.env.STUDIO_LAMP==="1";
    const visual=lamp||!!process.env.STUDIO_VISUALS;
    const leave=visual&&process.env.STUDIO_LEAVE==="1";
    const testDrive=visual||!!process.env.STUDIO_TRIAL;
    const review=!!process.env.STUDIO_REVIEW_FIXES;
    if(review)assert(testDrive&&!orbit,"Review fixture needs STUDIO_TRIAL=1, no orbit");
    const mission=orbit?JSON.parse(readFileSync("test/orbit-post.json","utf8")):review?withReviewFixtures(beacon):beacon;
    if(gallery && orbit){
        const hud=mission.find(edit=>edit.key==="hud.gd");
        hud.body=galleryHud(hud.body);
    }
    const summary=gallery && orbit?"Orbit Post · Collect the parcel, deliver it to the station and restart.":orbit?"Yörünge Postası · Paketi yakala, istasyona götür ve yeniden oyna.":beaconSummary;
    await click("Yeni oyun");
    await click("Boş 2D");
    await find("#game-name").fill("Beacon");
    await find("#game-folder").fill(dir);
    await find("[data-scan]").click();
    await open();
    const game=join(dir,"Beacon");
    const read=()=>Object.fromEntries(readdirSync(game).map(key=>[key,readFileSync(join(game,key),"utf8")]));
    const initial=read();
    await waitNode("/root/Game");
    await click("Boş oturum aç");
    await click("Erişimi incele");
    const chooser=page.getByRole("dialog",{name:"Proje kaynakları"});
    await chooser.getByRole("button",{name:/main\.tscn/}).click();
    await find("[data-testid=project-source]").getByText("Node2D",{exact:false}).waitFor();
    const session=await find('[aria-label="Proje oturumu"]').inputValue();
    assert(session);
    const start=page.getByRole("button",{name:"Proje Review’ı başlat · 15 dk"});
    assert(await start.isDisabled());
    await chooser.getByRole("checkbox").check();
    await start.click();
    if(testDrive){await chooser.getByText("Agent ile oyun testi · kapalı",{exact:true}).click();await click("3 oyun testine izin ver");await chooser.getByText("Agent ile oyun testi · izin açık",{exact:true}).waitFor();}
    await page.getByRole("button",{name:"Oyun tarifini taslağa ekle"}).waitFor();
    await find("[contenteditable=true], textarea").first().waitFor();
    await page.screenshot({path:".cache/project-scope.png"});
    await click("Oyun tarifini taslağa ekle");
    await page.waitForFunction(()=>Array.from(document.querySelectorAll("[contenteditable=true],textarea")).some(e=>(e.innerText||e.value||"").includes("Oyun tarifim")));
    assert(!(await fields()).includes("Node2D"));
    const {thing,at}=await pi.host.root(async c=>{
        const store=await thingsStore(pi.host,c);
        const rows=await store.placesIn(session,c);
        const found=rows.find(row=>row.kind===FrameKind.name);
        assert(found?.thing,JSON.stringify(rows).slice(0,230));
        const one=await c.get(OneThing,{kind:ThisDevice.name});
        return {thing:found.thing,at:{machine:await until(one.thing,v=>!!v,c),folder:game}};
    },ctx);
    const send=async()=>pi.host.root(async c=>{
        const ref=withTicks(await c.get(FrameKind.contract,{workspace:session,thing}),"use");
        const parse=res=>{assert(res.available);const data=JSON.parse(res.data);assert(!data.error||data.state==="error",data.error);return data;};
        let {revision}=parse(await ref.project({at,query:{}},c));
        let pictureTrial;
        if(visual)await enablePictures({page,click,ref,c,at,parse,revision});
        if(lamp)return replayRoute({ref,c,at,page,click,read,initial,parse,revision});
        for(const edit of mission){
            revision=parse(await ref.stage({at,edit:{...edit,revision}},c)).revision;
        }
        if(testDrive){
            const present=(value)=>({op:"check",path:"Victory",property:"exists",cmp:"eq",value,ms:350});
            const plan=JSON.stringify([
              present(false),
              {op:"press",key:"ArrowRight",ms:orbit?3600:2150},
              {op:"check",path:"Pilot",property:"x",cmp:"gte",value:510,ms:350},
              present(true),
              ...(orbit?[{op:"press",key:"R",ms:120},present(false)]:[{op:"check",path:"HUD/Status",property:"text",cmp:"contains",value:"Signal found",ms:550}])
            ]);
            if(review)revision=await verifyMismatch({at,ref,c,revision,plan,summary,parse});
            const run=async()=>{
                const frames=orbit?[0,3,5]:[0,2,4];
                const res=parse(await ref.playtest({at,edit:{revision,plan,...(visual?{frames}:{})}},c));
                assert(res.id);
                const blocked=JSON.parse((await ref.stage({at,edit:{...mission[0],revision}},c)).data);
                assert.match(blocked.error,/in progress/);
                const premature=JSON.parse((await ref.submit({at,edit:{revision,summary}},c)).data);
                assert.match(premature.error,/in progress/);
                let report;
                for(let i=0;i<15;i++){
                    assert((await page.getByTestId("live-test").count())<=1,"stale test runner still mounted");
                    report=parse(await ref.report({at,id:res.id},c));
                    if(!["queued","running"].includes(report.state))break;
                }
                console.log("TRIAL",report.state,JSON.stringify(report.observations),report.error??"");
                if(visual)await inspectPictures({ref,at,c,report,frames,orbit});
                assert.equal(report.revision,revision);
                assert.deepEqual(read(),initial);
                return report;
            };
            if(!orbit){
                const edit=async body=>{revision=parse(await ref.stage({at,edit:{...mission[0],body,revision}},c)).revision;};
                await edit("extends Node2D\\nfunc broken(:\\n".replaceAll("\\n","\n"));
                const error=await run();
                assert.equal(error.state,"error");
                assert.match(error.error,/Parse Error|SCRIPT ERROR/i);
                await edit(mission[0].body.replace("290.0","0.0"));
                const fail=await run();
                assert.equal(fail.state,"failed");
                assert.equal(fail.observations.at(-1).actual,96);
                await edit(mission[0].body);
            }
            const restore = approval && orbit && visual ? await compactTrial(page) : null;
            const correct=await run();
            await restore?.();
            assert.equal(correct.state,"passed");
            assert.equal(correct.observations.length,JSON.parse(plan).length);
            if(!orbit){
                const noMore=JSON.parse((await ref.playtest({at,edit:{revision,plan}},c)).data);
                assert.match(noMore.error,/permission/);
            }
            await find('[data-trial-state="passed"] summary').click();
            assert.equal(await page.getByTestId("live-test").count(),0,"orphan test runner after report");
            await page.screenshot({path:".cache/trial-pass.png"});
            if(visual){pictureTrial=correct.id;await inspectThumbnails(page);}
            console.log("PASS isolated trial on draft(s), input and evidence, disk unchanged");
        }
        if(leave){
            const req={at,id:pictureTrial,index:0};
            assert((await ref.picture(req,c)).available);
            await click("Play");
            await page.getByTestId("leave-confirm").click();
            await find("[data-project-access]").waitFor({state:"detached",timeout:2400});
            for(let i=0;i<20 && (await ref.picture(req,c)).available;i++)await page.waitForTimeout(50);
            assert(!(await ref.picture(req,c)).available,"image access survived Play");
            assert(!(await ref.project({at,query:{}},c)).available,"project grant survived Play");
            assert.deepEqual(read(),initial);
            assert.deepEqual(errors,[]);
            console.log("PASS leaving Inspect releases Project Review and visual reads without waiting for Pi idle timeout");
            return;
        }
        const pilot=parse(await ref.project({at,query:{key:"pilot.gd"}},c));
        assert.deepEqual(pilot.usedBy,["pilot.tscn"]);
        assert.equal(parse(await ref.submit({at,edit:{revision,summary}},c)).files.length,mission.length);
        if(visual)await verifyRevoke({click,ref,at,id:pictureTrial,c,page});
    },ctx,{principal:{kind:"worker",session}});
    await send();
    if(leave||lamp){assert.deepEqual(errors,[]);return;}
    const ready = page.getByTestId("review-bar");
    await ready.getByText(`${mission.length} dosya onay bekliyor`).waitFor();
    assert.equal(await page.getByRole("button", {name:/^\d+ dosyaya uygula$/}).count(),0);
    await click("Agent paneli");
    await page.getByTestId("pending-indicator").click();
    await find('[data-testid="open-proposal"]:focus').waitFor();
    await ready.waitFor();
    await click("Play");
    const leaving = page.getByTestId("leave-review");
    await leaving.getByText(/bekleyen değişiklik önerisi/).waitFor();
    await page.keyboard.press("Escape");
    await leaving.waitFor({state:"hidden"});
    await click("Projeler");
    await leaving.getByRole("button",{name:"Burada kal"}).click();
    await ready.waitFor();
    assert.deepEqual(read(),initial);
    console.log("PASS pending indicator, Play and Projects cancellation preserve the submitted proposal without a write");
    await click("Değişiklikleri incele");
    const dialog=page.getByRole("dialog",{name:"Godot Studio Review"});
    if(testDrive)await dialog.locator('[data-trial-state="passed"]').waitFor();
    await dialog.getByRole("button",{name:/main\.tscn/}).click();
    assert((await find("[data-testid=bundle-diff] [data-part=after]").innerText()).includes(orbit?"hud.tscn":"status.tscn"));
    await page.screenshot({path:orbit?".cache/orbit-diff.png":".cache/multi-diff.png"});
    if(gallery){
        // Show only the real dialog, without the absolute test project path.
        const localPath=dialog.locator("small").filter({hasText:game});
        assert.equal(await localPath.count(),1);
        await capture(page,dialog,".cache/gallery/review.png",{mask:[localPath],maskColor:"#eceeed"});
    }
    assert.deepEqual(read(),initial);
    await click(`${mission.length} dosyaya uygula`);
    await dialog.getByText("Dosyaya uygulandı",{exact:false}).waitFor();
    await page.keyboard.press("Escape");
    await ready.getByText("Diske kaydedildi").waitFor();
    const installed=read();
    assert.equal(Object.keys(installed).length,mission.length+1);
    if(orbit)for(const key of Object.keys(installed))if(key!=="project.godot"){
        const source=readFileSync(join("examples/orbit-post",key),"utf8");
        assert.equal(installed[key],gallery&&key==="hud.gd"?galleryHud(source):source);
    }
    assert.equal(installed["project.godot"],initial["project.godot"]);
    await page.getByTestId("reload-saved").click();
    const selectScene=find('[aria-label="Sahne seç"]');
    await waitNode("/root/Game/Pilot");
    assert.equal(await selectScene.locator("option").count(),review?4:3);
    if(orbit)await checkShelf({page,fields,click,installed,gallery,studio});
    if(review){
        await waitNode("/root/Game/Count");
        for(const [x,y] of [[108,115],[273,99]]){
            await mouse(x,y);
            await check("/root/Game/Count");
            assert.equal(await find("iframe").count(),1);
        }
        await press("/root/Game/Pilot");
        await page.screenshot({path:".cache/review-fixed-spin.png"});
        console.log("PASS R04 SpinBox text and arrow clicks preserve editor and selection; R06 warning did not end trial.");
    }
    await click("Erişimi incele");
    await chooser.getByRole("button",{name:/main\.tscn/}).click();
    await click("Kullanır · pilot.tscn");
    await click("Kullanır · pilot.gd");
    // The source read is a remote action. Clicking a link does not mean its
    // reply has replaced the previous scene in the preview yet.
    const source = find("[data-testid=project-source]");
    await source.filter({hasText:"extends Node2D"}).waitFor();
    assert.equal(await source.textContent(),installed["pilot.gd"]);
    await click("Kullanan · pilot.tscn");
    await chooser.getByText("Godot’a aktar",{exact:true}).click();
    const waiting=page.waitForEvent("download");
    await click("Godot kaynak ZIP’ini indir");
    const zip=await waiting;
    assert.equal(zip.suggestedFilename(),"godot-project.zip");
    const data=readFileSync(await zip.path());
    for(const file of Object.keys(installed))assert(data.includes(Buffer.from(file)));
    assert(!data.includes(Buffer.from("__studio")));
    if(review)await verifyExport(data,installed,dir);
    await click("Kapat");
    await selectScene.selectOption("pilot.tscn");
    await waitNode(orbit?"/root/Pilot":"/root/Pilot/Wings");
    if(orbit)await checkPilotShelf(page);
    await selectScene.selectOption("main.tscn");
    await waitNode("/root/Game/Pilot");
    console.log("PASS blank game, bound session, "+mission.length+"-file proposal, source ZIP, open standalone Pilot scene");
    await click("Play");
    await page.waitForTimeout(250);
    if(orbit)assert.equal(await page.getByTestId("assets-toggle").count(),0);
    await mouse(360,240);
    const victory=find('[data-path="/root/Game/Victory"]');
    assert.equal(await victory.count(),0);
    if(orbit){
        await page.screenshot({path:".cache/orbit-start.png"});
        await page.keyboard.down("ArrowLeft");
        await page.waitForTimeout(1500);
        await page.keyboard.up("ArrowLeft");
        await page.waitForTimeout(120);
        assert.equal(await victory.count(),0);
        await page.screenshot({path:".cache/orbit-early.png"});
    }
    await page.keyboard.down("ArrowRight");
    try{await victory.waitFor({timeout:8500});}finally{await page.keyboard.up("ArrowRight");}
    await page.waitForTimeout(120);
    await page.screenshot({path:orbit?".cache/orbit-won.png":".cache/beacon-won.png"});
    if(gallery){
        await click("Agent paneli");
        await find('[aria-label="Agent paneli"][aria-pressed="false"]').waitFor();
        await studio().locator("aside").last().waitFor({state:"hidden"});
        await page.waitForTimeout(250);
        await capture(page,find("section[aria-labelledby][lang=en]"),".cache/gallery/play.png");
        await click("Agent paneli");
        await mouse(360,240);
    }
    if(orbit){
        await page.keyboard.press("r");
        await victory.waitFor({state:"detached"});
        await page.waitForTimeout(200);
        await page.screenshot({path:".cache/orbit-reset.png"});
        console.log("PASS model draft · no win at empty dock, right to deliver, R clears Victory");
    }
    await click("Inspect");
    await click("Geri alma");
    if(approval){
        await holdEnter(page,"Review’dan çık…","Geri alma kaydını sil ve çık");
        await page.keyboard.press("Escape");
        await click("Geri alma");
        console.log("PASS held Enter does not discard the Undo receipt");
    }
    await click("Dosya değişikliğini geri al");
    await dialog.getByText("Değişiklik geri alındı.",{exact:false}).waitFor();
    assert.deepEqual(read(),initial);
    await click("Sahneyi yeniden aç");
    await selectScene.locator("option").nth(1).waitFor({state:"detached"});
    await victory.waitFor({state:"detached"});
    await waitNode("/root/Game");
    await ready.getByText("Uygulanacak değişiklik yok").waitFor();
    assert.equal(await ready.getByRole("button",{name:"Değişiklikleri incele"}).count(),0);
    await click("Review ayarları");
    await click("Review’dan çık");
    assert.deepEqual(errors,[]);
    console.log("PASS legitimate ArrowRight → Victory in real Godot, full package Undo and zero page errors");
}
let identity;
try {
	identity = await owner(pi, ctx);
	const { person, name } = identity;
	const auth = await pi.host.root(
		async (c) =>
			(await c.get(SignIns, {})).issue(
				{ person, name, provider: "test", subject: person, label: "projects", kind: "browser" },
				c,
			),
		ctx,
	);
	const origin = "http://127.0.0.1:" + pi.port;
	await page.goto(origin + "/_pi-roam/signed-in");
	await page.evaluate(([key, value]) => localStorage.setItem(key, value), [SIGN_IN_STORAGE, auth.token]);
	await page.goto(origin + "/?app=lutfy.godot.app");
	await find("#game-folder").waitFor();
	await page.screenshot({ path: ".cache/home-projects.png" });
	if(gallery)await galleryDemo();
	const tour=process.env.STUDIO_ASSET_TOUR==="1"&&!gallery;
	const ux=process.env.STUDIO_UX==="1"&&!gallery;
    if(relayTest){const {checkRelayBoot}=await import("../test/relay-boot-probe.mjs");await checkRelayBoot(page);assert.deepEqual(errors,[]);}
    else if(language){await checkLanguage({page,dir,browser,origin});assert.deepEqual(errors,[]);}
    else if(routeTest){const {checkRoute}=await import("../test/route-probe.mjs");await checkRoute({page,dir,find,click,open,waitNode,errors,pi,ctx});assert.deepEqual(errors,[]);}
    else if(autoTest){const {checkAuto}=await import("../test/auto-probe.mjs");await checkAuto({page,dir,find,click,open,waitNode,errors,pi,ctx,fields});assert.deepEqual(errors,[]);}
    else if(nativeTest){const {checkNative}=await import("../test/native-probe.mjs");await checkNative({page,dir,find,click,open,waitNode,errors,nativeGate});assert.deepEqual(errors,[]);}
    else if(versionTest){const {checkVersions}=await import("../test/version-probe.mjs");await checkVersions({page,dir,find,click,open,waitNode,errors});assert.deepEqual(errors,[]);}
    else if(dropTest){const {checkDrop}=await import("../test/drop-probe.mjs");await checkDrop({page,dir,find,click,open,waitNode,errors,pi,ctx});assert.deepEqual(errors,[]);}
    else if(objTest){const {checkObj}=await import("../test/obj-probe.mjs");await checkObj({page,dir,find,click,open,waitNode,errors,pi,ctx});assert.deepEqual(errors,[]);}
    else if(wavTest){const {checkWav}=await import("../test/wav-probe.mjs");await checkWav({page,dir,find,click,open,waitNode,errors,pi,ctx});assert.deepEqual(errors,[]);}
    else if(pngTest){const {checkPng}=await import("../test/png-probe.mjs");await checkPng({page,dir,find,click,open,waitNode,mouse,errors,pi,ctx});assert.deepEqual(errors,[]);}
    else if(changesTest){const { checkChanges }=await import("../test/changes-probe.mjs");await checkChanges({page,dir,find,click,open,waitNode,mouse,errors});assert.deepEqual(errors,[]);}
    else if(propertyTest){const { checkProperties }=await import("../test/properties-probe.mjs");await checkProperties({page,dir,find,click,open,waitNode,mouse,errors});assert.deepEqual(errors,[]);}
    else if(moveTest){await checkMove({page,dir,find,click,open,waitNode,mouse,errors});assert.deepEqual(errors,[]);}
    else if(ux){
        await checkCreate({dir,page,find,click,open,waitNode,makeSession});
        const lamp=join(dir,"route");
        cpSync("examples/lamp-route",lamp,{recursive:true,filter:p=>!p.endsWith(".godot")||p.endsWith("project.godot")});
        await watchResetPort(page);
        await find("#game-folder").fill(lamp);
        await find("[data-scan]").click();
        await open();
        await waitNode("/root/LampRoute");
        await checkReset(page);
        await checkViewportFocus(page);
        assert.deepEqual(errors,[]);
    }
    else if(tour)await checkTransition({dir,find,open,waitNode,page,click,mouse,errors});
	else if(!process.env.ONLY_WORKBENCH){
	await find("#game-folder").fill(join(copy, "project.godot"));
	await find("[data-scan]").click();
	await find("#godot-scene").selectOption("map.tscn");
	await open();
	console.log("OPEN accepted");
	const target = "/root/Harbor/Dock/TideSwitch";
	await waitNode(target);
	assert.deepEqual(
		await page.evaluate(() => {
			const f = document.querySelector("iframe");
			return [f.sandbox.value, f.contentDocument === null];
		}),
		["allow-scripts", true],
	);
	assert.equal(await page.evaluate(() => fetch(document.querySelector("iframe").src).then((r) => r.status)), 401);
	assert.equal(await page.evaluate(() => fetch("/godot-studio-lab/v1/sandbox.html").then((r) => r.status)), 401);
	await mouse(160, 100);
	await check(target);
	assert.equal(await find('[aria-label="Z konumu"]').count(), 0);
	const axis = (key) => find('[aria-label="' + key + ' konumu"]');
	const coord = async (key, value) =>
		page.waitForFunction(
			([k, v]) => Number(document.querySelector('[aria-label="' + k + ' konumu"]')?.value) === v,
			[key, value],
		);
	await coord("X", 160);
	if(process.env.STUDIO_THEME==="1"){
		const {checkTheme}=await import("../test/theme-probe.mjs");
		await checkTheme({page,click,find});
	}
	assert(!(await fields()).includes(target));
	await click("Alıntıla");
	const quote = find("[data-testid=quote-preview]");
	const text = await quote.innerText();
	assert(text.includes("switch.gd") && text.includes("160, 100") && text.includes("tide_changed"));
	assert(!(await fields()).includes(target));
	await axis("X").fill("192");
	await axis("X").press("Enter");
	await coord("X", 192);
	assert.equal(await quote.innerText(), text);
	await click("Düzenlemeyi geri al");
	await coord("X", 160);
	await click("Projeye bağlı oturum aç");
	await page.getByRole("button", { name: "Taslağa ekle", exact: true }).waitFor();
	assert.equal(await quote.innerText(), text);
    await find("[contenteditable=true], textarea").first().waitFor();
    const editSession=await find('[aria-label="Proje oturumu"]').inputValue();
    assert(editSession);
    const {thing,machine}=await pi.host.root(async c=>{
        const root=await c.get(Workspace,{workspace:editSession});
        const marker=await root.makeThing({kind:FrameKind.name,name:"Godot Studio",input:{}},c);
        const one=await c.get(OneThing,{kind:ThisDevice.name});
        return {thing:marker.thing,machine:await until(one.thing,v=>!!v,c)};
    },ctx,{principal:{kind:"person",person,name,signIn:auth.signIn}});
    const scriptPanel=find("[data-agent-access]");
    const scriptPreview=find("[data-testid=script-preview]");
    const scriptShared=find("[data-testid=script-shared]");
    assert.equal(await scriptPreview.count(),0);
    await scriptPanel.locator("summary").click();
    await click("Kareyi paylaş · 2 dk");
    await click("GDScript’i önizle");
    await scriptPreview.waitFor();
    const code=await scriptPreview.textContent();
    assert(code.includes("extends Area2D")&&code.includes("func _unhandled_key_input"));
    assert.equal(code,before["switch.gd"]);
    assert(!((await fields()).includes("tide_changed")));
    assert.equal(await scriptShared.count(),0);
    await click("Önizlemeyi kapat");
    await click("GDScript’i önizle");
    await page.screenshot({path:".cache/preview-source.png"});
    await click("Bu kodu agent ile paylaş");
    await find("[data-testid=script-shared]").waitFor({state:"attached"});
    assert.equal(await scriptShared.textContent(),code);
    assert(!(await fields()).includes("Kod incelemesi"));
    await press("/root/Harbor/Dock");
    assert.equal(await scriptShared.textContent(),code);
    await click("Öneri isteğini taslağa ekle");
    await page.waitForFunction(()=>Array.from(document.querySelectorAll("[contenteditable=true],textarea")).some(e=>(e.innerText||e.value||"").includes("Kod incelemesi")));
    const proposed=await fields();
    assert(proposed.includes("sha256")&&!proposed.includes("func _unhandled_key_input"));
    await page.getByText("Review ile düzenleme hazırla…",{exact:true}).click();
    await click("Review’ı etkinleştir");
    await find("[data-testid=review-bar]").waitFor();
    // Appending a local reference while a previous frozen grant is active
    // must not move revoke offscreen or silently widen that grant.
    await find("[data-testid=inspector] button:has-text('Alıntıla')").click();
    await find("[data-testid=reference-list]").getByText(/2 alıntı/).waitFor();
    const size=page.viewportSize();
    for(const width of [1280,819]){
        await page.setViewportSize({width,height:width===819?576:720});
        await page.waitForTimeout(120);
        for(const target of [page.getByRole("button",{name:"Erişimi kapat",exact:true}),page.locator("[data-add-quote]")]){
            assert(await target.evaluate(button=>{
                const b=button.getBoundingClientRect();
                return button.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
            }),"hidden action on "+width+"px: "+await target.innerText());
        }
    }
    await page.setViewportSize(size);
    console.log("PASS revoke and insert stay visible with a shared script and Review on compact screens");
    await page.getByTestId("edit-quotes").click();
    await page.getByTestId("reference-row").last().getByLabel("Alıntıyı sil").click();
    await click("Kapat");
    const {checkFrameGrants}=await import("../test/grant-probe.mjs");
    await checkFrameGrants({page,click,pi,session:editSession,thing,at:{machine,folder:copy}});
    const oldLine='            created.name = "TideFlag"',newLine='            created.name = "BlueFlag"';
    const submit=()=>pi.host.root(async c=>{
        // This disposable worker principal exercises exactly the same thing
        // contract as the real worker test; no test API in the live plugin.
        const ref=withTicks(await c.get(FrameKind.contract,{workspace:editSession,thing}),"use");
        const at={machine,folder:copy};
        const listing=await ref.tree({at},c);
        assert.equal(listing.available,true);
        const {nodes,run,frame}=JSON.parse(listing.data);
        const target={run,frame,id:nodes[0].id};
        const snap=JSON.parse((await ref.source({at,target},c)).data);
        const edit={target,sha256:snap.sha256,before:oldLine,after:newLine,summary:"Oluşturulan bayrağın adını değiştir."};
        assert((await ref.propose({at,edit},c)).available);
    },ctx,{principal:{kind:"worker",session:editSession}});
    await submit();
    await page.getByTestId("open-proposal").waitFor();
    await click("Play");
    const prompt = page.getByTestId("leave-review");
    await prompt.getByText(/bekleyen değişiklik önerisi/).waitFor();
    const discard = page.getByTestId("leave-confirm");
    await discard.focus();
    for (const key of ["Enter"," "]) {
        const blocked=await discard.evaluate((el,key)=>!el.dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true,repeat:true})),key);
        assert(blocked,"A held key must not discard the script proposal");
    }
    await page.keyboard.press("Escape");
    await prompt.waitFor({state:"hidden"});
    await page.getByTestId("session-switch").click();
    await click("Yeni oturum");
    await prompt.getByRole("button",{name:"Burada kal"}).click();
    assert.equal(await find('[aria-label="Proje oturumu"]').inputValue(),editSession);
    await find('[aria-label="Sahne seç"]').selectOption("station.tscn");
    await prompt.getByRole("button",{name:"Burada kal"}).click();
    assert.equal(await find('[aria-label="Sahne seç"]').inputValue(),"map.tscn");
    console.log("PASS single-script proposal protected across Play, session and scene switch; repeated keys blocked");
    await click("Değişiklikleri incele");
    const dialog=page.getByRole("dialog",{name:"Godot Studio Review"});
    assert.equal(await dialog.locator('[data-part=before]').textContent(),oldLine);
    assert.equal(await dialog.locator('[data-part=after]').textContent(),newLine);
    assert.deepEqual(unchanged(),before);
    await page.screenshot({path:".cache/code-review.png"});
    await click("Reddet");
    await dialog.getByText("Reddedildi.",{exact:false}).waitFor();
    assert.deepEqual(unchanged(),before);
    await click("Kapat");
    await submit();
    await click("Değişiklikleri incele");
    await click("Dosyaya uygula");
    await dialog.getByText("Dosyaya uygulandı",{exact:false}).waitFor();
    assert.deepEqual(unchanged(),{...before,"switch.gd":code.replace(oldLine,newLine)});
    await click("Kapat");
    await click("Kod erişimini kapat");
    await scriptShared.waitFor({state:"detached"});
    await click("Erişimi kapat");
    await press(target);
    await click("Taslağa ekle");
    console.log("PASS GDScript · explicit preview, approve, frozen target, unsent request without code, independent revoke");
	await page.waitForFunction(() =>
		Array.from(document.querySelectorAll("[contenteditable=true],textarea")).some((e) =>
			(e.innerText || e.value || "").includes("tide_changed"),
		),
	);
    await click("Geri alma");
    await click("Sahneyi yeniden aç");
    await scriptPanel.waitFor({state:"detached"});
    await waitNode(target);
    await press(target);
    await click("Play");
    await mouse(544,291);
    await page.keyboard.press("Space");
    await waitNode(target+"/BlueFlag");
    await click("Inspect");
    await click("Geri alma");
    await click("Dosya değişikliğini geri al");
    await dialog.getByText("Değişiklik geri alındı.",{exact:false}).waitFor();
    assert.deepEqual(unchanged(),before);
    await click("Sahneyi yeniden aç");
    await waitNode(target);
    await press(target);
    await click("Review ayarları");
    await click("Review’dan çık");
    await find("[data-testid=review-bar]").waitFor({state:"detached"});
    console.log("PASS verified proposal, reject, apply, reloaded gameplay Space → BlueFlag, undo across reload, byte-exact project");
	await page.screenshot({ path: ".cache/inspector2d.png" });
	await click("Play");
	await mouse(544, 291);
	const flag = find('[data-path="' + target + '/TideFlag"]');
	await page.keyboard.press("Space");
	await flag.waitFor();
	assert(await flag.isDisabled());
	await click("Inspect");
	await press(target + "/TideFlag");
	assert((await find("[data-testid=inspector]").innerText()).includes("Yalnızca bu karede"));
	await click("Play");
	await mouse(544, 291);
	await page.keyboard.press("Space");
	await flag.waitFor({ state: "detached" });
	await click("Inspect");
	await page.waitForFunction(
		() =>
			document.querySelector("button[aria-pressed=true]") !== null &&
			!Array.from(document.querySelectorAll("[data-node]")).some((n) => n.disabled),
	);
	assert.equal(await find("[data-testid=inspector]").count(), 0);
	console.log("PASS dynamic runtime child appeared in Play; removing it cleared the selection");
	await mouse(400, 100);
	await page.getByText("Birden fazla hedef", { exact: false }).waitFor();
	assert.equal(await find("[data-testid=inspector]").count(), 0);
	console.log("PASS 2D · isolation, draft, transform and undo, ambiguous pick");
	const switchTo = async (name) => find('[aria-label="Sahne seç"]').selectOption(name);
	await switchTo("station.tscn");
	const left = "/root/Station/Deck/LeftConsole",
		right = "/root/Station/Deck/RightConsole";
	await waitNode(right);
	const deck = "/root/Station/Deck";
	const branch = (path) => find('[data-branch="' + path + '"]');
	const toggle = (path) => find('[data-toggle="' + path + '"]').click();
	await toggle(deck);
	assert.equal(await branch(right).count(), 0);
	assert.equal(await find("[data-testid=inspector]").count(), 0);
	await mouse(320, 180);
	await check("/root/Station/HUD/Status");
	await mouse(418, 180);
	await check(right);
	await waitNode(right + "/Shell");
	assert.equal(await branch(deck).getAttribute("aria-expanded"), "true");
	const trail = find("[aria-label='Seçili düğüm yolu']");
	assert.deepEqual(await trail.locator("button").allTextContents(), ["Station", "Deck", "RightConsole"]);
	await toggle(right);
	assert.equal(await branch(right + "/Shell").count(), 0);
	const search = find("[aria-label='Nesne ara']");
	await search.fill("Shell");
	assert.equal(await find('[data-path$="/Shell"]').count(), 2);
	assert.equal(await branch("/root/Station/Camera3D").count(), 0);
	assert.equal(await branch(deck).count(), 1);
	await search.fill("");
	assert.equal(await branch(right + "/Shell").count(), 0);
	await find('[aria-label="Doğrudan alt düğümler"]').selectOption({ index: 1 });
	await check(right + "/Shell");
	await waitNode(right + "/Shell");
	await page.screenshot({ path: ".cache/tree-station.png" });
	await trail.locator('button[data-ancestor="' + right + '"]').click();
	await check(right);
	await branch(right).focus();
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("Enter");
	await check(right + "/Shell");
	await page.keyboard.press("ArrowLeft");
	await page.keyboard.press("Enter");
	await check(right);
	assert(!(await fields()).includes("RightConsole"));
	console.log("PASS tree · auto-reveal, filtered siblings, direct children, breadcrumb and keyboard");
	await coord("X", 2);
	await axis("X").fill("2.3");
	await axis("X").press("Enter");
	await coord("X", 2.3);
	await press(left);
	await coord("X", 0);
	await click("Düzenlemeyi geri al");
	await check(right);
	await coord("X", 2);
	await click("Alıntıla");
	assert((await quote.innerText()).includes("res://console.tscn"));
	assert(
		(await quote.innerText()).includes("Shell (MeshInstance3D)") &&
			(await quote.innerText()).includes("Hitbox (CollisionShape3D)"),
	);
	await page.screenshot({ path: ".cache/inspector3d.png" });
	await click("Kaldır");
	await click("Projeler");
	const project = find("[data-project]").first();
	const id = await project.getAttribute("data-project");
	console.log("PASS 3D · UI hit, independent instances, 2D → 3D");
	const session = await makeSession(id, "Station review");
	await makeSession(id, "Other folder", { location: null });
	await project.click();
	assert.equal(await find("#godot-scene").inputValue(), "station.tscn");
	await open();
	await waitNode(left);
	const selector = find('[aria-label="Proje oturumu"]');
	await page.getByTestId("session-switch").click();
	await selector.selectOption({ label: "Other folder" });
	await find("[contenteditable=true],textarea").first().waitFor();
	await press(right);
	await click("Alıntıla");
	await page.waitForTimeout(500);
	const acceptQuote = page.getByRole("button", { name: "Taslağa ekle", exact: true });
	if (await acceptQuote.isEnabled()) await acceptQuote.click();
	await page.waitForTimeout(180);
	assert(!(await fields()).includes("RightConsole"), "quote leaked into an off-folder session");
	assert.equal(await quote.count(), 1);
	assert.equal(await find("[data-agent-access]").count(), 0);
	const rejectedPreview = await quote.innerText();
	console.log("PASS off-folder session denied a quote");
	await page.getByTestId("session-switch").click();
	await selector.selectOption({ label: "Station review" });
	await find("[contenteditable=true],textarea").first().waitFor();
	await page.waitForTimeout(500);
	if (!(await branch(right + "/Shell").count())) await toggle(right);
	await press(right + "/Shell");
	await click("Alıntıla");
	assert(
		(await quote.innerText()).includes("LeftConsole/Shell"),
		"shared scene instance is identified without switching targets",
	);
	const share = find("[data-agent-access]");
	const offerFrame = async () => {
		await share.locator("summary").click();
		const preview = JSON.parse(await share.locator("pre").innerText());
		assert.equal(preview.nodes[0].path, right + "/Shell");
		assert.equal(preview.nodes[1].path, right);
		assert.equal(preview.nodes[2].path, left + "/Shell");
		assert(!JSON.stringify(preview).includes("HUD"));
		await click("Kareyi paylaş · 2 dk");
		await page.getByRole("button", { name: "Erişimi kapat" }).waitFor();
		return preview;
	};
	const frame = await offerFrame();
	assert(!(await fields()).includes("RightConsole"));
	await press(left);
	await share.locator("summary").click();
	assert.deepEqual(JSON.parse(await share.locator("pre").innerText()), frame);
	await click("Erişimi kapat");
	await page.getByText("Agent araçlarıyla paylaş…", { exact: true }).waitFor();
	assert.deepEqual(await offerFrame(), frame);
	console.log("PASS explicit immutable frame preview, grant, revoke, regrant without sending");
	await click("Taslağa ekle");
	assert.equal(await quote.count(), 0, "the bound composer accepted the quoted node");
	await page.getByTestId("session-switch").click();
	await selector.selectOption({ label: "Other folder" });
	await quote.waitFor();
	assert.equal(await quote.innerText(), rejectedPreview);
	assert.equal(await share.count(), 0);
	await click("Kaldır");
    await page.getByTestId("assets-toggle").click();
    const consoleAsset=find('[data-testid="asset-card"][data-key="console.tscn"]');
    await consoleAsset.click();
    assert.equal(await quote.count(),0);
    await page.getByTestId("asset-quote").click();
    await page.getByTestId("assets-toggle").click();
    const resourcePreview=await quote.innerText();
    assert.match(resourcePreview,/res:\/\/console\.tscn/);
    assert.equal(await share.count(),0,"no frame grant on an asset quote");
    await click("Alıntıla");
    await quote.filter({hasText:"/root/"}).waitFor();
    const mixed=await quote.innerText();
    assert(mixed.startsWith(resourcePreview+"\n\n"),"node quote replaced an asset reference");
    assert.equal(await share.count(),0,"frame offered to off-folder composer");
    if(await acceptQuote.isEnabled())await acceptQuote.click();
    await page.waitForTimeout(250);
    assert.equal(await quote.innerText(),mixed);
    assert(!(await fields()).includes("Varlık referansı"),"asset quote leaked into wrong project");
	await page.getByTestId("session-switch").click();
	await selector.selectOption({ label: "Station review" });
	await page.waitForFunction(() =>
		Array.from(document.querySelectorAll("[contenteditable=true], textarea")).some((e) =>
			(e.innerText || e.value || "").includes("RightConsole/Shell"),
		),
	);
	assert(!(await fields()).includes("TideSwitch"));
    assert(!(await fields()).includes("Varlık referansı"));
    assert.equal(await quote.count(),0);
    await page.getByTestId("session-switch").click();
    await selector.selectOption({ label: "Other folder" });
    await quote.waitFor();
    assert.equal(await quote.innerText(),mixed);
    await click("Kaldır");
    await page.getByTestId("session-switch").click();
    await selector.selectOption({ label: "Station review" });
    await page.waitForFunction(()=>Array.from(document.querySelectorAll("[contenteditable=true],textarea")).some(e=>(e.innerText||e.value||"").includes("RightConsole/Shell")));
    console.log("PASS asset quotes are inert, local, session-specific and denied for an off-folder composer");
	await page.screenshot({ path: ".cache/session-project.png" });
	await page.reload();
	await project.click();
	await open();
	await waitNode(left);
	assert.equal(await selector.inputValue(), session);
	console.log("PASS private project, scene and real session restored; distinct drafts");
	await click("Projeler");
	// Opening the same absolute path again must not create a namesake workspace.
	await find("#game-folder").fill(copy);
	await find("[data-scan]").click();
	await open();
	await waitNode(left);
	assert.equal(await selector.inputValue(), session);
	await click("Projeler");
	assert.equal(await find("[data-project]").count(), 1);
	await click("Yeni oyun");
	await find("#game-name").fill("Test Bay");
	await find("#game-folder").fill(dir);
	await find("[data-scan]").click();
	await open();
	const pilot = "/root/Bay/Pilot";
	await waitNode(pilot);
	await press(pilot);
	await coord("X", 320);
	await click("Play");
	await page.waitForTimeout(300);
	await mouse(280, 120);
	await page.keyboard.down("ArrowRight");
	await page.waitForTimeout(600);
	await page.keyboard.up("ArrowRight");
	await click("Inspect");
	await check(pilot);
	const x = Number(await axis("X").inputValue());
	assert(x > 340, "Player did not move: " + x);
	await page.waitForTimeout(230);
	assert.equal(Number(await axis("X").inputValue()), x);
	await page.screenshot({ path: ".cache/game2d.png" });
	assert(!(await fields()).includes("RightConsole"));
	assert.equal(await selector.locator("option").count(), 1);
	const composer = page.locator("[contenteditable=true],textarea").first();
	await composer.click();
	await page.keyboard.press("ArrowRight");
	await page.waitForTimeout(150);
	await press(pilot);
	await coord("X", x);
	assert.deepEqual(unchanged(), before);
	console.log("PASS new 2D project, Play → Inspect, no cross-project history, no original writes");
	await click("Projeler");
	await click("Yeni oyun");
	await click("3D · Plato");
	const other = join(dir, "other");
	mkdirSync(other);
	await find("#game-name").fill("Test Bay");
	await find("#game-folder").fill(other);
	await find("[data-scan]").click();
	await open();
	await waitNode("/root/Plateau/Block");
	await mouse(320, 180);
	await check("/root/Plateau/Block");
	await page.screenshot({ path: ".cache/game3d.png" });
	await click("Projeler");
	await find("[data-project]").nth(2).waitFor();
	const ids = await find("[data-project]").evaluateAll((cards) =>
		cards.filter((b) => b.querySelector("b").innerText === "Test Bay").map((b) => b.dataset.project),
	);
	assert.equal(new Set(ids).size, 2, "same names do not share a workspace");
	console.log("PASS same folder reused, same display names isolated by folder");
	assert.deepEqual(errors, []);
	console.log("PASS 3D starter, zero page errors");
    }
    if(!tour&&!ux&&!relayTest&&!language&&!moveTest&&!propertyTest&&!changesTest&&!pngTest&&!wavTest&&!objTest&&!dropTest&&!versionTest&&!nativeTest&&!autoTest&&!routeTest)await buildGame();
} catch (e) {
	console.error(
		"failure",
		e.message.slice(0, 480),
		e.stack
			.split("\n")
			.filter((l) => /project-test|language-probe|move-probe|properties-probe|changes-probe/.test(l))
			.slice(0,3).join("\n"),
		errors,
	);
	console.log((await page.locator("body").innerText()).slice(-800));
	await page.screenshot({ path: ".cache/project-error.png" });
	process.exitCode = 1;
} finally {
	await browser.close();
	await pi.close(ctx);
	rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
