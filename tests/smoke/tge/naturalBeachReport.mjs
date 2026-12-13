// Rebuild the file:// review panel without starting a server or storing external imagery.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { read } from './naturalBeachSand.mjs';
import { digest, stats } from './shared.mjs';

const [root,refs]=process.argv.slice(2).map(p=>resolve(p));
assert.match(basename(root),/^beach-[\w-]+$/);
const names={
  E:'05 · Coast E',dry2:'A · Kuru kum',wet2:'B · Kuru ve ıslak',stone2:'C · Taşlar',shell2:'D · Taş ve kabuk',
  wrack2:'E · Organik kalıntı',objects2:'Yalnız nesneler',sparse2:'5.1 · Seyrek',beach:'5.1 · Orta',dense2:'5.1 · Yoğun',
  plants2:'Yalnız bitkiler',full2:'5.2 · Tam',fullContact2:'5.2 · Temas düzeltmesi',eco2:'5.2 · Ekonomik',light2:'Düşük rüzgâr',still2:'Yeni otlar sabit',
  islandBase:'Island L',islandFull2:'Island L · 5.2',other2:'Coast 91',terraced2:'Terraced 1203',
  botany2:'Otlar · II',botany:'Otlar · I',catalogue2:'Nesneler · II',catalogue:'Nesneler · I',
  dry:'İlk kuru kum',wet:'İlk ıslak kum',full:'İlk kumul otu'
};
const photos=readdirSync(refs).filter(f=>/\.jpg$/i.test(f)).map(f=>[f.slice(0,-4),pathToFileURL(join(refs,f)).href]);
const variants={},movies={},metrics={};
const mb=n=>n/1048576;
for(const [id,title] of Object.entries(names)){
  const dir=join(root,id);
  if(!existsSync(join(dir,'shots')))continue;
  const files=readdirSync(dir),maybe=f=>files.includes(f+'.json')?read(join(dir,f+'.json')):null;
  const g=maybe('generation'),audit=maybe('audit'),timing=maybe('timing'),probe=maybe('probe');
  const shots=readdirSync(join(dir,'shots')).filter(f=>f.endsWith('.jpg')).map(f=>f.slice(0,-4));
  const frames={},hashes=new Map(shots.map(key=>[key,digest(readFileSync(join(dir,'shots',key+'.jpg')))]));
  for(const f of files.filter(f=>/^(shots|sample.*)\.json$/.test(f))){
    const shot=read(join(dir,f));
    assert.equal(shot.resourceErrors,0);
    assert.deepEqual(shot.errors,[]);
    assert.equal(shot.proof.isWebGPUBackend,true);
    for(const row of shot.shots){
      if(row.hash!==hashes.get(row.id))continue;
      frames[row.id]=row.perf?[row.perf.drawCalls,row.perf.triangles,row.gpu.instances]:null;
    }
  }
  for(const key of shots)assert.ok(key in frames,'Missing capture metadata for '+id+'/'+key);
  const baseline=id==='E'?read(join(root,'../littoral-6qMoyu/E/generation.json')).scenes[0].generationMs:g?.original;
  const group=id.startsWith('island')?'island':id.startsWith('catalogue')?'catalogue':id.startsWith('botany')?'botany':'coast';
  const poses=maybe('cameras').scenes.Coast.poses;
  variants[id]={title,group,poses:Object.fromEntries(poses.map(p=>[p.id,[p.position,p.target]])),shots,counts:g?.counts??{},total:g?.total??0,models:g?.models,views:audit?.views,
    frames,ms:g?.ms,original:baseline,cells:g?.cells,meshes:g?.meshCount};
  const clips=files.filter(f=>f.endsWith('.mp4'));
  for(const name of clips)(movies[name.slice(0,-4)]??={})[id]=id+'/'+name;
  for(const [key,run] of Object.entries({walk:timing,flight:timing,strandline:probe,grassEye:probe})){
    const sample=run?.probes?.[key]??run?.[key];
    if(!sample)continue;
    const m=run.memory;
    (metrics[key]??={})[id]=[sample.frameMs.mean,sample.frameMs.p95,sample.frameMs.p99,sample.renderSubmitMs.mean,
      sample.gpuMs.mean,sample.drawCalls.median,mb(m.peakBytes),mb(m.textureBytes)];
  }
  const crossing=maybe('crossing')?.crossing;
  if(crossing){
    const window=crossing.slice(1).filter(p=>Math.abs(p.z+128)<2);
    variants[id].crossing={frames:stats(window.map(p=>p.ms)),stream:stats(window.map(p=>p.stream.ms)),pending:Math.max(...window.map(p=>p.stream.pending))};
  }
}
for(const k of ['flight','walk']){
  const file='../littoral-6qMoyu/E/Coast-'+k+'.mp4';
  if(existsSync(join(root,file)))(movies[k]??={}).E=file;
}
const corrected={};
for(const [id,title] of Object.entries({middleContact2:'5.1 Orta',fullContact2:'5.2 Tam',ecoContact2:'Ekonomik',islandFullContact2:'Island L'})){
  const audit=join(root,id,'audit.json');
  if(!existsSync(audit))continue;
  const result=read(audit);
  assert.equal(result.tilted,0);
  for(const model of Object.values(result.models))for(const c of model.contacts)assert.equal(c.floating+c.buried,0);
  corrected[id]=title;
}
const data={variants,photos,metrics,movies,corrected};
writeFileSync(join(root,'comparison.json'),JSON.stringify(data,null,2));
const html=readFileSync(new URL('naturalBeachReport.html',import.meta.url),'utf8');
writeFileSync(join(root,'index.html'),html.replace('/*DATA*/',()=>JSON.stringify(data).replaceAll('<','\\u003c')));
console.log('Review',Object.keys(variants).length,Object.keys(movies));
