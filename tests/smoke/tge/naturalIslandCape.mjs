// Sheltered Bay only. Preserve the inlet and the opposite sandy bank.
import { briefToWorld, briefWorldBounds } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { createClearance } from "../../../src/engine/worldbuilder/geologyLandforms.ts";
import { smoothstep as ease, unit } from "../../../src/engine/worldbuilder/geologyLandformMath.ts";
import { formationSeat, footprintEvery } from "../../../src/engine/worldbuilder/geologyFormationGeometry.ts";
import { gradientNoise } from "../../../src/engine/worldbuilder/noise.ts";

const mix=(a,b,t)=>a+(b-a)*t;
export function cape(profile,log) {
  let anchor;
  const spur=log.id==="L", broken=log.id==="K" || spur;
  return {
    shape(brief,ground,geology) {
      const {headland}=brief.terrain.island;
      const [cx,cz]=briefToWorld(brief,headland.center);
      const {ocean:base,...land}=ground,seed=geology.seed;
      const clear=createClearance(brief,land,briefWorldBounds(brief));
      const {radius,height:peak}=headland;
      const angle=(seed/2**32)*Math.PI*2;
      const dx=Math.cos(angle),dz=Math.sin(angle);
      const sample=(x,z)=>{
        const u=x-cx,v=z-cz,r=Math.hypot(u,v)/radius;
        const mask=ease((1.13-r)/.58)*ease(clear(x,z)/20);
        const a=dx*u+dz*v,b=dz*u-dx*v;
        const rib=gradientNoise(a/24,b/77,seed+71);
        const fissure=gradientNoise(a/8,b/29,seed+219);
        const mass=unit(.49+rib+.35*fissure);
        return {mask,mass,rib,fissure};
      };
      function distance(x,z) {
        const d=base.distance(x,z);
        if(Math.abs(d)>40) return d;
        const {mask,rib,fissure}=sample(x,z);
        return d+mask*(spur?5+19*rib+3*fissure:3+13*rib+4*fissure)*ease((40-Math.abs(d))/19);
      }
      function height(x,z) {
        const original=ground.height(x,z);
        const {mask,mass,rib,fissure}=sample(x,z);
        if(!mask) return original;
        const d=distance(x,z);
        const toe=1.1+10*(1-mass)**2;
        const q=(d-toe)/(6+3*(1-mass));
        const ledge=(.84+.57*rib+.45*fissure)*ease(d/2.5);
        const rise=peak*(.16+.46*mass);
        const shelf=ledge+.06*d+rise*(.73*ease(q)+.27*ease((q-1.15)/.58));
        const depth=-d,bench=5+mass*10;
        const floor=-(.12*depth+.68*ease(depth/3)+(1.8+mass)*ease((depth-bench)/8));
        if(broken) {
          // Cut a sloping cap with two sets of joints. The face meets the
          // upland directly, instead of a uniform shelf around the old cone.
          const a=dx*(x-cx)+dz*(z-cz), b=dz*(x-cx)-dx*(z-cz);
          const fracture=Math.abs(gradientNoise(a/16,b/46,seed+32));
          const flank=unit(.47+.52*gradientNoise(a/63,b/88,seed+61)+.48*rib);
          const top=peak*(.32+.68*flank+.15*fissure+.08*fracture);
          const foot=1+14*(1-flank)**2+4*fracture;
          const wall=Math.max(0,d-foot)*(2.9+2.8*mass);
          const apron=.075*Math.max(0,d)+ledge;
          const cap=top+Math.max(d-12,0)*.12+1.6*rib;
          let y=d<0?floor:apron+Math.min(wall,cap);
          if(spur && d>=0) {
            // Inclined resistant beds alternate with broad eroded saddles.
            // Move the break in slope independently of the instantaneous lip.
            const joint=gradientNoise(a/43,b/103,seed+17);
            const resistant=ease(.56+1.1*joint+.31*rib);
            const bench=2+12*(1-resistant)**2;
            const inland=base.distance(x,z);
            const scarp=unit((.64*inland+.36*d-bench)/(9+10*(1-resistant)));
            const shoulder=peak*(.2+.44*resistant+.25*flank+.07*fissure);
            const upper=peak*(.72+.3*flank+.24*joint+.06*rib);
            const low=apron+shoulder*(.73*ease(scarp)+.27*ease((scarp-.72)/.28));
            y=mix(low,upper,ease((inland-23)/35))*ease(d/4);
          }
          const weight=mask*(d<0?ease((58+d)/24):ease((86-d)/56));
          return original+(y+base.surfaceLevel-original)*weight;
        }
        const target=d<0?floor:shelf;
        const t=mask*(d<0?ease((54+d)/26):ease((46-d)/24));
        return original+(target+base.surfaceLevel-original)*t;
      }
      const ocean={...base,distance,headlandWeight(x,z) {
        return Math.max(base.headlandWeight(x,z),ease(sample(x,z).mask*1.7));
      }};
      const coastRockMask=(x,z)=>{
        const {mask,mass}=sample(x,z);
        const d=distance(x,z);
        return mask*ease((d+25)/15)*ease(((broken?14:24)+10*mass-d)/13);
      };
      anchor=(modules,h)=>{
        const previous=modules.length;
        const keep=modules.filter(m=>!sample(...m.center).mask);
        modules.splice(0,modules.length,...keep);
        const {length,height,depth}=profile.formations.outcrop;
        const sites=[];
        let index=Math.max(0,...modules.filter(m=>m.kind==="outcrop").map(m=>+m.formation.split("-")[1]));
        for(let x=cx-radius;x<=cx+radius;x+=2) for(let z=cz-radius;z<=cz+radius;z+=2) {
          const {mask,mass}=sample(x,z);
          if(mask<.48 || mass<(broken?.55:.31)) continue;
          const d=distance(x,z);
          if(d< -5 || d>6) continue;
          const yaw=Math.atan2(distance(x-4,z)-distance(x+4,z),distance(x,z-4)-distance(x,z+4));
          const m={kind:"outcrop",model:"outcrop",length,height,depth,center:[x,z],yaw,
            coastal:{role:d<0?"horn":"bluff",sea:base.surfaceLevel}};
          if(!footprintEvery(m,([x,z])=>clear(x,z)>2)) continue;
          const seat=formationSeat(m,h);
          if(!seat?.fits(seat.top)) continue;
          sites.push({m,score:mass+.19*gradientNoise(x/18,z/18,seed+99)-.08*Math.abs(d+1)});
        }
        const accepted=[];
        for(const {m,score} of sites.sort((a,b)=>b.score-a.score)) {
          if(broken && m.coastal.role==="horn" && score<.62) continue;
          if(accepted.some(([x,z])=>Math.hypot(x-m.center[0],z-m.center[1])<8)) continue;
          accepted.push(m.center);
          const formation="outcrop-"+(++index);
          modules.push({...m,formation,id:"geo-"+formation+"-1"});
        }
        Object.assign(log,{removed:previous-keep.length,accepted});
      };
      return {...ground,height,ocean,coastRockMask};
    },
    orient(modules,h) { anchor(modules,h); }
  };
}

// Paired cameras for the 1203 island. World coordinates are capture data only.
export function islandCameras() {
  const poses=[
    ["island",[-468,712,-624],[-10,0,1]],
    ["mouth",[-180,151,-281],[-255,6,77]],
    ["tip",[-472,38,-154],[-344,15,45]],
    ["inlet",[-164,17,-25],[-308,12,17]],
    ["side",[-206,7,61],[-302,12,-2]],
    ["toe",[-347,1.4,-68],[-303,5,-8]],
    ["outer",[-483,13,132],[-360,11,62]],
    ["floor",[-321,-1,-41],[-316,0,-12]],
  ].map(([id,position,target])=>({id,position,target}));
  return {eye:1.65,fov:44,scenes:{Coast:{poses}}};
}
