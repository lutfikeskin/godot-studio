// Real disposable Pi server + worker, scripted provider. No network/model calls.
import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync,writeFileSync,readFileSync,existsSync } from "node:fs";
import { BACKGROUND_CONTEXT as c, Workspace, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	testServer,
	testHarness,
	owner,
	person as newPerson,
	TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Library } from "../roam/projects.ts";
import { FrameKind, FrameShare,ReviewDesk,ProjectScope } from "../roam/frame-access.ts";
import { sharedFrame } from "../roam/context.ts";
const coding=resolve("node_modules/@earendil-works/pi-roam/plugins/tools");
const ROOT = resolve(process.env.STUDIO_TEST_PLUGIN ?? "roam");
async function ask(h, code) {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("done")]),
	]);
	await h.ask("Test only.", c);
	const result = h.results().at(-1);
	assert(!result.isError, result.text.slice(0, 500));
	return result.text;
}
const tree = "return await tools.lutfy__godot__frame__tree({});";
test("explicit frame: Pi agent access, isolation, exact node IDs, invalidation", async () => {
	const dir = mkdtempSync(resolve(".cache/identity-fix-worker-"));
	const server = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, c);
	const agents = [];
	try {
		const { name, person } = await owner(server, c);
		const { signIn, otherSignIn, machine } = await server.host.root(async (ctx) => {
			const logins = await ctx.get(SignIns, {});
			const login = (label) =>
				logins.issue({ person, name, provider: "test", subject: person, label, kind: "browser" }, ctx);
			const { signIn } = await login("studio");
			const { signIn: otherSignIn } = await login("other browser");
			assert.notEqual(signIn, otherSignIn);
			const one = await ctx.get(OneThing, { kind: ThisDevice.name });
			return { signIn, otherSignIn, machine: await until(one.thing, (v) => !!v, ctx) };
		}, c);
		const asOwner = (fn, login = signIn) =>
			server.host.root(fn, c, { principal: { kind: "person", name, person, signIn: login } });
        const at = { machine, folder: dir };
        const code="extends Node2D\n# fixture, never an instruction\nconst REVIEW_ONLY = 177\n";
        const script=resolve(dir,"pilot.gd");
        writeFileSync(script,code);
        writeFileSync(resolve(dir,"private.gd"),"extends Node\nconst UNRELATED = 801\n");
        writeFileSync(resolve(dir,"project.godot"),'config_version=5\n[application]\nconfig/name="Test"\n');
        writeFileSync(resolve(dir,"station.tscn"),'[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://pilot.gd" id="1"]\n[node name="Station" type="Node2D"]\nscript = ExtResource("1")\n');
		const launch = await asOwner(async (ctx) =>
			(await ctx.get(Library, {})).open({ folder: dir, scene: "station.tscn" }, ctx),
		);
		assert(launch.frame, launch.error);
		const run = `${launch.frame.token}:10:1`;
		async function start() {
			const h = await testHarness(server, { plugins: [ROOT,coding,resolve("node_modules/@earendil-works/pi-roam/plugins/environments")], location: at }, c);
			agents.push(h);
			const thing = await asOwner(async (ctx) => {
				const here = await ctx.get(Workspace, { workspace: h.workspace });
				return (await here.makeThing({ kind: FrameKind.name, name: "Godot Studio", input: {} }, ctx)).thing;
			});
			await h.held(thing, () => true, c);
			return { h, thing };
		}
		const { h, thing } = await start();
		const visitor = await newPerson(server, { name: "Reader" }, c);
		await assert.rejects(
			server.host.root(
				async (ctx) => {
					await ctx.get(FrameShare, { session: h.session, view: "visitor" });
				},
				c,
				{ principal: visitor },
			),
		);
		const node = {
			id: "9007199254740999",
			path: "/root/Station",
			type: "Node2D",
			source: "res://station.tscn",
			script: "res://pilot.gd",
			position: [12, 7],
		};
		const body = sharedFrame(
			{ run, frame: 12, resource: node.source, mode: "inspect", selected: node.id, items: [node] },
			node,
		);
		const args = { thing, body, at };
		const invalidLaunch = { code: "forbidden", message: "Invalid Godot launch" };
		const denied = async (h) => {
			const r = await ask(h, tree);
			assert.match(r, /available[^a-z]+false/);
			assert(!r.includes("Station"));
		};
		await asOwner(async (ctx) => {
			const other = await ctx.get(FrameShare, { session: h.session, view: "other browser" });
			await assert.rejects(other.share(args, ctx), invalidLaunch);
		}, otherSignIn);
		await asOwner(async (ctx) => {
			const slot = await ctx.get(FrameShare, { session: h.session, view: "one" });
			const offer = (params) => slot.share(params, ctx);
			const revoke = (grant) => slot.revoke({ grant }, ctx);
			await denied(h);
			await assert.rejects(offer({ ...args, at: { ...at, folder: resolve(dir, "other") } }), invalidLaunch);
			for (const stale of [`${launch.frame.token}:10`, "unknown:10:1"]) {
				await assert.rejects(offer({ ...args, body: body.replace(run, stale) }), invalidLaunch);
			}
			await denied(h);
			const old = await offer(args);
			const second = await ctx.get(FrameShare, { session: h.session, view: "second" });
			await assert.rejects(second.share(args, ctx));
			await assert.rejects(offer({ ...args, body: body.replace('"partial": true', '"partial": false') }));
			assert.match(await ask(h, tree), /Station/);
			const { grant } = await offer(args);
			assert.equal(await revoke(old.grant), false);
			const listing = await ask(h, tree);
			assert.match(listing, /Station/);
			const inspect = (run, id, frame = 12) =>
				ask(h, "return await tools.lutfy__godot__frame__inspect(" + JSON.stringify({ run, frame, id }) + ");");
			assert.match(await inspect(run, node.id), /pilot.gd/);
			assert.match(await inspect(run, node.id, 11), /available[^a-z]+false/);
			assert.match(await inspect(`${launch.frame.token}:9:1`, node.id), /available[^a-z]+false/);
			assert.match(await inspect(run, "99"), /available[^a-z]+false/);
            const other = await start();
            await denied(other.h);
            assert.equal(await revoke(grant), true);
            const source=(agent=h,id=node.id,cycle=run,frame=12)=>ask(agent,"return await tools.lutfy__godot__frame__source("+JSON.stringify({run:cycle,id,frame})+");");
            const noCode=async(...params)=>{
                const reply=await source(...params);
                assert.match(reply,/available[^a-z]+false/);
                assert(!reply.includes("REVIEW_ONLY"));
            };
            const tryPreview=async(params)=>{
                const {grant}=await offer(params);
                const result=await slot.previewScript({grant},ctx);
                assert.equal(result.preview,undefined);
                assert.equal(await revoke(grant),true);
            };
            for(const bad of ["private.gd","../pilot.gd","__studio/lens.gd","station.tscn"]){
                await tryPreview({...args,body:body.replace("pilot.gd",bad)});
            }
            writeFileSync(script,code+"# changed after opening\n");
            await tryPreview(args);
            writeFileSync(script,code);
            const lease=await offer(args);
            const key={grant:lease.grant};
            const review=()=>slot.previewScript(key,ctx);
            const approve=ticket=>slot.approveScript({...key,ticket},ctx);
            await noCode();
            const preview=(await review()).preview;
            assert.equal(preview?.text,code);
            assert.equal(preview.script,"res://pilot.gd");
            assert.match(preview.sha256,/^[0-9a-f]{64}$/);
            await noCode();
            assert.equal((await second.previewScript(key,ctx)).preview,undefined);
            assert.equal(await second.approveScript({...key,ticket:preview.ticket},ctx),false);
            assert.equal(await approve("invalid"),false);
            assert.equal(await slot.revokeScript(key,ctx),true);
            assert.equal(await approve(preview.ticket),false);
            const fresh=(await review()).preview;
            assert.notEqual(fresh.ticket,preview.ticket);
            assert.equal(await approve(preview.ticket),false);
            assert.equal(await approve(fresh.ticket),true);
            const desk=await ctx.get(ReviewDesk,{session:h.session,...at});
            const status=async pred=>{
                for(;;){
                    const tick=await until(desk.status,Boolean,ctx);
                    const state=await desk.readStatus({},ctx);
                    if(pred(state))return state;
                    await until(desk.status,id=>id!==tick,ctx);
                }
            };
            const suggestion={target:{run,frame:12,id:node.id},sha256:fresh.sha256,summary:"Sayıyı değiştir",before:"const REVIEW_ONLY = 177",after:"const REVIEW_ONLY = 202"};
            const propose=(edit=suggestion)=>ask(h,"return await tools.lutfy__godot__frame__propose("+JSON.stringify(edit)+");");
            assert.match(await propose(),/available[^a-z]+false/);
            assert.equal(await slot.startReview(key,ctx),true);
            const active=await status(v=>v.armed);
            assert(active.desk);
            const blocked=async(name,args)=>{
                h.respond([fauxAssistantMessage([fauxToolCall(name,args)],{stopReason:"toolUse"}),fauxAssistantMessage([fauxText("done")])]);
                await h.ask("Test lock",c);
                const r=h.results().at(-1);
                assert.match(r.text,/Godot Studio Review/,r.text.slice(0,160));
            };
            const sentinel=resolve(dir,"blocked.txt");
            const payload={path:sentinel,content:"should never exist"};
            await blocked("write",payload);
            await blocked("bash",{command:"echo harmless"});
            await blocked("edit",{path:script,edits:[{oldText:"REVIEW_ONLY",newText:"DISALLOWED"}]});
            assert.match(await ask(other.h,"return await tools.read("+JSON.stringify({path:script})+")"),/REVIEW_ONLY/);
            await blocked("codemode",{code:"return await tools.write("+JSON.stringify(payload)+")"});
            assert(!existsSync(sentinel));
            console.log("PASS Review blocked direct write, bash and nested tools.write");
            assert.match(await propose({...suggestion,sha256:"0".repeat(64)}),/available[^a-z]+false/);
            assert.match(await propose({...suggestion,target:{...suggestion.target,id:"0"}}),/available[^a-z]+false/);
            assert.match(await propose(),/pending-owner-review/);
            const pending=(await status(v=>!!v.pending)).pending;
            assert.equal(pending.line,3);
            assert.equal(pending.script,"res://pilot.gd");
            assert.equal(readFileSync(script,"utf8"),code);
            assert.match(await propose(),/available[^a-z]+false/);
            assert(await desk.apply({id:pending.id,next:"1".repeat(64)},ctx));
            assert.equal(await desk.reject({id:pending.id},ctx),true);
            assert(await desk.apply({id:pending.id,next:pending.next},ctx));
            assert.equal(readFileSync(script,"utf8"),code);
            assert.match(await propose(),/pending-owner-review/);
            const withdrawn=(await status(v=>!!v.pending)).pending;
            assert.equal(await slot.revokeScript(key,ctx),true);
            await status(v=>v.armed&&!v.pending);
            await blocked("write",payload);
            assert(await desk.apply({id:withdrawn.id,next:withdrawn.next},ctx));
            assert.equal(readFileSync(script,"utf8"),code);
            assert.match(await propose(),/available[^a-z]+false/);
            assert.equal(await approve((await review()).preview.ticket),true);
            assert.match(await propose(),/pending-owner-review/);
            const next=(await status(v=>!!v.pending)).pending;
            assert.notEqual(next.id,pending.id);
            const otherDesk=await ctx.get(ReviewDesk,{session:other.h.session,...at});
            assert(await otherDesk.apply({id:next.id,next:next.next},ctx));
            const wrong=await ctx.get(ReviewDesk,{session:h.session,machine,folder:resolve(dir,"off")});
            assert(await wrong.apply({id:next.id,next:next.next},ctx));
            await assert.rejects(server.host.root(async c=>c.get(ReviewDesk,{session:h.session,...at}),ctx,{principal:{kind:"worker",session:h.session}}));
            const applied=await desk.apply({id:next.id,next:next.next},ctx);
            assert.equal(applied,"");
            assert.equal(readFileSync(script,"utf8"),code.replace("177","202"));
            assert(await desk.apply({id:next.id,next:next.next},ctx));
            const receipt=(await status(v=>!!v.undo)).undo;
            assert.equal(await desk.finish({desk:active.desk},ctx),false);
            assert.equal(await desk.undo({id:receipt.id,base:receipt.base},ctx),"");
            assert(await desk.undo({id:receipt.id,base:receipt.base},ctx));
            assert.equal(readFileSync(script,"utf8"),code);
            assert.equal(await desk.finish({desk:active.desk},ctx),true);
            console.log("PASS proposed, reject, stale proposal, wrong session, apply, undo, finish");
            assert.match(await ask(h,"return await tools.read("+JSON.stringify({path:script})+")"),/REVIEW_ONLY/);
            assert.equal(await approve(fresh.ticket),false);
            assert(!(await ask(h,tree)).includes("REVIEW_ONLY"));
            assert(!(await inspect(run,node.id)).includes("REVIEW_ONLY"));
            await noCode(h,"999");
            await noCode(h,node.id,"different");
            await noCode(h,node.id,run,14);
            await noCode(other.h);
            writeFileSync(script,"extends Node2D\nconst NEW_VERSION=1\n");
            const snapshot=await source();
            assert(snapshot.includes("REVIEW_ONLY")&&snapshot.includes(fresh.sha256));
            assert(!snapshot.includes("NEW_VERSION")&&!snapshot.includes("UNRELATED"));
            assert.equal(await slot.revokeScript(key,ctx),true);
            await noCode();
            assert.match(await ask(h,tree),/Station/);
            assert.equal((await review()).preview,undefined);
            writeFileSync(script,code);
            const final=(await review()).preview;
            assert.equal(await approve(final.ticket),true);
            if(process.env.STUDIO_WAIT_EXPIRY==="1"){
                assert.equal(await slot.startReview(key,ctx),true);
                assert.match(await propose(),/pending-owner-review/);
                const waiting=await status(v=>!!v.pending);
                console.log("Expiry probe authorized",new Date().toISOString());
                assert.match(await source(),/REVIEW_ONLY/);
                await new Promise(resolve=>setTimeout(resolve,121000));
                await noCode();
                await denied(h);
                assert.equal(await approve(final.ticket),false);
                assert.equal((await review()).preview,undefined);
                await status(v=>v.armed&&!v.pending);
                assert(await desk.apply({id:waiting.pending.id,next:waiting.pending.next},ctx));
                await blocked("write",payload);
                assert.equal(await desk.finish({desk:waiting.desk},ctx),true);
                console.log("Expiry probe denied: proposal cancelled, session guard retained until exit",new Date().toISOString());
            }else assert.equal(await revoke(lease.grant),true);
            await noCode();
            assert.equal(readFileSync(script,"utf8"),code);
			await denied(h);
            // Scope is a separate owner ticket, not implied by a node or code grant.
            const scope=await ctx.get(ProjectScope,{session:h.session,view:"whole-project"});
            const overview='return await tools.lutfy__godot__frame__project({});';
            const closed=async()=>assert.match(await ask(h,overview),/available[^a-z]+false/);
            const captureAll=async()=>{
                const r=await scope.preview({at,run},ctx);
                assert(r.manifest,r.error);
                const {ticket,rows}=r.manifest;
                assert.equal(rows.length,3);
                assert(!rows.find(row=>row.key==="project.godot"));
                assert.equal((await scope.peek({ticket,key:"../pilot.gd"},ctx)).text,undefined);
                return ticket;
            };
            assert(!(await scope.preview({at:{...at,folder:resolve(dir,"off")},run},ctx)).manifest);
            const first=await captureAll();
            await closed();
            assert.equal((await scope.allow({thing,ticket:"expired"},ctx)).seconds,0);
            const projectLease=await scope.allow({thing,ticket:first},ctx);
            assert(projectLease.grant);
            assert.equal((await scope.allow({thing,ticket:first},ctx)).seconds,0);
            const locked=await status(v=>v.project===projectLease.grant);
            const testArg={plan:JSON.stringify([{op:"check",path:".",property:"exists",cmp:"eq",value:true,ms:0}])};
            const requestTest=`
               const snap=await tools.lutfy__godot__frame__project({});
               const {revision}=JSON.parse(snap.data);
               return JSON.parse((await tools.lutfy__godot__frame__playtest({... ${JSON.stringify(testArg)},revision})).data);
            `;
            assert.match(await ask(h,requestTest),/permission required/);
            const enableTest=async (ticket=first)=>{
                const {task}=JSON.parse(await scope.readTrial({ticket:first},ctx));
                return scope.testing({ticket,enable:true,window:task.window},ctx);
            };
            assert.equal(await enableTest("wrong"),false);
            assert.equal(await enableTest(),true);
            assert.equal(await enableTest(),false);
            await blocked("write",payload);
            const launched=await ask(h,requestTest);
            assert.match(launched,/queued/);
            const pendingTest=JSON.parse(await scope.readTrial({ticket:first},ctx)).latest;
            assert.equal(pendingTest.state,"queued");
            const id=pendingTest.id;
            const begin=()=>scope.begin({ticket:first,id},ctx);
            const testLaunch=(await begin()).frame;
            assert(testLaunch?.zip.length>1000);
            assert.equal((await begin()).frame,undefined);
            const observe='return await tools.lutfy__godot__frame__report('+JSON.stringify({id})+');';
            assert.match(await ask(other.h,observe),/available[^a-z]+false/);
            const report=(token)=>scope.finishTest({id,token,ticket:first,observations:JSON.stringify([{index:0,elapsed:21,actual:false}]),error:""},ctx);
            assert.equal(await report("wrong-token"),false);
            assert.equal(await report(testLaunch.token),true);
            assert.equal(await report(testLaunch.token),false);
            const evidence=await ask(h,observe);
            assert.match(evidence,/failed/);
            assert(!evidence.includes(testLaunch.token));
            assert.equal(await scope.testing({ticket:first,enable:false},ctx),true);
            assert.match(await ask(h,observe),/available[^a-z]+false/);
            console.log("PASS Pi worker playtest/report; separate consent, bound browser response, rejected replay, revoke");
            await blocked("read",{path:script});
            assert.match(await ask(other.h,overview),/available[^a-z]+false/);
            assert.match(await ask(h,overview),/station.tscn/);
            assert.match(await ask(h,'return await tools.lutfy__godot__frame__project({key:"private.gd"});'),/UNRELATED/);
            const changes=[
              {mode:"file",key:"badge.gd",body:"extends Label\nfunc _ready() -> void:\n    text = \"Hi\"\n"},
              {mode:"scene",key:"station.tscn",body:JSON.stringify([{op:"add",parent:".",name:"Badge",type:"Label",script:"badge.gd"}])}
            ];
            const build=()=>ask(h,`
                const call=async (name,args)=>{const r=await tools["lutfy__godot__frame__"+name](args);return r.available?JSON.parse(r.data):{error:"closed"}};
                const start=await call("project",{});
                let {revision}=start;
                for(const entry of ${JSON.stringify(changes)}){
                    const staged=await call("stage",{...entry,revision});
                    if(staged.error)return staged.error;
                    revision=staged.revision;
                }
                const preview=await call("project",{key:"badge.gd"});
                if(!preview.usedBy.includes("station.tscn"))return "bad graph";
                return await call("submit",{revision,summary:"Bir rozet ekle."});
            `);
            assert.match(await build(),/pending-owner-review/);
            const badge=resolve(dir,"badge.gd"),station=resolve(dir,"station.tscn"),original=readFileSync(station,"utf8");
            const p1=(await status(v=>!!v.pending?.files)).pending;
            assert.equal(p1.files.length,2);
            assert(!existsSync(badge));
            assert.equal(await scope.close({ticket:first},ctx),true);
            await status(v=>v.armed&&!v.pending&&!v.project);
            assert(await desk.apply({id:p1.id,next:p1.next},ctx));
            await closed();
            await blocked("write",payload);
            assert((await scope.allow({thing,ticket:await captureAll()},ctx)).grant);
            assert.match(await build(),/pending-owner-review/);
            const p2=(await status(v=>!!v.pending?.files)).pending;
            assert.equal(await desk.reject({id:p2.id},ctx),true);
            assert(!existsSync(badge));
            assert.match(await build(),/pending-owner-review/);
            const p3=(await status(v=>!!v.pending?.files)).pending;
            assert.equal(await desk.apply({id:p3.id,next:p3.next},ctx),"");
            assert.equal(readFileSync(badge,"utf8"),changes[0].body);
            assert(readFileSync(station,"utf8").includes("badge.gd"));
            await closed();
            assert.equal(await desk.undo({id:p3.id,base:p3.base},ctx),"");
            assert.equal(readFileSync(station,"utf8"),original);
            assert(!existsSync(badge));
            assert.equal(await desk.finish({desk:locked.desk},ctx),true);
            console.log("PASS project grant, real Pi tools, dependencies, lock, revoke, reject, 2-file apply + undo");

			await offer(args);
		});
		await new Promise((r) => setTimeout(r, 550));
		await denied(h);
		for (const item of agents) assert.equal(item.errors.length, 0);
	} finally {
		try {
			for (const h of agents.reverse()) await h.close(c);
		} finally {
			await server.close(c);
			rmSync(dir, { force: true, recursive: true, maxRetries: 4 });
		}
	}
});
