import fs from 'node:fs';
import {createServer} from 'vite';
import path from 'node:path';
// Keep automatic project caches and journals out of the asset library.
const cache=path.resolve(import.meta.dirname,'../../../../.forge-cache');
fs.mkdirSync(cache,{recursive:true});
const project=fs.mkdtempSync(path.join(cache,'anatolian-curtains-'));
fs.cpSync(path.join(import.meta.dirname,'project'),project,{recursive:true});
process.env.FORGE_PROJECT_ROOT=project;
const server=await createServer({
  plugins:[{
    name:"anatolian-curtains-preview", enforce:"pre",
    load(id){
      if(id.endsWith("/src/render/materials/interiorWindow.ts"))return fs.readFileSync(import.meta.dirname+"/curtain.ts","utf8");
    },
    transformIndexHtml(){
      return [{tag:'script',children:`
        const params=new URLSearchParams(location.search);
        if(params.has('hour')){
          const h=Number(params.get('hour'));
          if(h>=0 && h<24){
            const timer=setInterval(()=>{
              if(window.__forgeDev && document.querySelector('canvas[data-forge-ready="1"]')){
                window.__forgeDev.setHour(h);
                clearInterval(timer);
              }
            },50);
          }
        }
      `}];
    }
  }],
  server:{host:"127.0.0.1",port:5731,strictPort:true,watch:null,hmr:false}
});
await server.listen();
console.log("http://127.0.0.1:5731/?level=content/levels/Windows&view=Cephe");
