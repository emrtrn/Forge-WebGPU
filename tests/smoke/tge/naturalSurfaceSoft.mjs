// node tests/smoke/tge/naturalSurfaceSoft.mjs <surface-dir>
// A quieter alternative to the embossed pebbles in C and the coarse grain in D.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";

const root=resolve(process.argv[2]);
const spec=JSON.parse(await readFile(join(root,"D.json")));
await mkdir(join(root,"soft"));
await writeFile(join(root,"E.json"),JSON.stringify({...spec,source:"soft",periods:[3.8,3.3,5.4]}),{flag:"wx"});
for(const [index,name] of ["meadow","earth","rock"].entries()){
  const source=["LT_Meadow_BC.webp","LT_Earth_BC.webp","T_Rock_Basalt_D.png"][index];
  const orig=await sharp(join("content/packs/starter/starter-content/Textures",source))
    .removeAlpha().resize(1024,1024,{kernel:"nearest"}).raw().toBuffer();
  for(const slot of spec.maps){
    const file=name+"-"+slot+".png";
    const image=sharp(join(root,"grain",file));
    const dest=join(root,"soft",file);
    if(slot==="roughnessTexture"){
      await image.resize(512).greyscale().png().toFile(dest);
      continue;
    }
    const normal=slot==="normalTexture", size=normal?512:1024;
    const data=await image.resize(size).raw().toBuffer();
    if(normal){
      const factor=[.69,.52,.47][index];
      let sum=0;
      for(let i=0;i<data.length;i+=3){
        const x=(data[i]/127.5-1)*factor,y=(data[i+1]/127.5-1)*factor;
        const z=data[i+2]/127.5-1, scale=1/Math.hypot(x,y,z);
        sum+=1-(z*scale)**2;
        for(const [j,v] of [x,y,z].entries()) data[i+j]=Math.round((v*scale+1)*127.5);
      }
      console.log(name,"RMS tangent",Math.sqrt(sum/(size*size)));
    }else{
      const blend=[.24,.15,0][index];
      for(let i=0;i<data.length;i++) data[i]=Math.round(data[i]*(1-blend)+orig[i]*blend);
    }
    await sharp(data,{raw:{width:size,height:size,channels:3}}).png().toFile(dest);
  }
}
