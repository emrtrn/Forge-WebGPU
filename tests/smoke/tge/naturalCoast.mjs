// Sandy coast comparison. Use existing beach/cove records so reopened levels,
// foliage jobs, placement and paint all read the same shore. No new schema.
import { createCoastSampler } from "../../../src/engine/terrain/coastSampler.ts";
import { smoothstep as ease, unit } from "../../../src/engine/worldbuilder/geologyLandformMath.ts";
import { briefWorldBounds } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { createClearance } from "../../../src/engine/worldbuilder/geologyLandforms.ts";
import { gradientNoise } from "../../../src/engine/worldbuilder/noise.ts";
import { terrainTileLayerWeight } from "../../../src/engine/terrain/terrainTypes.ts";

const mix=(a,b,t)=>a+(b-a)*t;
const bump=t=>Math.max(0,1-t*t)**2;
const ramp=(x,a,b)=>ease((x-a)/(b-a));

export function naturalCoast(variant,profile,log) {
  let sample;
  const clustered=variant==="E";
  return {
    shape(brief,ground,geology) {
      if(!geology.coast || geology.selection.generatorVersion!==5) return ground;
      const {ocean:base,...land}=ground;
      const c=geology.coast, seed=geology.seed, sea=base.surfaceLevel;
      const old=createCoastSampler(brief.seed,structuredClone(c),geology.offset);
      const {frame}=old;
      const clear=createClearance(brief,land,briefWorldBounds(brief));
      const mouths=ground.courses.filter(k=>k.water.outlet==="ocean").map(k=>frame.along(...k.points.at(-1)));
      const wide=variant==="C";
      const n=(s,length,key)=>gradientNoise(s/length,1.39,seed+key);
      // Preserve protected outlets. The surviving indent is a depositional arc,
      // with no rocky horns, cliff faces or platform placements anywhere on Coast.
      c.segments=c.segments.map(({kind,from,to,indent})=>{
        if(kind!=="cove") return {kind:"beach",from,to};
        const fixed=mouths.some(s=>s>from-100 && s<to+100);
        return {kind,from,to,horn:0,indent:fixed?indent:Math.max(15,indent*(wide?.48:clustered?.59:.73))};
      });
      if(clustered) for(const [i,b] of c.segments.entries()) {
        if(b.kind!=="cove" || mouths.some(s=>s>b.from-120 && s<b.to+120)) continue;
        const a=c.segments[i-1],z=c.segments[i+1];
        b.from=a.to=b.from-Math.min(31,(a.to-a.from)*.22);
        b.to=z.from=b.to+Math.min(54,(z.to-z.from)*.34);
      }
      const shore=createCoastSampler(brief.seed,c,geology.offset);
      const bays=c.segments.filter(p=>p.kind==="cove");
      sample=(x,z)=>{
        const d=shore.distance(x,z);
        if(d< -85 || d>200) return {d,safe:0};
        const s=frame.along(x,z);
        let safe=1;
        for(const m of mouths) safe=Math.min(safe,ramp(Math.abs(s-m),65,130));
        if(brief.water.length||brief.settlements.length||brief.roads.nodes.length||brief.landmarks.length)
          safe*=ramp(clear(x,z),0,28);
        const bay=bays.reduce((w,b)=>Math.max(w,bump((s-(b.from+b.to)/2)/(.72*(b.to-b.from)))),0);
        const fetch=unit(.54+n(s,112,1)+.41*n(s,51,2));
        const exposure=fetch*(1-.68*bay);
        const width=clustered?mix(21+40*fetch,14+13*fetch,bay)
          :mix((wide?39:23)+(wide?21:37)*fetch,14+9*fetch,bay);
        const grain=gradientNoise((s-.58*d)/16,d/22,seed+11);
        const wind=n(s+.32*d,31,6)+.45*grain;
        const ridge=width+(clustered?9:5)*wind;
        const drift=unit(.53+wind);
        return {d,safe,bay,exposure,ridge,drift,grain,fetch,width,s};
      };
      function height(x,z) {
        const h=ground.height(x,z);
        const {d,safe,bay,exposure,ridge,drift,grain,width,s,fetch}=sample(x,z);
        if(!safe) return h;
        const join=d<0?ramp(-d,36,85):ramp(d,92+18*fetch,200);
        let y;
        if(d<0) {
          const a=-d;
          y=-(.034+.028*exposure-.011*bay)*a-.36*ramp(a,11,32)
             +.26*exposure*bump((a-17-3*grain)/7);
        } else {
          // Swash ramp, dry backshore, interrupted primary and secondary ridges.
          const berm=.35+.39*(1-exposure)+.28*bay;
          const sand=.019*d+berm*(1-Math.exp(-d/(5+4*exposure)));
          const crest=ridge-(wide?1:4);
          const dune=(wide?.6:1.65)*(.28+drift)*bump((d-crest)/(5+.08*width));
          const lee=.38*bump((d-crest-10)/8);
          const secondary=(wide?.35:1.12)*(.73+grain)*bump((d-width-14-6*n(s,37,13))/11);
          const back=(3.6+4.6*fetch+1.8*bay)*ramp(d,width+6,width+49+24*exposure);
          if(clustered) {
            // Discontinuous oblique dune groups. The secondary ridge fills only
            // some of the gaps and its landward face is shorter than its nose.
            const lobe=(offset,scale,key)=>{
              const arc=n(s,scale,key);
              const along=unit(.5+arc*1.7);
              const delta=d-width-offset-arc*10-4*n(s,13,key+4);
              return along*bump(delta/(delta<0?10+3*along:5+3*along));
            };
            const ridges=1.85*lobe(-6,32,51)+1.16*lobe(4,20,65)+1.44*lobe(15,49,78);
            const basin=.38*bump((d-width-5)/10);
            y=sand+back*(.82+.3*n(s,60,84))+(ridges-basin+.27*grain)*ramp(d,5,17);
          } else y=sand+dune+secondary-lee+back+.19*grain*ramp(d,6,24);
        }
        return mix(h,sea+y,safe*(1-join));
      }
      const ocean={...base,distance:shore.distance,headlandWeight(x,z) {
        const {d,ridge,safe,grain,drift}=sample(x,z);
        if(!safe) return base.headlandWeight(x,z);
        return mix(base.headlandWeight(x,z),clustered?ramp(d+6*grain,ridge-11,ridge+11)*(.54+.46*drift)+ramp(d,ridge+8,ridge+18)*(.46-.46*drift):ramp(d,ridge-9,ridge+12),safe);
      }};
      return {...ground,height,ocean,coastRockMask:()=>0};
    },
    orient(modules) {
      if(!sample) return;
      const keep=modules.filter(m=>!m.coastal);
      log.removed=modules.length-keep.length;
      modules.splice(0,modules.length,...keep);
    },
    paint(def,tiles,write) {
      if(!sample) return;
      const index=id=>def.layers.findIndex(l=>l.id===id);
      const rock=index("rock"),open=index("meadow"),sand=index("seabed");
      if(Math.min(rock,open,sand)<0) throw Error("Expected meadow coast");
      for(const t of tiles.values()) for(let i=0;i<t.size*t.size;i++) {
        const x=def.origin[0]+(t.x*def.tileQuads+i%t.size)*def.spacing;
        const z=def.origin[2]+(t.z*def.tileQuads+Math.floor(i/t.size))*def.spacing;
        const {d,ridge,safe}=sample(x,z);
        if(!safe || d>82) continue;
        const w=def.layers.map((_,l)=>terrainTileLayerWeight(t,l,i));
        const transfer=w[rock]*safe*(1-ramp(d,65,82));
        if(!transfer) continue;
        const grass=ramp(d,ridge-7,ridge+8);
        w[rock]-=transfer;
        w[open]+=transfer*grass;
        w[sand]+=transfer*(1-grass);
        write(t,i,w);
      }
    }
  };
}
