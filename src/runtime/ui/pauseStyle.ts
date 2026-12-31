export const pauseStyle = `
.forge-pause {
  --accent: #dbff71;
  --rule: #ffffff32;
  box-sizing: border-box;
  position:fixed; inset:0; width:100%; max-width:none; height:100%; max-height:none;
  padding:0; margin:0; border:0; overflow:auto; color:#f9fbf5;
  background:linear-gradient(95deg, #08181bfa 0%, #08181be8 21%, #08181b93 46%, #08181b22 76%),
             linear-gradient(0deg,#07131775,transparent 40%);
  font: 500 clamp(16px,1.2vw,22px)/1.35 "Segoe UI", system-ui, sans-serif;
  user-select:none; color-scheme:dark;
}
.forge-pause::backdrop {background:#07151944;backdrop-filter:blur(5px) saturate(.76)}
.forge-pause [hidden] {display:none!important}
.forge-pause .pause-wrap {
  display:grid; grid-template-rows:auto 1fr auto; align-items:center; gap:2.4em;
  box-sizing:border-box; min-height:100%; width:min(32em,100%);
  padding:clamp(24px,7vh,96px) 0; margin-left:clamp(24px,8vw,180px);
  max-width:calc(100% - clamp(48px,16vw,360px));
}
.forge-pause header,.forge-pause footer {display:flex; align-items:center; gap:1em}
.forge-pause header {color:var(--accent); font-weight:750; letter-spacing:.2em; font-size:.8em}
.forge-pause header i {width:.32em;height:1.1em;transform:skew(-12deg);background:currentColor;box-shadow:.58em 0 currentColor;margin-right:.4em}
.forge-pause header b {height:1px;flex:1;background:linear-gradient(90deg,#dbff7188,transparent)}
.forge-pause h1 {font-weight:750; font-size:clamp(2.15rem,5.8vw,6.4rem);line-height:1.1;letter-spacing:-.055em;margin:0 0 .58em;white-space:nowrap}
.forge-pause section {width:min(100%,22em)}
.forge-pause button {
  border:0; border-radius:4px; box-sizing:border-box; background:#122428a8; color:inherit;
  width:100%;display:flex;align-items:center;gap:.85em;cursor:pointer;font:inherit;font-weight:600;
  padding:.88em 1.05em;text-align:left;transition:background .15s,color .15s,transform .15s;
}
.forge-pause button:disabled {opacity:.6;cursor:default}
.forge-pause button:enabled:is(:hover,:focus-visible) {transform:translateX(4px)}
.forge-pause button:not([data-act=resume]):enabled:is(:hover,:focus-visible) {background:#344747}
.forge-pause :focus-visible {outline:2px solid var(--accent);outline-offset:3px}
.forge-pause button[data-act=resume] {background:var(--accent);color:#101d1b;font-weight:750}
.forge-pause button[data-act=resume]:hover {background:#e6ff9e}
.forge-pause button[data-act=resume] svg {fill:currentColor}
.forge-pause button[data-act=audio] svg:last-child,.forge-pause small {margin-left:auto}
.forge-pause small {font-size:.78em;font-weight:500;color:#d0dfdf}
.forge-pause svg {width:1.1em;height:1.1em;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linejoin:round;stroke-linecap:round}
.forge-pause nav,.forge-pause .pause-settings {display:grid;gap:.6em}
.forge-pause footer {font-size:.78em;color:#dbe4e2}
.forge-pause kbd {border:1px solid #ffffff75;border-radius:4px;padding:.2em .6em;font:600 1em system-ui}
.forge-pause .pause-video,.forge-pause .pause-mix {background:#0b1d20df;padding:1.2em;border-radius:6px}
.forge-pause .pause-label,.forge-pause p {font-size:.8em;color:#c5d5d3}
.forge-pause p {margin:1em 0 1.5em}
.forge-pause .pause-cycle {display:flex;align-items:center;justify-content:space-between;margin:.8em 0}
.forge-pause .pause-cycle button {width:auto;padding:.7em;background:#314245}
.forge-pause .pause-cycle button:enabled:is(:hover,:focus-visible) {background:var(--accent);color:#142221;transform:none}
.forge-pause [data-act=prev] svg {transform:rotate(180deg)}
.forge-pause strong {font-size:1.4em}
.forge-pause .pause-meter {height:5px;background:linear-gradient(to right,var(--accent) calc(var(--steps)*25%),#ffffff38 0);mask:repeating-linear-gradient(90deg,black 0 calc(25% - 4px),transparent 0 25%)}
.forge-pause [data-act=reset] {font-size:.85em;background:#263a3d}
.forge-pause label {display:block;font-size:.9em}
.forge-pause label+label {margin-top:1em}
.forge-pause output {float:right;color:var(--accent)}
.forge-pause input {display:block;width:100%;margin:.6em 0;accent-color:var(--accent);cursor:pointer}
@media(max-width:760px) {
  .forge-pause {background:#091a1fde}
  .forge-pause .pause-wrap {max-width:calc(100% - 40px);margin:auto;width:23em}
}
@media(max-height:620px) {
  .forge-pause .pause-wrap {padding-block:14px;gap:1em}
  .forge-pause h1 {font-size:2.4em;margin-bottom:.4em}
}
@media(prefers-reduced-motion:no-preference) {
  .forge-pause[open] section {animation:forgePauseIn .22s ease-out}
  @keyframes forgePauseIn {from{opacity:0;transform:translateX(-12px)}to{opacity:1;transform:none}}
}
`;
