import { test } from "node:test";
import assert from "node:assert/strict";
import { decode, quote } from "../roam/protocol.ts";
import { sharedFrame } from "../roam/context.ts";

const item = {
    id:"19", name:"Leaf", path:"/root/World/Leaf", parent:"/root/World", type:"Polygon2D",
    script:"", source:"res://world.tscn", controller:"", owner:"/root/World", origin:"/root/World",
    relative:"Leaf", layer:"2d", links:[], position:[30,10],local:[4,5],visible:false
};
const pose = {stamp:1,rotation:[-34],scale:[1.5,2]};
const visibility = {stamp:2,visible:true,effective:false};
const tint = {stamp:3,kind:"self",hex:"#726f6b"};
const inspector = {pose,visibility,tint};
const scene = {
    channel:"studio.1", type:"scene", run:"token:1", mode:"inspect", selected:item.id, frame:3,
    undo:false,items:[item],resource:"res://world.tscn",status:"",camera:"2d",truncated:false
};

test("Inspector values are dimensioned, bounded and Inspect-only", () => {
    const packet={...scene,inspector};
    assert.equal(decode(packet,"token"),packet);
    const box={...item,type:"MeshInstance3D",layer:"3d",local:[0,0,0],position:[2,3,4]};
    assert(decode({...scene,items:[box],inspector:{pose:{stamp:1,rotation:[0,180,-90],scale:[1,0.01,100]},tint:{...tint,kind:"surface"}}},"token"));
    for(const invalid of [null,{}, {pose:null}, {pose:{...pose,stamp:1.1}},{pose:{...pose,stamp:0}},
        {pose:{...pose,rotation:[90,0,0]}},{pose:{...pose,rotation:[361]}},{pose:{...pose,scale:[1,2,3]}},
        {pose:{...pose,scale:[1,0]}},{pose:{...pose,scale:[101,1]}},{pose:{...pose,scale:[NaN,1]}},
        {visibility:{...visibility,visible:1}}, {visibility:{...visibility,visible:false,effective:true}}, {pose,visibility:{...visibility,stamp:1}}, {visibility:{...visibility,effective:true}},{visibility:{...visibility,effective:"true"}},
        {tint:{...tint,hex:"red"}},{tint:{...tint,kind:"surface"}},{tint:{...tint,hex:"#00aabbcc"}}])
        assert.equal(decode({...scene,inspector:invalid},"token"),undefined);
    assert.equal(decode({...scene,inspector:{tint},items:[{...item,readOnly:true}]},"token"),undefined);
    for(const change of [{mode:"play"},{items:[box]},{selected:"",items:[]},{items:[{...item,readOnly:true}]}])
        assert.equal(decode({...packet,...change},"token"),undefined);
});

test("new Inspector fields are not automatically quoted or copied into shared frames",()=>{
    const enriched={...scene,inspector};
    const frame=sharedFrame(scene,item);
    assert(frame && frame.includes(item.path));
    assert.equal(sharedFrame(enriched,item),frame);
    for (const lang of ["en","tr"]) assert.equal(quote(enriched,item,"Study",lang),quote(scene,item,"Study",lang));
});
