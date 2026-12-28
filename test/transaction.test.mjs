import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync,writeFileSync} from "node:fs";
import {writeFile,mkdir,link,rename,mkdtemp,rm,readFile,readdir,stat} from "node:fs/promises";
import {join,resolve} from "node:path";
import {commit,prepare,projectStamp,writeProof,hash} from "../roam/transaction.ts";
import {projectPack} from "../roam/library.ts";

const source="\uFEFFextends Node2D\r\n# Şehir\r\nconst SPEED = 21\r\n";
const before="const SPEED = 21",after="const SPEED = 42";
async function fixture(t){
    await mkdir(".cache",{recursive:true});
    const folder=await mkdtemp(resolve(".cache/change-"));
    t.after(()=>rm(folder,{recursive:true,force:true,maxRetries:3}));
    const key="player.gd",scene="level.tscn",path=join(folder,key);
    const original='[gd_scene format=3]\n[ext_resource type="Script" path="res://player.gd" id="a"]\n[node name="City" type="Node2D"]\nscript = ExtResource("a")\n';
    await writeFile(join(folder,"project.godot"),'config_version=5\n[application]\nconfig/name="City"');
    await writeFile(join(folder,scene),original);
    await writeFile(path,source);
    let stamp;
    await projectPack(folder,scene,new Map([["lens.gd",Buffer.from("# bridge")]]),(_,files)=>stamp=projectStamp(files));
    const file=await writeProof({folder,scene,key,hash:hash(source),stamp});
    const params={before,after,summary:"Hızı değiştir",sha256:file.hash};
    const proposal=(edit={})=>prepare(file,"/root/City",source,{...params,...edit});
    const read=()=>readFile(path,"utf8");
    return {folder,path,read,file,proposal,patch:proposal(),original,scene:join(folder,scene)};
}
const yes=()=>true;

test("only unambiguous complete lines; rejects hidden/malformed instructions and no-op",async t=>{
    const {proposal,patch,file}=await fixture(t);
    assert.equal(patch.view.line,3);
    assert.equal(patch.newText,source.replace(before,after));
    assert.equal(proposal({after:""}).newText,"\uFEFFextends Node2D\r\n# Şehir\r\n");
    for(const bad of [{before:"SPEED"},{before:"const SPEED = 22"},{before:""},{after:before},{after:after+"\n"},
        {after:"\u202etest"},{after:"\0"},{after:"\ud800"},{summary:"x\ny"},{after:"a".repeat(6001)},{sha256:"0".repeat(64)}])
        assert.equal(proposal(bad),undefined);
    const twice="x\nx\nx";
    assert.equal(prepare({...file,hash:hash(twice)},"/root/City",twice,
        {sha256:hash(twice),summary:"ambiguous",before:"x\nx",after:"y"}),undefined);
});
test("same-file simultaneous attempts serialize, CRLF + BOM byte-exact round trip",async t=>{
    const {folder,path,patch,read}=await fixture(t);
    const old=(await stat(path)).mode;
    const [a,b]=await Promise.all([commit(patch,yes),commit(patch,yes)]);
    assert(a.version,a.error);
    assert(b.error);
    assert.equal(await read(),patch.newText);
    assert((await commit(patch,yes)).error);
    const result=await commit(patch,yes,a.version);
    assert(result.version,result.error);
    assert.deepEqual(await readFile(path),Buffer.from(source));
    assert.equal((await stat(path)).mode,old);
    assert.equal((await readdir(folder)).length,3);
});
test("changed scene, file bytes, same-text replacement and extra hard link all refuse",async t=>{
    const {folder,path,scene,original,patch,read}=await fixture(t);
    await writeFile(scene,original+"\n");
    assert((await commit(patch,yes)).error);
    assert.equal(await read(),source);
    await writeFile(scene,original);
    const backup=join(folder,"other.gd");
    await link(path,backup);
    assert((await commit(patch,yes)).error);
    assert.equal(await read(),source);
    await rm(backup);
    await rename(path,backup);
    await writeFile(path,source);
    assert((await commit(patch,yes)).error);
    await writeFile(path,source+"# external");
    assert((await commit(patch,yes)).error);
    assert.equal(await read(),source+"# external");
});
test("undo never replaces a newer edit; no leftover files",async t=>{
    const {folder,path,patch,read}=await fixture(t);
    const a=await commit(patch,yes);
    assert(a.version,a.error);
    const other=patch.newText+"# someone else";
    await writeFile(path,other);
    assert((await commit(patch,yes,a.version)).error);
    assert.equal(await read(),other);
    assert.equal((await readdir(folder)).length,3);
});
test("revocation before or during swap restores original bytes",async t=>{
    const {folder,patch,read,path}=await fixture(t);
    assert((await commit(patch,()=>false)).error);
    let interrupted=false;
    const r=await commit(patch,()=>{
        if(!existsSync(path))interrupted=true;
        return !interrupted;
    });
    assert(interrupted&&r.error);
    assert.equal(await read(),source);
    assert.equal((await readdir(folder)).length,3);
});
test("concurrent create during swap never overwritten; retain recovery copy",async t=>{
    const {patch,path,read,folder}=await fixture(t);
    const result=await commit(patch,()=>{
        if(!existsSync(path))writeFileSync(path,"# new writer",{flag:"wx"});
        return true;
    });
    assert(result.error.includes("Kurtarma"));
    assert.equal(await read(),"# new writer");
    const temp=(await readdir(folder)).find(k=>k.startsWith(".studio-review-"));
    assert.equal(await readFile(join(folder,temp,"original"),"utf8"),source);
});
