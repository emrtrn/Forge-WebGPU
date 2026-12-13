import { check } from "./naturalContact.mjs";
import { inspect } from "./naturalCoverStats.mjs";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { loadCoast, sampler } from "./naturalCoastSections.mjs";
const [root,...ids]=process.argv.slice(2);
const exposure={};
for(const id of ids){
  const dir=join(root,id), world=loadCoast(dir);
  const coast=world.def.geology.coast && sampler(world);
  const contact=check(dir,"Coast");
  exposure[id]=contact.shallowExposure;
  const near=coast && world.def.geology.formations.filter(f=>coast.distance(...f.center)<65).length;
  const plants=await inspect(dir,"Coast");
  await writeFile(join(dir,"checks.json"),JSON.stringify({contact,near,plants},null,2));
}
await writeFile(join(root,"exposure.json"),JSON.stringify(exposure,null,2));
