/* Interactive Bubble Map — map engine.
 * Draws the canvas (SVG), handles editing, Explore navigation, import/export and
 * local saving. React renders the interface once; this module wires it up and
 * drives the canvas directly for smooth dragging and animation.
 * No backend and no third-party services: everything runs in the browser.
 */
import { kvGet, kvSet, assetGet, assetPut, assetDel, assetKeys } from '../lib/storage';
import { preparePhoto } from '../lib/images';
import { exportProjectZip, importProjectZip, projectData, blobToDataUrl, dataUrlToBlob } from '../lib/projectZip';
import { downloadFile, inClaude, claudeUse } from '../lib/platform';
import { kvDel } from '../lib/storage';
import { getMapRepository, newMapId, type MapMeta, type MapPreview } from '../lib/mapStore';
import { getShareBackend, parseViewHash, shareUrl, newShareId, newShareKey, seal, unseal } from '../lib/share';

/** A photo attached to a concept. The bytes live in the asset store under the same id. */
type NodeImage={id:string;caption:string};
/** A concept. `color` is only used when `colorOverride` is true; otherwise the
 *  node takes its hierarchy level's colour from `settings.levelColors`. */
type MapNode={id:string;label:string;x:number;y:number;r:number;color:string;colorOverride:boolean;description:string;images:NodeImage[]};
type MapEdge={id:string;from:string;to:string;type:'hier'|'assoc'};
type MapRef={id:string;name:string;x:number;y:number;w:number;h:number;base:number;opacity:number;locked:boolean};
type MapSettings={levelColors:string[]};
type MapData={title:string;nodes:MapNode[];edges:MapEdge[];refs:MapRef[];settings:MapSettings};
type View={x:number;y:number;k:number};
type Box={x0:number;y0:number;x1:number;y1:number};
type NodeState={x:number;y:number;r:number;op:number;sc:number};

let started=false;
export function startBubbleMap():void{
if(started)return;started=true;

const $=(sel:string):any=>document.querySelector(sel),$$=(sel:string):any[]=>[...document.querySelectorAll(sel)];
const BLUE='#2563eb',GREY='#8b93a1',ORANGE='#f08a24',DEFAULT_LEVELS=[BLUE,GREY,ORANGE,'#f5a35c'];
const PALETTE=[['Blue',BLUE],['Grey',GREY],['Orange',ORANGE],['Navy','#1e3a8a'],['Teal','#0d9488'],['Rose','#db2777'],['Graphite','#374151']];
const FONT="Inter, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const LEGACY_KEY='interactive-bubble-map/v1',FALLBACK_KEY='interactive-bubble-map/v2-fallback';
const REDUCE=matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEFS=`<filter id="sh" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#0f1e45" flood-opacity=".17"/></filter><marker id="ar" viewBox="0 0 10 10" refX="8.6" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 1L9 5L0 9z" fill="#b3bbc8"/></marker><marker id="arS" viewBox="0 0 10 10" refX="8.6" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 1L9 5L0 9z" fill="${BLUE}"/></marker>`;

const svg=$('#cv'),world=$('#world'),L=$('#L'),R=$('#R'),stage=$('#stage'),ed=$('#ed');
$('#defs').innerHTML=DEFS;

let S:MapData={title:'',nodes:[],edges:[],refs:[],settings:{levelColors:[...DEFAULT_LEVELS]}},IMG:Record<string,string>={},viewer=false,ready=false;
const PHOTOS=new Map<string,Blob>(),PURL=new Map<string,string>(),dirtyAssets=new Set<string>();
let DEPTH=new Map<string,number>();
let mode:'edit'|'explore'='edit',tool='select',linkType:'hier'|'assoc'='hier',connectFrom:string|null=null,busy=false,edId:string|null=null,typing=false;
let sel:{nodes:Set<string>;edge:string|null;ref:string|null}={nodes:new Set(),edge:null,ref:null};
let view:View={x:0,y:0,k:1};
const H:{undo:string[];redo:string[]}={undo:[],redo:[]};
const X:{focus:string|null;stack:(string|null)[]}={focus:null,stack:[]};
let XS:Map<string,NodeState>=new Map(),xRaf=0;

const uid=()=>'n'+Math.random().toString(36).slice(2,10);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const r1=v=>Math.round(v*10)/10;
const byId=(id:string):MapNode|undefined=>S.nodes.find(n=>n.id===id);
const refById=(id:string|null):MapRef|undefined=>S.refs.find(r=>r.id===id);
const kidsOf=(id:string):string[]=>S.edges.filter(e=>e.type==='hier'&&e.from===id).map(e=>e.to);
const parentsOf=(id:string):string[]=>S.edges.filter(e=>e.type==='hier'&&e.to===id).map(e=>e.from);
/** Hierarchy level of every node: 0 = main concept (no parent), 1 = first-level subtopic, … */
function depthMap(nodes:MapNode[]=S.nodes,edges:MapEdge[]=S.edges){
  const kids=new Map<string,string[]>(),hasP=new Set<string>();
  edges.forEach(e=>{if(e.type!=='hier')return;if(!kids.has(e.from))kids.set(e.from,[]);kids.get(e.from).push(e.to);hasP.add(e.to)});
  const d=new Map<string,number>(),q:string[]=[];
  nodes.forEach(n=>{if(!hasP.has(n.id)){d.set(n.id,0);q.push(n.id)}});
  for(let i=0;i<q.length;i++){const id=q[i];for(const c of kids.get(id)||[])if(!d.has(c)){d.set(c,d.get(id)+1);q.push(c)}}
  nodes.forEach(n=>{if(!d.has(n.id))d.set(n.id,0)});return d}
const levelColor=(d:number,lv:string[]=S.settings.levelColors)=>lv[Math.min(d,lv.length-1)]||GREY;
/** The colour a node is drawn with: its own override, or its level's colour. */
const col=(n:MapNode)=>n.colorOverride?n.color:levelColor(DEPTH.get(n.id)??0);
const refreshDepth=()=>{DEPTH=depthMap()};
function photoURL(id:string){let u=PURL.get(id);if(u)return u;const b=PHOTOS.get(id);if(!b)return'';u=URL.createObjectURL(b);PURL.set(id,u);return u}
function markAsset(id:string){dirtyAssets.add(id)}

/* ---------- colour helpers ---------- */
function hexRgb(h){h=String(h).replace('#','');if(h.length===3)h=[...h].map(c=>c+c).join('');const v=parseInt(h.slice(0,6),16)||0;return[v>>16&255,v>>8&255,v&255]}
function shade(h,f=-.16){const[r,g,b]=hexRgb(h);const m=c=>Math.round(clamp(f<0?c*(1+f):c+(255-c)*f,0,255)).toString(16).padStart(2,'0');return'#'+m(r)+m(g)+m(b)}
function isLight(h){const[r,g,b]=hexRgb(h);return(.299*r+.587*g+.114*b)/255>.76}
const NAMED={blue:BLUE,grey:GREY,gray:GREY,orange:ORANGE,navy:'#1e3a8a',teal:'#0d9488',red:'#dc2626',green:'#16a34a',purple:'#7c3aed',pink:'#db2777',yellow:'#eab308',black:'#111827',white:'#ffffff'};
function toHex(c){if(!c)return null;c=String(c).trim().toLowerCase();if(NAMED[c])return NAMED[c];
  if(/^#[0-9a-f]{3}$/.test(c))return'#'+[...c.slice(1)].map(x=>x+x).join('');
  if(/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(c))return c.slice(0,7);
  const m=c.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,\/]+([\d.]+%?))?/);
  if(m){if(m[4]!==undefined&&parseFloat(m[4])===0)return null;return'#'+[m[1],m[2],m[3]].map(v=>Math.round(+v).toString(16).padStart(2,'0')).join('')}
  return null}

/* ---------- sample map ---------- */
function sample(){
  const nodes=[],edges=[],ids={};
  const add=(label,x,y,r,color)=>{const id=uid();nodes.push({id,label,x:Math.round(x),y:Math.round(y),r,color,colorOverride:false,description:SAMPLE_TEXT[label]||'',images:[]});ids[label]=id;return id};
  const root=add('STORIES',0,0,86,BLUE);
  const sec:[string,string[]][]=[['Writing',['Vocative Address','Pathetic']],['Human Science',['Lived Experience','Analysis of Themes']],['Punctum',['Wonder']],['Concreteness',['Embodiment']],['Examples',[]],['Singularity',['Openness']],['Existential Phenomenology',['Phenomenality','Depth']]];
  sec.forEach(([s,kids],i)=>{
    const a=-Math.PI/2+i*2*Math.PI/sec.length;
    const id=add(s,Math.cos(a)*300,Math.sin(a)*235,s.length>14?64:56,GREY);
    edges.push({id:uid(),from:root,to:id,type:'hier'});
    kids.forEach((k,j)=>{const b=a+(kids.length>1?(j-(kids.length-1)/2)*.34:0);
      const kid=add(k,Math.cos(b)*540,Math.sin(b)*420,Math.max(46,...k.split(' ').map(w=>w.length*3.9)),ORANGE);
      edges.push({id:uid(),from:id,to:kid,type:'hier'})});
  });
  [['Lived Experience','Wonder'],['Embodiment','Examples'],['Openness','Phenomenality'],['Vocative Address','Depth']].forEach(([a,b])=>edges.push({id:uid(),from:ids[a],to:ids[b],type:'assoc'}));
  return{title:'Stories — a phenomenology map',nodes,edges,refs:[],settings:{levelColors:[...DEFAULT_LEVELS]}};
}
const SAMPLE_TEXT:Record<string,string>={
  'STORIES':'Stories let us study lived experience in concrete detail. In phenomenological writing, an anecdote or example brings a moment of experience close to the reader, so that its meaning can be reflected on rather than simply explained.',
  'Writing':'Writing is the research method itself, not just the report at the end. Drafting and rewriting are how the meaning of an experience is found.',
  'Human Science':'Human science studies meaning as people live it, through description and interpretation rather than measurement.',
  'Punctum':'Roland Barthes’ term for the detail in a photograph that pierces the viewer. In a story, it is the moment that touches the reader personally.',
  'Concreteness':'Good phenomenological text stays close to particular situations — a specific place, gesture or moment — rather than abstractions.',
  'Examples':'Examples make the general visible through the particular. A well-chosen example shows what an experience is like.',
  'Singularity':'Each experience is unique. Phenomenology attends to what is singular while still asking what it shows about human experience.',
  'Existential Phenomenology':'The tradition of Heidegger, Merleau-Ponty and Sartre, which studies human existence as it is lived: in a body, in time, with others and in the world.'};

/* ---------- validation & storage ---------- */
function isAnc(a:string,b:string,edges:MapEdge[],skip?:string){/* is a an ancestor of b? */const seen=new Set();const st=[b];
  while(st.length){const c=st.pop();if(c===a)return true;if(seen.has(c))continue;seen.add(c);
    for(const e of edges)if(e.type==='hier'&&e.to===c&&e.id!==skip)st.push(e.from)}return false}
/** Validates map data from any source. `external`: image data lives in the asset store (keep reference ids). */
function clean(m,img:Record<string,string>={},external=false){
  if(!m||typeof m!=='object'||!Array.isArray(m.nodes))return null;
  const ids=new Set(),nodes=[],remap={};
  for(const n of m.nodes){if(!n||!isFinite(+n.x)||!isFinite(+n.y))continue;
    let id=String(n.id??uid());if(ids.has(id))id=uid();remap[String(n.id)]=id;ids.add(id);
    const images=(Array.isArray(n.images)?n.images:[]).filter(im=>im&&/^[\w-]{1,64}$/.test(String(im.id))).map(im=>({id:String(im.id),caption:String(im.caption??'').slice(0,500)}));
    nodes.push({id,label:String(n.label??n.title??'').slice(0,240),x:+n.x,y:+n.y,r:clamp(+(n.r??n.size)||46,14,240),color:toHex(n.color)||GREY,
      colorOverride:typeof n.colorOverride==='boolean'?n.colorOverride:null,description:String(n.description??'').slice(0,20000),images})}
  const seen=new Set(),edges=[];
  for(const e of Array.isArray(m.edges)?m.edges:[]){if(!e)continue;const f=remap[String(e.from)]||String(e.from),t=remap[String(e.to)]||String(e.to);
    if(!ids.has(f)||!ids.has(t)||f===t)continue;const k=[f,t].sort().join('|');if(seen.has(k))continue;
    const eid=typeof e.id==='string'&&/^[\w-]{1,64}$/.test(e.id)&&!edges.some(x=>x.id===e.id)?e.id:uid();
    const ne={id:eid,from:f,to:t,type:e.type==='assoc'?'assoc':'hier'};
    if(ne.type==='hier'&&isAnc(t,f,edges))continue;seen.add(k);edges.push(ne)}
  const refs=[],im={};
  for(const r of Array.isArray(m.refs)?m.refs:[]){if(!r)continue;const src=img[r.id]||r.href;
    const okSrc=typeof src==='string'&&/^data:image\/(png|jpe?g|webp|gif|svg\+xml)[;,]/i.test(src);
    if(!okSrc&&!(external&&/^[\w-]{1,64}$/.test(String(r.id))))continue;
    if(![r.x,r.y,r.w,r.h].every(v=>isFinite(+v))||+r.w<=0||+r.h<=0)continue;
    const id=(external||/^[\w-]{1,64}$/.test(String(r.id)))&&!refs.some(x=>x.id===String(r.id))?String(r.id):uid();refs.push({id,name:String(r.name||'Reference').slice(0,160),x:+r.x,y:+r.y,w:+r.w,h:+r.h,base:+r.base||+r.w,opacity:clamp(+r.opacity||.9,.05,1),locked:!!r.locked});if(okSrc)im[id]=src}
  const lvIn=m.settings&&Array.isArray(m.settings.levelColors)?m.settings.levelColors.map(toHex).filter(Boolean).slice(0,12):[];
  const levelColors=lvIn.length?lvIn:[...DEFAULT_LEVELS];
  /* Maps saved before level colours existed: a node whose colour already matches
     its level's default keeps following the level; any other colour becomes an override. */
  const dm=depthMap(nodes,edges);
  nodes.forEach(n=>{if(n.colorOverride===null)n.colorOverride=n.color!==levelColor(dm.get(n.id),levelColors)});
  return{map:{title:String(m.title||'Untitled map').slice(0,140),nodes,edges,refs,settings:{levelColors}},img:im};
}
let saveT,warned=false,storageOK=true;
const REPO=getMapRepository();
let currentId:string|null=null,curCreated=Date.now();
function save(){if(viewer||!ready||!currentId)return;clearTimeout(saveT);saveT=setTimeout(saveNow,250)}
async function flushSave(){clearTimeout(saveT);if(ready&&currentId)await saveNow()}
/** Small drawing of the map for its home-page card. */
function mapPreview():MapPreview{refreshDepth();const ns=S.nodes.slice(0,120),ix=new Map(ns.map((n,i)=>[n.id,i]));
  return{n:ns.map(n=>[Math.round(n.x),Math.round(n.y),Math.round(n.r),col(n)]),e:S.edges.filter(e=>ix.has(e.from)&&ix.has(e.to)).slice(0,200).map(e=>[ix.get(e.from),ix.get(e.to)])}}
/** Saves the open map (and any new photos) through the map repository. */
async function saveNow(){
  if(viewer||!ready||!currentId)return;
  if(storageOK){try{
      for(const id of [...dirtyAssets]){const v=PHOTOS.get(id)??IMG[id];if(v)await assetPut(id,v);dirtyAssets.delete(id)}
      await REPO.save({id:currentId,title:S.title||'Untitled map',createdAt:curCreated,updatedAt:Date.now(),nodeCount:S.nodes.length,preview:mapPreview()},S);
      return}catch(e){storageOK=false}}
  try{localStorage.setItem(FALLBACK_KEY,JSON.stringify({v:2,map:S}))}catch(e){}
  if(!warned){warned=true;toast('This browser is blocking storage, so only this map can be kept and photos can’t be saved. Use Export → Project (ZIP) to keep your work.',7000)}}
function photoIds(m:MapData=S){const out=new Set<string>();m.nodes.forEach(n=>n.images.forEach(im=>out.add(im.id)));return out}
async function loadAssets(){
  if(!storageOK)return;
  for(const id of [...S.refs.map(r=>r.id),...photoIds()]){if(IMG[id]||PHOTOS.has(id))continue;
    try{const v=await assetGet(id);if(typeof v==='string')IMG[id]=v;else if(v instanceof Blob)PHOTOS.set(id,v)}catch(e){}}}
/** Removes stored photos that no saved map uses any more. */
async function gcAssets(){if(!storageOK)return;try{
  const want=new Set<string>();
  for(const m of await REPO.list()){const d=await REPO.load(m.id);if(!d)continue;(d.refs||[]).forEach(r=>want.add(String(r.id)));(d.nodes||[]).forEach(n=>(n.images||[]).forEach(im=>want.add(String(im.id))))}
  if(currentId)[...S.refs.map(r=>r.id),...photoIds()].forEach(id=>want.add(id));
  dirtyAssets.forEach(id=>want.add(id));
  for(const k of await assetKeys())if(!want.has(k))await assetDel(k)}catch(e){}}
/** First run of this version: the single map saved by earlier versions becomes the first
 *  map in the list (with its share link); a brand-new visitor gets the sample map. */
async function initStore(){
  let list:MapMeta[]=[];
  try{list=await REPO.list()}catch(e){storageOK=false;return}
  if(list.length)return;
  let m:any=null;
  try{const p:any=await kvGet('project');if(p&&p.map)m=clean(p.map,{},true);if(m){S=m.map;await loadAssets()}}catch(e){}
  if(!m)for(const key of [FALLBACK_KEY,LEGACY_KEY]){try{const raw=localStorage.getItem(key);if(!raw)continue;const d=JSON.parse(raw);m=clean(d.map,d.img||{});
    if(m){S=m.map;Object.assign(IMG,m.img);S.refs.forEach(r=>markAsset(r.id));break}}catch(e){}}
  if(!m)S=sample();
  const id=newMapId();currentId=id;ready=true;curCreated=Date.now();await saveNow();ready=false;currentId=null;
  try{const sh=await kvGet('share');if(sh){await kvSet('share:'+id,sh);await kvDel('share')}}catch(e){}
  try{await kvDel('project')}catch(e){}}

/* ---------- history ---------- */
const snap=()=>JSON.stringify(S);
function pushHistory(){H.undo.push(snap());if(H.undo.length>120)H.undo.shift();H.redo=[]}
function once(){if(!typing){pushHistory();typing=true}}
function restore(s){S=JSON.parse(s);sel.nodes=new Set([...sel.nodes].filter(byId));if(sel.edge&&!S.edges.some(e=>e.id===sel.edge))sel.edge=null;if(sel.ref&&!refById(sel.ref))sel.ref=null;connectFrom=null;render();save()}
function doUndo(){if(!H.undo.length||mode!=='edit')return;cancelEditor();H.redo.push(snap());restore(H.undo.pop());toast('Undone')}
function doRedo(){if(!H.redo.length||mode!=='edit')return;cancelEditor();H.undo.push(snap());restore(H.redo.pop());toast('Redone')}

/* ---------- label layout ---------- */
function layoutLabel(n){
  const paras=String(n.label||'').split('\n').map(p=>p.split(/\s+/).filter(Boolean));
  const longest=Math.max(1,...paras.flat().map(w=>w.length));
  let fs=Math.min(n.r*.28,n.r*1.62/(longest*.58),28),ls;
  for(;;){const max=Math.max(2,Math.floor(n.r*1.55/(fs*.56)));ls=[];
    paras.forEach(ws=>{let c='';ws.forEach(w=>{if(!c)c=w;else if((c+' '+w).length<=max)c+=' '+w;else{ls.push(c);c=w}});if(c)ls.push(c)});
    if(ls.length*fs*1.18<=n.r*1.45||fs<=8)break;fs-=.5}
  return{fs:Math.max(fs,8),ls}}

/* ---------- rendering ---------- */
function nodeHTML(n,o:any={}){
  const c=col(n),{fs,ls}=layoutLabel(n),lh=fs*1.18,y0=-(ls.length-1)*lh/2,ink=isLight(c)?'#1f2937':'#ffffff';
  let deco='';
  if(o.focus)deco+=`<circle r="${n.r+18}" fill="${BLUE}" opacity=".08"/><circle r="${n.r+7}" fill="none" stroke="${BLUE}" stroke-width="3"/>`;
  if(o.sel)deco+=`<circle r="${n.r+6}" fill="none" stroke="${BLUE}" stroke-width="2.5"/>`;
  if(o.pending)deco+=`<circle class="pulse" r="${n.r+8}" fill="none" stroke="${ORANGE}" stroke-width="3"/>`;
  const t=ls.map((s,i)=>`<tspan x="0" y="${r1(y0+i*lh)}">${esc(s)}</tspan>`).join('');
  let badge='';
  if(o.badge){const b=r1(n.r*.72);badge=`<g transform="translate(${b} ${b})"><circle r="12" fill="#fff" stroke="${c}" stroke-width="1.5"/><text text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="600" fill="${isLight(c)?'#1f2937':shade(c,-.12)}" font-family="${FONT}">${esc(o.badge)}</text></g>`}
  const cls=['node',o.appear&&'appear',o.dim&&'dim',o.focus&&'focus'].filter(Boolean).join(' ');
  const st=o.appear?` style="--dx:${r1(o.appear.dx)}px;--dy:${r1(o.appear.dy)}px;--d:${o.appear.d}ms"`:'';
  const sc=o.sc!=null&&o.sc!==1?` scale(${o.sc.toFixed(3)})`:'',op=o.op!=null&&o.op<1?` opacity="${o.op.toFixed(3)}"`:'';
  return`<g class="${cls}" data-id="${esc(n.id)}" transform="translate(${r1(n.x)} ${r1(n.y)})${sc}"${op}${st}><g class="nb">${deco}<circle class="body" r="${n.r}" fill="${c}" stroke="${shade(c)}" stroke-width="1" filter="url(#sh)"/><text text-anchor="middle" dominant-baseline="central" fill="${ink}" font-size="${r1(fs)}" font-weight="${n.r>=70?600:500}" font-family="${FONT}">${t}</text>${badge}</g></g>`}
function edgeHTML(e,o:any={},get=byId){
  const a=get(e.from),b=get(e.to);if(!a||!b)return'';
  const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);if(d<a.r+b.r+4)return'';
  const ux=dx/d,uy=dy/d,h=e.type==='hier';
  const x1=r1(a.x+ux*(a.r+2)),y1=r1(a.y+uy*(a.r+2)),x2=r1(b.x-ux*(b.r+3)),y2=r1(b.y-uy*(b.r+3));
  const col=o.sel?BLUE:h?'#b3bbc8':'#a2abb9';
  const line=`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${o.sel?2.6:h?2:1.6}" stroke-linecap="round"${h?` marker-end="url(#${o.sel?'arS':'ar'})"`:' stroke-dasharray="6 5"'}/>`;
  const hit=o.plain?'':`<line class="hit" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="transparent" stroke-width="16"/>`;
  return`<g class="edge${o.appear?' appear':''}${o.dim?' dim':''}" data-edge="${esc(e.id)}"${o.op!=null&&o.op<1?` opacity="${o.op.toFixed(3)}"`:''}>${hit}${line}</g>`}

function visible(){return mode==='explore'?new Set(XS.keys()):null}
function renderGraph(){
  refreshDepth();
  if(mode==='explore'){renderExplore();return}
  let out='';
  for(const e of S.edges)out+=edgeHTML(e,{sel:sel.edge===e.id});
  for(const n of S.nodes)out+=nodeHTML(n,{sel:sel.nodes.has(n.id),pending:connectFrom===n.id});
  L.innerHTML=out;posAddHandle()}
function xNode(id){const n=byId(id),s=XS.get(id);return n&&s?{...n,x:s.x,y:s.y,r:s.r*(s.sc||1)}:null}
function renderExplore(){
  refreshDepth();let out='';
  for(const e of S.edges){const a=XS.get(e.from),b=XS.get(e.to);if(!a||!b)continue;const op=Math.min(a.op,b.op);if(op<.03)continue;out+=edgeHTML(e,{op},xNode)}
  const ids=[...XS.keys()].sort((a,b)=>(+(a===X.focus))-(+(b===X.focus)));
  for(const id of ids){const s=XS.get(id),n=byId(id);if(!n||s.op<.03)continue;const k=kidsOf(id).length;
    out+=nodeHTML({...n,x:s.x,y:s.y,r:s.r},{focus:id===X.focus,badge:k&&id!==X.focus?'+'+k:'',op:s.op,sc:s.sc})}
  L.innerHTML=out;posAddHandle()}
let refKey='';
function renderRefs(){
  const k=JSON.stringify([S.refs,sel.ref,mode]);if(k===refKey)return;refKey=k;
  R.innerHTML=mode==='explore'?'':S.refs.map(r=>{const on=sel.ref===r.id;
    return`<g class="ref${r.locked?' locked':''}" data-ref="${esc(r.id)}" transform="translate(${r1(r.x)} ${r1(r.y)})"><image href="${esc(IMG[r.id]||'')}" width="${r1(r.w)}" height="${r1(r.h)}" opacity="${r.opacity}" preserveAspectRatio="none"/><rect width="${r1(r.w)}" height="${r1(r.h)}" fill="none" stroke="${on?BLUE:'#c9d0db'}" stroke-width="${on?2:1}" vector-effect="non-scaling-stroke"${on?'':' stroke-dasharray="5 4"'}/><text y="-10" font-size="${r1(clamp(r.w/45,12,40))}" fill="#98a2b3" font-family="${FONT}">Reference · ${esc(r.name)}${r.locked?' (locked)':''}</text></g>`}).join('')}
function render(){renderRefs();renderGraph();renderPanel();renderChrome();renderColors()}

/* ---------- panel ---------- */
$('#pSw').innerHTML=PALETTE.map(([n,c])=>`<button data-c="${c}" style="background:${c}" title="${n}" aria-label="${n}"></button>`).join('')+`<label class="cust" title="Custom colour"><input type="color" id="pCustom" aria-label="Custom colour"></label>`;
function renderPanel(){
  const ns=[...sel.nodes].map(byId).filter(Boolean);
  const show=mode==='edit'&&(ns.length||sel.edge||sel.ref);
  $('#panel').hidden=!show;document.body.classList.toggle('popen',!!show);if(!show)return;
  $('#pN').hidden=!ns.length;$('#pE').hidden=!(sel.edge&&!ns.length);$('#pR').hidden=!(sel.ref&&!ns.length&&!sel.edge);
  if(ns.length){const n=ns[0],multi=ns.length>1;
    $('#pTitle').textContent=multi?`${ns.length} circles selected`:'Circle';
    $('#pLabelWrap').hidden=multi;$('#pAddChild').hidden=multi;$('#pContent').hidden=multi;
    if(!multi){if(document.activeElement!==$('#pDesc'))$('#pDesc').value=n.description;renderPhotoList(n)}
    if(document.activeElement!==$('#pLabel'))$('#pLabel').value=n.label;
    refreshDepth();const allCustom=ns.every(x=>x.colorOverride),anyCustom=ns.some(x=>x.colorOverride);
    const same=allCustom&&ns.every(x=>x.color===n.color)?n.color:null;
    $('#pColState').textContent=allCustom?'Custom colour':anyCustom?'Mixed':(multi?'Level colours':`Level ${DEPTH.get(n.id)??0} colour`);
    $('#pColReset').hidden=!anyCustom;
    $$('#pSw button').forEach(b=>b.classList.toggle('on',b.dataset.c===same));
    $('.cust').classList.toggle('on',!!same&&!PALETTE.some(p=>p[1]===same));
    if(document.activeElement!==$('#pCustom'))$('#pCustom').value=same||col(n);
    if(document.activeElement!==$('#pSize'))$('#pSize').value=Math.round(n.r);
    $('#pSizeV').textContent=Math.round(n.r);
    const k=kidsOf(n.id).length,p=parentsOf(n.id).length;
    const par=parentsOf(n.id).map(byId).filter(Boolean)[0];
    $('#pNote').textContent=multi?'Shift+click to add or remove circles from the selection.':`${par?`Child of “${par.label}” · `:'Top level · '}${k} subtopic${k===1?'':'s'} · double-click to rename`}
  else if(sel.edge){const e=S.edges.find(x=>x.id===sel.edge);if(!e)return;const a=byId(e.from),b=byId(e.to);
    $('#eInfo').textContent=e.type==='hier'?`“${a.label}” is the parent of “${b.label}”`:`“${a.label}” is associated with “${b.label}”`;
    $$('#eSeg button').forEach(x=>x.classList.toggle('on',x.dataset.t===e.type));$('#eRev').hidden=e.type!=='hier'}
  else if(sel.ref){const r=refById(sel.ref);if(!r)return;
    $('#rName').textContent=r.name;$('#rOp').value=Math.round(r.opacity*100);$('#rOpV').textContent=Math.round(r.opacity*100)+'%';
    const sc=Math.round(r.w/(r.base||r.w)*100);$('#rSc').value=sc;$('#rScV').textContent=sc+'%';$('#rLock').checked=r.locked}}

/* ---------- Edit: hierarchy colours ---------- */
const PALETTES:[string,string[]][]=[['Classic',DEFAULT_LEVELS],['Ocean',['#0b4f8a','#1f8ac0','#3aa6b9','#7cc6cf']],['Sunset',['#b42318','#e8590c','#f59f00','#e9b949']],
  ['Forest',['#14532d','#15803d','#4d7c0f','#84a33c']],['Berry',['#6b21a8','#a21caf','#db2777','#f472b6']],['Slate',['#1f2937','#475569','#64748b','#94a3b8']]];
const levelLabel=(i:number)=>i===0?'Main concept':`Level ${i} subtopics`;
$('#cmPalettes').innerHTML=PALETTES.map(([n,c],i)=>`<button data-p="${i}" title="Apply the ${n} palette"><i>${c.map(x=>`<b style="background:${x}"></b>`).join('')}</i>${n}</button>`).join('');
function renderColors(){
  const lv=S.settings.levelColors,box=$('#cmLevels');
  if(box.children.length!==lv.length){box.innerHTML=lv.map((c,i)=>`<div class="lv" data-i="${i}"><label class="chip" title="Pick colour"><input type="color" aria-label="${levelLabel(i)} colour"></label><span>${levelLabel(i)}</span><input class="hex" maxlength="7" spellcheck="false" aria-label="${levelLabel(i)} HEX colour"><button class="rmv" title="Remove this level" aria-label="Remove ${levelLabel(i)}">×</button></div>`).join('')}
  box.querySelectorAll('.lv').forEach((row,i)=>{const c=lv[i],pick=row.querySelector('input[type=color]'),hex=row.querySelector('.hex');
    row.querySelector('.chip').style.background=c;if(document.activeElement!==pick)pick.value=c;
    if(document.activeElement!==hex){hex.value=c.toUpperCase();hex.classList.remove('bad')}
    row.querySelector('.rmv').disabled=lv.length<=1||i!==lv.length-1});
  $('#cmAdd').hidden=lv.length>=12;
  renderLegend()}
function renderLegend(){refreshDepth();const lv=S.settings.levelColors;let max=0;DEPTH.forEach(d=>{if(d>max)max=d});
  const names=['Main','Secondary','Supporting'],n=Math.min(Math.max(max+1,1),lv.length);
  $('#lgLevels').innerHTML=Array.from({length:n},(_,i)=>`<span><i style="background:${lv[i]}"></i>${i<3?names[i]:`Level ${i}`+(i===lv.length-1&&max>i?'+':'')}</span>`).join('')}
function setLevel(i:number,c:string,commit:boolean){const h=toHex(c);if(!h)return false;if(commit)pushHistory();else once();S.settings.levelColors[i]=h;renderGraph();renderColors();renderPanel();save();return true}
$('#bColors').onclick=e=>{e.stopPropagation();$('#exMenu').hidden=true;const m=$('#colMenu');m.hidden=!m.hidden;$('#bColors').setAttribute('aria-expanded',!m.hidden);if(!m.hidden)renderColors()};
$('#cmLevels').addEventListener('input',e=>{const row=e.target.closest('.lv');if(!row)return;const i=+row.dataset.i;
  if(e.target.type==='color')setLevel(i,e.target.value,false);
  else if(e.target.classList.contains('hex')){const v=e.target.value.trim(),full=/^#?[0-9a-f]{6}$/i.test(v)||/^#?[0-9a-f]{3}$/i.test(v);
    e.target.classList.toggle('bad',!full&&v.length>=4);if(full)setLevel(i,v[0]==='#'?v:'#'+v,false)}});
$('#cmLevels').addEventListener('change',e=>{typing=false;if(e.target.classList&&e.target.classList.contains('hex'))renderColors();renderChrome()});
$('#cmLevels').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.classList.contains('hex'))e.target.blur()});
$('#cmLevels').addEventListener('click',e=>{const b=e.target.closest('.rmv');if(!b||b.disabled)return;pushHistory();S.settings.levelColors.pop();renderGraph();renderColors();renderPanel();save()});
$('#cmAdd').onclick=()=>{const lv=S.settings.levelColors;if(lv.length>=12)return;pushHistory();lv.push(shade(lv[lv.length-1],.25));renderGraph();renderColors();save();toast(`Added a colour for level ${lv.length-1}`)};
$('#cmPalettes').addEventListener('click',e=>{const b=e.target.closest('[data-p]');if(!b)return;const pal=PALETTES[+b.dataset.p][1],lv=S.settings.levelColors;
  pushHistory();S.settings.levelColors=lv.map((_,i)=>pal[Math.min(i,pal.length-1)]);if(lv.length<pal.length)S.settings.levelColors=[...pal];
  renderGraph();renderColors();renderPanel();save();toast(`${PALETTES[+b.dataset.p][0]} palette applied · circles with their own colour keep it`)});
$('#cmReset').onclick=()=>{pushHistory();S.settings.levelColors=[...DEFAULT_LEVELS];renderGraph();renderColors();renderPanel();save();toast('Level colours reset to the defaults')};
$('#pColReset').onclick=()=>{const ns=selNodes();if(!ns.length)return;pushHistory();ns.forEach(n=>{n.colorOverride=false});render();save();toast('Now using the level colour')};

/* ---------- Edit: description & photos ---------- */
const MAX_PHOTOS=24;let photoKey='',replaceTarget:string|null=null;
function renderPhotoList(n:MapNode){
  $('#pPhotoCount').textContent=n.images.length?`(${n.images.length})`:'';
  const key=n.id+'|'+n.images.map(i=>i.id).join(',');
  const box=$('#pPhotos');
  if(key!==photoKey){photoKey=key;box.textContent='';
    n.images.forEach((im,i)=>{const row=document.createElement('div');row.className='ph-row';row.dataset.img=im.id;
      const img=document.createElement('img');img.src=photoURL(im.id);img.alt=`Photo ${i+1}`;
      const right=document.createElement('div'),cap=document.createElement('input');
      cap.type='text';cap.placeholder='Caption (optional)';cap.maxLength=500;cap.value=im.caption;cap.dataset.img=im.id;cap.setAttribute('aria-label',`Caption for photo ${i+1}`);
      const acts=document.createElement('div');acts.className='ph-acts';
      const rp=document.createElement('button');rp.type='button';rp.textContent='Replace';rp.dataset.act='rep';rp.dataset.img=im.id;
      const rm=document.createElement('button');rm.type='button';rm.textContent='Remove';rm.className='rm';rm.dataset.act='rm';rm.dataset.img=im.id;
      acts.append(rp,rm);right.append(cap,acts);row.append(img,right);box.append(row)})}
  else box.querySelectorAll('input[data-img]').forEach(inp=>{if(inp!==document.activeElement){const im=n.images.find(x=>x.id===inp.dataset.img);if(im)inp.value=im.caption}});
  $('#pPhotoAdd').hidden=n.images.length>=MAX_PHOTOS}
async function addPhotos(files:File[],replaceId:string|null=null){
  const nodeId=[...sel.nodes][0];if(!nodeId||!files.length)return;
  const btn=$('#pPhotoAdd');btn.classList.add('busy');const made:string[]=[],errs:string[]=[];
  for(const f of files){try{const blob=await preparePhoto(f);const id='p'+Math.random().toString(36).slice(2,12);PHOTOS.set(id,blob);markAsset(id);made.push(id)}catch(e:any){errs.push(e&&e.message||'A photo could not be added.')}}
  btn.classList.remove('busy');
  const n=byId(nodeId);
  if(n&&made.length){
    pushHistory();
    if(replaceId){const im=n.images.find(i=>i.id===replaceId);if(im)im.id=made[0];toast('Photo replaced')}
    else{const room=MAX_PHOTOS-n.images.length,use=made.slice(0,room);use.forEach(id=>n.images.push({id,caption:''}));
      toast(`Added ${use.length} photo${use.length===1?'':'s'} to “${n.label}”`+(made.length>use.length?` — limit is ${MAX_PHOTOS} per concept`:''))}
    renderPanel();save()}
  if(errs.length)toast(errs[0]+(errs.length>1?` (+${errs.length-1} more)`:''),5000)}
$('#pPhotoIn').addEventListener('change',e=>{const f=[...e.target.files];e.target.value='';addPhotos(f)});
$('#pReplaceIn').addEventListener('change',e=>{const f=[...e.target.files].slice(0,1);e.target.value='';const t=replaceTarget;replaceTarget=null;if(t)addPhotos(f,t)});
$('#pPhotos').addEventListener('click',e=>{const b=e.target.closest('button[data-act]');if(!b)return;const n=selNodes()[0];if(!n)return;
  if(b.dataset.act==='rep'){replaceTarget=b.dataset.img;$('#pReplaceIn').click()}
  else{pushHistory();n.images=n.images.filter(i=>i.id!==b.dataset.img);renderPanel();save();toast('Photo removed · Ctrl+Z to undo')}});
$('#pPhotos').addEventListener('input',e=>{const inp=e.target.closest('input[data-img]');if(!inp)return;const n=selNodes()[0];const im=n&&n.images.find(i=>i.id===inp.dataset.img);if(!im)return;once();im.caption=inp.value.slice(0,500);save()});
$('#pPhotos').addEventListener('change',()=>{typing=false;renderChrome()});

/* ---------- chrome ---------- */
function hintText(){
  if(mode==='explore'){if(!X.focus)return'Click a main topic to see its subtopics';const f=byId(X.focus);
    return kidsOf(X.focus).length?'Click a subtopic to go deeper · Back returns to the previous level':`“${f?f.label:''}” has no further subtopics · use Back to return`}
  if(tool==='connect')return connectFrom?`Now click the second circle to link it to “${byId(connectFrom)?.label||''}” · Esc to cancel`:`Click the first circle to connect · ${linkType==='hier'?'hierarchical (parent → child)':'associative'} link`;
  if(tool==='add')return'Click anywhere on the canvas to place a new circle';
  if(sel.nodes.size===1)return'Tap + to add a child here · drag to move · double-click or Enter to rename';
  if(sel.nodes.size>1)return`${sel.nodes.size} circles selected · drag any of them to move all`;
  if(!S.nodes.length)return'Empty map — click Add Node to create your first concept';
  return'Drag circles to move · double-click to rename · Shift+drag to select several · scroll to zoom'}
function renderChrome(){
  $$('#tools [data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===tool));
  $('#bConnect').setAttribute('aria-pressed',tool==='connect');
  $$('#linkSeg button').forEach(b=>b.classList.toggle('on',b.dataset.t===linkType));
  $$('#modeSeg button').forEach(b=>{b.classList.toggle('on',b.dataset.m===mode);b.setAttribute('aria-pressed',b.dataset.m===mode)});
  $('#bUndo').disabled=!H.undo.length;$('#bRedo').disabled=!H.redo.length;
  $('#tDel').disabled=!(sel.nodes.size||sel.edge||sel.ref);
  if(document.activeElement!==$('#title'))$('#title').value=S.title;
  stage.dataset.tool=tool;$('#hint').textContent=hintText();
  if(mode==='explore'){const tr=X.focus?[...X.stack,X.focus]:[];
    $('#trail').innerHTML=tr.map((id,i)=>{const n=id&&byId(id),cur=i===tr.length-1;return`${i?'<span class="sep">›</span>':''}<button data-i="${i}"${cur?' class="cur" aria-current="true"':''}>${esc(n?(n.label||'Untitled'):'Main topics')}</button>`}).join('');
    const t=$('#trail');t.scrollLeft=t.scrollWidth;
    $('#xBack').disabled=!X.focus;$('#xHome').disabled=!X.focus}
  renderDetails()}

/* ---------- Explore: details panel ---------- */
let detailsCollapsed=false,lb={list:[] as NodeImage[],i:0};
const levelName=(d:number)=>d===0?'Main concept':`Level ${d} subtopic`;
function renderDetails(){
  const n=mode==='explore'&&X.focus?byId(X.focus):null,dp=$('#details'),tab=$('#dOpen');
  dp.hidden=!n||detailsCollapsed;tab.hidden=!n||!detailsCollapsed;
  document.body.classList.toggle('dopen',!dp.hidden);
  if(!n||dp.dataset.for===n.id+'|'+detailsKey(n))return;
  dp.dataset.for=n.id+'|'+detailsKey(n);
  refreshDepth();const d=DEPTH.get(n.id)??0,k=kidsOf(n.id).length;
  $('#dKicker').innerHTML=`<i style="background:${col(n)}"></i>`;
  $('#dKicker').append(`${levelName(d)}${k?` · ${k} subtopic${k===1?'':'s'}`:''}`);
  $('#dTitle').textContent=n.label||'Untitled';
  $('#dDesc').textContent=n.description||'';
  const ph=$('#dPhotos');ph.textContent='';
  n.images.forEach((im,i)=>{const f=document.createElement('figure'),b=document.createElement('button'),u=photoURL(im.id);
    b.type='button';b.setAttribute('aria-label','Open photo'+(im.caption?': '+im.caption:''));
    if(u){const img=document.createElement('img');img.src=u;img.alt=im.caption||n.label||'';img.loading='lazy';
      img.onerror=()=>{const m=document.createElement('div');m.className='missing';m.textContent='Photo unavailable';img.replaceWith(m);b.disabled=true};b.append(img)}
    else{const m=document.createElement('div');m.className='missing';m.textContent='Photo unavailable';b.append(m)}
    b.onclick=()=>openLightbox(n.images,i);f.append(b);
    if(im.caption){const c=document.createElement('figcaption');c.textContent=im.caption;f.append(c)}
    ph.append(f)});
  const empty=!n.description&&!n.images.length;$('#dEmpty').hidden=!empty;
  $('#dEmptyText').textContent=viewer?'No description or photos have been added for this concept.':'No description or photos yet. Add them to this concept in Edit mode.';
  $('#dBody').scrollTop=0}
const detailsKey=(n:MapNode)=>n.label+'\u0001'+n.description+'\u0001'+n.images.map(i=>i.id+':'+i.caption).join(',')+'\u0001'+col(n);
function setDetailsCollapsed(v:boolean){detailsCollapsed=v;renderDetails();if(mode==='explore'&&X.focus)animateView(exploreFit(XS),420);
  (v?$('#dOpen'):$('#dCollapse')).focus()}
$('#dCollapse').onclick=()=>setDetailsCollapsed(true);
$('#dOpen').onclick=()=>setDetailsCollapsed(false);
function openLightbox(list:NodeImage[],i:number){lb={list,i};showLb();$('#lightbox').hidden=false;$('#lbX').focus()}
function showLb(){const im=lb.list[lb.i];if(!im)return;$('#lbImg').src=photoURL(im.id);$('#lbImg').alt=im.caption||'';$('#lbCap').textContent=im.caption||'';
  $('#lbPrev').hidden=lb.i<=0;$('#lbNext').hidden=lb.i>=lb.list.length-1}
const closeLb=()=>{$('#lightbox').hidden=true};
$('#lbX').onclick=closeLb;$('#lbPrev').onclick=()=>{lb.i=Math.max(0,lb.i-1);showLb()};$('#lbNext').onclick=()=>{lb.i=Math.min(lb.list.length-1,lb.i+1);showLb()};
$('#lightbox').addEventListener('pointerdown',e=>{if(e.target.id==='lightbox'||e.target.tagName==='FIGURE')closeLb()});

/* ---------- view ---------- */
function applyView(){world.setAttribute('transform',`translate(${r1(view.x)} ${r1(view.y)}) scale(${view.k.toFixed(4)})`);
  const g=24*view.k;stage.style.backgroundSize=g<8?'0 0':`${g}px ${g}px`;stage.style.backgroundPosition=`${view.x}px ${view.y}px`;
  $('#zPct').textContent=Math.round(view.k*100)+'%';posEditor();posAddHandle()}
let tween=0;
function animateView(t,ms=520){cancelAnimationFrame(tween);if(REDUCE||ms<=0){view=t;applyView();return}
  const f={...view},t0=performance.now();
  const step=now=>{const p=Math.min(1,(now-t0)/ms),e=p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2;
    view={x:f.x+(t.x-f.x)*e,y:f.y+(t.y-f.y)*e,k:f.k+(t.k-f.k)*e};applyView();if(p<1)tween=requestAnimationFrame(step)};tween=requestAnimationFrame(step)}
function bounds(ids){let b=null;const ext=(x0,y0,x1,y1)=>{b=b?{x0:Math.min(b.x0,x0),y0:Math.min(b.y0,y0),x1:Math.max(b.x1,x1),y1:Math.max(b.y1,y1)}:{x0,y0,x1,y1}};
  const vis=visible();const ns=ids?ids.map(byId).filter(Boolean):S.nodes.filter(n=>!vis||vis.has(n.id));
  ns.forEach(n=>ext(n.x-n.r,n.y-n.r,n.x+n.r,n.y+n.r));
  if(!ids&&mode==='edit')S.refs.forEach(r=>ext(r.x,r.y,r.x+r.w,r.y+r.h));return b}
function fitIds(ids,anim=true){if(mode==='explore'){animateView(exploreFit(XS),anim?520:0);return}const b=bounds(ids);if(!b)return;const r=svg.getBoundingClientRect();if(!r.width)return;
  const ex=(mode as string)==='explore',L0=ex?30:80,T=ex?70:40,Rr=30,B=ex?130:70;
  const W=Math.max(100,r.width-L0-Rr),Hh=Math.max(100,r.height-T-B);
  let k=Math.min(W/Math.max(1,b.x1-b.x0),Hh/Math.max(1,b.y1-b.y0));
  k=ids&&ids.length===1?view.k:clamp(k,.06,ex&&ids?1.05:1.4);
  const cx=(b.x0+b.x1)/2,cy=(b.y0+b.y1)/2;
  animateView({k,x:L0+W/2-cx*k,y:T+Hh/2-cy*k},anim?520:0)}
function zoomAt(mx,my,f){const k=clamp(view.k*f,.06,4);const wx=(mx-view.x)/view.k,wy=(my-view.y)/view.k;view={k,x:mx-wx*k,y:my-wy*k};applyView()}
function toWorld(cx,cy){const r=svg.getBoundingClientRect();return{x:(cx-r.left-view.x)/view.k,y:(cy-r.top-view.y)/view.k}}
function centerWorld(){const r=svg.getBoundingClientRect();return toWorld(r.left+r.width/2,r.top+r.height/2)}

/* ---------- selection ---------- */
function clearSel(){sel={nodes:new Set(),edge:null,ref:null}}
function selectOnly(id){sel={nodes:new Set([id]),edge:null,ref:null}}
function setTool(t){tool=t;connectFrom=null;$('#cline').setAttribute('visibility','hidden');renderChrome();renderGraph()}

/* ---------- node operations ---------- */
function freeAt(x:number,y:number,r:number,skip?:string){return S.nodes.every(n=>n.id===skip||Math.hypot(n.x-x,n.y-y)>n.r+r+14)}
function depthOf(id){let d=0,c=id;const seen=new Set();while(d<12){const p=parentsOf(c)[0];if(!p||seen.has(p))break;seen.add(p);c=p;d++}return d}
function addNodeAt(x,y,o:any={}){
  pushHistory();const n:MapNode={id:uid(),label:o.label||'New concept',x:Math.round(x),y:Math.round(y),r:o.r||46,color:GREY,colorOverride:false,description:'',images:[]};
  S.nodes.push(n);if(o.parent)S.edges.push({id:uid(),from:o.parent,to:n.id,type:'hier'});
  selectOnly(n.id);if(mode==='edit'&&tool==='add')tool='select';render();save();ensureVisible(n);if(o.edit!==false)openEditor(n.id);return n}
/** Pans the view (without zooming) so a circle that landed off-screen comes into view. */
function ensureVisible(n:MapNode){const r=svg.getBoundingClientRect(),pad=90,k=view.k;
  const sx=view.x+n.x*k,sy=view.y+n.y*k,rr=n.r*k;
  let dx=0,dy=0;
  if(sx-rr<pad)dx=pad-(sx-rr);else if(sx+rr>r.width-pad-(($('#panel').hidden)?0:290))dx=r.width-pad-(($('#panel').hidden)?0:290)-(sx+rr);
  if(sy-rr<pad)dy=pad-(sy-rr);else if(sy+rr>r.height-pad)dy=r.height-pad-(sy+rr);
  if(dx||dy){view={...view,x:view.x+dx,y:view.y+dy};applyView()}}
function addNode(){
  if(mode!=='edit')return;const ns=[...sel.nodes];
  if(ns.length===1)return addChild(ns[0]);
  const c=S.nodes.length?centerWorld():{x:0,y:0};
  for(let i=0;i<220;i++){const a=i*2.4,d=i?40+i*9:0,x=c.x+Math.cos(a)*d,y=c.y+Math.sin(a)*d;if(freeAt(x,y,50)){addNodeAt(x,y,{r:S.nodes.length?50:80});return}}
  addNodeAt(c.x,c.y)}
/** Direction a new child grows in: away from the parent, or around a main topic. */
function childAngle(p:MapNode){const pp=byId(parentsOf(p.id)[0]);return pp?Math.atan2(p.y-pp.y,p.x-pp.x):-Math.PI/2+kidsOf(p.id).length*.9}
/** The “+” handle beside a single selected circle (Edit mode): one tap adds a child on that side. */
function posAddHandle(){const h=$('#addH');if(!h)return;
  const id=sel.nodes.size===1?[...sel.nodes][0]:null,n=id&&byId(id);
  const show=!!n&&mode==='edit'&&tool==='select'&&!edId&&!viewer&&ready&&!(drag&&drag.moved);
  h.hidden=!show;if(!show)return;
  const a=childAngle(n),k=view.k,d=n.r*k+24;
  h.style.left=(view.x+n.x*k+Math.cos(a)*d)+'px';h.style.top=(view.y+n.y*k+Math.sin(a)*d)+'px'}
function addChild(pid){
  const p=byId(pid);if(!p)return;
  const base=childAngle(p);
  const d=depthOf(pid)+1,r=Math.round(clamp(p.r*.78,34,70)),dist=p.r+r+90;
  let pos=null;
  for(let ring=0;ring<4&&!pos;ring++)for(const off of[0,.45,-.45,.9,-.9,1.35,-1.35,1.8,-1.8,2.3,-2.3,2.8,-2.8]){const a=base+off,x=p.x+Math.cos(a)*(dist+ring*70),y=p.y+Math.sin(a)*(dist+ring*70);if(freeAt(x,y,r)){pos={x,y};break}}
  pos=pos||{x:p.x+dist,y:p.y};
  addNodeAt(pos.x,pos.y,{parent:pid,r});toast(`Added a child of “${p.label}”`)}
function duplicate(){
  const ns=[...sel.nodes].map(byId).filter(Boolean);if(!ns.length||mode!=='edit')return;pushHistory();const map={};
  ns.forEach(n=>{const c={...n,images:n.images.map(im=>({...im})),id:uid(),x:n.x+46,y:n.y+46};map[n.id]=c.id;S.nodes.push(c)});
  S.edges.filter(e=>map[e.from]&&map[e.to]).forEach(e=>S.edges.push({...e,id:uid(),from:map[e.from],to:map[e.to]}));
  S.edges.filter(e=>e.type==='hier'&&map[e.to]&&!map[e.from]).forEach(e=>S.edges.push({id:uid(),from:e.from,to:map[e.to],type:'hier'}));
  sel={nodes:new Set(Object.values(map)),edge:null,ref:null};render();save();toast(`Duplicated ${ns.length} circle${ns.length>1?'s':''}`)}
function del(){
  if(mode!=='edit')return;
  if(sel.nodes.size){const k=sel.nodes.size;pushHistory();S.nodes=S.nodes.filter(n=>!sel.nodes.has(n.id));S.edges=S.edges.filter(e=>!sel.nodes.has(e.from)&&!sel.nodes.has(e.to));toast(`Deleted ${k} circle${k>1?'s':''} · Ctrl+Z to undo`)}
  else if(sel.edge){pushHistory();S.edges=S.edges.filter(e=>e.id!==sel.edge);toast('Connection deleted')}
  else if(sel.ref){pushHistory();S.refs=S.refs.filter(r=>r.id!==sel.ref);toast('Reference removed')}
  else{toast('Select a circle, connection or reference first');return}
  clearSel();render();save()}

/* ---------- connections ---------- */
function connectClick(id){
  if(!connectFrom){connectFrom=id;sel={nodes:new Set([id]),edge:null,ref:null};render();return}
  if(connectFrom===id){connectFrom=null;render();return}
  const a=connectFrom;connectFrom=null;$('#cline').setAttribute('visibility','hidden');link(a,id,linkType)}
function link(a,b,type){
  const A=byId(a),B=byId(b);if(!A||!B)return;
  const ex=S.edges.find(e=>(e.from===a&&e.to===b)||(e.from===b&&e.to===a));
  if(ex&&ex.type===type&&(type==='assoc'||ex.from===a)){toast('These circles are already connected');render();return}
  if(type==='hier'&&isAnc(b,a,S.edges,ex&&ex.id)){toast(`“${B.label}” is already above “${A.label}” — that link would create a loop`);render();return}
  pushHistory();let e;if(ex){ex.type=type;ex.from=a;ex.to=b;e=ex}else{e={id:uid(),from:a,to:b,type};S.edges.push(e)}
  sel={nodes:new Set(),edge:e.id,ref:null};render();save();
  toast(type==='hier'?`Linked: “${A.label}” → “${B.label}” (parent → child)`:`Linked: “${A.label}” ↔ “${B.label}” (association)`)}

/* ---------- label editor ---------- */
function openEditor(id){const n=byId(id);if(!n||mode!=='edit')return;edId=id;$('#addH').hidden=true;ed.value=n.label;ed.hidden=false;posEditor();ed.focus();ed.select()}
function posEditor(){if(!edId)return;const n=byId(edId);if(!n)return cancelEditor();const k=view.k,w=clamp(n.r*2*k*.95,150,360);
  ed.style.width=w+'px';ed.style.left=(view.x+n.x*k-w/2)+'px';ed.style.top=(view.y+n.y*k)+'px'}
function commitEditor(){if(!edId)return;const id=edId;edId=null;ed.hidden=true;const n=byId(id),v=ed.value.trim();
  if(n&&v&&v!==n.label){pushHistory();n.label=v;save()}render()}
function cancelEditor(){edId=null;ed.hidden=true;posAddHandle()}
ed.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();commitEditor()}else if(e.key==='Escape'){e.preventDefault();cancelEditor();render()}e.stopPropagation()});
ed.addEventListener('blur',commitEditor);

/* ---------- explore: focused navigation ---------- */
/* Explore never changes S. It only computes display positions (XS) for the current view. */
function hash(str){let h=2166136261;for(const c of String(str))h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0}
function fullLayout(){const m=new Map();S.nodes.forEach(n=>m.set(n.id,{x:n.x,y:n.y,r:n.r,op:1,sc:1}));return m}
/** The first Explore view: only the main topics (concepts with no parent), arranged around the centre. */
function mainLayout(C:{x:number;y:number}){
  const m=new Map<string,NodeState>(),roots=S.nodes.filter(n=>!parentsOf(n.id).length),k=roots.length;
  if(k===1){m.set(roots[0].id,{x:C.x,y:C.y,r:clamp(roots[0].r*1.3,84,132),op:1,sc:1});return m}
  const rs=roots.map(n=>clamp(n.r*1.1,50,110)),maxr=Math.max(...rs,50),two=k>12;
  const R=Math.max(maxr*1.8,(two?k/2:k)*(2*maxr+40)/(2*Math.PI)),step=2*Math.PI/k;
  roots.forEach((n,i)=>{const a=-Math.PI/2+i*step,rr=two&&i%2?R+maxr*2.2:R;m.set(n.id,{x:C.x+Math.cos(a)*rr*1.12,y:C.y+Math.sin(a)*rr*.9,r:rs[i],op:1,sc:1})});
  return m}
function focusLayout(fid,C){
  const f=byId(fid),m=new Map();if(!f)return m;
  const rF=clamp(f.r*1.3,84,132);m.set(fid,{x:C.x,y:C.y,r:rF,op:1,sc:1});
  const kids=kidsOf(fid).map(byId).filter(Boolean),n=kids.length;if(!n)return m;
  const rc=kids.map(k=>clamp(k.r*1.08,44,76)),maxc=Math.max(...rc);
  const need=n*(2*maxc+30)/(2*Math.PI),two=n>9&&need>(rF+maxc+90)*1.25;
  const R=Math.max(rF+maxc+85,two?need*.62:need);
  const step=2*Math.PI/n,a0=-Math.PI/2+(n%2?0:step/2)+(two?0:(hash(fid)%100-50)/100*step*.3);
  kids.forEach((k,i)=>{const h=hash(k.id),a=a0+i*step+((h%100)/100-.5)*step*.22;
    const rr=(two&&i%2?R+maxc*2+24:R)+((h>>7)%26-13);
    m.set(k.id,{x:C.x+Math.cos(a)*rr*1.14,y:C.y+Math.sin(a)*rr*.9,r:rc[i],op:1,sc:1})});
  return m}
function layoutBox(m){let b=null;m.forEach(s=>{if(s.op<.5)return;const r=s.r*(s.sc||1);
  b=b?{x0:Math.min(b.x0,s.x-r),y0:Math.min(b.y0,s.y-r),x1:Math.max(b.x1,s.x+r),y1:Math.max(b.y1,s.y+r)}:{x0:s.x-r,y0:s.y-r,x1:s.x+r,y1:s.y+r}});return b}
function exploreFit(m){let b=layoutBox(m);const r=svg.getBoundingClientRect();if(!b||!r.width)return{...view};
  const c=X.focus&&m.get(X.focus);if(c){const hw=Math.max(c.x-b.x0,b.x1-c.x),hh=Math.max(c.y-b.y0,b.y1-c.y);b={x0:c.x-hw,x1:c.x+hw,y0:c.y-hh,y1:c.y+hh}}
  /* Keep the map clear of the details panel (right side, or bottom sheet on narrow screens). */
  const dp=$('#details'),open=!dp.hidden,narrow=innerWidth<=900,dr=open?dp.getBoundingClientRect():null;
  const L0=40,T=84,Rr=open&&!narrow?r.right-dr.left+24:40,B=open&&narrow?r.bottom-dr.top+24:70,W=Math.max(100,r.width-L0-Rr),Hh=Math.max(100,r.height-T-B);
  const k=clamp(Math.min(W/Math.max(1,b.x1-b.x0),Hh/Math.max(1,b.y1-b.y0)),.06,X.focus?1.2:1);
  return{k,x:L0+W/2-(b.x0+b.x1)/2*k,y:T+Hh/2-(b.y0+b.y1)/2*k}}
const ease=p=>p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2,lerp=(a,b,t)=>a+(b-a)*t;
function go(){
  const to=X.focus?focusLayout(X.focus,centerWorld()):mainLayout(centerWorld()),from=XS,anchor=X.focus?to.get(X.focus):null;
  const start=new Map(),end=new Map(),kind=new Map();
  to.forEach((t,id)=>{end.set(id,t);const f=from.get(id);
    if(f){start.set(id,f);kind.set(id,'move')}
    else{start.set(id,anchor&&id!==X.focus?{x:anchor.x,y:anchor.y,r:t.r,op:0,sc:.25}:{...t,op:0,sc:.75});kind.set(id,'in')}});
  from.forEach((f,id)=>{if(!to.has(id)){start.set(id,f);end.set(id,{...f,op:0,sc:.55});kind.set(id,'out')}});
  renderChrome();const cam=exploreFit(to);
  cancelAnimationFrame(xRaf);cancelAnimationFrame(tween);
  if(REDUCE){XS=to;view=cam;applyView();renderExplore();return}
  busy=true;const v0={...view},t0=performance.now(),D=680;
  const step=now=>{const p=Math.min(1,(now-t0)/D),e=ease(p),cur=new Map();
    start.forEach((a,id)=>{const b=end.get(id),k=kind.get(id);
      const pe=k==='in'?ease(clamp((p-.22)/.78,0,1)):k==='out'?ease(clamp(p/.55,0,1)):e;
      cur.set(id,{x:lerp(a.x,b.x,pe),y:lerp(a.y,b.y,pe),r:lerp(a.r,b.r,pe),op:lerp(a.op,b.op,pe),sc:lerp(a.sc,b.sc,pe)})});
    XS=cur;view={x:lerp(v0.x,cam.x,e),y:lerp(v0.y,cam.y,e),k:lerp(v0.k,cam.k,e)};applyView();renderExplore();
    if(p<1)xRaf=requestAnimationFrame(step);else{XS=to;busy=false;renderExplore();renderChrome()}};
  xRaf=requestAnimationFrame(step)}
function exploreClick(id){if(id===X.focus||!byId(id))return;X.stack.push(X.focus);X.focus=id;go()}
function back(){if(!X.focus){toast('You are at the main topics');return}X.focus=X.stack.length?X.stack.pop():null;if(!X.focus)X.stack=[];go()}
function fullMap(){if(!X.focus)return;X.stack=[];X.focus=null;go()}
function jumpTo(i){const tr=[...X.stack,X.focus];if(i<0||i>=tr.length-1)return;X.focus=tr[i];X.stack=X.focus?tr.slice(0,i):[];go()}
/* ---------- mode ---------- */
function setMode(m){if(viewer||m===mode||busy)return;commitEditor();mode=m;document.body.classList.toggle('explore',m==='explore');
  clearSel();connectFrom=null;tool='select';$('#cline').setAttribute('visibility','hidden');$('#exMenu').hidden=true;$('#colMenu').hidden=true;
  cancelAnimationFrame(xRaf);busy=false;X.focus=null;X.stack=[];XS=m==='explore'?fullLayout():new Map();
  /* Explore opens on the main topics: subtopics fade out and the main topics gather in the centre. */
  render();if(m==='explore')go();else requestAnimationFrame(()=>fitIds(null))}

/* ---------- pointer interaction ---------- */
const ptrs=new Map();let drag=null,lastTap={id:null,t:0};
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
svg.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button!==0&&e.button!==1)return;
  if(edId)commitEditor();$('#exMenu').hidden=true;
  const ae=document.activeElement as HTMLElement;if(ae&&ae!==document.body&&ae.blur)ae.blur();e.preventDefault();
  try{svg.setPointerCapture(e.pointerId)}catch(_){}
  ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(ptrs.size===2){const[a,b]=[...ptrs.values()];drag={kind:'pinch',d0:Math.max(10,dist(a,b)),m0:mid(a,b),v0:{...view}};$('#mq').setAttribute('visibility','hidden');return}
  if(ptrs.size>2)return;
  const t=e.target,nEl=t.closest('.node'),eEl=t.closest('.edge'),rEl=t.closest('.ref');
  const p=toWorld(e.clientX,e.clientY),base={sx:e.clientX,sy:e.clientY,moved:false};
  if(e.button===1){drag={...base,kind:'pan',v0:{...view}};return}
  if(mode==='explore'){drag={...base,kind:'pan',v0:{...view},tap:nEl&&nEl.dataset.id};return}
  if(nEl){const id=nEl.dataset.id;
    if(tool==='connect'){drag={...base,kind:'none'};connectClick(id);return}
    if(e.shiftKey||e.metaKey||e.ctrlKey){sel.edge=sel.ref=null;sel.nodes.has(id)?sel.nodes.delete(id):sel.nodes.add(id);render();drag={...base,kind:'none'};return}
    const wasSel=sel.nodes.has(id);if(!wasSel){selectOnly(id);render()}
    drag={...base,kind:'nodes',id,wasSel,p0:p,orig:[...sel.nodes].map(i=>byId(i)).filter(Boolean).map(n=>[n,n.x,n.y])};return}
  if(eEl&&tool!=='connect'){sel={nodes:new Set(),edge:eEl.dataset.edge,ref:null};render();drag={...base,kind:'none'};return}
  if(rEl&&tool==='select'){const r=refById(rEl.dataset.ref);
    if(r&&r.locked){drag={...base,kind:'pan',v0:{...view},refTap:r.id};return}
    if(r){sel={nodes:new Set(),edge:null,ref:r.id};render();drag={...base,kind:'ref',r,p0:p,o:[r.x,r.y],el:R.querySelector(`[data-ref="${CSS.escape(r.id)}"]`)};return}}
  if(tool==='add'){const n=addNodeAt(p.x,p.y,{color:S.nodes.length?GREY:BLUE,edit:false});drag={...base,kind:'none',openEd:n.id};return}
  if(tool==='connect'){connectFrom=null;$('#cline').setAttribute('visibility','hidden');renderGraph();renderChrome()}
  if(e.shiftKey){drag={...base,kind:'marquee',p0:p,keep:new Set(sel.nodes)};return}
  drag={...base,kind:'pan',v0:{...view},clear:true}});
svg.addEventListener('pointermove',e=>{
  if(ptrs.has(e.pointerId))ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(connectFrom&&mode==='edit'){const a=byId(connectFrom),p=toWorld(e.clientX,e.clientY),c=$('#cline');
    if(a){c.setAttribute('x1',a.x);c.setAttribute('y1',a.y);c.setAttribute('x2',p.x);c.setAttribute('y2',p.y);c.setAttribute('visibility','visible')}}
  if(!drag)return;
  if(drag.kind==='pinch'){if(ptrs.size<2)return;const[a,b]=[...ptrs.values()],r=svg.getBoundingClientRect(),m=mid(a,b);
    const k=clamp(drag.v0.k*dist(a,b)/drag.d0,.06,4),wx=(drag.m0.x-r.left-drag.v0.x)/drag.v0.k,wy=(drag.m0.y-r.top-drag.v0.y)/drag.v0.k;
    view={k,x:m.x-r.left-wx*k,y:m.y-r.top-wy*k};applyView();return}
  const dx=e.clientX-drag.sx,dy=e.clientY-drag.sy;
  if(!drag.moved){if(Math.hypot(dx,dy)<5)return;drag.moved=true;if(drag.kind==='nodes'||drag.kind==='ref')pushHistory()}
  if(drag.kind==='pan'){cancelAnimationFrame(tween);view={...view,x:drag.v0.x+dx,y:drag.v0.y+dy};applyView()}
  else if(drag.kind==='nodes'){const p=toWorld(e.clientX,e.clientY),ddx=p.x-drag.p0.x,ddy=p.y-drag.p0.y;
    drag.orig.forEach(([n,ox,oy])=>{n.x=Math.round(ox+ddx);n.y=Math.round(oy+ddy)});renderGraph()}
  else if(drag.kind==='ref'){const p=toWorld(e.clientX,e.clientY);drag.r.x=drag.o[0]+p.x-drag.p0.x;drag.r.y=drag.o[1]+p.y-drag.p0.y;
    if(drag.el)drag.el.setAttribute('transform',`translate(${r1(drag.r.x)} ${r1(drag.r.y)})`)}
  else if(drag.kind==='marquee'){const p=toWorld(e.clientX,e.clientY),x0=Math.min(p.x,drag.p0.x),y0=Math.min(p.y,drag.p0.y),x1=Math.max(p.x,drag.p0.x),y1=Math.max(p.y,drag.p0.y),m=$('#mq');
    m.setAttribute('x',x0);m.setAttribute('y',y0);m.setAttribute('width',x1-x0);m.setAttribute('height',y1-y0);m.setAttribute('visibility','visible');
    sel={nodes:new Set(drag.keep),edge:null,ref:null};S.nodes.forEach(n=>{if(n.x>=x0&&n.x<=x1&&n.y>=y0&&n.y<=y1)sel.nodes.add(n.id)});renderGraph();renderPanel();renderChrome()}});
function endPointer(e,cancel){
  ptrs.delete(e.pointerId);
  if(drag&&drag.kind==='pinch'){if(ptrs.size<2)drag=null;return}
  if(!drag)return;const d=drag;drag=null;
  if(d.openEd&&!cancel){openEditor(d.openEd);return}
  if(cancel){if(d.moved){save();render()}return}
  if(!d.moved){
    if(mode==='explore'&&d.tap)exploreClick(d.tap);
    else if(d.refTap){sel={nodes:new Set(),edge:null,ref:d.refTap};render()}
    else if(d.kind==='pan'&&d.clear&&(sel.nodes.size||sel.edge||sel.ref)){clearSel();render()}
    else if(d.kind==='nodes'){const now=performance.now();
      if(d.wasSel&&lastTap.id===d.id&&now-lastTap.t<450){lastTap={id:null,t:0};openEditor(d.id);return}
      lastTap={id:d.id,t:now};if(sel.nodes.size>1&&d.wasSel){selectOnly(d.id);render()}}}
  else{if(d.kind==='marquee')$('#mq').setAttribute('visibility','hidden');if(d.kind==='nodes'||d.kind==='ref')save();render()}}
svg.addEventListener('pointerup',e=>endPointer(e,false));
svg.addEventListener('pointercancel',e=>endPointer(e,true));
svg.addEventListener('dblclick',e=>{if(mode!=='edit')return;const n=e.target.closest('.node');if(n&&!edId)openEditor(n.dataset.id)});
svg.addEventListener('wheel',e=>{e.preventDefault();cancelAnimationFrame(tween);const r=svg.getBoundingClientRect();
  if(!e.ctrlKey&&Math.abs(e.deltaX)>Math.abs(e.deltaY)){view.x-=e.deltaX;applyView();return}
  zoomAt(e.clientX-r.left,e.clientY-r.top,Math.exp(-e.deltaY*(e.ctrlKey?.01:.0016)))},{passive:false});
svg.addEventListener('contextmenu',e=>e.preventDefault());

/* ---------- keyboard ---------- */
addEventListener('keydown',e=>{
  const tag=((e.target as HTMLElement).tagName||'').toLowerCase();if(tag==='input'||tag==='textarea'||tag==='select')return;
  if(document.body.classList.contains('home'))return;
  if(!$('#lightbox').hidden){if(e.key==='Escape')closeLb();else if(e.key==='ArrowLeft')$('#lbPrev').click();else if(e.key==='ArrowRight')$('#lbNext').click();return}
  if(!$('#imp').hidden){if(e.key==='Escape')closeImport();return}
  if(!$('#share').hidden){if(e.key==='Escape'&&!shBusy)$('#share').hidden=true;return}
  const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
  if(mode==='explore'){if(k==='escape'||k==='backspace'){e.preventDefault();back()}else if(k==='home'||k==='h')fullMap();else if(k==='f')fitIds(null);return}
  if(mod&&k==='z'){e.preventDefault();e.shiftKey?doRedo():doUndo();return}
  if(mod&&k==='y'){e.preventDefault();doRedo();return}
  if(mod&&k==='d'){e.preventDefault();duplicate();return}
  if(mod&&k==='a'){e.preventDefault();sel={nodes:new Set(S.nodes.map(n=>n.id)),edge:null,ref:null};render();return}
  if(mod||e.altKey)return;
  if(k==='delete'||k==='backspace'){e.preventDefault();del()}
  else if(k==='escape'){$('#exMenu').hidden=true;$('#colMenu').hidden=true;if(tool!=='select')setTool('select');else{clearSel();render()}}
  else if(k==='v')setTool('select');else if(k==='n')setTool('add');else if(k==='c')setTool('connect');
  else if(k==='f')fitIds(null);
  else if(k==='enter'&&sel.nodes.size===1){e.preventDefault();openEditor([...sel.nodes][0])}});

/* ---------- toolbar wiring ---------- */
$('#bAdd').onclick=addNode;
$('#bConnect').onclick=()=>{if(sel.nodes.size===2&&tool!=='connect'){const[a,b]=[...sel.nodes];link(a,b,linkType);return}setTool(tool==='connect'?'select':'connect')};
$$('#linkSeg button').forEach(b=>b.onclick=()=>{linkType=b.dataset.t;renderChrome()});
$('#bUndo').onclick=doUndo;$('#bRedo').onclick=doRedo;
$$('#tools [data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));
$('#tDel').onclick=del;$('#tFit').onclick=()=>fitIds(null);
$$('#modeSeg button').forEach(b=>b.onclick=()=>setMode(b.dataset.m));
$('#zIn').onclick=()=>{const r=svg.getBoundingClientRect();zoomAt(r.width/2,r.height/2,1.25)};
$('#zOut').onclick=()=>{const r=svg.getBoundingClientRect();zoomAt(r.width/2,r.height/2,.8)};
$('#zPct').onclick=()=>{const r=svg.getBoundingClientRect();zoomAt(r.width/2,r.height/2,1/view.k)};
$('#xBack').onclick=back;$('#xHome').onclick=fullMap;$('#zFit').onclick=()=>fitIds(null);
$('#trail').onclick=e=>{const b=e.target.closest('[data-i]');if(b)jumpTo(+b.dataset.i)};
$('#title').addEventListener('input',e=>{once();S.title=e.target.value;save()});
$('#title').addEventListener('change',e=>{typing=false;if(!S.title.trim()){S.title='Untitled map';renderChrome();save()}});
$('#title').addEventListener('keydown',e=>{if(e.key==='Enter')e.target.blur()});
$$('[data-close]').forEach(b=>b.onclick=()=>{clearSel();render()});
const selNodes=()=>[...sel.nodes].map(byId).filter(Boolean);
$('#pLabel').addEventListener('input',e=>{const n=selNodes()[0];if(!n)return;once();n.label=e.target.value;renderGraph();save()});
$('#pLabel').addEventListener('change',()=>{typing=false;renderChrome()});
$('#pDesc').addEventListener('input',e=>{const n=selNodes()[0];if(!n)return;once();n.description=e.target.value.slice(0,20000);save()});
$('#pDesc').addEventListener('change',()=>{typing=false;renderChrome()});
$('#pSw').addEventListener('click',e=>{const b=e.target.closest('button[data-c]');if(!b)return;const ns=selNodes();if(!ns.length)return;pushHistory();ns.forEach(n=>{n.color=b.dataset.c;n.colorOverride=true});render();save()});
$('#pCustom').addEventListener('input',e=>{const ns=selNodes();if(!ns.length)return;once();ns.forEach(n=>{n.color=e.target.value;n.colorOverride=true});renderGraph();renderPanel();save()});
$('#pCustom').addEventListener('change',()=>{typing=false;renderChrome()});
$('#pSize').addEventListener('input',e=>{const ns=selNodes();if(!ns.length)return;once();ns.forEach(n=>n.r=+e.target.value);$('#pSizeV').textContent=e.target.value;renderGraph();save()});
$('#pSize').addEventListener('change',()=>{typing=false;renderChrome()});
$('#pAddChild').onclick=()=>{const n=selNodes()[0];if(n)addChild(n.id)};
$('#pDup').onclick=duplicate;$('#pDel').onclick=del;
$$('#eSeg button').forEach(b=>b.onclick=()=>{const e=S.edges.find(x=>x.id===sel.edge);if(!e||e.type===b.dataset.t)return;
  if(b.dataset.t==='hier'&&isAnc(e.to,e.from,S.edges,e.id)){toast('That would create a loop in the hierarchy');return}pushHistory();e.type=b.dataset.t;render();save()});
$('#eRev').onclick=()=>{const e=S.edges.find(x=>x.id===sel.edge);if(!e)return;if(isAnc(e.from,e.to,S.edges,e.id)){toast('Reversing would create a loop');return}pushHistory();[e.from,e.to]=[e.to,e.from];render();save()};
$('#eDel').onclick=del;
$('#rOp').addEventListener('input',e=>{const r=refById(sel.ref);if(!r)return;once();r.opacity=+e.target.value/100;$('#rOpV').textContent=e.target.value+'%';renderRefs();save()});
$('#rSc').addEventListener('input',e=>{const r=refById(sel.ref);if(!r)return;once();const cx=r.x+r.w/2,cy=r.y+r.h/2,ar=r.h/r.w;r.w=(r.base||r.w)*e.target.value/100;r.h=r.w*ar;r.x=cx-r.w/2;r.y=cy-r.h/2;$('#rScV').textContent=e.target.value+'%';renderRefs();save()});
['#rOp','#rSc'].forEach(s=>$(s).addEventListener('change',()=>{typing=false;renderChrome()}));
$('#rLock').onchange=e=>{const r=refById(sel.ref);if(!r)return;pushHistory();r.locked=e.target.checked;toast(r.locked?'Reference locked — dragging on it now pans the canvas. Click it to unlock.':'Reference unlocked — drag it to move');render();save()};
$('#rDel').onclick=del;

/* ---------- toast ---------- */
let toastT;function toast(msg,ms=2600){const t=$('#toast');t.textContent=msg;t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('on'),ms)}

/* ---------- export ---------- */
function fileBase(){return(S.title||'bubble map').replace(/[^\p{L}\p{N} _-]+/gu,'').trim().replace(/\s+/g,' ').slice(0,60)||'bubble map'}
async function download(name:string,data:string|Blob,mime:string){
  const r=await downloadFile(name,data,mime);
  toast(r==='saved'?'Saved '+name:r==='started'?'Downloading '+name:r==='declined'?'Download cancelled':r==='busy'?'Please wait a moment and try again':'Your browser blocked the download — use “Copy map data” instead',4000)}
function buildSVG(){
  const ex=mode==='explore',get=ex?xNode:byId,ns=ex?[...XS.keys()].map(xNode).filter(Boolean):S.nodes;if(!ns.length)throw new Error('The map is empty — add a circle first.');
  const ids=new Set(ns.map(n=>n.id)),pad=64,head=70;
  const b=ns.reduce((q,n)=>({x0:Math.min(q.x0,n.x-n.r),y0:Math.min(q.y0,n.y-n.r),x1:Math.max(q.x1,n.x+n.r),y1:Math.max(q.y1,n.y+n.r)}),{x0:Infinity,y0:Infinity,x1:-Infinity,y1:-Infinity});
  const x0=Math.floor(b.x0-pad),y0=Math.floor(b.y0-pad-head),w=Math.ceil(b.x1-b.x0+2*pad),h=Math.ceil(b.y1-b.y0+2*pad+head);
  const edges=S.edges.filter(e=>ids.has(e.from)&&ids.has(e.to)).map(e=>edgeHTML(e,{plain:true},get)).join('');
  const nodes=ns.map(n=>nodeHTML(n)).join('');
  return{w,h,str:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x0} ${y0} ${w} ${h}"><defs>${DEFS}</defs><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#ffffff"/><text x="${x0+pad}" y="${y0+pad}" font-size="24" font-weight="600" fill="#0b0b10" font-family="${FONT}">${esc(S.title)}</text>${edges}${nodes}</svg>`}}
async function svgToPNG(){const{w,h,str}=buildSVG();const sc=Math.min(2,8000/Math.max(w,h));const img=new Image();
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(str);await img.decode();
  const c=document.createElement('canvas');c.width=Math.round(w*sc);c.height=Math.round(h*sc);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
  return new Promise<Blob>((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('PNG encoding failed')),'image/png'))}
/** Single-file map data: the same structure as project.json, with photos and references embedded as data URLs. */
async function mapJSON(){const d:any=projectData(S,()=>undefined);d.app='Interactive Bubble Map';
  for(const n of d.nodes)for(const im of n.images){const b=PHOTOS.get(im.id);delete im.file;if(b)im.href=await blobToDataUrl(b)}
  d.refs=d.refs.map(r=>{const{file,...rest}=r;return{...rest,href:IMG[r.id]}});return JSON.stringify(d,null,2)}
async function exportZip(){const{blob,missing}=await exportProjectZip(S,id=>PHOTOS.get(id),id=>IMG[id]);
  if(missing.length)toast(`${missing.length} photo${missing.length>1?'s are':' is'} unavailable in this browser and could not be included`,5000);
  return download(fileBase()+' project.zip',blob,'application/zip')}
$('#bExport').onclick=e=>{e.stopPropagation();$('#colMenu').hidden=true;const m=$('#exMenu');m.hidden=!m.hidden;$('#bExport').setAttribute('aria-expanded',!m.hidden)};
document.addEventListener('pointerdown',e=>{const t=e.target as Element;if(!t.closest('.dd'))$('#exMenu').hidden=true;if(!t.closest('#colMenu')&&!t.closest('#bColors'))$('#colMenu').hidden=true});
$('#exMenu').addEventListener('click',async e=>{const b=e.target.closest('[data-x]');if(!b)return;$('#exMenu').hidden=true;const x=b.dataset.x;
  try{if(x==='copy'){const t=await mapJSON();await navigator.clipboard.writeText(t);toast('Map data copied to the clipboard');return}
    if(x==='zip'){toast('Packing project…');return exportZip()}
    if(x==='json')return download(fileBase()+'.json',await mapJSON(),'application/json');
    if(x==='svg')return download(fileBase()+'.svg',buildSVG().str,'image/svg+xml');
    if(x==='png'){toast('Rendering PNG…');const blob=await svgToPNG();return download(fileBase()+'.png',blob,'image/png')}}
  catch(err:any){toast(err&&err.message?err.message:'Export failed — please try again',4000)}});

/* ---------- import ---------- */
let pendingSvg=null;
function openImport(){if(viewer)return;$('#imp').hidden=false;impView('main');$('#file').value=''}
function closeImport(){$('#imp').hidden=true;pendingSvg=null}
function impView(v:string,msg?:string,err?:boolean){$('#impMain').hidden=v!=='main';$('#impSvg').hidden=v!=='svg';const s=$('#impStatus');s.hidden=v!=='status';
  if(v==='status'){s.className=err?'err':'';s.innerHTML=(err?'':'<div class="spin"></div>')+`<span>${esc(msg)}</span>`+(err?' <button class="link" id="impRetry">Try another file</button>':'');
    if(err)$('#impRetry').onclick=()=>impView('main')}}
$('#bImport').onclick=openImport;$('#impX').onclick=closeImport;
$('#imp').addEventListener('pointerdown',e=>{if(e.target.id==='imp')closeImport()});
$('#file').addEventListener('change',e=>{const f=e.target.files[0];if(f)importFile(f)});
const drop=$('#drop');
['dragenter','dragover'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.add('over')}));
['dragleave','drop'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.remove('over')}));
drop.addEventListener('drop',e=>{const f=e.dataTransfer.files[0];if(f)importFile(f)});
stage.addEventListener('dragover',e=>{if(mode==='edit'&&e.dataTransfer.types.includes('Files'))e.preventDefault()});
stage.addEventListener('drop',e=>{if(mode!=='edit')return;e.preventDefault();const f=e.dataTransfer.files[0];if(f){openImport();importFile(f)}});
$('#impSample').onclick=()=>{pushHistory();S=sample();clearSel();render();save();closeImport();requestAnimationFrame(()=>fitIds(null));toast('Sample map restored · Ctrl+Z to undo')};
$('#impBlank').onclick=()=>{pushHistory();S={title:'Untitled map',nodes:[],edges:[],refs:[],settings:{levelColors:[...S.settings.levelColors]}};clearSel();render();save();closeImport();view={x:svg.clientWidth/2,y:svg.clientHeight/2,k:1};applyView();toast('Blank map ready — click Add Node to begin · Ctrl+Z to undo',3500)};

async function importFile(f){
  const name=f.name||'file',ext=(name.split('.').pop()||'').toLowerCase(),type=f.type||'';
  impView('status',`Reading ${name}…`);
  try{
    if(f.size>60*1024*1024)throw new Error('This file is larger than 60 MB. Export a smaller board or a single frame.');
    if(ext==='zip'||/zip/.test(type))return await importZip(f);
    if(ext==='json'||type==='application/json')return await importJSON(await f.text());
    if(ext==='csv'||ext==='tsv'||type==='text/csv')return await importCSV(await f.text(),name);
    if(ext==='svg'||type==='image/svg+xml')return await importSVG(await f.text(),name);
    if(['png','jpg','jpeg','webp','gif'].includes(ext)||/^image\/(png|jpeg|webp|gif)$/.test(type))return await importImage(f,name);
    if(ext==='pdf'||type==='application/pdf')return await importPDF(f,name);
    throw new Error('That file type is not supported. Use PDF, SVG, PNG, JPG, CSV or a Bubble Map JSON file.')}
  catch(err:any){impView('status',err&&err.message?err.message:'The file could not be imported.',true)}}
function finishImport(msg:string,warnings:string[]=[]){if(mode!=='edit')setMode('edit');render();save();requestAnimationFrame(()=>fitIds(null));
  if(!warnings.length){closeImport();toast(msg,4200);return}
  /* Show problems clearly instead of failing silently. */
  const s=$('#impStatus');$('#impMain').hidden=true;$('#impSvg').hidden=true;s.hidden=false;s.className='warn';
  s.innerHTML=`<div><b>${esc(msg)}</b><p>${warnings.length} problem${warnings.length>1?'s':''} found:</p><ul>${warnings.slice(0,12).map(w=>`<li>${esc(w)}</li>`).join('')}${warnings.length>12?`<li>…and ${warnings.length-12} more</li>`:''}</ul><button class="btn pri" id="impDone">OK</button></div>`;
  $('#impDone').onclick=closeImport;$('#impDone').focus()}

function importJSON(txt){let d;try{d=JSON.parse(txt)}catch(e){throw new Error('This is not valid JSON.')}
  const src=d&&d.map?d.map:d,photos=new Map<string,Blob>();const warnings:string[]=[];
  for(const n of Array.isArray(src&&src.nodes)?src.nodes:[])if(n&&Array.isArray(n.images))n.images=n.images.filter(im=>{
    if(im&&typeof im.href==='string'&&/^data:image\/(png|jpe?g|webp|gif);/i.test(im.href)){try{photos.set(String(im.id),dataUrlToBlob(im.href));return true}catch(e){}}
    if(im)warnings.push(`A photo for “${String(n.label||n.id).slice(0,60)}” was missing from the file and was removed.`);return false});
  const m=clean(src,{});if(!m||(!m.map.nodes.length&&!m.map.refs.length))throw new Error('This JSON file is not an Interactive Bubble Map file (no circles found).');
  pushHistory();S=m.map;Object.assign(IMG,m.img);S.refs.forEach(r=>markAsset(r.id));photos.forEach((b,id)=>{PHOTOS.set(id,b);PURL.delete(id);markAsset(id)});clearSel();
  finishImport(`Imported “${S.title}” — ${S.nodes.length} circles, ${S.edges.length} connections · Ctrl+Z to undo`,warnings)}
/** Restores a complete project ZIP (see lib/projectZip.ts for the format). */
async function importZip(f:File){
  impView('status',`Unpacking ${f.name}…`);
  const r=await importProjectZip(f);
  const m=clean(r.project,{},true);
  if(!m||(!m.map.nodes.length&&!m.map.refs.length))throw new Error('This project has no concepts to restore.');
  r.refs.forEach((u,id)=>{if(m.map.refs.some(x=>x.id===id))IMG[id]=u});
  m.map.refs=m.map.refs.filter(x=>IMG[x.id]);
  pushHistory();S=m.map;
  r.photos.forEach((b,id)=>{PHOTOS.set(id,b);PURL.delete(id);markAsset(id)});S.refs.forEach(x=>markAsset(x.id));clearSel();
  const ph=photoIds().size;
  finishImport(`Project “${S.title}” restored — ${S.nodes.length} concepts, ${S.edges.length} connections, ${ph} photo${ph===1?'':'s'} · Ctrl+Z to undo`,r.warnings)}

function readDataURL(f){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(new Error('The file could not be read.'));r.readAsDataURL(f)})}
async function imgSize(src){const i=new Image();i.src=src;try{await i.decode()}catch(e){throw new Error('This image could not be opened — it may be damaged.')}return{w:i.naturalWidth||1000,h:i.naturalHeight||700}}
function addRefs(items){
  const b=S.nodes.length?bounds(S.nodes.map(n=>n.id)):null;
  const right=S.refs.reduce((m,r)=>Math.max(m,r.x+r.w),b?b.x1:-Infinity);
  let x=isFinite(right)?right+160:0,y=b?b.y0:0;const made=[];
  items.forEach(it=>{const s=Math.min(1.2,1600/Math.max(it.w,it.h)),w=it.w*s,h=it.h*s,id=uid();
    IMG[id]=it.src;const r={id,name:it.name,x,y,w,h,base:w,opacity:.92,locked:false};S.refs.push(r);made.push(r);y+=h+60});
  return made}
async function importImage(f,name){const src=await readDataURL(f);const{w,h}=await imgSize(src);pushHistory();const[r]=addRefs([{src,w,h,name}]);
  sel={nodes:new Set(),edge:null,ref:r.id};finishImport('Board added as a reference layer. Images are not converted — trace over it with new circles.')}

let pdfReady:Promise<any>|null=null;
function pdfLib(){if(!pdfReady)pdfReady=(async()=>{
    const [lib,worker]=await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.js?url')]);
    lib.GlobalWorkerOptions.workerSrc=worker.default;return lib})().catch(()=>{pdfReady=null;throw new Error('The PDF reader could not be loaded. Reload the page and try again, or export the board as PNG instead.')});
  return pdfReady}
async function importPDF(f,name){
  impView('status','Loading the PDF reader…');const lib=await pdfLib();
  let doc;try{doc=await lib.getDocument({data:new Uint8Array(await f.arrayBuffer()),isEvalSupported:false}).promise}catch(e){throw new Error('This PDF could not be opened — it may be damaged or password-protected.')}
  const N=Math.min(doc.numPages,8),items=[];
  for(let i=1;i<=N;i++){impView('status',`Rendering page ${i} of ${N}…`);const page=await doc.getPage(i);const v0=page.getViewport({scale:1});
    const vp=page.getViewport({scale:Math.min(3,2200/Math.max(v0.width,v0.height))});const c=document.createElement('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);await page.render({canvasContext:g,viewport:vp}).promise;
    items.push({src:c.toDataURL('image/jpeg',.88),w:c.width,h:c.height,name:N>1?`${name} · page ${i}`:name})}
  pushHistory();const made=addRefs(items);sel={nodes:new Set(),edge:null,ref:made[0].id};
  finishImport(`${N} PDF page${N>1?'s':''} added as reference${doc.numPages>8?` (first 8 of ${doc.numPages})`:''}. PDF content is not converted — trace over it with new circles.`)}

function parseCSV(t){t=t.replace(/^﻿/,'');const first=t.split(/\r?\n/)[0]||'';const cnt=ch=>first.split(ch).length;const d=[',',';','\t'].sort((a,b)=>cnt(b)-cnt(a))[0];
  const rows=[];let row=[],f='',q=false;
  for(let i=0;i<t.length;i++){const c=t[i];
    if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
    else if(c==='"'&&f==='')q=true;else if(c===d){row.push(f);f=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&t[i+1]==='\n')i++;row.push(f);rows.push(row);row=[];f=''}else f+=c}
  if(f!==''||row.length){row.push(f);rows.push(row)}return rows.map(r=>r.map(c=>c.trim()))}
function layoutForest(nodes,edges){
  const kids=new Map(),hasP=new Set();edges.forEach(e=>{if(!kids.has(e.from))kids.set(e.from,[]);kids.get(e.from).push(e.to);hasP.add(e.to)});
  const byid=new Map<string,any>(nodes.map(n=>[n.id,n])),placed=new Set<string>(),depth:Record<string,number>={};let ox=0;
  const roots=nodes.filter(n=>!hasP.has(n.id));const trees=roots.filter(r=>kids.has(r.id)),singles=roots.filter(r=>!kids.has(r.id));
  trees.forEach(root=>{const tk=new Map(),order=[root.id];placed.add(root.id);depth[root.id]=0;
    for(let i=0;i<order.length;i++){const id=order[i];tk.set(id,[]);for(const c of kids.get(id)||[])if(!placed.has(c)){placed.add(c);depth[c]=depth[id]+1;tk.get(id).push(c);order.push(c)}}
    const leaves=new Map();for(let i=order.length-1;i>=0;i--){const id=order[i],k=tk.get(id);leaves.set(id,k.length?k.reduce((s,c)=>s+leaves.get(c),0):1)}
    const per={};order.forEach(id=>{per[depth[id]]=(per[depth[id]]||0)+1});const Rd=[0];
    for(let d=1;per[d];d++)Rd[d]=Math.max(Rd[d-1]+(d===1?250:190),per[d]*125/(2*Math.PI));
    const ext=Rd[Rd.length-1]+90,cx=ox+ext;
    const place=(id,a0,a1)=>{const n=byid.get(id),d=depth[id],a=(a0+a1)/2;n.x=Math.round(cx+(d?Math.cos(a)*Rd[d]:0));n.y=Math.round(d?Math.sin(a)*Rd[d]*.82:0);
      let s=a0;const tot=leaves.get(id);tk.get(id).forEach(c=>{const span=(a1-a0)*leaves.get(c)/tot;place(c,s,s+span);s+=span})};
    place(root.id,-Math.PI/2,Math.PI*1.5);ox+=ext*2+120});
  const rest=nodes.filter(n=>!placed.has(n.id));rest.forEach(n=>{depth[n.id]=singles.includes(n)?-1:1});
  const cols=Math.max(1,Math.ceil(Math.sqrt(rest.length*1.6)));rest.forEach((n,i)=>{n.x=ox+70+(i%cols)*130+((Math.floor(i/cols)%2)*65);n.y=Math.floor(i/cols)*118-((Math.ceil(rest.length/cols)-1)*59)});
  return depth}
function importCSV(txt,name){
  const rows=parseCSV(txt).filter(r=>r.some(Boolean));if(!rows.length)throw new Error('The CSV file is empty.');
  const hdr=rows[0].map(h=>h.toLowerCase().replace(/[^a-z]/g,'')),col=list=>hdr.findIndex(h=>list.includes(h));
  const iL=col(['label','name','text','content','title','concept','node','topic','idea','sticky','stickynote','value','cardtitle']);
  let items=[];
  if(iL>=0){const iP=col(['parent','parentlabel','parentname','parentnode','parentid','belongsto','childof','parenttext']),iC=col(['color','colour','fill','fillcolor','fillcolour','backgroundcolor']),iT=col(['type','level','role','kind','tier']),iS=col(['size','radius','r']),iX=col(['x','posx','positionx']),iY=col(['y','posy','positiony']),iId=col(['id','nodeid','key','itemid']);
    rows.slice(1).forEach(r=>{const label=(r[iL]||'').trim();if(!label)return;items.push({label,key:iId>=0?r[iId]:'',parent:iP>=0?(r[iP]||'').trim():'',color:iC>=0?r[iC]:'',type:iT>=0?(r[iT]||'').toLowerCase():'',size:iS>=0?parseFloat(r[iS]):NaN,x:iX>=0?parseFloat(r[iX]):NaN,y:iY>=0?parseFloat(r[iY]):NaN})})}
  else rows.forEach(r=>r.forEach(c=>{if(c)items.push({label:c,parent:''})}));
  const seen=new Map(),list=[];items.forEach(it=>{const k=it.label.toLowerCase();if(!seen.has(k)){seen.set(k,it);list.push(it)}});
  if(!list.length)throw new Error('No text was found in the CSV file.');
  if(list.length>500)throw new Error(`This CSV has ${list.length} entries — the prototype imports up to 500.`);
  const nodes=[],edges=[],byKey=new Map(),byLabel=new Map();
  list.forEach(it=>{const n={id:uid(),label:it.label.slice(0,240),x:0,y:0,r:0,color:'',it};nodes.push(n);byLabel.set(it.label.toLowerCase(),n);if(it.key)byKey.set(String(it.key).toLowerCase(),n)});
  list.forEach((it,i)=>{if(!it.parent)return;const pk=it.parent.toLowerCase();let p=byKey.get(pk)||byLabel.get(pk);
    if(!p){p={id:uid(),label:it.parent.slice(0,240),x:0,y:0,r:0,color:'',it:{}};nodes.push(p);byLabel.set(pk,p)}
    const c=nodes[i];if(p===c||isAnc(c.id,p.id,edges))return;edges.push({id:uid(),from:p.id,to:c.id,type:'hier'})});
  const allXY=list.every(it=>isFinite(it.x)&&isFinite(it.y))&&nodes.length===list.length;
  const depth=allXY?{}:layoutForest(nodes,edges);
  nodes.forEach(n=>{const it=n.it||{},d=depth[n.id];
    if(allXY){n.x=it.x;n.y=it.y}
    let c=toHex(it.color);
    if(!c&&it.type){if(/main|root|primary|core|centre|center|^0$|^1$/.test(it.type))c=BLUE;else if(/second|^2$/.test(it.type))c=GREY;else if(/support|tert|^3$/.test(it.type))c=ORANGE}
    /* An explicit colour (or a type that maps to a different colour than the node's level) becomes an override; otherwise the node follows its level colour. */
    const lvl=levelColor(d===undefined||d<0?0:d);
    n.colorOverride=!!c&&c!==lvl;n.color=c||lvl;n.description='';n.images=[];
    n.r=isFinite(it.size)?clamp(it.size,16,200):(d===0?78:d===1?54:d>=2?44:48);delete n.it});
  const nb=nodes.reduce((b,n)=>({x0:Math.min(b.x0,n.x-n.r),y0:Math.min(b.y0,n.y-n.r),x1:Math.max(b.x1,n.x+n.r),y1:Math.max(b.y1,n.y+n.r)}),{x0:Infinity,y0:Infinity,x1:-Infinity,y1:-Infinity});
  const cur=S.nodes.length||S.refs.length?bounds(null):null;
  const dx=cur?cur.x1+200-nb.x0:-(nb.x0+nb.x1)/2,dy=cur?(cur.y0+cur.y1)/2-(nb.y0+nb.y1)/2:-(nb.y0+nb.y1)/2;
  nodes.forEach(n=>{n.x=Math.round(n.x+dx);n.y=Math.round(n.y+dy)});
  pushHistory();S.nodes.push(...nodes);S.edges.push(...edges);sel={nodes:new Set(nodes.map(n=>n.id)),edge:null,ref:null};
  finishImport(`Created ${nodes.length} editable circle${nodes.length>1?'s':''}${edges.length?` and ${edges.length} connection${edges.length>1?'s':''}`:''} from ${name}`)}

function b64(str){const bytes=new TextEncoder().encode(str);let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000) as unknown as number[]);return btoa(s)}
function analyzeSVG(txt){
  const doc=new DOMParser().parseFromString(txt,'image/svg+xml'),root=doc.documentElement;
  if(doc.getElementsByTagName('parsererror').length||!root||root.localName!=='svg')throw new Error('This SVG file could not be read.');
  root.querySelectorAll('script,foreignObject').forEach(e=>e.remove());
  [root,...root.querySelectorAll('*')].forEach(el=>[...el.attributes].forEach(a=>{if(/^on/i.test(a.name)||(/href$/i.test(a.name)&&!/^(#|data:image\/)/i.test(a.value.trim())))el.removeAttribute(a.name)}));
  const num=v=>v&&!/%/.test(v)?parseFloat(v):NaN;
  let vb=(root.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number);
  if(vb.length!==4||vb.some(v=>!isFinite(v))||vb[2]<=0||vb[3]<=0){const w=num(root.getAttribute('width')),h=num(root.getAttribute('height'));vb=w>0&&h>0?[0,0,w,h]:null}
  const host=document.createElement('div');host.style.cssText='position:fixed;left:-30000px;top:0;visibility:hidden;pointer-events:none';
  const el:any=document.importNode(root,true);const setVB=v=>{el.setAttribute('viewBox',v.join(' '));el.setAttribute('width',v[2]);el.setAttribute('height',v[3])};
  if(vb)setVB(vb);else{el.setAttribute('width','1000');el.setAttribute('height','1000')}
  host.appendChild(el);document.body.appendChild(host);
  const circles=[],texts=[],lines=[];
  try{
    if(!vb){const bb=el.getBBox();vb=[bb.x,bb.y,Math.max(1,bb.width),Math.max(1,bb.height)];setVB(vb)}
    const rect=el.getBoundingClientRect(),sx=vb[2]/(rect.width||1),sy=vb[3]/(rect.height||1);
    const P=(node,x,y)=>{const m=node.getScreenCTM();const p=new DOMPoint(x,y).matrixTransform(m);return{x:(p.x-rect.left)*sx,y:(p.y-rect.top)*sy}};
    const skip=n=>n.closest('defs,clipPath,mask,pattern,marker,symbol');
    el.querySelectorAll('circle,ellipse').forEach(c=>{if(skip(c))return;
      const cx=c.cx.baseVal.value,cy=c.cy.baseVal.value,rx=c.localName==='circle'?c.r.baseVal.value:c.rx.baseVal.value,ry=c.localName==='circle'?rx:c.ry.baseVal.value;
      const o=P(c,cx,cy),a=P(c,cx+rx,cy),b=P(c,cx,cy+ry),r=(Math.hypot(a.x-o.x,a.y-o.y)+Math.hypot(b.x-o.x,b.y-o.y))/2;if(r<6)return;
      circles.push({x:o.x,y:o.y,r,color:toHex(getComputedStyle(c).fill)||toHex(c.getAttribute('fill')),labels:[]})});
    el.querySelectorAll('text').forEach(t=>{if(skip(t))return;const sp=[...t.querySelectorAll('tspan')];let s;
      if(sp.length){const g=new Map();sp.forEach(x=>{const k=x.getAttribute('y')||x.getAttribute('dy')||'0';g.set(k,((g.get(k)||'')+' '+x.textContent).trim())});s=[...g.values()].filter(Boolean).join('\n')}else s=t.textContent.trim();
      s=s.replace(/[ \t]+/g,' ').trim();if(!s)return;const bb=t.getBBox();const c=P(t,bb.x+bb.width/2,bb.y+bb.height/2);texts.push({x:c.x,y:c.y,s})});
    el.querySelectorAll('line,polyline,path').forEach(l=>{if(skip(l))return;let pts=null;
      if(l.localName==='line')pts=[[l.x1.baseVal.value,l.y1.baseVal.value],[l.x2.baseVal.value,l.y2.baseVal.value]];
      else if(l.localName==='polyline'){const p=l.points;if(p.numberOfItems>=2)pts=[[p.getItem(0).x,p.getItem(0).y],[p.getItem(p.numberOfItems-1).x,p.getItem(p.numberOfItems-1).y]]}
      else{const m=(l.getAttribute('d')||'').trim().match(/^M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*L\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*$/i);if(m)pts=[[+m[1],+m[2]],[+m[3],+m[4]]]}
      if(pts)lines.push({a:P(l,pts[0][0],pts[0][1]),b:P(l,pts[1][0],pts[1][1]),arrow:!!(l.getAttribute('marker-end')||getComputedStyle(l).markerEnd!=='none')})})}
  finally{host.remove()}
  const loose=[];texts.forEach(t=>{let best=null;circles.forEach(c=>{const d=Math.hypot(t.x-c.x,t.y-c.y);if(d<c.r&&(!best||d<best.d))best={c,d}});best?best.c.labels.push(t):loose.push(t)});
  root.setAttribute('viewBox',vb.join(' '));root.setAttribute('width',String(vb[2]));root.setAttribute('height',String(vb[3]));
  if(!root.getAttribute('xmlns'))root.setAttribute('xmlns','http://www.w3.org/2000/svg');
  return{src:'data:image/svg+xml;base64,'+b64(new XMLSerializer().serializeToString(root)),w:vb[2],h:vb[3],circles,loose,lines}}
async function importSVG(txt,name){
  const res=analyzeSVG(txt);pushHistory();const[r]=addRefs([{src:res.src,w:res.w,h:res.h,name}]);sel={nodes:new Set(),edge:null,ref:r.id};render();save();
  const c=res.circles.length,t=res.loose.length,l=res.lines.length;
  if(!c&&!t){finishImport('SVG added as a reference layer. No circles or text labels were found that could become editable nodes.');return}
  pendingSvg={ref:r,res};
  $('#svgMsg').innerHTML=`<b>${esc(name)}</b> is on the canvas as a reference layer.<br><br>Inside it we found <b>${c}</b> circle${c===1?'':'s'}${c?` (${res.circles.filter(x=>x.labels.length).length} with labels)`:''}, <b>${t}</b> free-standing text label${t===1?'':'s'} and <b>${l}</b> straight line${l===1?'':'s'}. These can become editable circles placed exactly on top of the reference. Rectangles, freehand paths and embedded pictures stay in the reference image only.`;
  impView('svg')}
$('#svgKeep').onclick=()=>{pendingSvg=null;finishImport('SVG kept as a reference layer.')};
$('#svgConv').onclick=()=>{if(!pendingSvg)return;const{ref,res}=pendingSvg,s=ref.w/res.w;const W=p=>({x:Math.round(ref.x+p.x*s),y:Math.round(ref.y+p.y*s)});
  const made=[],cn=[];
  res.circles.forEach(c=>{const p=W(c);const n={id:uid(),label:c.labels.sort((a,b)=>a.y-b.y).map(t=>t.s).join('\n')||'',x:p.x,y:p.y,r:Math.round(clamp(c.r*s,16,220)),color:c.color||GREY};made.push({...n,colorOverride:!!c.color,color:c.color||GREY,description:'',images:[]});cn.push([c,made[made.length-1]])});
  res.loose.slice(0,300).forEach(t=>{const p=W(t),len=t.s.length;made.push({id:uid(),label:t.s.slice(0,240),x:p.x,y:p.y,r:Math.round(clamp(Math.sqrt(len)*9+20,30,80)),color:GREY,colorOverride:true,description:'',images:[]})});
  const edges=[],near=pt=>{let best=null;cn.forEach(([c,n])=>{const d=Math.hypot(pt.x-c.x,pt.y-c.y);if(d<c.r*1.3+8&&(!best||d<best.d))best={n,d}});return best&&best.n};
  res.lines.forEach(l=>{const a=near(l.a),b=near(l.b);if(a&&b&&a!==b&&!edges.some(e=>(e.from===a.id&&e.to===b.id)||(e.from===b.id&&e.to===a.id))){const type=l.arrow&&!isAnc(b.id,a.id,edges)?'hier':'assoc';edges.push({id:uid(),from:a.id,to:b.id,type})}});
  S.nodes.push(...made);S.edges.push(...edges);ref.opacity=.35;sel={nodes:new Set(made.map(n=>n.id)),edge:null,ref:null};
  pendingSvg=null;finishImport(`Converted ${made.length} element${made.length===1?'':'s'} into editable circles${edges.length?` and ${edges.length} connection${edges.length===1?'':'s'}`:''}. The reference is faded underneath for comparison.`)};

/* ---------- Share map (owner) ---------- */
type ShareState={id:string;key:string;createdAt:number;updatedAt:number;photos:Record<string,string>;hash:string};
let SH:ShareState|null=null,shBusy=false;
const shareLocalKey=(id:string)=>'ibm:share-state:v1:'+id;
function readLocalShare(id:string):ShareState|null{try{const raw=localStorage.getItem(shareLocalKey(id));return raw?JSON.parse(raw) as ShareState:null}catch{return null}}
function writeLocalShare(id:string,st:ShareState):void{try{localStorage.setItem(shareLocalKey(id),JSON.stringify(st))}catch{}}

const hashStr=(t:string)=>{let h=2166136261;for(let i=0;i<t.length;i++)h=Math.imul(h^t.charCodeAt(i),16777619);return(h>>>0).toString(36)+':'+t.length};
/** What recipients get: the map without reference layers, each photo pointing at its uploaded copy. */
function shareData(assets:Record<string,string>){const d:any=projectData(S,()=>undefined);d.refs=[];d.sharedAt=Date.now();
  for(const n of d.nodes)for(const im of n.images){delete im.file;im.asset=assets[im.id]||null}return d}
const contentHash=()=>{const d:any=projectData(S,()=>undefined);d.refs=[];return hashStr(JSON.stringify(d))};
function shBusySet(t:string|null){shBusy=!!t;$('#shBusy').hidden=!t;$('#shBusyT').textContent=t||'';$$('#share .btn').forEach(b=>{if(b.id!=='shCopy')b.disabled=!!t})}
function shError(t:string|null){$('#shErr').hidden=!t;$('#shErr').textContent=t||''}
const fmtTime=(ms:number)=>new Date(ms).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
async function openShare(){if(viewer||!currentId)return;$('#exMenu').hidden=true;$('#colMenu').hidden=true;$('#share').hidden=false;shError(null);
  ['#shNo','#shOff','#shOn','#shOthers'].forEach(x=>$(x).hidden=true);
  const be=getShareBackend();
  if(!be){shPill('na');$('#shNo').hidden=false;$('#shNoT').textContent='Prototype: sharing is not available on this deployment. '+'Share links need a hosting backend, and this copy of the app is running without one. Your map is safe in this browser; use Export → Project (ZIP) to send it to someone. (See the README for enabling sharing on your own hosting.)';return}
  shBusySet('Checking sharing…');const st=await be.ownerStatus();shBusySet(null);
  if(!st.ok){shPill('na');$('#shNo').hidden=false;$('#shNoT').textContent=(st as any).reason;return}
  try{SH=(await kvGet<ShareState>('share:'+currentId))||readLocalShare(currentId)}catch(e){SH=readLocalShare(currentId)}
  renderShare()}
function shPill(state:'on'|'off'|'na'){const p=$('#shPill');p.hidden=false;p.className='shpill '+state;
  p.textContent=state==='on'?'Sharing is on — the link below opens this map':state==='off'?'Sharing is off — no link exists for this map':'Sharing unavailable here'}
let shRevoked=false;
async function renderShare(){
  $('#shOff').hidden=!!SH;$('#shOn').hidden=!SH;shPill(SH?'on':'off');$('#shRevoked').hidden=!!SH||!shRevoked;
  $('#shWho').textContent='The map is stored on Claude’s servers, not on your computer, so the link works on any device. While this app runs inside Claude, people opening the link need to be signed in to a Claude account.';
  if(SH){const url=shareUrl(SH.id,SH.key);$('#shUrl').value=url;$('#shOpen').href=url;
    const fresh=SH.hash===contentHash(),st=$('#shState');st.className='shstate'+(fresh?' ok':'');
    st.innerHTML=fresh?'<b>Up to date.</b> ':'<b>You have changes that aren’t shared yet.</b> ';
    st.append(`Recipients see the version shared ${fmtTime(SH.updatedAt)}.`);$('#shUpdate').disabled=fresh}
  const be=getShareBackend();if(!be)return;
  try{const others=(await be.list()).filter(r=>!SH||r.id!==SH.id);$('#shOthers').hidden=!others.length;
    $('#shOtherList').innerHTML=others.map(r=>`<li><span>Link created ${esc(fmtTime(r.createdAt))}</span><button class="btn danger" data-off="${esc(r.id)}">Turn off</button></li>`).join('')}catch(e){}}
async function publish(fresh:boolean){
  const be=getShareBackend();if(!be||shBusy)return;shError(null);
  const st:ShareState=fresh||!SH?{id:newShareId(),key:newShareKey(),createdAt:Date.now(),updatedAt:0,photos:{},hash:''}:{...SH,photos:{...SH.photos}};
  const need=[...photoIds()];let n=0;
  try{
    for(const pid of need){if(st.photos[pid])continue;const b=PHOTOS.get(pid);if(!b)continue;shBusySet(`Uploading photos… ${++n}`);st.photos[pid]=await be.uploadPhoto(b)}
    shBusySet('Publishing the map…');
    st.updatedAt=Date.now();st.hash=contentHash();
    await be.writeSnapshot(st.id,await seal(shareData(st.photos),st.key),st.createdAt);
    // Persist the URL key immediately after the snapshot succeeds. Cleanup must
    // never make a successfully-created link appear to have failed.
    SH=st;
    writeLocalShare(currentId,SH);
    await kvSet('share:'+currentId,SH).catch(()=>{});
    for(const [pid,aid] of Object.entries(st.photos))if(!need.includes(pid)){
      try{await be.deletePhoto(aid);delete st.photos[pid]}catch(e){/* orphan cleanup can be retried later */}
    }
    writeLocalShare(currentId,SH);
    await kvSet('share:'+currentId,SH).catch(()=>{});
    shRevoked=false;toast(fresh?'Share link created':'Shared map updated')}
  catch(e:any){shError('The shared map could not be saved'+(e&&e.message?`: ${e.message}`:'.')+' Nothing was changed for recipients; please try again.')}
  finally{shBusySet(null);renderShare()}}
async function revokeShare(id:string|null){
  const be=getShareBackend();if(!be||shBusy)return;shError(null);shBusySet('Turning off the link…');
  try{const target=id||SH&&SH.id;if(!target)return;await be.deleteSnapshot(target);
    if(!id&&SH){for(const aid of Object.values(SH.photos))await be.deletePhoto(aid);SH=null;try{localStorage.removeItem(shareLocalKey(currentId))}catch{};await kvDel('share:'+currentId).catch(()=>{})}
    shRevoked=true;toast('Link turned off — it no longer opens the map')}
  catch(e:any){shError('The link could not be turned off: '+(e&&e.message||'please try again.'))}
  finally{shBusySet(null);renderShare()}}
/* Destructive buttons ask for a second click instead of a browser dialog. */
function confirmClick(btn:any,label:string,run:()=>void){if(btn.dataset.armed){delete btn.dataset.armed;btn.textContent=btn.dataset.label;run();return}
  btn.dataset.label=btn.textContent;btn.dataset.armed='1';btn.textContent=label;setTimeout(()=>{if(btn.dataset.armed){delete btn.dataset.armed;btn.textContent=btn.dataset.label}},4000)}
$('#bShare').onclick=()=>{shRevoked=false;openShare()};$('#shX').onclick=()=>{if(!shBusy)$('#share').hidden=true};
$('#share').addEventListener('pointerdown',e=>{if(e.target.id==='share'&&!shBusy)$('#share').hidden=true});
$('#shCreate').onclick=()=>publish(true);$('#shUpdate').onclick=()=>publish(false);
$('#shNew').onclick=e=>confirmClick(e.currentTarget,'Click again: old link stops working',async()=>{const old=SH;await revokeShare(null);if(!SH&&old)publish(true)});
$('#shRevoke').onclick=e=>confirmClick(e.currentTarget,'Click again to turn off',()=>revokeShare(null));
$('#shOtherList').addEventListener('click',e=>{const b=e.target.closest('[data-off]');if(b)confirmClick(b,'Confirm',()=>revokeShare(b.dataset.off))});
$('#shCopy').onclick=async()=>{const u=$('#shUrl').value;try{await navigator.clipboard.writeText(u);toast('Link copied')}catch(e){$('#shUrl').select();toast('Press Ctrl+C (⌘C) to copy the selected link')}};
$('#shOpen').outerHTML=`<a class="btn" id="shOpen" target="_blank" rel="noopener">Open as recipient</a>`;

/* ---------- Viewer mode (opened from a share link) ---------- */
function gate(title:string,text='',spinning=false){$('#gate').hidden=false;$('#gT').textContent=title;$('#gP').textContent=text;$('#gSpin').hidden=!spinning}
async function bootViewer(v:{id:string;key:string}){
  viewer=true;mode='explore';document.body.classList.add('viewer','explore');$('#title').readOnly=true;$('#title').tabIndex=-1;
  gate('Opening shared map…','',true);
  const be=getShareBackend();
  if(!be){gate('This link can’t be opened here','Shared links only work on the site where the map was shared.');return}
  let text:string|null;
  try{text=await be.readSnapshot(v.id)}
  catch(e:any){gate(e&&e.code==='signed_out'?'Sign in to view this map':'The map couldn’t be loaded',e&&e.code==='signed_out'?'This shared map is stored with Claude. Sign in to Claude, then open the link again.':'Check your connection and try again.');return}
  if(text===null){gate('This link is no longer active','The owner has turned off this link or replaced it with a new one. Ask them for the current link.');return}
  let data:any;try{data=await unseal(text,v.key)}catch(e){gate('This link is incomplete or incorrect','Make sure you copied the whole link, then try again.');return}
  const m=clean(data,{},true);if(!m){gate('This shared map is damaged','Ask the owner to update or recreate the link.');return}
  for(const n of Array.isArray(data.nodes)?data.nodes:[])for(const im of Array.isArray(n.images)?n.images:[])if(im&&im.asset)PURL.set(String(im.id),be.photoUrl(String(im.asset)));
  S=m.map;S.refs=[];X.focus=null;X.stack=[];XS=mainLayout(centerWorld());
  document.title=`${S.title} — Interactive Bubble Map`;$('#roBadge').hidden=false;
  $('#gate').hidden=true;render();requestAnimationFrame(()=>fitIds(null,false))}

/* ---------- Maps: home page, open, create, rename, delete ---------- */
const MAP_HASH=/^#map-(m[0-9a-f]{16})$/;
const emptyMap=(title:string):MapData=>({title,nodes:[],edges:[],refs:[],settings:{levelColors:[...DEFAULT_LEVELS]}});
function closeOverlays(){['#share','#imp','#lightbox','#exMenu','#colMenu'].forEach(x=>{$(x).hidden=true});cancelEditor()}
async function openMap(id:string,quiet=false){
  if(currentId===id&&!document.body.classList.contains('home'))return true;
  await flushSave();
  let data:any=null;try{data=await REPO.load(id)}catch(e){}
  const m=data&&clean(data,{},true);
  if(!m){if(!quiet)toast('That map could not be found');await showHome();return false}
  closeOverlays();
  S=m.map;curCreated=((await REPO.list()).find(x=>x.id===id)||{createdAt:Date.now()}).createdAt;await loadAssets();
  currentId=id;ready=true;H.undo=[];H.redo=[];clearSel();connectFrom=null;tool='select';SH=null;
  mode='edit';document.body.classList.remove('explore');X.focus=null;X.stack=[];XS=new Map();cancelAnimationFrame(xRaf);busy=false;
  document.body.classList.remove('home');$('#home').hidden=true;document.title=`${S.title||'Untitled map'} — Interactive Bubble Map`;
  if(location.hash!=='#map-'+id)location.hash='map-'+id;
  refKey='';photoKey='';render();requestAnimationFrame(()=>fitIds(null,false));return true}
async function showHome(){
  await flushSave();closeOverlays();ready=false;currentId=null;
  if(mode==='explore'){mode='edit';document.body.classList.remove('explore');cancelAnimationFrame(xRaf);busy=false}
  document.body.classList.add('home');document.body.classList.remove('dopen','popen');$('#home').hidden=false;document.title='Interactive Bubble Map';
  if(location.hash)history.replaceState(null,'',location.pathname+location.search);
  await renderHome()}
function previewSVG(p:MapPreview){
  const ns=(p&&Array.isArray(p.n)?p.n:[]).filter(a=>Array.isArray(a)&&a.slice(0,3).every(v=>isFinite(+v)));
  if(!ns.length)return'<span class="blank">Empty map</span>';
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;ns.forEach(([x,y,r])=>{x0=Math.min(x0,x-r);y0=Math.min(y0,y-r);x1=Math.max(x1,+x+ +r);y1=Math.max(y1,+y+ +r)});
  /* Never zoom in further than a 900×560 area, so a two-circle map looks small, not giant. */
  const pad=20,cx=(x0+x1)/2,cy=(y0+y1)/2,w=Math.max(x1-x0+pad*2,900),h=Math.max(y1-y0+pad*2,560);x0=cx-w/2+pad;y0=cy-h/2+pad;
  const lines=(Array.isArray(p.e)?p.e:[]).map(([a,b])=>{const A=ns[a],B=ns[b];return A&&B?`<line x1="${+A[0]}" y1="${+A[1]}" x2="${+B[0]}" y2="${+B[1]}" stroke="#c3cad6" stroke-width="${Math.max(2,w/220)}"/>`:''}).join('');
  const dots=ns.map(([x,y,r,c])=>`<circle cx="${+x}" cy="${+y}" r="${+r}" fill="${toHex(c)||GREY}"/>`).join('');
  return`<svg viewBox="${x0-pad} ${y0-pad} ${w} ${h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${lines}${dots}</svg>`}
const fmtDate=(ms:number)=>{const d=new Date(ms),now=new Date();return d.toDateString()===now.toDateString()?'today at '+d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):d.toLocaleDateString(undefined,{day:'numeric',month:'short',year:d.getFullYear()===now.getFullYear()?undefined:'numeric'})};
async function renderHome(){
  let list:MapMeta[]=[];try{list=await REPO.list()}catch(e){}
  const grid=$('#mapGrid');grid.textContent='';$('#homeEmpty').hidden=!!list.length;
  for(const m of list){
    let shared=false;try{shared=!!(await kvGet('share:'+m.id))}catch(e){}
    const card=document.createElement('article');card.className='mcard';card.dataset.id=m.id;
    card.innerHTML=`<button class="mprev" data-act="open">${previewSVG(m.preview)}</button><div class="mmeta"><h3 class="mtitle"></h3><p class="minfo"></p></div>
      <div class="macts"><button class="btn pri" data-act="open">Open</button><button class="btn" data-act="rename">Rename</button><button class="btn" data-act="share">Share map</button><button class="btn danger" data-act="delete">Delete</button></div>`;
    card.querySelector('.mprev').setAttribute('aria-label','Open '+(m.title||'Untitled map'));
    card.querySelector('.mtitle').textContent=m.title||'Untitled map';
    const info=card.querySelector('.minfo');info.textContent=`Edited ${fmtDate(m.updatedAt)} · ${m.nodeCount} concept${m.nodeCount===1?'':'s'}`;
    if(shared){const c=document.createElement('span');c.className='chip';c.textContent='Shared';info.append(c)}
    grid.append(card)}}
async function createMap(title:string){
  const id=newMapId(),t=(title||'').trim().slice(0,140)||'Untitled map';
  S=emptyMap(t);currentId=id;curCreated=Date.now();ready=true;await saveNow();ready=false;currentId=null;
  await openMap(id);toast(`“${t}” created — click Add Node to begin`,3500)}
async function deleteMap(id:string){
  const meta=(await REPO.list()).find(x=>x.id===id);let warn='';
  try{const sh:any=await kvGet('share:'+id);if(sh){const be=getShareBackend();
    if(be){try{await be.deleteSnapshot(sh.id);for(const aid of Object.values(sh.photos||{}))await be.deletePhoto(String(aid))}catch(e){warn=' Its share link could not be turned off — try again from another session.'}}
    await kvDel('share:'+id)}}catch(e){}
  await REPO.remove(id);gcAssets();await renderHome();toast(`“${meta?meta.title:'Map'}” deleted.${warn}`,warn?6000:3000)}
function startRename(card:any){const id=card.dataset.id,h=card.querySelector('.mtitle');if(!h)return;
  const inp=document.createElement('input');inp.className='mrename';inp.value=h.textContent;inp.maxLength=140;inp.setAttribute('aria-label','Map title');h.replaceWith(inp);inp.focus();inp.select();
  let done=false;const finish=async(keep:boolean)=>{if(done)return;done=true;const v=inp.value.trim();
    if(keep&&v&&v!==h.textContent){await REPO.rename(id,v.slice(0,140));toast('Map renamed')}await renderHome()};
  inp.addEventListener('keydown',e=>{if(e.key==='Enter')finish(true);else if(e.key==='Escape')finish(false);e.stopPropagation()});inp.addEventListener('blur',()=>finish(true))}
$('#mapGrid').addEventListener('click',async e=>{const b=e.target.closest('[data-act]');if(!b)return;const card=b.closest('.mcard'),id=card&&card.dataset.id;if(!id)return;
  const a=b.dataset.act;
  if(a==='open')openMap(id);
  else if(a==='rename')startRename(card);
  else if(a==='share'){if(await openMap(id))openShare()}
  else if(a==='delete')confirmClick(b,'Click again to delete',()=>deleteMap(id))});
$('#newMapForm').addEventListener('submit',e=>{e.preventDefault();const t=$('#newTitle').value;$('#newTitle').value='';createMap(t)});
$('#bHome').onclick=()=>showHome();
$('#addH').addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation()});
$('#addH').onclick=()=>{const id=sel.nodes.size===1?[...sel.nodes][0]:null;if(id&&mode==='edit')addChild(id)};
/* Importing a project file from the home page adds it as a new map. */
$('#homeImport').onclick=()=>$('#homeFile').click();
$('#homeFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  const id=newMapId();S=emptyMap(f.name.replace(/\.[^.]+$/,'').slice(0,140)||'Imported map');currentId=id;curCreated=Date.now();ready=true;await saveNow();ready=false;currentId=null;
  await openMap(id);openImport();await importFile(f);
  if(!S.nodes.length&&!S.refs.length){const msg=($('#impStatus span')||$('#impStatus')).textContent||'The file could not be imported.';ready=false;currentId=null;await REPO.remove(id);await showHome();toast(msg,6000)}});

/* ---------- start ---------- */
(async()=>{
  const v=parseViewHash(location.hash);if(v){await bootViewer(v);return}
  /* Inside Claude, only the owner (or an editor) gets the editor; other visitors are told to use a shared link. */
  if(inClaude()){gate('Loading…','',true);const u=await claudeUse('user',6000);
    if(u&&!(await u.isOwner())&&!(await u.canEdit())){viewer=true;document.body.classList.add('viewer');gate('This is a read-only map viewer','To explore a map, open the share link you were given.');return}
    $('#gate').hidden=true}
  await initStore();
  if(!storageOK){/* Storage blocked: keep the single-map behaviour for this visit. */
    try{const raw=localStorage.getItem(FALLBACK_KEY);const m=raw&&clean(JSON.parse(raw).map);S=m?m.map:sample()}catch(e){S=sample()}
    currentId='local';ready=true;document.body.classList.add('no-home');render();requestAnimationFrame(()=>fitIds(null,false));return}
  const h=location.hash.match(MAP_HASH);
  if(!(h&&await openMap(h[1],true)))await showHome();
  gcAssets()})();
addEventListener('resize',()=>{posEditor()});
addEventListener('hashchange',()=>{if(viewer||parseViewHash(location.hash)){location.reload();return}
  if(!ready&&!currentId&&!document.body.classList.contains('home'))return;
  const h=location.hash.match(MAP_HASH);if(h){openMap(h[1]);return}
  if((!location.hash||location.hash==='#')&&currentId&&currentId!=='local')showHome()});

}
