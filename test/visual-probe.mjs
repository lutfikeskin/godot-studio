import { capture } from "./gallery-english.mjs";
import assert from "node:assert/strict";
import { holdEnter } from "./approval-probe.mjs";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

export async function enablePictures({page,click,ref,c,at,parse,revision}) {
 const plan=JSON.stringify([{op:"check",path:".",property:"exists",cmp:"eq",value:true,ms:0}]);
 const result=await ref.playtest({at,edit:{revision,plan,frames:[0]}},c);
 assert(result.available);
 assert.match(JSON.parse(result.data).error,/permission/);
 const info=parse(await ref.project({at,query:{}},c)).testing;
 assert.equal(info.visuals,false);
 assert.equal(info.remaining,3);
 await click("İzni yönet");
 const consent=page.getByTestId("visual-consent");
 if(!(await consent.isVisible())) await page.getByText("Agent ile oyun testi · izin açık",{exact:true}).click();
 await click("Test karelerini agent ile paylaş");
 await consent.getByText("Oyun görüntüleri · paylaşım açık",{exact:true}).waitFor();
 if(process.env.STUDIO_APPROVAL==="1"){
    await holdEnter(page,"Görüntü iznini kaldır","Test karelerini agent ile paylaş");
    assert.equal(parse(await ref.project({at,query:{}},c)).testing.visuals,false);
    await holdEnter(page,"Test iznini kaldır","3 oyun testine izin ver");
    assert.equal(parse(await ref.project({at,query:{}},c)).testing.enabled,false);
    await click("3 oyun testine izin ver");
    await click("Test karelerini agent ile paylaş");
    await consent.getByText("Oyun görüntüleri · paylaşım açık",{exact:true}).waitFor();
    console.log("PASS held Enter cannot reauthorize testing or images; fresh clicks required");
 }
 await page.getByRole("dialog",{name:"Proje kaynakları"}).getByRole("button",{name:"Kapat",exact:true}).click();
 assert.equal(parse(await ref.project({at,query:{}},c)).testing.visuals,true);
}

export async function inspectPictures({ref,at,c,report,frames,orbit}){
 assert(!JSON.stringify(report).includes("iVBOR"));
 if(report.state==="error"){assert(!report.pictures);return;}
 const expected=frames.filter(index=>index<report.observations.length);
 assert.deepEqual(report.pictures?.map(p=>p.index),expected);
 const sizes=[];
 for(const meta of report.pictures){
  const pic=await ref.picture({at,id:report.id,index:meta.index},c);
  assert(pic.available&&pic.revision===report.revision);
  assert.equal(pic.image.mimeType,"image/png");
  const bytes=Buffer.from(pic.image.data,"base64");
  assert.equal(createHash("sha256").update(bytes).digest("hex"),meta.sha256);
  assert.equal(pic.width,bytes.readUInt32BE(16));assert.equal(pic.height,bytes.readUInt32BE(20));
  assert(bytes.length>850);
  sizes.push([meta.index,pic.width,pic.height,bytes.length]);
  writeFileSync(".cache/"+(orbit?"orbit":"beacon")+"-"+report.state+"-"+meta.index+".png",bytes);
 }
 assert.equal((await ref.picture({at,id:report.id,index:1},c)).available,false);
 if(report.state==="passed")assert.notEqual(report.pictures[0].sha256,report.pictures[1].sha256);
 console.log("FRAMES",report.state,JSON.stringify(sizes));
}

export async function inspectThumbnails(page){
 const evidence=page.locator('[data-trial-state="passed"]');
 await evidence.getByRole("button",{name:/Kareleri göster/}).click();
 const thumbs=evidence.getByTestId("test-picture");
 await thumbs.nth(2).waitFor();
 await thumbs.first().click();
 const large=page.getByTestId("enlarged-picture");
 await large.waitFor();
 await large.evaluate(image=>image.decode());
 await page.screenshot({path:".cache/test-evidence.png"});
 const dialog=page.getByRole("dialog",{name:"Test kareleri",exact:true});
 await dialog.getByRole("button",{name:"Karşılaştır"}).click();
 await large.nth(2).waitFor();
 await large.evaluateAll(images=>Promise.all(images.map(image=>image.decode())));
 if(process.env.STUDIO_ORBIT){
   // Verify actual placement and orientation, not just different file hashes.
   const positions=await large.evaluateAll(images=>images.map(img=>{
     const canvas=document.createElement("canvas");
     canvas.width=640;canvas.height=360;
     const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0,640,360);
     const data=ctx.getImageData(0,0,640,360).data;
     let x=0,y=0,count=0;
     for(let p=0;p<data.length;p+=4)if(data[p]>245&&Math.abs(data[p+1]-97)<10&&Math.abs(data[p+2]-105)<10){
       x+=p/4%640;y+=Math.floor(p/4/640);count++;
     }
     return {x:x/count,y:y/count,count};
   }));
   for(const [i,{x,y,count}] of positions.entries()){
    assert(count>25 && Math.abs(x-(i===1?534:86))<28 && Math.abs(y-190)<8,JSON.stringify(positions));
   }
   console.log("PASS rendered red hull: left → station → left",JSON.stringify(positions));
 }
 if(process.env.STUDIO_GALLERY==="1")await capture(page,page.getByRole("dialog",{name:"Test frames",exact:true}),".cache/gallery/compare.png");
 await page.keyboard.press("Escape");
 await large.first().waitFor({state:"hidden"});
}

export async function verifyRevoke({click,ref,at,id,c,page}){
 const request={at,id,index:0};
 assert((await ref.picture(request,c)).available);
 await click("Görüntüyü kapat");
 await page.getByTestId("test-picture").first().waitFor({state:"detached"});
 assert(!(await ref.picture(request,c)).available);
 console.log("PASS visual grant, actual PNGs, owner gallery, revoke under pending Review");
}
