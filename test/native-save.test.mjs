import assert from "node:assert/strict";
import {mkdirSync,mkdtempSync,rmSync} from "node:fs";
import {join,resolve} from "node:path";
import {test} from "node:test";
import {createProject} from "../roam/library.ts";
import {changedOnDisk,difference,previewPack} from "../roam/native-index.ts";
import {saveOutside} from "./native-save.mjs";

test("headless native editor opens the same project and a ResourceSaver edit is readable by the next Web pack",async()=>{
	mkdirSync(".cache",{recursive:true});
	const dir=mkdtempSync(resolve(".cache/native-save-"));
	try{
		await createProject(dir,"Harbor Station","2d");
		const folder=join(dir,"Harbor Station");
		const read=()=>previewPack(folder,"main.tscn",new Map());
		const before=await read();
		assert.equal(await changedOnDisk(folder,before.index),false);
		saveOutside(dir,folder);
		assert.equal(await changedOnDisk(folder,before.index),true);
		const after=await read();
		const {changes}=difference(before.index,after.index);
		assert(changes.some(c=>c.key==="main.tscn"&&c.kind==="changed"));
		assert(!changes.some(c=>c.key.startsWith(".godot/")||c.key.endsWith(".uid")));
		assert.match(after.files.get("main.tscn").toString(),/position = Vector2\(208, 180\)/);
		assert.equal(await changedOnDisk(folder,after.index),false);
	}finally{
		rmSync(dir,{recursive:true,force:true,maxRetries:3});
	}
});
