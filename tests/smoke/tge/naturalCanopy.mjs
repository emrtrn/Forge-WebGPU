// Top-down coverage of the actual LOD0 tree geometry. Rasterize each
// prototype once, then union its rotated, scaled instances on the world grid.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer/decoder";

await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({"meshopt.decoder":MeshoptDecoder});

async function silhouette(file) {
  const nodes=(await io.read(file)).getRoot().listNodes();
  assert.equal(nodes.length,1);
  const [node]=nodes;
  assert.deepEqual(node.getRotation(),[0,0,0,1]);
  const [tx,,tz]=node.getTranslation(), [sx,,sz]=node.getScale();
  const perMetre=16, size=512, mask=new Uint8Array(size*size);
  for(const p of node.getMesh().listPrimitives()) {
    assert.equal(p.getMode(),4);
    const pos=p.getAttribute("POSITION"), indices=p.getIndices(), index=i=>indices.getScalar(i);
    const points=Array.from({length:pos.getCount()},(_,i)=>{
      const [x,,z]=pos.getElement(i,[]);
      return [size/2+(tx+sx*x)*perMetre,size/2+(tz+sz*z)*perMetre];
    });
    for(let i=0;i<indices.getCount();i+=3) {
      const [a,b]=points[index(i)], [c,d]=points[index(i+1)], [e,f]=points[index(i+2)];
      const det=(c-a)*(f-b)-(d-b)*(e-a);
      if(!det) continue;
      for(let z=Math.floor(Math.min(b,d,f));z<Math.max(b,d,f);z++)
        for(let x=Math.floor(Math.min(a,c,e));x<Math.max(a,c,e);x++) {
          const u=((x+.5-a)*(f-b)-(z+.5-b)*(e-a))/det;
          const v=((z+.5-b)*(c-a)-(x+.5-a)*(d-b))/det;
          if(u>=0 && v>=0 && u+v<=1) mask[z*size+x]=1;
        }
    }
  }
  return (x,z)=>mask[Math.floor(size/2+z*perMetre)*size+Math.floor(size/2+x*perMetre)];
}

const cache=new Map(), files=new Map();
export function treeCover(pack) {
  if(!files.size) for(const path of readdirSync(pack,{recursive:true})) {
    if(path.endsWith(".glb.meta.json")) files.set(JSON.parse(readFileSync(join(pack,path))).id,join(pack,path.slice(0,-10)));
  }
  const width=4096, mask=new Uint8Array(width*width);
  return {
    async load(type) {
      if(!cache.has(type.mesh)) cache.set(type.mesh,await silhouette(files.get(type.mesh)));
    },
    add(type,m,i) {
      assert.ok(!type.alignToNormal && !m[i+1] && !m[i+9]);
      const test=cache.get(type.mesh);
      const scale=Math.hypot(m[i],m[i+2]), r=(type.radius+1)*scale;
      const cx=m[i+12], cz=m[i+14];
      const c=m[i]/scale**2, s=m[i+8]/scale**2;
      for(let j=Math.max(-2048,Math.floor((cz-r)*4));j<Math.min(2048,(cz+r)*4);j++)
        for(let k=Math.max(-2048,Math.floor((cx-r)*4));k<Math.min(2048,(cx+r)*4);k++){
          const x=(k+.5)/4-cx, z=(j+.5)/4-cz;
          if(test(c*x-s*z,s*x+c*z)) mask[(j+2048)*width+k+2048]=1;
        }
    },
    fraction:()=>mask.reduce((a,b)=>a+b)/mask.length,
  };
}
