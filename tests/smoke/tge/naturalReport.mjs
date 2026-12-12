// Build a local, file://-friendly gallery. The original reference photos stay outside the repo.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, access } from "node:fs/promises";
import { join, resolve } from "node:path";
import { digest } from "./shared.mjs";

const run=resolve(process.argv[2]);
const read=async file=>JSON.parse(await readFile(join(run,file)));
const generation=await read("generation.json");
const plan=await readFile(join(run,"cameras.json"));
const cameras=JSON.parse(plan);
const meadow="terrain/example-1", forest="terrain/example-2", cliff="ocean/Cliff Coast";
const bay="ocean/Akdeniz tipi kayalık kıyı", shore="ocean/Rocky Shore";
const notes={
  Hills:{
    overview:"Koyu oval lekelerin, açıklığın ve ağaç sınırının yamaçla ilişkisini izleyin.",
    middle:"Çıkıntının kenarını, yarıntının karşı yamaca bağlantısını ve arka plandaki orman sınırını karşılaştırın.",
    stone:"Açık kaya ile zemin dokusu arasındaki renk, tane boyu ve gömülme farkına bakın.",
    start:"Yürüme hizasında ot kümelerinin arasındaki yüzey ve kayanın toprağa girdiği çizgi.",
    half:"Yarıntı tabanındaki açık renkli bandın hangi kısmını geometri oluşturuyor?",
    end:"Gölgedeki otlar ve ağaç gövdeleri arasında çalı ve genç ağaç geçişini inceleyin.",
    control:"Bu görüş, ana rotadan bağımsız sabit harita koordinatlarından alındı."
  },
  Coast:{
    overview:"Falez, kaya platformu ve koyun ne kadar farklı yükseklik ve genişlikte göründüğünü karşılaştırın.",
    cliff:"Duvarın üst çizgisini, dikey ek yerlerini ve deniz seviyesindeki kaya ritmini izleyin.",
    ledge:"Kırıklı kaya yüzeyinin kenarını ve köpüğün arkasında kalan boşlukları inceleyin.",
    cove:"Koyda kumun kapladığı genişlik ve bitki örtüsünün başladığı çizgi.",
    headland:"Koyun üstünden iki burnun derinliğini ve sığ tabanın biçimini karşılaştırın.",
    beach:"Kuru kumun arka yamaca nasıl bağlandığını ve ıslak hattın genişliğini kontrol edin.",
    start:"Falez sırtından platforma doğru ilk görüş.",
    half:"Kaya platformunun açık bölümünde görünen yüzey ile su çizgisinin ilişkisi.",
    end:"Kumlu koyun arkasında yükselen yüzeye bakın. Çakıl plajı burada gelecekteki bir hedef.",
    control:"Kıyının başka bir noktasında aynı kotta dizilen kaya modüllerini ve aralarındaki boşlukları karşılaştırın."
  }
};
const data={};
for (const scene of generation.scenes) {
  const {name,world}=scene;
  const {metres,poses}=cameras.scenes[name];
  const targets=name==="Hills" ? {overview:"terrain/Ekosistem Geçişleri/Arazi mozaiği - 15", middle:meadow,
    stone:meadow, start:meadow,half:"terrain/Arazi Çeşitliliği/Meso/Gully — Erozyon yarıntısı",end:forest}
    : {overview:bay, cliff, ledge:shore, cove:"ocean/Doğal kumlu sahil", headland:bay,
      beach:"ocean/Sandy Beach",start:cliff,half:shore,end:"ocean/Pebble Beach"};
  for (const p of poses) {
    targets[p.id] ??= name==="Hills" ? forest : cliff;
    await access(resolve(run,"../../../../Referans Görseller",targets[p.id]+".jpg"));
  }
  assert.deepEqual(scene.original,scene.repeated);
  const routes={};
  const seen=new Set();
  for (const mode of Object.keys(scene.levels)) {
    const r=await read("shots/"+name+"-"+mode+".json");
    assert.equal(r.cameraHash,digest(plan));
    assert.deepEqual(r.packs,generation.packs);
    assert.equal(r.fov,cameras.fov);
    assert.deepEqual(r.environment,{hour:16,season:"summer",weather:"clear",snowCoverage:0,wetness:0});
    assert.ok(r.proof.isWebGPUBackend && r.proof.timestampQuery && !r.resourceErrors && !r.errors.length);
    assert.equal(r.shots.length,poses.length);
    for(const p of poses) {
      const file=name+"-"+mode+"-"+p.id+".png";
      const img=await readFile(join(run,"shots",file));
      assert.equal(img.readUInt32BE(16),1920);
      assert.equal(img.readUInt32BE(20),1080);
      const hash=digest(img);
      assert.equal(hash,r.shots.find(s=>s.file===file)?.hash);
      assert.ok(!seen.has(hash),"Duplicate capture: "+file);
      seen.add(hash);
    }
    if (r.flight) routes[mode==="covered"?"Uçuş, örtülü":"Uçuş, çıplak"]=r.flight;
    if (r.walk) routes["Yaya, örtülü"]=r.walk;
  }
  const video=await read(name+"-walk.json");
  assert.equal(video.cameraHash,digest(plan));
  assert.deepEqual(video.packs,generation.packs);
  assert.equal(video.physics.samples,cameras.scenes[name].frames.length);
  assert.equal(Object.keys(routes).length,3);
  assert.ok(video.proof.isWebGPUBackend && video.resourceErrors==="0" && !video.errors.length);
  const file=join(run,name+"-walk.mp4");
  const probe=JSON.parse(execFileSync("ffprobe",["-v","error","-show_streams","-of","json",file])).streams[0];
  assert.ok(probe.width===1920 && probe.height===1080 && Math.abs(Number(probe.duration)-metres/4)<4);
  const {samples,missing,blocked,maxFloorDelta,maxStep}=video.physics;
  console.log(name, seen.size, "shots,", probe.duration, "s",
    {samples,missing:missing.length,blocked:blocked.length,maxFloorDelta,maxStep});
  data[name]={title:name+" "+world.seed,poses,metres,routes,targets,notes:notes[name]};
}
const template=await readFile(new URL("./naturalReport.html",import.meta.url),"utf8");
await writeFile(join(run,"index.html"),template.replace("/*RESULTS*/null",JSON.stringify(data)));
console.log(join(run,"index.html"));
