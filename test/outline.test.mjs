import { test } from "node:test";
import assert from "node:assert/strict";
import {sceneFeed} from "../roam/outline.ts";
import {planRows} from "../roam/hierarchy.ts";

const root=["1","/root/World","Node","","other",0,9999];
const line=i=>[String(100+i),root[1]+"/Leaf"+i,"Node","","other",i,0];
const send=(seq,rows,options={},extra={})=>({
 channel:"studio.1",type:"scene",run:"token:1",mode:"inspect",selected:"",frame:seq,undo:false,items:[],resource:"res://world.tscn",status:"",camera:"2d",truncated:false,
 outline:{kind:"state",seq,rev:1,rows,total:10000,prune:[],reset:seq===1,indexed:false,...options},...extra
});
const branch=(seq,rows,kind="page",opts={})=>send(seq,rows,{kind,...opts},{type:"branch"});

test("sparse plans retain ordinal extent through gaps; leaf hits need no 10k-element array",()=>{
 const feed=sceneFeed("token");
 const {view}=feed(send(1,[root,line(27),line(9998)]));
 const plan=planRows(view.tree,new Set(["1"]),"");
 assert.equal(plan.length,10000);
 assert.equal(plan.known.size,3);
 assert.equal(plan.missing(66).offset,65);
 assert.equal(plan.positions.get(line(9998)[0]),9999);
 const next=feed(branch(2,[line(27)]));
 assert.equal(next.view.tree,view.tree);
 assert.equal(planRows(view.tree,new Set(),"").length,1);
});
test("wrong launch, old seq, retired runs, revision gaps and resync",()=>{
 const f=sceneFeed("token");
 assert.equal(f(send(1,[root],{},{run:"fake:1"})),undefined);
 f(send(1,[root]));
 assert.equal(f(send(1,[root])),undefined);
 assert.deepEqual(f(branch(3,[line(20)])),{sync:"token:1"});
 assert.equal(f(branch(4,[line(21)])),undefined);
 assert.equal(f(send(5,[root],{reset:true,rev:2})).view.tree.ids.size,1);
 assert.deepEqual(f(branch(6,[],"page",{rev:1})),{sync:"token:1"});
 assert.equal(f(send(7,[root],{reset:true,rev:3},{run:"token:2"})).state.run,"token:2");
 assert.equal(f(send(8,[root],{reset:true,rev:4})),undefined);
});
test("reject ambiguous slots, paths, invalid lengths and omitted parents",()=>{
 for(const invalid of [[line(0),line(0).with(0,"89")],[line(0),line(1).with(1,line(0)[1])],[line(6).with(1,"/root/World/Missing/Leaf")],[line(2).with(6,-2)]]){
  assert(sceneFeed("token")(send(1,[root,...invalid])).error);
 }
});
test("replacing a branch invalidates only its descendants and retires the old ID",()=>{
 const f=sceneFeed("token");
 const a=line(0).with(6,1),b=line(1);
 const child=line(2).with(1,a[1]+"/C").with(5,0);
 const first=f(send(1,[root,a,b,child])).view;
 const next=f(send(2,[a,child.with(0,"929")],{rev:2,prune:[a[1]]})).view;
 assert(!next.tree.ids.has(child[0]));
 assert(next.tree.ids.has("929"));
 assert.equal(first.tree.ids.get(b[0]),next.tree.ids.get(b[0]));
});
test("cold catalog is not merged into render cache; interrupted searches reset",()=>{
 const f=sceneFeed("token"), narrow=root.with(6,2);
 f(send(1,[narrow],{total:3}));
 assert.equal(f(branch(2,[narrow,line(0)],"chunk",{total:3})),undefined);
 const indexed=f(branch(3,[line(1)],"end",{total:3,indexed:true})).view;
 assert.equal(indexed.catalog.ids.size,3);
 assert.equal(indexed.tree.ids.size,1);
 assert.equal(f(send(4,[root],{rev:2,reset:true})).view.catalog,undefined);
});
test("scrolling through 10k children evicts cold pages without losing the range",()=>{
 const feed=sceneFeed("token");
 let view=feed(send(1,[root])).view,seq=1;
 for(let offset=0;offset<9999;offset+=48){
  const chunk=Array.from({length:Math.min(48,9999-offset)},(_,i)=>line(offset+i));
  view=feed(branch(++seq,chunk)).view;
  assert(view.tree.ids.size<=1536);
 }
 assert(!view.tree.ids.has(line(0)[0]));
 assert(view.tree.ids.has(line(9998)[0]));
 const restored=feed(branch(++seq,[line(0)])).view;
 assert.equal(planRows(restored.tree,new Set(["1"]),"").length,10000);
 assert(restored.tree.ids.has(line(0)[0]));
});

test("internal ordinal -1 stays invalid even on an otherwise valid UI selection", () => {
	const feed = sceneFeed("token");
	feed(send(1, [root]));
	const editor = line(0).with(2, "LineEdit").with(4, "ui").with(5, -1);
	assert(feed(send(2, [editor])).error);
});

test("catalog survives ordinary paging but adopts same-revision changes even for previously cold rows", () => {
	const feed = sceneFeed("token");
	const small = root.with(6, 2);
	const options = { total: 3, indexed: true };
	const old = line(1).with(3, "res://old.gd");
	const revised = old.with(3, "res://new.gd");
	feed(send(1, [small], { total: 3 }));
	const { catalog } = feed(branch(2, [small, line(0), old], "end", options)).view;
	const page = feed(branch(3, [line(0)], "page", options)).view;
	assert.equal(page.catalog, catalog);
	assert(!page.tree.ids.has(old[0]));
	const changed = feed(branch(4, [revised], "page", options)).view;
	assert.notEqual(changed.catalog, catalog);
	assert.equal(planRows(changed.catalog, new Set(), "old.gd").length, 0);
	assert(planRows(changed.catalog, new Set(), "new.gd").positions.has(old[0]));
	assert.equal(catalog.ids.get(old[0]).script, old[3]);
	const repeated = feed(send(5, [revised], options)).view;
	assert.equal(repeated.catalog, changed.catalog);
	assert.equal(repeated.tree, changed.tree);
});

test("an in-flight index does not undo a fresher row received between chunks", () => {
	const feed = sceneFeed("token");
	const small = root.with(6, 2);
	const revised = line(0).with(3, "res://updated.gd");
	feed(send(1, [small, line(0)], { total: 3 }));
	feed(branch(2, [small, line(0)], "chunk", { total: 3 }));
	feed(send(3, [revised], { total: 3 }));
	const { catalog } = feed(branch(4, [line(1)], "end", { total: 3, indexed: true })).view;
	assert(planRows(catalog, new Set(), "updated.gd").positions.has(revised[0]));
});
