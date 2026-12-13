import { sampler } from "./naturalCoastSections.mjs";
export function coastCameras(plan,old,build) {
  const scene=plan.scenes.Coast,shore=sampler(build);
  const eye=plan.eye;
  const ground=(x,z)=>build.sampleHeight(x,z);
  const poses=structuredClone(scene.poses);
  const relative=(p,walk=false)=>{
    const [x,y,z]=p.position;
    const u=x+shore.at(z).shift-old.at(z).shift;
    const dy=walk?ground(u,z)+eye-y:0;
    const move=([a,b,c])=>[a+u-x,b+dy,c];
    return {...p,position:move(p.position),target:move(p.target)};
  };
  const walkers=["ledge","cove","beach","start","half","end"];
  for(const p of scene.poses) poses.push({...relative(p,walkers.includes(p.id)),id:p.id+"-local"});
  // The paired views use the same orientation, translating the rig as a unit.
  const extras=[
    ["world",[-790,690,-260],[0,0,0]],
    ["aerial",[-465,138,-464],[-236,2,-15]],
    ["face",[-416,12,-342],[-296,8,-342]],
    ["side",[-345,9,-266],[-309,8,-354]],
    ["inlet",[-406,105,-62],[-257,0,-63]],
    ["cape",[-181,52,-47],[-307,1,-108]],
    ["shelf",[-380,11,-225],[-315,1,-191]],
    ["water",[-365,.95,-169],[-306,3,-197]],
    ["deep",[-348,-1.35,-200],[-306,-.25,-184]],
    ["shallows",[-283,-.52,-69],[-235,-.24,-62]],
    ["back",[-209,14,-478],[-291,1,-438]],
    ["dune",[-227,0,-478],[-297,0,-442],true],
    ["pocket",[-243,0,-98],[-250,0,-42],true],
    ["strand",[-258,0,-480],[-282,0,-415],true],
    ["ridge",[-129,68,256],[-274,1,147]],
  ];
  for(const [id,position,target,walk] of extras) {
    const p={id,position,target};
    if(walk) {
      const z=position[2];
      position[0]=old.shore(z,id==="dune"?48:id==="pocket"?7:23)[0];
      const h=ground(...shore.shore(z,old.distance(position[0],z)))+eye;
      position[1]=h;
      target[1]=h-(id==="dune"?5:1.2);
    }
    poses.push(walk?relative(p,true):p);
  }
  for(const p of poses) {
    const [x,y,z]=p.position;
    p.below=ground(x,z)>y;
  }
  const frames=scene.frames.map(p=>relative(p,true));
  return {...plan,scenes:{Coast:{...scene,poses,frames}}};
}
