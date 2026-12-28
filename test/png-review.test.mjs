import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile, link } from "node:fs/promises";
import { join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";
import { createProject, dependencies, projectPack, readProject, textFile, validateTextures } from "../roam/library.ts";
import { encodePictures } from "../roam/pictures.ts";
import {stalePackage} from "../roam/png-api.ts";
import { pngReview, pngTarget } from "../roam/png-review.ts";
import { sourceCatalog } from "../roam/source-server.ts";
import { hash, prepare } from "../roam/transaction.ts";
import { resourceShelf } from "../roam/resource-cards.ts";
import { assetReference } from "../roam/references.ts";

test("a leading BOM preserves relative GDScript and shader dependencies and cannot hide a new script edge",()=>{
    const text='\uFEFFextends "base.gd"\r\n';
    const script="actors/pilot.gd";
    assert.deepEqual([...dependencies(script,text)],["actors/base.gd"]);
    for(const ext of ["gdshader","gdshaderinc"]){
        assert.deepEqual([...dependencies("shaders/water."+ext,'\uFEFF#include "color.gdshaderinc"\r\n')],["shaders/color.gdshaderinc"]);
    }
    const source="\uFEFFextends Node\r\n";
    const file={key:script,hash:hash(source)};
    assert.equal(prepare(file,"root",source,{before:"extends Node",after:'extends "base.gd"',summary:"Change base",sha256:file.hash}),undefined);
});
test("a runtime scene restart cannot refresh a stale launch, but a new package does",()=>{
    const written=["old:123:1","parallel:123:1"];
    assert(stalePackage("old:456:2",written));
    assert(stalePackage("parallel:789:3",written));
    assert(!stalePackage("reloaded:123:1",written));
    assert(!stalePackage(undefined,written));
});
const owner = "owner-sign-in";
const scene = "main.tscn";
const key = "Beacon.png";
const bridge = async () => new Map([["lens.gd", Buffer.from("extends Node\n")]]);
function image(width=8,height=8) {
    const rgb=Buffer.alloc(width*height*3,Buffer.from([61,131,217]));
    const [shot]=encodePictures(JSON.stringify([{index:0,width,height,rgb:rgb.toString("base64")}]),[0]);
    return Buffer.from(shot.image.data,"base64");
}
const png=image();
async function fixture(t, kind = "2d"){
    await mkdir(".cache",{recursive:true});
    const scratch=await mkdtemp(resolve(".cache/png-session-"));
    t.after(()=>rm(scratch,{force:true,recursive:true,maxRetries:3}));
    const {folder}=await createProject(scratch, "Island", kind);
    const sources=sourceCatalog();
    const view={};
    await projectPack(folder,scene,await bridge(),(root,files)=>{
        sources.record("test",owner,root,files);
        view.hint=pngTarget(files,scene);
    });
    let now=500;
    const triggers={beforePack:undefined};
    const api=pngReview(sources,async()=>{await triggers.beforePack?.();return bridge()},()=>now);
    const input={folder,run:"test:1:1",key,data:png.toString("base64"),x:31.25,y:-10.125,...(kind==="3d"?{z:4}:{})};
    const before=await readFile(join(folder,scene));
    return {folder,scratch,api,input,before,triggers,sources,hint:view.hint,advance:(ms)=>now+=ms};
}
function unpack(zip){
    let i=0;
    const files=new Map();
    while(zip.readUInt32LE(i)===0x04034b50){
        const bytes=zip.readUInt32LE(i+18),start=i+30+zip.readUInt16LE(i+26);
        files.set(zip.toString("utf8",i+30,start),inflateRawSync(zip.subarray(start,start+bytes)));
        i=start+bytes;
    }
    return files;
}
for(const kind of ["2d","3d"]){
test("owner "+kind+": exact preview, single-use commit, safe Web map, original PNG and byte-exact Undo",async t=>{
    const {folder,api,input,before,hint}=await fixture(t,kind);
    const names=(await readdir(folder)).sort();
    assert.deepEqual(hint,kind==="2d"?{kind:"Sprite2D",x:320,y:180}:{kind:"Sprite3D",x:0,y:2,z:0});
    const choice=await api.prepare(owner,input);
    assert(choice.proposal,JSON.stringify(choice));
    const {proposal:p}=choice;
    assert.equal(p.before,before.toString());
    assert.equal(p.sha256,hash(png));
    assert.match(p.after,/path="res:\/\/Beacon.png"/);
    assert(p.after.includes(kind==="2d"?"Vector2(31.25, -10.125)":"Vector3(31.25, -10.125, 4)"));
    assert(!JSON.stringify(choice).includes(input.data));
    p.after="mutated response";p.key="../other.gd";
    assert.deepEqual((await readdir(folder)).sort(),names);
    assert.deepEqual(await readFile(join(folder,scene)),before);
    assert(!api.discard("stranger",p.ticket));
    assert((await api.apply("stranger",p.ticket)).issue);
    assert((await api.undo(owner,p.ticket)).issue);
    const [result,second]=await Promise.all([api.apply(owner,p.ticket),api.apply(owner,p.ticket)]);
    assert(second.issue);
    assert(result.done && result.receipt,JSON.stringify(result));
    assert((await api.apply(owner,p.ticket)).issue);
    assert((await api.apply(owner,result.receipt)).issue);
    assert((await api.undo("stranger",result.receipt)).issue);
    const installed=await readFile(join(folder,scene),"utf8");
    assert(!installed.includes("mutated response"));
    assert.deepEqual(await readFile(join(folder,key)),png);
    const project=await readProject(folder);
    assert(!project.files.includes(key));
    assert.deepEqual(project.images,[key]);
    await assert.rejects(textFile(folder,key,131072));
    let shelf;
    const zip=await projectPack(folder,scene,await bridge(),(root,files)=>{
        assert.deepEqual(files.get(key),png);
        shelf=resourceShelf(files,scene);
    });
    const files=unpack(zip);
    assert(!files.has(key),"raw image absent from Web mount");
    const remap=files.get(key+".import").toString();
    const dest=/path="res:\/\/([^"]+)"/.exec(remap)[1];
    assert.equal(files.get(dest).toString("ascii",0,4),"GST2");
    const card=shelf.cards.find(c=>c.key===key);
    assert.deepEqual([card.kind,card.width,card.height,card.bytes,card.sha256],["image",8,8,png.length,hash(png)]);
    assert(shelf.cards[0].links.includes(key));
    assert(!JSON.stringify(shelf).includes(input.data));
    const quote=assetReference(card,"run","en");
    assert(!quote.body&&!quote.text.includes(input.data));
    assert.equal((await api.undo(owner,result.receipt)).done,true);
    assert((await api.undo(owner,result.receipt)).issue);
    assert.deepEqual((await readdir(folder)).sort(),names);
    assert.deepEqual(await readFile(join(folder,scene)),before);
})}
test("owner, root, launch, file type, coordinates, tickets and expiry fail closed",async t=>{
    const {folder,api,input,before,advance}=await fixture(t);
    for(const change of [{folder:folder+"/.."}, {run:"other:1:1"},{run:"test:1"},{key:"../Evil.png"},{key:"icon.svg"},{key:"con.png"},{key:"Icon.PNG"},{key:"foo.png.import"},{key:"pilot.gd"},{data:"AAAA"},{data:input.data+" "},{data:"a".repeat(174765)},{x:NaN},{y:0.00125},{z:4}]){
        assert((await api.prepare(owner,{...input,...change})).issue,JSON.stringify(change).slice(0,75));
    }
    assert((await api.prepare("other",input)).issue);
    const a=await api.prepare(owner,input);
    assert(api.discard(owner,a.proposal.ticket));
    assert((await api.apply(owner,a.proposal.ticket)).issue);
    const b=await api.prepare(owner,input);
    advance(180001);
    assert((await api.apply(owner,b.proposal.ticket)).issue);
    assert.deepEqual(await readFile(join(folder,scene)),before);
    const c=await api.prepare(owner,input);
    const result=await api.apply(owner,c.proposal.ticket);
    advance(900001);
    assert((await api.undo(owner,result.receipt)).issue);
    assert.deepEqual(await readFile(join(folder,key)),png);
});
test("peer edits, replaced roots, changes to the launch closure and conflicting sidecars block Apply",async t=>{
    for(const what of ["root","script","peer","sidecar","image","scene"]){
        const {folder,api,input,before,scratch}=await fixture(t);
        const {proposal}=await api.prepare(owner,input);
        if(what==="root"){
            await rename(folder,join(scratch,"retired"));
            await createProject(scratch,"Island","2d");
        }else{
            const [file,body]=({script:["pilot.gd","extends Node\n"],peer:["peer.gd","extends Node\n"],sidecar:["beacon.PNG.import","external"],image:["beacon.png","occupied"],scene:[scene,before.toString()+"; newer"]})[what];
            await writeFile(join(folder,file),body);
        }
        assert((await api.apply(owner,proposal.ticket)).issue,what);
        assert.equal((await readdir(folder)).includes(key),false);
        assert.deepEqual(await readFile(join(folder,scene)),what==="scene"?Buffer.from(before.toString()+"; newer"):before);
    }
});
test("outside writers after import retain their data and block destructive Undo",async t=>{
    const {folder,api,input}=await fixture(t);
    const {proposal}=await api.prepare(owner,input);
    const receipt=(await api.apply(owner,proposal.ticket)).receipt;
    assert(receipt);
    await writeFile(join(folder,"peer.gd"),'extends Node\nconst icon=preload("res://Beacon.png")');
    assert((await api.undo(owner,receipt)).issue);
    assert.deepEqual(await readFile(join(folder,key)),png);
    assert.equal(await readFile(join(folder,scene),"utf8"),proposal.after);
});
test("only referenced sources; fake native caches, unused images, linked textures and bombs never enter Web",async t=>{
    const {api,input,folder}=await fixture(t);
    await writeFile(join(folder,"unused.png"),"not a picture");
    const {proposal}=await api.prepare(owner,input);
    const result=await api.apply(owner,proposal.ticket);
    assert(result.done);
    await writeFile(join(folder,key+".import"),'path="res://foreign.gd"');
    await mkdir(join(folder,".godot"));
    await writeFile(join(folder,".godot","foreign.ctex"),"foreign");
    const web=unpack(await projectPack(folder,scene,new Map()));
    assert(!web.has("unused.png")&&!web.has(".godot/foreign.ctex"));
    assert(!web.get(key+".import").toString().includes("foreign"));
    assert((await api.undo(owner,result.receipt)).issue);
    await link(join(folder,key),join(folder,"hardlink.png"));
    await assert.rejects(projectPack(folder,scene,new Map()));
    await rm(join(folder,"hardlink.png"));
    await writeFile(join(folder,key),"not a PNG");
    await assert.rejects(projectPack(folder,scene,new Map()));
    assert.throws(()=>validateTextures(new Map(Array.from({length:17},(_,i)=>[i+".png",png]))));
    const tile=image(400,400);
    assert.throws(()=>validateTextures(new Map(Array.from({length:7},(_,i)=>[i+".png",tile]))));
});
test("real literals only: comments and example text cannot bring an image into the game, Project Review or ZIP",async t=>{
    const {folder}=await fixture(t);
    assert.deepEqual([...dependencies("pilot.gd",'var driver=preload("""res://driver.gd""")')],["driver.gd"]);
    for(const pair of [['"""res://hero.gd"""',"hero.gd"],['"badge.png"',"badge.png"]]){
        assert.deepEqual([...dependencies("pilot.gd",'const icon=preload(\n # description\n '+pair[0]+'\n)')],[pair[1]]);
    }
    const shader=['#include "res://secret.png/."', '/*','#include "res://ignored.gdshaderinc"','#include "res://hidden.png"','*/','#include "res://other.png"','#include "res://colors.gdshaderinc" // asset'].join("\n");
    assert.deepEqual([...dependencies("paint.gdshader",shader)],["colors.gdshaderinc"]);
    const pilot=join(folder,"pilot.gd");
    const original=await readFile(pilot,"utf8");
    const extra=[
        'const COUNT = 1 # future art: "res://secret.png"',
        'const DOC = """',
        'var data = preload("res://secret.png")',
        '"""',
        "const OTHER = 'try load(\"res://secret.png\")'",
        'const HINT = "escaped \\"res://secret.png\\""',
        'const ACTIVE = "res://actual.PNG" # "res://ignored.png"',
        'const LIVE = preload(\'res://actual.PNG\')',
        'const RELATIVE = load(\n    "actual.PNG"\n)',
    ].join("\n");
    assert.deepEqual([...new Set(dependencies("pilot.gd",extra))],["actual.PNG"]);
    await writeFile(join(folder,"secret.png"),png);
    await writeFile(join(folder,"actual.PNG"),png);
    await writeFile(pilot,original+"\n"+extra+"\n");
    const launch=unpack(await projectPack(folder,scene,new Map()));
    assert(launch.has("actual.PNG.import"));
    assert(!launch.has("secret.png.import"));
    const {capture,archive}=await import("../roam/workbench.ts");
    const saved=await capture(folder,scene);
    assert.deepEqual([...saved.images.keys()],["actual.PNG"]);
    assert(!unpack(Buffer.from(archive(saved),"base64")).has("secret.png"));
});
test("single-script Review cannot add new PNG paths through a guess, a multiline preload or an uncommented example",()=>{
    const old='extends Node\nconst ICON = "res://icon.png"\n# const ART = "res://hidden.png"\n';
    const file={key:"a.gd",hash:hash(old)};
    const edit=(after)=>prepare(file,"root",old,{before:'# const ART = "res://hidden.png"',after,summary:"change art",sha256:file.hash});
    assert(edit('const ART = load("res://icon.png")'));
    for(const after of ['const ART = "res://hidden.png"', 'const ART=load(\n    "private.PNG")','const ART=preload("res://x.png")','const ART=preload("res://private.tscn")','const ART=preload(\n # asset\n """res://child.tscn"""\n)']){
        assert.equal(edit(after),undefined);
    }
});
test("launch eviction during Apply cancels publication; a completed receipt independently permits restoration",async t=>{
    for(const invalidate of [true,false]){
        const {api,folder,input,before,triggers,sources}=await fixture(t);
        const {proposal:p}=await api.prepare(owner,input);
        function evict(){
            for(let i=0;i<32;i++)sources.record("other"+i,owner,folder,new Map());
            triggers.beforePack=undefined;
        }
        if(invalidate)triggers.beforePack=evict;
        const answer=await api.apply(owner,p.ticket);
        if(invalidate)assert(answer.issue);
        else{
            assert(answer.receipt);
            evict();
            assert((await api.undo(owner,answer.receipt)).done);
        }
        assert.deepEqual(await readFile(join(folder,scene)),before);
        assert(!(await readdir(folder)).includes(key));
    }
});
test("same-length peer edits and a new peer during the Undo snapshot prevent deletion",async t=>{
    const {utimes}=await import("node:fs/promises");
    for(const concurrent of [false,true]){
        const {api,folder,input,triggers}=await fixture(t);
        const file=join(folder,"peer.gd");
        const ref='extends Node\nconst ART=preload("res://Beacon.png")\n';
        const time=new Date("2020-01-01T00:00:00Z");
        if(!concurrent){
            await writeFile(file,"#".repeat(ref.length));
            await utimes(file,time,time);
        }
        const {proposal:p}=await api.prepare(owner,input);
        const result=await api.apply(owner,p.ticket);
        assert(result.receipt);
        if(concurrent)triggers.beforePack=()=>writeFile(file,ref);
        else{await writeFile(file,ref);await utimes(file,time,time)}
        assert((await api.undo(owner,result.receipt)).issue);
        assert.deepEqual(await readFile(join(folder,key)),png);
        assert.equal(await readFile(join(folder,scene),"utf8"),p.after);
        assert.equal(await readFile(file,"utf8"),ref);
    }
});
test("prospective import respects PNG quotas across the whole saved project, not just the selected launch",async t=>{
    const {api,folder,input}=await fixture(t);
    const {capture,archive}=await import("../roam/workbench.ts");
    const lines=["extends Node"];
    for(let i=0;i<16;i++){
        await writeFile(join(folder,"tile"+i+".png"),png);
        lines.push('const IMG'+i+'=preload("res://tile'+i+'.png")');
    }
    await writeFile(join(folder,"menu.gd"),lines.join("\n")+"\n");
    assert(archive(await capture(folder,scene)));
    assert.equal((await api.prepare(owner,input)).issue,"limit");
    assert(!(await readdir(folder)).includes(key));
});
