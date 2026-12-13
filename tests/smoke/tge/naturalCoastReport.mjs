// Build a self-contained data view. Images and movies stay on disk.
import { readFileSync,existsSync,writeFileSync } from "node:fs";
import { join,resolve,relative } from "node:path";
import { fileURLToPath } from "node:url";
import { strict as assert } from "node:assert";
import sharp from "sharp";
import { digest } from "./shared.mjs";
const root=resolve(process.argv[2]);
const json=file=>JSON.parse(readFileSync(join(root,file)));
const data={worlds:{},references:[],...json("profiles.json")};
const path=p=>relative(root,p).replaceAll("\\","/");
const source=json("U/generation.json").baseline;
for(const name of ["Akdeniz tipi kayalık kıyı","Cliff Coast","Rocky Shore","Doğal kumlu sahil","Sandy Beach","Pebble Beach"]) {
  const file=resolve("../Referans Görseller/ocean",name+".jpg");
  assert.ok(existsSync(file));
  data.references.push({file:path(file),name});
}
let count=0;
for(const id of ["U","C","D","E","I","J","K","L"]) {
  const g=json(id+"/generation.json"),scene=g.scenes[0];
  assert.deepEqual(scene.original,scene.repeated);
  const cameras=json(id+"/cameras.json").scenes.Coast;
  const images={},memory={};
  const add=async(layer,shot)=>{
    const file=id+"/shots/"+shot.file,buffer=readFileSync(join(root,file));
    const {width,height}=await sharp(buffer).metadata();
    assert.deepEqual([width,height],[1920,1080]);
    assert.equal(digest(buffer),shot.hash);
    images[layer][shot.id??shot.file.slice(layer.length+1,-4)]=file;
    count++;
  };
  for(const mode of ["clay","bare","rock","covered"]) {
    if(!existsSync(join(root,id,"shots",mode+".json"))) continue;
    const info=json(id+"/shots/"+mode+".json");
    assert.ok(info.proof.isWebGPUBackend && info.proof.timestampQuery && !info.resourceErrors && !info.errors.length);
    assert.equal(info.fov,44);
    images[mode]={};
    memory[mode]=info.memory;
    for(const shot of info.shots) await add(mode,shot);
  }
  if(existsSync(join(root,id,"extra.json"))) for(const shot of json(id+"/extra.json")) await add("covered",shot);
  const optional=f=>existsSync(join(root,id,f+".json"))?json(id+"/"+f+".json"):null;
  const sections=optional("sections");
  const checks=optional("checks"), motion=optional("motion")??optional("timing");
  data.worlds[id]={images,memory,poses:cameras.poses,scene,stats:sections?.summary,shift:sections?.shift,
    near:checks?.near,plants:checks?.plants.totals,contact:checks?.contact,motion};
}
data.movies={walk:[path(join(source,"Coast-walk.mp4")),"E/Coast-walk.mp4"],flight:["U/Coast-flight.mp4","E/Coast-flight.mp4"]};
for(const file of Object.values(data.movies).flat()) assert.ok(existsSync(join(root,file)),file);
data.protection=json("Control2/protection.json").groups;
const html=readFileSync(fileURLToPath(new URL("./naturalCoastReport.html",import.meta.url)),"utf8");
writeFileSync(join(root,"index.html"),html.replace("/*DATA*/",()=>JSON.stringify(data).replaceAll("<","\\u003c")));
console.log(count,"verified shots",join(root,"index.html"));
