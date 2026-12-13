// Offline, periodic texture generation for temporary Hills projects. No material or renderer writes.
// node tests/smoke/tge/naturalSurfaceMaps.mjs <surface-dir> B1
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";

const root=resolve(process.argv[2]);
const periods=JSON.parse(await readFile(join(root,process.argv[3],"generation.json"))).spec;
assert.equal(periods.length,3);
const save=(name,data)=>writeFile(join(root,name+".json"),JSON.stringify(data),{flag:"wx"});
const maps=["normalTexture","roughnessTexture"];
await save("C",{periods,source:"relief",maps});
await save("D",{periods,source:"grain",maps:[...maps,"baseColorTexture"]});
for(const dir of ["relief","grain"]) await mkdir(join(root,dir));
let seed=91;
function random(){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0;
  return seed/4294967296;
}
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const byte=v=>Math.round(clamp(v,0,255));
const files=["LT_Meadow_BC.webp","LT_Earth_BC.webp","T_Rock_Basalt_D.png"];
for(const [index,name] of ["meadow","earth","rock"].entries()){
  const meadow=index===0, earth=index===1;
  const size=1024, count=size*size;
  const at=(x,y)=>(y&1023)*size+(x&1023);
  const rgb=await sharp(join("content/packs/starter/starter-content/Textures",files[index]))
    .removeAlpha().raw().toBuffer();
  const edge=Math.sqrt(rgb.length/3);
  const field=fn=>Float32Array.from({length:count},(_,i)=>fn(i,i%size,i>>10));
  const channel=c=>field((_,x,y)=>{
    const u=(x+.5)*edge/size-.5,v=(y+.5)*edge/size-.5;
    const a=Math.floor(u),b=Math.floor(v);
    const px=(i,j)=>rgb[3*((j&(edge-1))*edge+(i&(edge-1)))+c];
    const row=j=>px(a,j)*(1-u+a)+px(a+1,j)*(u-a);
    return row(b)*(1-v+b)+row(b+1)*(v-b);
  });
  const channels=[0,1,2].map(channel);
  const luma=field(i=>.28*channels[0][i]+.58*channels[1][i]+.14*channels[2][i]);
  // Symmetric low-pass filters with periodic boundaries. Retain the old colour in C.
  function blur(src,r){
    let tmp=src;
    for(const stride of [1,size]){
      const dest=new Float32Array(count);
      for(let row=0;row<size;row++){
        const ix=x=>row*(stride===1?size:1)+(x&1023)*stride;
        let sum=0;
        for(let x=-r;x<=r;x++) sum+=tmp[ix(x)];
        for(let x=0;x<size;x++){
          dest[ix(x)]=sum/(2*r+1);
          sum+=tmp[ix(x+r+1)]-tmp[ix(x-r)];
        }
      }
      tmp=dest;
    }
    return tmp;
  }
  const soft=blur(luma,1),mid=blur(luma,6),broad=blur(luma,30);
  const base=field(i=>(soft[i]-mid[i])*.075+(mid[i]-broad[i])*.05);
  const noise=field(()=>random()+random()+random()-1.5);
  const grit=blur(noise,1), patch=blur(blur(noise,8),6);
  const coverage=field(i=>clamp(.48+patch[i]*13+(mid[i]-broad[i])*.023,0,1));
  const rough=field(i=>clamp([.935,.885,.81][index]-(soft[i]-broad[i])*.0025+grit[i]*.07,.69,.95));
  async function write(dir,slot,bytes,n){
    await sharp(bytes,{raw:{width:size,height:size,channels:n}}).png().toFile(join(root,dir,name+"-"+slot+".png"));
  }
  async function relief(dir,height,amount){
    const normal=Buffer.alloc(count*3), r=Buffer.alloc(count);
    let rms=0;
    for(let i=0;i<count;i++){
      const x=i%size,y=i>>10;
      const dx=(height[at(x-1,y)]-height[at(x+1,y)])*.5;
      // Positive tangent V runs toward decreasing image rows on flipY materials.
      const dy=(height[at(x,y+1)]-height[at(x,y-1)])*.5;
      const scale=Math.min(amount,.46/Math.max(.0001,Math.hypot(dx,dy)));
      const nz=1/Math.hypot(1,dx*scale,dy*scale);
      rms+=1-nz*nz;
      normal[i*3]=byte(127.5*(1+dx*scale*nz));
      normal[i*3+1]=byte(127.5*(1+dy*scale*nz));
      normal[i*3+2]=byte(127.5*(1+nz));
      r[i]=byte(255*rough[i]/.95);
    }
    console.log(name,dir,"RMS tangent",Math.sqrt(rms/count));
    await write(dir,"normalTexture",normal,3);
    await write(dir,"roughnessTexture",r,1);
  }
  await relief("relief",base,[.8,.58,.55][index]);
  // High-frequency mineral grains, soil and fibrous litter. Reduce large repeated
  // patches, preserve local hue. Scatter in metres and wrap strokes across seams.
  const height=field(i=>base[i]*.72+grit[i]*.55+noise[i]*.12);
  const color=channels.map((values,c)=>field(i=>{
    const grain=grit[i]*32+noise[i]*11+(soft[i]-mid[i])*.65;
    const soil=meadow?(1-coverage[i])*[14,-11,-1][c]:0;
    return values[i]-(broad[i]-[119,137,80][index])*.72+grain+soil+[[-7,-6,5],[-9,-10,-8],[8,7,5]][index][c];
  }));
  if(meadow || earth){
    const px=size/periods[index];
    for(let j=0;j<(meadow?39000:2200);j++){
      const x=random()*size,y=random()*size,k=at(x|0,y|0);
      if(random()>(meadow ? .28+.7*coverage[k] : .48)) continue;
      const angle=6.28*random(),u=Math.cos(angle),v=Math.sin(angle);
      const length=(.016+.09*random()**2)*px, bend=length*(random()-.5)*.42;
      const width=(.0011+.0022*random())*px;
      const dry=!meadow || random()>.44+.45*coverage[k];
      const tint=dry?[171,145,86]:[103,124,46];
      const tone=.56+.68*random();
      for(let a=0;a<length;a+=.85){
        const t=a/length,offset=bend*t*(1-t)*4;
        const cx=x+a*u-offset*v,cy=y+a*v+offset*u;
        const radius=width*(1-.82*t);
        for(let b=-2;b<=2;b++) for(let c=-2;c<=2;c++){
          const xx=Math.round(cx)+b,yy=Math.round(cy)+c;
          const alpha=.72*clamp(radius+.55-Math.hypot(cx-xx,cy-yy),0,1);
          if(!alpha) continue;
          const i=at(xx,yy);
          for(let q=0;q<3;q++) color[q][i]+=(tint[q]*tone-color[q][i])*alpha;
          height[i]+=(.5-height[i])*alpha;
          rough[i]+=(.91-rough[i])*alpha;
        }
      }
    }
  }
  const packed=Buffer.alloc(count*3);
  for(let i=0;i<count;i++) for(let c=0;c<3;c++) packed[3*i+c]=byte(color[c][i]);
  await write("grain","baseColorTexture",packed,3);
  await relief("grain",height,.8);
}
