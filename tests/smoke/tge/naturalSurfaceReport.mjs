// node tests/smoke/tge/naturalSurfaceReport.mjs <surface-dir> E
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, readdir, stat } from "node:fs/promises";
import { join, resolve, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { homedir } from "node:os";
import sharp from "sharp";
import { digest } from "./shared.mjs";

const root=resolve(process.argv[2]);
const read=async (...path)=>JSON.parse(await readFile(join(...path)));
const ids=["U","A","B1","B2","C","D","E"];
const plan=await read(root,"U/cameras.json");
const common=await read(root,"U/generation.json");
const source=common.baseline;
const original=await read(source,"cameras.json");
const {poses,...route}=plan.scenes.Hills;
assert.deepEqual({...route,poses:poses.slice(0,9)},original.scenes.Hills);
assert.equal(plan.fov,44);
const evidence={rows:[],periods:{},poses,marks:{},change:{},clips:[],refs:[1,2].map(n=>
  pathToFileURL(join(homedir(),"Desktop","Referans Görseller","terrain","example-"+n+".jpg")).href)};
function check(info){
  assert.equal(info.proof.isWebGPUBackend,true);
  assert.equal(info.proof.timestampQuery,true);
  assert.equal(info.fov,44);
  assert.deepEqual(info.viewport,{width:1920,height:1080});
  assert.deepEqual(info.environment,{hour:16,season:"summer",weather:"clear",snowCoverage:0,wetness:0});
  assert.equal(Number(info.resourceErrors),0);
  assert.deepEqual(info.errors,[]);
}
for(const id of [...ids,"U4","A4"]){
  const dir=join(root,id), meter=id.endsWith("4");
  const generation=await read(dir,"generation.json");
  const camera=await readFile(join(dir,"cameras.json"));
  assert.deepEqual(JSON.parse(camera),plan);
  assert.deepEqual(generation.packs,common.packs);
  assert.deepEqual(generation.hashes,common.hashes);
  evidence.periods[id]=Object.values(generation.scales).map(pair=>pair[+meter]);
  let mapBytes=0;
  const materialPath=join(dir,"starter/content/Surface");
  for(const file of await readdir(materialPath)) if(file.endsWith(".png")) mapBytes+=(await stat(join(materialPath,file))).size;
  for(const mode of meter?["meter"]:["bare","rock","covered","hold"]){
    const info=await read(dir,"shots",mode+".json");
    check(info);
    assert.equal(info.cameraHash,digest(camera));
    assert.deepEqual(info.memory.unknownFormats,[]);
    const level=generation.scenes[0].levels[meter?"bare":mode==="hold"?"covered":mode];
    assert.equal(info.level,level);
    const def=(await read(dir,"starter",level,"terrain/terrain.terrain.json")).data;
    assert.equal(def.spacing,2);
    assert.equal(def.tiles.length,meter?1024:64);
    const base=(await read(source,"starter",level,"terrain/terrain.terrain.json")).data;
    const layers=def.layers.map((l,i)=>["meadow","meadow-islands","dirt","rock"].includes(l.id)?{...l,material:base.layers[i].material}:l);
    assert.deepEqual(layers,base.layers);
    if(!meter) assert.deepEqual({...def,layers},base);
    assert.deepEqual(await read(dir,"starter",level,"level.json"),await read(source,"starter",level,"level.json"));
    const expected=meter?["meadow","earth","basalt"]:mode==="hold"?["half"]:poses.map(p=>p.id);
    assert.equal(info.shots.length,expected.length);
    for(const key of expected){
      const file=mode+"-"+key+".png";
      assert.equal(digest(await readFile(join(dir,"shots",file))),info.shots.find(s=>s.file===file).hash);
    }
    const m=info.walk??info.flight;
    if(m) evidence.rows.push({id,mode,values:[m.frameMs.mean,m.frameMs.p95,m.frameMs.p99,m.gpuMs.mean,m.renderSubmitMs.mean,
      m.drawCalls.median,info.memory.peakBytes/2**20,info.memory.textureBytes/2**20,info.readyMs,mapBytes/2**20]});
  }
}
// The three ruler cameras face -Z without roll. Project each actual terrain sample.
for(const [id,points] of Object.entries(await read(root,"A4/marks.json"))){
  const {position:[x,y,z],target:[a,b,c]}=poses.find(p=>p.id===id);
  assert.equal(x,a);
  assert.equal(points.at(-1)[0]-points[0][0],1);
  const len=Math.hypot(b-y,c-z),dy=(b-y)/len,dz=(c-z)/len;
  evidence.marks[id]=points.map(([u,v,w])=>{
    const f=540/Math.tan(plan.fov*Math.PI/360)/((v-y)*dy+(w-z)*dz);
    return [960+f*(u-x),540-f*((w-z)*dy-(v-y)*dz)];
  });
  const diff=async key=>{
    const get=(variant,mode)=>sharp(join(root,variant,"shots",mode+"-"+id+".png"))
      .extract({left:480,top:270,width:960,height:540}).greyscale().raw().toBuffer();
    const left=await get(key,"bare"),right=await get(key+"4","meter");
    return left.reduce((sum,v,i)=>sum+Math.abs(v-right[i]),0)/left.length;
  };
  evidence.change[id]=[await diff("U"),await diff("A")];
}
for(const [dir,id,bare] of [[source,"U",false],...[false,true].map(b=>[join(root,process.argv[3]),process.argv[3],b])]){
  const file=bare?"Hills-bare-walk":"Hills-walk";
  const info=await read(dir,file+".json");
  check(info);
  assert.equal(info.physics.samples,301);
  assert.equal(info.cameraHash,digest(await readFile(join(dir,"cameras.json"))));
  assert.deepEqual(info.packs,common.packs);
  const path=join(dir,file+".mp4");
  const video=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_streams","-of","json",path])).streams[0];
  assert.equal(video.width,1920);
  assert.equal(video.height,1080);
  assert.ok(+video.duration>37);
  evidence.clips.push({id,bare,path:relative(root,path).replaceAll("\\","/"),duration:+video.duration,physics:info.physics});
}
const html=await readFile(new URL("./naturalSurfaceReport.html",import.meta.url),"utf8");
await writeFile(join(root,"results.json"),JSON.stringify(evidence,null,2));
await writeFile(join(root,"index.html"),html.replace("/*DATA*/",()=>JSON.stringify(evidence)));
console.log(evidence.change,evidence.clips);
console.table(evidence.rows.map(r=>[r.id,r.mode,...r.values.map(v=>+v.toFixed(2))]));
