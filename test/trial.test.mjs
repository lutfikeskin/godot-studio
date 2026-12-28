import {test} from "node:test";
import assert from "node:assert/strict";
import {trials} from "../roam/trial-server.ts";
import {capture,workbench} from "../roam/workbench.ts";
import {resolve} from "node:path";
import {inflateRawSync} from "node:zlib";

const step={op:"check",path:"Victory",property:"exists",cmp:"eq",value:true,ms:450};
const plan=JSON.stringify([{op:"press",key:"ArrowRight",ms:300},step]);
const request={revision:"a",plan};
const workshop={main:"game.tscn",uidIssue:()=>undefined,hasScene:key=>key==="game.tscn",revision:()=>"a"};
const sample=actual=>JSON.stringify([{index:0,elapsed:300},{index:1,elapsed:400,actual}]);
function timed(t,expires=500000){
 let time=10;
 const events=[];
 const s=trials(expires,v=>events.push(structuredClone(v)),()=>time);
 t.after(()=>s.cancel());
 return {s,events,advance:ms=>{time+=ms;}};
}
test("permission, scope limits, single-flight, reply token and three-test budget",t=>{
 const {s,events}=timed(t);
 assert(s.start(workshop,request).error);
 assert.equal(s.permit(true),true);
 for(const invalid of [{revision:"b"},{scene:"../other.tscn"},{plan:"[]"}])assert(s.start(workshop,{...request,...invalid}).error);
 for(let n=2;n>=0;n--){
  const {id,remaining}=s.start(workshop,request);
  assert.equal(remaining,n);
  assert(s.start(workshop,request).error);
  assert.equal(s.permit(true),false);
  assert.equal(s.begin("bad"),undefined);
  const {token}=s.begin(id);
  assert.equal(s.begin(id),undefined);
  assert(!JSON.stringify(events).includes(token));
  assert(!s.complete(id,"bad",sample(true),""));
  assert(s.complete(id,token,sample(true),""));
  assert(!s.complete(id,token,sample(false),""));
  assert.equal(s.current(id).state,"passed");
 }
 assert.equal(events.at(-1).history.length,2);
 assert(s.start(workshop,request).error);
});
test("evidence derived on the server, tied to exact draft, no success for unknown or incomplete results",t=>{
 const {s,events}=timed(t);
 s.permit(true);
 for(const [sampleText,diagnostic,state] of [[sample(false),"","failed"],['[{"passed":true}]',"","error"],[sample(true),"Parse Error\n\u202e","error"]]){
  const {id}=s.start(workshop,request),{token}=s.begin(id);
  assert.equal(s.evidence("a"),undefined);
  assert(s.complete(id,token,sampleText,diagnostic));
  assert.equal(JSON.parse(s.evidence("a")).state,state);
  assert.equal(s.evidence("b"),undefined);
  assert(!JSON.stringify(events.at(-1)).includes("\u202e"));
  s.changed();assert(events.at(-1).stale);
 }
});
test("expiry, late completion, revocation and waiter release",async t=>{
 const {s,advance}=timed(t,52000);
 s.permit(true);
 const a=s.start(workshop,request),first=s.begin(a.id);
 advance(45001);
 assert(!s.complete(a.id,first.token,sample(true),""));
 assert.equal(s.current(a.id).state,"timeout");
 const b=s.start(workshop,request),second=s.begin(b.id);
 const waiter=s.wait(b.id);
 assert(!s.current(a.id));
 s.permit(false);
 await waiter;
 assert(!s.current(b.id));assert(!s.complete(b.id,second.token,sample(true),""));
 s.permit(true);const c=s.start(workshop,request);
 advance(7500);
 assert(!s.begin(c.id));
 assert(!s.evidence("a"));
 assert(!s.permit(true));
});
test("immutable draft pack has only startup closure and test driver; no editor lens, settings or unrelated source",async()=>{
 const s=await capture(resolve("examples/orbit-post"),"main.tscn");
 const w=workbench(s);
 const rev=w.revision();
 const stage=w.stage({revision:rev,key:"pilot.gd",mode:"file",body:"extends Node2D\n# staged"});
 const latest=stage.revision;
 assert.throws(()=>w.playPack(rev,"main.tscn",Buffer.from("# driver")));
 assert.throws(()=>w.playPack(latest,"../outside.tscn",Buffer.from("# driver")));
 const zip=w.playPack(latest,"pilot.tscn",Buffer.from("# driver"));
 let pos=0;
 const records=new Map();
 while(zip.readUInt32LE(pos)===0x04034b50){
  const size=zip.readUInt32LE(pos+18),length=zip.readUInt16LE(pos+26);
  const name=zip.toString("utf8",pos+30,pos+30+length);pos+=30+length;
  records.set(name,inflateRawSync(zip.subarray(pos,pos+size)).toString());pos+=size;
 }
 assert.deepEqual([...records.keys()].sort(),[".godot/global_script_class_cache.cfg","__studio/playtest.gd","pilot.gd","pilot.tscn","project.godot"]);
 assert.match(records.get("pilot.gd"),/staged/);
 assert(!s.files.get("pilot.gd").text.includes("# staged"));
 assert.match(records.get("project.godot"),/StudioLens="\*res:\/\/__studio\/playtest.gd"/);
 assert(!records.get("project.godot").includes("Yörünge Postası"));
});
test("R06: classify Godot errors by diagnostic level, not words inside warning text",async()=>{
 const {isGodotError}=await import("../roam/trial.ts");
 for(const line of ["WARNING: No errors detected","WARNING: Failed to load optional error indicator", "  at: push_warning (res://error.gd:8)","WARNING: SCRIPT ERROR: test string","No error here","WARNING: Cannot open file"]){
  assert.equal(isGodotError(line),false,line);
 }
 for(const line of ["ERROR: Failed to load script","SCRIPT ERROR: Parse Error: Expected parameter name.","   Parse Error: unknown", "Failed loading resource: res://game.tscn", "Cannot open file 'game'","WARNING: passing\nSCRIPT ERROR: invalid index","\u001b[31mERROR:\u001b[0m something"]){
  assert.equal(isGodotError(line),true,line);
 }
});
const pixel = index=>({index,width:1,height:1,rgb:"AP9/"});
const visual = {...request,frames:[1]};
test("visual consent is per grant; metadata only on watch, report and receipt",t=>{
 const {s,events}=timed(t);
 assert(!s.visuals(true));
 s.permit(true);
 assert(s.start(workshop,visual).error);
 assert(s.visuals(true));
 for (const frames of [[],[0],[2],[1,1],[0,1],[1.5],[1,2,3,4],[-1]]){
  assert(s.start(workshop,{...request,frames}).error);
 }
 assert.equal(s.info().remaining,3);
 const id=s.start(workshop,visual).id;
 assert(!s.visuals(true));
 const {token}=s.begin(id);
 assert(!s.upload(id,"bad",JSON.stringify(pixel(1))));
 assert(s.upload(id,token,JSON.stringify(pixel(1))));
 assert(!s.picture(id,1).available);
 assert(s.complete(id,token,sample(true),""));
 const pic=s.picture(id,1);
 assert.equal(pic.available,true);
 assert.equal(pic.revision,"a");
 assert.equal(pic.sha256,s.current(id).pictures[0].sha256);
 for(const text of [s.evidence("a"),JSON.stringify(s.current(id)),JSON.stringify(events)]){
  assert(!text.includes("iVBOR"));
  assert(!text.includes("AP9/"));
  assert(!text.includes(token));
 }
 assert(!s.picture(id,0).available);
 assert(!s.picture("wrong",1).available);
 s.changed();
 assert.equal(s.evidence("b"),undefined);
 assert.equal(s.picture(id,1).revision,"a");
 const again=s.start(workshop,visual).id;
 assert(s.picture(id,1).available);
 const another=s.begin(again);
 assert(s.visuals(false));
 assert(!s.picture(id,1).available);
 assert(!s.upload(again,another.token,JSON.stringify(pixel(1))));
 assert(!s.complete(again,another.token,sample(true),""));
 assert.equal(s.current(again).state,"error");
 assert(!s.busy());
 assert(s.visuals(true));
 assert(!s.picture(id,1).available);
 s.cancel();
 assert(!s.info().visuals);
});
test("missing or injected frames fail closed without corrupting later runs",t=>{
 const {s}=timed(t);s.permit(true);s.visuals(true);
 for(const [edit,data] of [[visual,undefined],[visual,JSON.stringify(pixel(0))],[visual,JSON.stringify({...pixel(1),rgb:"%"})]]){
  const {id}=s.start(workshop,edit),{token}=s.begin(id);
  if(data)assert(!s.upload(id,token,data));
  else assert(s.complete(id,token,sample(true),""));
  assert.equal(s.current(id).state,"error");
  assert(!s.picture(id,1).available);
 }
 assert(s.permit(true));
 assert(!s.info().visuals);
});
test("failed checks retain only reached frames; expiry makes pixels inaccessible",t=>{
 const {s,advance}=timed(t);
 s.permit(true);s.visuals(true);
 const {id}=s.start(workshop,{...visual,plan:JSON.stringify([step,step,step]),frames:[0,2]});
 const {token}=s.begin(id);
 assert(s.upload(id,token,JSON.stringify(pixel(0))));
 assert(s.complete(id,token,JSON.stringify([{index:0,elapsed:34,actual:false}]),""));
 assert.equal(s.current(id).state,"failed");
 assert(s.picture(id,0).available);
 assert(!s.picture(id,2).available);
 advance(510000);
 assert(!s.picture(id,0).available);
});

test("revocation while awaiting an upload prevents all subsequent transfers and finish",async()=>{
 const {deliver,validRgb}=await import("../roam/trial.ts");
 for(const c of ["ş", "\\", '"', "\u0000", "=", "\n"]){
  assert(!validRgb(640,360,c.repeat(921600)));
 }
 assert(validRgb(640,360,"a+/5".repeat(230400)));
 for(const stop of [0,1,2,3,4]){
  const ctrl=new AbortController(),events=[];
  if(!stop)ctrl.abort();
  await deliver(ctrl.signal,["a","b","c"],async s=>{
   events.push(s);
   await Promise.resolve();
   if(events.length===stop)ctrl.abort();
  },async()=>{events.push("finish");});
  assert.deepEqual(events,["a","b","c","finish"].slice(0,stop));
 }
});
