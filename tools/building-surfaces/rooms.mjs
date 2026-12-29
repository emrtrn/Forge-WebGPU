// Original PB6 sample art. Run from the repository root with node tools/building-surfaces/rooms.mjs.
// Each of the 8 x 4 cells has a 16 px extruded gutter for the first four mips.
import sharp from "sharp";
import { readFile, writeFile } from "node:fs/promises";
import { encodeRgbaKtx2 } from "../procgen/ktx2.ts";

const pack = "content/packs/anatolian-town", atlas = "ast_abf22911fe914a0f8a4647a1488ca052";
const trim = "ast_83f753adc29f461d911cfbeea8246f6c";
const json = (file, obj) => writeFile(file, JSON.stringify(obj, null, 2) + "\n");
const repeat = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");
const rect = (x, y, w, h, color, r = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"/>`;
const circle = (x,y,r,c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const path = (d, c) => `<path d="${d}" fill="${c}"/>`;
const wood = "#58382b", dark = "#312827", ivory = "#f2e6d0";
const palettes = [
  ["#e3d3b8", "#49675d", "#c27744", "#926041"],
  ["#d1d7ce", "#364e66", "#c39954", "#875444"],
  ["#d6b09a", "#864739", "#d8b583", "#684831"],
  ["#c2c4ae", "#4b7370", "#bc6041", "#715b45"],
];
const gradient = (id, a, b) => `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
function cell(k, j) {
  const [wall, cloth, accent, oak] = palettes[j];
  const defs = `<defs>${gradient("wall", wall, "#8d7763")}${gradient("seat", cloth, dark)}${gradient("wood", oak, wood)}
  <radialGradient id="shade"><stop offset=".28" stop-color="#170f09" stop-opacity="0"/><stop offset="1" stop-color="#170f09" stop-opacity=".47"/></radialGradient>
  <linearGradient id="fold" x2="1" y2="0"><stop stop-color="#241813"/><stop offset=".45" stop-color="${cloth}"/><stop offset=".67" stop-color="${wall}"/><stop offset="1" stop-color="${cloth}"/></linearGradient></defs>`;
  const picture = (x,y,w,h) => rect(x+1,y+2,w,h,"#695441")+rect(x,y,w,h,wood)+rect(x+2,y+2,w-4,h-4,ivory)
    +rect(x+4,y+4,w-8,h-8,"#859ca0")+circle(x+w*.64,y+h*.33,h*.105,"#ffd890")
    +path(`M${x+4} ${y+h*.66} l${w*.25} ${-h*.28} l${w*.26} ${h*.29} L${x+w-4} ${y+h*.54} V${y+h-4} H${x+4}Z`,cloth);
  const plant = (x,y,s) => `<g transform="translate(${x} ${y}) scale(${s})">` +
    repeat(19, i => `<g transform="rotate(${(i*53)%108-54}) scale(${0.7+(i%4)*0.1} ${0.62+((i*17)%11)*0.06})">
      <path d="M0 1 Q-1 -22 2 -34" stroke="#526138" stroke-width=".7" fill="none"/>
      <path d="M1 -27 Q-9 -32 1 -56 Q10 -42 1 -27" fill="${["#263e2a","#557345","#6e8a49","#345130"][i%4]}"/>
      <path d="M1 -28 Q-1 -39 1 -53 Q0 -40 4 -34Z" fill="#b2ac65" opacity=".42"/></g>`)
    +path("M-12 -2 H12 L8 18 H-8Z",oak)+rect(-13,-2,26,4,accent)+"</g>";
  const shelf = (x,y,w,h,n) => rect(x,y,w,h,dark)+repeat(n,b=>{
    const v=y+(b+1)*h/n-4;
    return repeat(Math.floor((w-6)/5),i=> {
      const height=(h/n-9)*(0.55+((i*13+b*19)%31)/70);
      return rect(x+3+i*5,v-height,4.6,height,[oak,accent,ivory,cloth,"#684138","#b1a38a"][(i*7+b*3+i*b)%6]) + rect(x+3+i*5,v-height+3,4,1,"#ccb897");
    })+rect(x,v,w,4,oak);
  })+rect(x-2,y-4,w+4,5,oak)+rect(x,y,3,h,wood)+rect(x+w-3,y,3,h,wood);
  const hanging = (x,h) => rect(x,0,1,h,dark)+circle(x,h+9,6,"#ffe6a7")+path(`M${x-14} ${h+10} l7 -12 h14 l7 12z`,accent);
  let art = "";
  if (k < 2) {
    art = rect(0,0,224,224,"url(#wall)")+rect(0,0,224,10,ivory)+rect(0,11,224,2,oak)
      +rect(0,201,224,23,"url(#wood)")+rect(0,200,224,3,accent);
    if (j===3) art+=shelf(9,68,204,148,5);
    else if(k===1) {
      art+=rect(0,153,224,5,oak)+rect(0,159,224,2,wall);
      if(j===0) art+=shelf(47,48,68,149,5);
      if(j===1) art+=rect(81,32,85,169,oak)+rect(85,37,77,164,wood)+rect(90,42,67,65,oak)+rect(90,116,67,79,oak)+circle(151,124,3,ivory);
      if(j===2) art+=circle(97,71,25,wood)+circle(97,71,22,ivory)+path("M83 66L97 71L103 52L99 73Z",dark)+circle(97,71,2,accent);
    }
    else if(j===1) art+=repeat(5,i=>rect(6+43*i,20,41,70,cloth,2)+rect(9+43*i,23,35,62,"#637c83",2)+circle(38+i*43,79,2,ivory))
      +rect(0,126,224,7,wood)+rect(0,133,224,68,cloth)+repeat(6,i=>rect(3+i*37,136,34,62,"#61777b")+rect(13+i*37,142,13,2,ivory));
    else art+=picture(78,46,58,66)+rect(45,129,130,3,wood)+rect(155,106,7,22,cloth)+rect(162,102,6,26,accent)+rect(47,117,12,12,ivory,3);
    art+=rect(0,0,224,224,"url(#shade)");
  }
  if(k===2) art=rect(0,0,224,224,oak)+repeat(14,i=>rect(i*16,0,1,224,wood)+repeat(4,m=>rect(i*16,m*65+(i%3)*16,16,1,wood)))
    +rect(28,36,168,128,cloth)+rect(32,40,160,120,accent)+rect(37,45,150,110,cloth)+repeat(9,i=>circle(55+i%3*57,60+Math.floor(i/3)*40,8,accent))+rect(0,0,224,224,"url(#shade)");
  if(k===3) art=rect(0,0,224,224,ivory)+rect(0,0,224,224,"url(#shade)")+repeat(4,i=>circle(i%2?187:37,i<2?52:169,5,wall)+circle(i%2?187:37,i<2?52:169,3,"#ffefcb"));
  if(k===4) {
    if(j===0) art=shelf(5,48,57,173,5)+rect(97,131,102,89,"url(#wood)")+rect(94,129,108,5,oak)+rect(107,76,76,51,dark)+rect(110,79,70,45,"#30383a")+rect(142,127,7,4,wood);
    if(j===1) art=plant(35,108,0.95)+rect(133,97,27,31,ivory,5)+rect(130,96,33,4,wood);
    if(j===2) art=rect(40,115,152,104,wood,8)+rect(44,121,144,80,cloth,6)+rect(47,138,59,38,ivory,9)+rect(112,138,63,38,ivory,9)+rect(36,163,160,54,accent,6);
    if(j===3) art=rect(9,123,207,98,"url(#wood)")+rect(5,117,215,9,ivory)+rect(152,91,33,26,dark,3)+plant(40,101,0.8);
    art+=hanging([166,87,58,123][j],44);
  }
  if(k===5) {
    if(j===0) art=rect(45,161,124,54,wood,4)+rect(44,131,128,58,"url(#seat)",9)+rect(39,149,13,56,cloth,6)+rect(165,149,13,56,cloth,6)
      +rect(48,168,121,18,cloth,5)+rect(53,140,27,26,accent,5)+rect(135,140,23,26,wall,5)+plant(198,188,1.38);
    if(j===1) art=rect(35,140,159,7,oak)+rect(41,147,6,77,wood)+rect(181,147,6,77,wood)+plant(120,124,.85)
      +repeat(2,i=>rect(56+i*82,132,32,92,wood,4)+rect(59+i*82,136,26,31,cloth,2));
    if(j===2) art=plant(35,176,1.32)+rect(152,157,40,67,"url(#wood)")+rect(170,115,2,42,wood)+path("M157 121 L163 95 H179 L185 121Z",ivory)+rect(163,154,16,3,oak);
    if(j===3) art=shelf(10,143,124,81,3)+plant(182,185,1.9);
  }
  if(k===6) {
    const w=[29,45,19,63][j];
    art=repeat(2,i=>`<g transform="translate(${224*i} 0) scale(${1-2*i} 1)">`+repeat(6,m=> {
      const x=w*m/6;
      return path(`M${x} 0 h${w/6+.5} Q${x*.5} 105 ${x+w/6+1} 224 h${-w/6-1} Q${x*.5-w/6} 110 ${x} 0`, "url(#fold)");
    })+"</g>");
  }
  if(k===7) art=`<g opacity="${0.14+0.075*j}">`+rect(0,0,224,224,"#e2dad1")+repeat(19,i=>rect(12*i,0,3,224,ivory))+"</g>"
    +`<g opacity=".56">`+repeat(22,i=>path(`M${i*10} 185 q5 17 10 0 q-5 23 -10 0`,ivory)+circle(i*10+5,188,1.6,ivory))+rect(0,184,224,1,ivory)+rect(0,199,224,1,ivory)+"</g>";
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="224" height="224">${defs}${art}</svg>`);
}
const layers=[];
for(let j=0;j<4;j++) for(let k=0;k<8;k++){
  const input=await sharp(cell(k,j),{density:216}).resize(224,224).extend({top:16,left:16,right:16,bottom:16,extendWith:"copy"}).png().toBuffer();
  layers.push({input,left:k*256,top:j*256});
}
const file = pack+"/textures/T_Interiors.ktx2";
const rgba = await sharp({create:{width:2048,height:1024,channels:4,background:"#00000000"}}).composite(layers).raw().toBuffer();
// The room shader addresses rows from the top, independently of the trim's flipY.
await writeFile(file, await encodeRgbaKtx2(2048, 1024, new Uint8Array(rgba), {srgb:true}));
await json(file+".meta.json", {schema:"forge.assetMeta/1",id:atlas,type:"forge.texture@2",license:"LicenseRef-forge-project",
  source:{origin:"Original procedural interiors generated by tools/building-surfaces/rooms.mjs",author:"",url:""},import:{anisotropy:1,mipmaps:true}});
const material = JSON.parse(await readFile(pack+"/styles/M_BuildingTrim.material.json","utf8"));
await json(pack+"/styles/M_InteriorTrim.material.json", {...material, id:trim, interiorAtlas:atlas});
