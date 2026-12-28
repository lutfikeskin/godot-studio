import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import {resolve, join} from "node:path";
import {spawnSync} from "node:child_process";
import {inflateRawSync} from "node:zlib";
import {createProject} from "../roam/library.ts";
import {capture,inventory,workbench,saveBundle,archive} from "../roam/workbench.ts";
import {mission,summary} from "./beacon.mjs";
const yes=()=>true;
async function setup(t,kind="b2"){
 mkdirSync(".cache",{recursive:true});
 const dir=mkdtempSync(resolve(".cache/project-tool-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const {folder}=await createProject(dir,"Beacon",kind);
 const path=f=>join(folder,f);
 const files=()=>Object.fromEntries(readdirSync(folder).map(k=>[k,readFileSync(path(k),"utf8")]));
 const captureHere=()=>capture(folder,"main.tscn");
 const w=workbench(await captureHere());
 const stage=edit=>w.stage({revision:w.project({}).revision,...edit});
 const submit=()=>w.submit({revision:w.project({}).revision,summary});
 return {dir,folder,path,w,files,stage,submit,captureHere};
}
function unpack(data,path){
 const buffer=Buffer.from(data,"base64");
 let offset=0;
 const keys=[];
 while(buffer.readUInt32LE(offset)===0x04034b50){
  const size=buffer.readUInt32LE(offset+18),n=buffer.readUInt16LE(offset+26);
  const key=buffer.toString("utf8",offset+30,offset+30+n);
  assert.match(key,/^[a-z0-9_]+\.(gd|tscn|godot)$/);
  offset+=30+n;
  const raw=inflateRawSync(buffer.subarray(offset,offset+size));
  writeFileSync(join(path,key),raw,{flag:"wx"});keys.push(key);
  offset+=size;
 }
 assert.equal(buffer.readUInt32LE(offset),0x02014b50);
 return keys;
}
test("blank to playable: staged multi-scene game, native ZIP contents, Godot 4 headless launch, undo",async t=>{
 const {dir,w,stage,submit,files,captureHere}=await setup(t);
 const initial=files();
 const base=w.project({});
 for(const edit of mission){
  const result=stage(edit);assert.equal(result.status,"staged-in-memory",JSON.stringify(result));
 }
 assert.match(stage({...mission[0],revision:base.revision}).error,/Stale/);
 assert.deepEqual(files(),initial);
 assert.deepEqual(w.project({key:"pilot.gd"}).usedBy,["pilot.tscn"]);
 assert.deepEqual(w.project({key:"pilot.gd",links:true}).edges,[{usedBy:"pilot.tscn"}]);
 assert.equal(w.project({key:"main.tscn",links:true}).edges.filter(e=>e.resolved).length,3);
 assert.deepEqual(w.project({}).viewport,{width:640,height:360});
 assert(w.project({find:"Signal"}).matches.some(m=>m.key==="mission.gd"));
 const proposal=submit();
 assert.equal(proposal.changes?.length,5,proposal.error);
 assert.deepEqual(files(),initial);
 const applied=await saveBundle(proposal,yes);
 assert(applied.version,applied.error);
 const zip=archive(await captureHere());
 const out=join(dir,"import");mkdirSync(out);
 const names=unpack(zip,out);
 assert.deepEqual(names.sort(),Object.keys(files()).sort());
 for(const key of names)assert.equal(readFileSync(join(out,key),"utf8"),files()[key]);
 const godot=process.env.GODOT_BIN??(process.platform==="win32"?"C:/Program Files (x86)/Godot/Godot 4.7.exe":process.platform==="darwin"?"/Applications/Godot.app/Contents/MacOS/Godot":"godot");
 const r=spawnSync(godot,["--headless","--audio-driver","Dummy","--path",out,"--quit-after","6"],{windowsHide:true,encoding:"utf8",timeout:15000});
 assert.equal(r.status,0,r.error?.message||r.stderr);assert.doesNotMatch(r.stdout+r.stderr,/SCRIPT ERROR|ERROR:/);
 const undo=await saveBundle(proposal,yes,applied.version);
 assert(undo.version,undo.error);
 assert.deepEqual(files(),initial);
});
test("project-wide paged references and search; never exposes project settings, new disk bytes or hidden files",async t=>{
 const {path,captureHere}=await setup(t);
 writeFileSync(path(".secret.gd"),"do not expose");
 writeFileSync(path("project.godot"),"; secret config\n"+readFileSync(path("project.godot"),"utf8"));
 for(let i=0;i<34;i++)writeFileSync(path("part"+i+".gd"),"# record "+i+"\n");
 const code="#".repeat(11999)+"☀️ 🛶 "+"x".repeat(6500);
 writeFileSync(path("long.gd"),code);
 const s=await captureHere();
 const w=workbench(s);
 writeFileSync(path("part0.gd"),"updated");
 const page=w.project({});
 assert.equal(page.count,36);assert.equal(page.nextOffset,16);
 assert.equal(w.project({offset:32}).files.length,4);
 assert.equal(w.project({find:"record",offset:30}).matches.length,4);
 assert.equal(w.project({key:"part0.gd"}).text,"# record 0\n");
 assert.equal(w.project({key:"project.godot"}).text,undefined);
 assert.equal(w.project({key:".secret.gd"}).text,undefined);
 assert.equal(w.project({find:"secret"}).matches.length,0);
 assert(!JSON.stringify(inventory(s,"test")).includes("secret"));
 const first=w.project({key:"long.gd"});
 assert.equal(first.text+w.project({key:"long.gd",offset:first.nextOffset}).text,code);
});
test("no path escape, no ambiguous edits, hidden text, missing dependencies or circular instances",async t=>{
 const {stage,submit}=await setup(t);
 for(const key of ["../x.gd","out/a.gd","C:/x.gd","x.gd:evil.gd","COM2.gd","A.GD",".secret.gd","project.godot","x.gdextension"])
  assert(stage({...mission[0],key}).error,key);
 assert(stage({...mission[0],body:"# \u202e"}).error);
 assert(stage({key:"main.tscn",mode:"replace",body:JSON.stringify({before:"e",after:"f"})}).error);
 assert(stage(mission[4]).revision);
 assert.match(submit().error,/Missing/);
 for(const edit of mission.slice(0,-1))assert(stage(edit).revision);
 assert(!submit().error);
 assert(stage({key:"pilot.tscn",mode:"scene",body:JSON.stringify([{op:"instance",name:"Loop",scene:"main.tscn",parent:"."}])}).revision);
 assert.match(submit().error,/Circular/);
 assert(stage({key:"pilot.tscn",mode:"reset"}).revision);
 assert.match(submit().error,/Missing/);
});
test("change to unrelated included file or config blocks the whole package",async t=>{
 const {stage,path,submit,files}=await setup(t,"b3");
 assert(stage(mission[0]).revision);
 const pending=submit();
 writeFileSync(path("other.gd"),"# added later");
 const before=files();
 assert((await saveBundle(pending,yes)).error);
 assert.deepEqual(files(),before);
 rmSync(path("other.gd"));
 writeFileSync(path("project.godot"),before["project.godot"]+"\n");
 assert((await saveBundle(pending,yes)).error);
});
