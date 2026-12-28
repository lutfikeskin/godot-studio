// Runs on a disposable Pi with a clean headless Chrome profile. No model calls.
import { strict as assert } from "node:assert";
import { writeFileSync,cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { BACKGROUND_CONTEXT as ctx, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { testServer, owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { launch } from "./browser.mjs";

mkdirSync(".cache", { recursive: true });
const dir = mkdtempSync(resolve(".cache/lib-"));
const copy = join(dir, "Fixtures");
cpSync("test/scenes", copy, {
	recursive: true,
	filter: (p) => !p.endsWith(".godot") || p.endsWith("project.godot"),
});
const sizes=(process.env.SIZES||"2000,10000").split(",").map(Number);
for(const size of sizes){
    writeFileSync(join(copy,"n"+size+".tscn"),`[gd_scene load_steps=2 format=3]
[ext_resource type="Script" path="res://wide.gd" id="1"]
[node name="Wide" type="Node2D"]
script = ExtResource("1")
size = ${size}
`);
}
const unchanged = () => Object.fromEntries(readdirSync(copy).map((f) => [f, readFileSync(join(copy, f), "utf8")]));
const before = unchanged();
const pi = await testServer({ plugins: [resolve(process.argv[2] ?? "roam")] }, ctx);
const browser = await launch();
const page = await browser.newPage({ locale: "tr-TR", viewport: { width: 1496, height: 950 } });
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
const click = (label) => page.getByRole("button", { name: label, exact: true }).click();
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
// Different time origins in the opaque frame: normalize before subtracting.
// Don't modify the production bridge or post timing messages across the port.
await page.addInitScript(()=>{
    if(parent!==window){
        addEventListener("pointerdown",e=>{if(e.target.id==="scene")window.down=performance.timeOrigin+performance.now()},true);
        return;
    }
    window.events=[];
    let previous="";
    new MutationObserver(()=>{
        const path=document.querySelector('[data-node][aria-pressed=true]')?.dataset.path;
        const detail=document.querySelector("[data-testid=inspector] dd")?.textContent;
        if(!path||previous===path||detail!==path)return;
        previous=path;
        window.events.push({at:performance.timeOrigin+performance.now(),path});
    }).observe(document,{subtree:true,childList:true,attributes:true,characterData:true});
});
const stats=rows=>{
    const sorted=[...rows].sort((a,b)=>a-b);
    return Object.fromEntries([.5,.95,1].map(p=>["p"+(100*p),+sorted[Math.ceil(sorted.length*p)-1].toFixed(2)]));
}
const report=[];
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
	await find("#game-folder").fill(join(copy, "project.godot"));
	await find("[data-scan]").click();
	await find("#godot-scene").selectOption("n"+sizes[0]+".tscn");
	const opening=performance.now();
    await open();
    console.log("OPEN accepted");

    for(const size of sizes){
        const begin=size===sizes[0]?opening:performance.now();
        if(size!==sizes[0])await find('[aria-label="Sahne seç"]').selectOption("n"+size+".tscn");
        await waitNode("/root/Wide/Ada9");
        const tree=find("[role=tree][data-size]");
        await page.getByText(size+" düğüm",{exact:true}).waitFor({timeout:30000});
        const ready=performance.now()-begin;
        const frame=await (await find("iframe").elementHandle()).contentFrame();
        const gpu=await frame.evaluate(()=>{
            const gl=document.querySelector("canvas").getContext("webgl2");
            const r=gl.getExtension("WEBGL_debug_renderer_info");
            return r?gl.getParameter(r.UNMASKED_RENDERER_WEBGL):"unknown";
        });
        console.log(size,gpu,"count available",Math.round(ready));
        const rect=await find("iframe").boundingBox();
        const scale=Math.min(rect.width/640,rect.height/360);
        const ms=[];
        await frame.evaluate(()=>{
            window.frameTimes=[];
            let previous;
            const sample=t=>{
                if(previous!==undefined&&t>previous)window.frameTimes.push(t-previous);
                previous=t;
                requestAnimationFrame(sample);
            };
            requestAnimationFrame(sample);
        });
        const times=new Map();
        let maxRows=0;
        const reps=Number(process.env.REPS||50);
        for(let i=0;i<reps+2;i++){
            const name=i%2?"Right":"Left";
            const path="/root/Wide/"+name;
            const x=rect.x+rect.width/2+(i%2?120:-120)*scale,y=rect.y+rect.height/2;
            await page.mouse.move(x,y);
            await page.waitForTimeout(25+(i%9));
            await page.mouse.click(x,y);
            await check(path);
            const info=await page.evaluate(()=>{
                const n=document.querySelector('[data-node][aria-pressed=true]');
                const a=n.getBoundingClientRect(),b=n.closest('[role=tree]').getBoundingClientRect();
                return {event:window.events.at(-1),id:n.dataset.node,inside:a.top>=b.top-1&&a.bottom<=b.bottom+1,
                    world:document.querySelector('[aria-label="X konumu"]').value,
                    count:document.querySelectorAll('[role=treeitem]').length,
                    kids:document.querySelector('[aria-label="Doğrudan alt düğümler"]').options.length-1};
            });
            assert.equal(info.event.path,path);
            assert.equal(Number(info.world),i%2?440:200);
            assert.equal(info.kids,2);
            assert(info.inside,JSON.stringify(info));
            assert(info.count<=48);
            maxRows=Math.max(maxRows,info.count);
            if(!times.has(name))times.set(name,info.id);
            assert.equal(info.id,times.get(name));
            const down=await frame.evaluate(()=>window.down);
            if(i>=2)ms.push(info.event.at-down);
        }
        assert(ms.every(n=>n>=0));
        const meter=await find("output").last().textContent();
        const latency=stats(ms);
        console.log("PASS",size,"clicks",ms.length,latency,meter,"DOM <=",maxRows);
        const raf=await frame.evaluate(()=>window.frameTimes);
        const row={size,gpu,ready,meter,latency,ms,maxRows,raf:stats(raf),frames:raf.length};
        report.push(row);
        writeFileSync(".cache/pi-tree.json",JSON.stringify(report,null,2));
        await click("Alıntıla");
        const quote=find("[data-testid=quote-preview]");
        await quote.filter({hasText:"res://n"+size+".tscn"}).waitFor();
        const frozen=await quote.innerText();
        assert(frozen.includes("Collider")&&frozen.includes("Marker"));
        const scroll=performance.now();
        await tree.evaluate(t=>{t.scrollTop=29*900});
        await waitNode("/root/Wide/Ada900");
        row.scroll=performance.now()-scroll;
        await press("/root/Wide/Ada900");
        assert.equal(await quote.innerText(),frozen);
        await tree.locator('[aria-selected="true"]').focus();
        await page.keyboard.press("Home");
        await page.waitForFunction(()=>document.activeElement.dataset.branch==="/root/Wide");
        await page.keyboard.press("End");
        await page.waitForFunction(()=>document.activeElement.dataset.branch==="/root/Wide/Right/Marker");
        await page.keyboard.press("Enter");
        await check("/root/Wide/Right/Marker");
        const search=find('[aria-label="Nesne ara"]');
        const searchAt=performance.now();
        await search.fill("ada1372");
        await waitNode("/root/Wide/Ada1372");
        await search.fill("ışık");
        await waitNode("/root/Wide/Işık");
        await search.fill("d29");
        const deep="/root/Wide/Deep/"+Array.from({length:30},(_,i)=>"D"+i).join("/");
        await waitNode(deep);
        row.search=performance.now()-searchAt;
        await press(deep);
        assert.equal(await find("[aria-label='Seçili düğüm yolu'] button").count(),32);
        await find('[data-ancestor="/root/Wide"]').click();
        await check("/root/Wide");
        await click("Alıntıla");
        await quote.filter({hasText:"Doğrudan alt düğümler ("+(size-35)+")"}).waitFor();
        const topQuote=await quote.innerText();
        assert(topQuote.includes("+"+(size-47)+" daha")&&!topQuote.includes("Ada900"));
        const picker=find('[aria-label="Doğrudan alt düğümler"]');
        await picker.selectOption("next");
        await picker.locator('option').filter({hasText:"Ada47 ·"}).waitFor({state:"attached"});
        await picker.selectOption({index:2});
        await check("/root/Wide/Ada47");
        console.log("PASS",size,"scroll, home/end, quote, Turkish search, deep path, child paging",Math.round(row.scroll),Math.round(row.search));
        writeFileSync(".cache/pi-tree.json",JSON.stringify(report,null,2));
    }
    assert.deepEqual(unchanged(),before);
    assert.deepEqual(errors,[]);
} catch (e) {
	console.error(
		"failure",
		e.message.slice(0, 480),
		e.stack
			.split("\n")
			.filter((l) => l.includes("tree-test"))
			.pop(),
		errors,
	);
	console.log((await page.locator("body").innerText()).slice(-800));
	await page.screenshot({ path: ".cache/tree-error.png" });
	process.exitCode = 1;
} finally {
	await browser.close();
	await pi.close(ctx);
	rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
