import { test } from "node:test";
import assert from "node:assert/strict";
import { changeReference, validChanges } from "../roam/visual.ts";
import { addReference, compose, frameCandidate } from "../roam/references.ts";
import { decode } from "../roam/protocol.ts";
import { sceneFeed } from "../roam/outline.ts";

const run = "test:1";
const scene = "res://main.tscn";
const move = {key:1,stamp:2,id:"123",path:"/root/Main/Pilot",field:"position",before:[35,16],after:[84,32],stale:false};
const tint = {key:3,stamp:4,id:"17",path:"/root/Main/Pilot/Sail",field:"self",before:"#d531ac",after:"#fadbac",stale:false};
const pose = {key:5,stamp:6,id:"123",path:move.path,field:"pose",before:{rotation:[0],scale:[1,1]},after:{rotation:[35],scale:[2,1]},stale:false};
const rows=[move,tint,pose];
const projection={rows,overflow:false};
const packet={
    channel:"studio.1",type:"scene",frame:12,run,resource:scene,mode:"inspect",camera:"2d",
    selected:"",items:[],undo:true,truncated:false,status:"",changes:projection
};

test("bounded local changes require consistent before/after shapes and live Inspect state",()=>{
    assert.equal(decode(packet,"test"),packet);
    assert(validChanges({rows:[],overflow:true}));
    for(const change of [null,{rows},{rows:[],overflow:0},{rows:[move,move],overflow:false},
        {rows:Array.from({length:31},(_,i)=>({...move,key:i+1})),overflow:false}])
        assert.equal(decode({...packet,changes:change},"test"),undefined);
    for(const bad of [null,{...move,id:1},{...move,path:"/root/a\u202ex"},{...move,key:0},
        {...move,path:"/root/a\n/foo"},{...move,stale:1},{...move,stamp:1.5},{...move,after:[0,0,0]},
        {...move,before:[0,Infinity]},{...move,field:"other"},{...move,field:"visible"},{...tint,after:"#000"},
        {...pose,before:{rotation:[],scale:[1,2]}},{...pose,after:{rotation:[3,2,1],scale:[1,1,1]}}])
        assert.equal(validChanges({rows:[bad],overflow:false}),false);
    for(const bad of [{mode:"play"},{changeRequest:-1},{changeRequest:1.1}]){
        assert.equal(decode({...packet,...bad},"test"),undefined);
    }
    const row=["1","/root/Main","Node","","other",0,0];
    const outline={kind:"state",seq:1,rev:1,rows:[row],total:1,prune:[],reset:true,indexed:false};
    const item={id:"1",path:"/root/Main",type:"Node",name:"Main",layer:"other",parent:"",source:"",script:"",controller:"",links:[],owner:"",origin:"",relative:""};
    const state={...packet,outline,selected:"1",items:[item]};
    const request={...state,request:1,childCount:0,changes:undefined,outline:{...outline,kind:"quote",seq:2,reset:false,rows:[]}};
    function feedQuote(extra){
        const feed=sceneFeed("test");
        assert.deepEqual(feed(state).state.changes,projection);
        return feed({...request,...extra});
    }
    assert(feedQuote({}).quote,"control: a valid quote must be accepted");
    assert.deepEqual(feedQuote({changes:projection}),{sync:run});
    assert.deepEqual(feedQuote({changeRequest:2}),{sync:run});
});

test("a stale, missing, replaced or partly changed selection cannot become a quote",()=>{
    const quote=(chosen,now=projection)=>changeReference(scene,run,chosen,now,"tr");
    assert.equal(quote([]),undefined);
    assert.equal(quote([move,move]),undefined);
    assert.equal(quote([move,tint],{...projection,rows:[move]}),undefined);
    assert.equal(quote([{...move,stale:true}]),undefined);
    for(const update of [{stamp:3},{stale:true},{id:"21"},{after:[45,16]},{path:"/root/another"},{before:[0,16]}])
        assert.equal(quote([move,tint],{...projection,rows:[{...move,...update},tint]}),undefined);
});

test("a Visual Changes quote is text-only, scoped to checked rows, inert and immutable",()=>{
    const copy=structuredClone(rows);
    copy[1].secret="not-authorized";
    const chosen=[copy[1],copy[2]];
    const reference=changeReference(scene,run,chosen,{rows:copy,overflow:false},"tr");
    assert.match(reference.text,/Görsel değişiklikler/);
    assert(!/not-authorized|stamp|position|\b123\b/.test(reference.text));
    assert.equal(frameCandidate([reference],run),undefined);
    const original=compose([reference]);
    copy[2].after.scale[1]=70;
    assert.equal(compose([reference]),original);
    assert.deepEqual(JSON.parse(original.slice(original.indexOf("{"),original.lastIndexOf("}")+1)).changes,
        [tint,pose].map(({path,field,before,after})=>({path,field,before,after})));
    const translation=changeReference(scene,run,[tint,pose],projection,"en");
    assert.match(translation.text,/Visual changes/);
    assert.equal(typeof addReference([reference],translation),"string","same rows cannot silently replace the original");
    const long=Array.from({length:30},(_,i)=>({...pose,key:i+1,path:"/root/"+"x".repeat(1000)}));
    const tooLong=changeReference(scene,run,long,{rows:long,overflow:false},"en");
    assert.equal(typeof addReference([],tooLong),"string");
});
