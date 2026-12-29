// A repeatable replay of the blind visual-repair exercise. No model calls.
// Stage the intentionally bad variant in RAM only; the sample itself must work.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { assess, parsePlan } from "../roam/test-plan.ts";

const sample = "examples/lamp-route/";
const source = key => readFileSync(sample + key, "utf8");
const hidden = "modulate = Color(1, 1, 1, 0)\n";
const frames = [3, 7, 15];
const plan = readFileSync("test/lamp-route.json", "utf8");

async function measure(page, picture, center) {
    assert.equal(picture.width,640);
    assert.equal(picture.height,360);
    const bytes=Buffer.from(picture.image.data,"base64");
    assert.equal(createHash("sha256").update(bytes).digest("hex"),picture.sha256);
    // The hero's sea-green scarf and yellow hood should both be near their
    // expected location. Background animation makes a whole-image hash unhelpful.
    return page.evaluate(async ({raw,center})=>{
        const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))],{type:"image/png"}));
        const canvas=new OffscreenCanvas(640,360);
        const ctx=canvas.getContext("2d");
        ctx.drawImage(bitmap,0,0);
        bitmap.close();
        const {data}=ctx.getImageData(center-25,208,51,47);
        const count=(r,g,b)=>{
            let n=0;
            for(let p=0;p<data.length;p+=4) {
                if(Math.abs(data[p]-r)<4&&Math.abs(data[p+1]-g)<4&&Math.abs(data[p+2]-b)<4)n++;
            }
            return n;
        };
        return [count(128,246,226),count(255,191,69)];
    },{raw:picture.image.data,center});
}

export async function replayRoute({ref,c,at,page,click,read,initial,parse,revision}) {
    const stages=readdirSync(sample).filter(name=>/\.(gd|tscn)$/.test(name));
    assert.equal(stages.length,7);
    const stage=async(key,body,mode="file")=>{
        revision=parse(await ref.stage({at,edit:{key,body,mode,revision}},c)).revision;
    };
    for(const key of stages) {
        const code=source(key);
        const body=key==="hero.tscn"?code.replace('script = ExtResource("1")',hidden+'script = ExtResource("1")'):code;
        if(key==="hero.tscn")assert.notEqual(code,body);
        await stage(key,body);
    }
    const expected=parsePlan(plan);
    assert.equal(expected.length,20);
    const run=async visible=>{
        const {id}=parse(await ref.playtest({at,edit:{plan,frames,revision}},c));
        assert(id);
        let report;
        for(let n=0;n<15;n++){
            report=parse(await ref.report({at,id},c));
            if(!["running","queued"].includes(report.state))break;
        }
        assert.equal(report.state,"passed",JSON.stringify(report.observations)+": "+report.error);
        assert.equal(report.id,id);
        assert.equal(report.revision,revision);
        assert.deepEqual(report.steps,expected);
        assert.equal(report.observations.length,expected.length);
        assert.equal(assess(expected,report.observations),"passed");
        assert.deepEqual(report.pictures.map(p=>p.index),frames);
        assert.deepEqual(read(),initial);
        const counts=[];
        for(const [n,index] of frames.entries()){
            const result=await ref.picture({at,id,index},c);
            assert(result.available&&result.id===id&&result.index===index&&result.revision===revision);
            assert.equal(result.sha256,report.pictures[n].sha256);
            const score=await measure(page,result,[408,90,558][n]);
            if(visible)assert(score[0]>80&&score[1]>200,JSON.stringify({index,score}));
            else assert.deepEqual(score,[0,0]);
            counts.push(score);
        }
        console.log("PASS Lamp Route",visible?"restored":"transparent",report.observations.length,"steps; scarf/brass counts",JSON.stringify(counts));
        return report;
    };
    const before=await run(false);
    await stage("hero.tscn",JSON.stringify({before:hidden,after:""}),"replace");
    assert.notEqual(before.revision,revision);
    const fixed=await run(true);
    assert.deepEqual(before.observations.map(s=>s.actual),fixed.observations.map(s=>s.actual));
    const past=await ref.picture({at,id:before.id,index:3},c);
    assert.equal(past.revision,before.revision);
    const proposal=parse(await ref.submit({at,edit:{revision,summary:"Lamp Route: restore the keeper and verify the complete route."}},c));
    assert.equal(proposal.status,"pending-owner-review");
    assert.equal(proposal.files.length,7);
    await click("Değişiklikleri incele");
    const dialog=page.getByRole("dialog",{name:"Godot Studio Review"});
    await dialog.locator('[data-trial-state="passed"] summary').click();
    await dialog.getByText(new RegExp(fixed.revision.slice(0,8))).waitFor();
    assert.deepEqual(read(),initial);
    await click("Reddet");
    await page.getByText("Değişiklikleri incele",{exact:true}).waitFor({state:"hidden"});
    for(const {id} of [before,fixed])assert.equal((await ref.picture({at,id,index:3},c)).available,false);
    assert.deepEqual(read(),initial);
    console.log("PASS rejected both-revision rehearsal: unchanged files at checkpoints, image access ended");
}
