'use strict';
(() => {
const $ = q => document.querySelector(q);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PT = {PV:{n:'Poço de visita',net:'esgoto'},CI:{n:'Caixa de inspeção',net:'esgoto'},LE:{n:'Ligação de esgoto',net:'esgoto'},
            RG:{n:'Registro',net:'agua'},HD:{n:'Hidrante',net:'agua'},LA:{n:'Ligação de água',net:'agua'}};
const ST = {existente:'Existente',executada:'Executada',projetada:'Projetada',desativada:'Desativada'};
const NET = {agua:'Água',esgoto:'Esgoto'};
const COL = {agua:'#1565d8',esgoto:'#ef7d00'};
const RUAS = ['Av. Canal das Taxas','Rua da Amizade','Rua da Chegada','Av. Gilka Machado','R. Paulino Bazani'];
const KEY = 'redes-gps-v1:';
const lsGet = (k,d) => { try { const v = localStorage.getItem(KEY+k); return v ? JSON.parse(v) : d; } catch(e) { return d; } };
const lsSet = (k,v) => { try { localStorage.setItem(KEY+k, JSON.stringify(v)); return true; } catch(e) { return false; } };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const r7 = x => Math.round(x*1e7)/1e7;
const str = v => typeof v === 'string' ? v.slice(0,400) : (typeof v === 'number' ? String(v) : '');
const fmM = m => m == null ? '—' : m.toLocaleString('pt-BR',{maximumFractionDigits:m<100?1:0}) + ' m';
const fmDate = ms => new Date(ms).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'});
const stamp = () => { const d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };

/* ---------- dados ---------- */
function valid(v){ return v && (v.kind==='line'||v.kind==='point') && (v.net==='agua'||v.net==='esgoto') && Array.isArray(v.pts)
  && v.pts.length >= (v.kind==='line'?2:1) && v.pts.every(p => Array.isArray(p) && p.length===2 && Math.abs(p[0])<=90 && Math.abs(p[1])<=180)
  && (v.kind==='line' || PT[v.pt]); }
function clean(v,id){ return {id, kind:v.kind, net:v.net, pt:v.kind==='point'?v.pt:'', pts:v.pts.map(p=>[r7(+p[0]),r7(+p[1])]),
  st:ST[v.st]?v.st:'existente', dn:str(v.dn), mat:str(v.mat), rua:str(v.rua), prof:str(v.prof), obs:str(v.obs), upd:typeof v.upd==='number'?v.upd:0}; }
let items = new Map();
for (const v of lsGet('items',[])) if (valid(v) && v.id) items.set(v.id, clean(v, v.id));
let last = lsGet('last',{agua:{st:'existente',dn:'',mat:'PVC',rua:''},esgoto:{st:'existente',dn:'',mat:'PVC ocre (esgoto)',rua:''}});
let cur=null, curNew=false, mode='sel', ptype='PV', draft=null, armDel=false;
let rot=Object.assign({rua:true,dn:true,len:false,tot:true,exe:true},lsGet('rotulos',{})), view=lsGet('view-redes','ambas'), show={agua:view!=='esgoto',esgoto:view!=='agua'}, me=null, follow=false, watchId=null, gotFix=false;
function persist(){ if(!lsSet('items',[...items.values()])) toast('Memória do aparelho cheia — exporte um backup'); }
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch(e) {}

/* ---------- mapa ---------- */
const start = lsGet('view',{c:[-23.0128,-43.4712],z:17});
const map = L.map('map',{zoomControl:false,maxZoom:21,doubleClickZoom:false}).setView(start.c,start.z);
const canvas = L.canvas({padding:.5,tolerance:12});
const bases = {
  ruas: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:21,maxNativeZoom:19,attribution:'© OpenStreetMap'}),
  sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:21,maxNativeZoom:19,attribution:'Imagens © Esri, Maxar'})
};
let baseName = lsGet('base','ruas'); if(!bases[baseName]) baseName='ruas';
bases[baseName].addTo(map);
const updBaseBtn = () => { $('#btnBase').textContent = baseName==='ruas' ? 'Satélite' : 'Mapa'; };
updBaseBtn();
$('#btnBase').onclick = () => { map.removeLayer(bases[baseName]); baseName = baseName==='ruas'?'sat':'ruas'; bases[baseName].addTo(map); lsSet('base',baseName); updBaseBtn(); };
const gNet=L.layerGroup().addTo(map), gEdit=L.layerGroup().addTo(map), gDraft=L.layerGroup().addTo(map), gMe=L.layerGroup().addTo(map);
map.on('moveend',()=>{ const c=map.getCenter(); lsSet('view',{c:[c.lat,c.lng],z:map.getZoom()}); });
map.on('zoomend',()=>render());
map.on('dragstart',()=>{ if(follow){ follow=false; updLoc(); } });

const ll = p => L.latLng(p[0],p[1]);
const len = pts => { let L2=0; for(let i=1;i<pts.length;i++) L2 += map.distance(ll(pts[i-1]),ll(pts[i])); return L2; };
function midLL(pts){ const half=len(pts)/2; let a=0; for(let i=1;i<pts.length;i++){ const d=map.distance(ll(pts[i-1]),ll(pts[i])); if(a+d>=half){ const t=d?(half-a)/d:0; return [pts[i-1][0]+(pts[i][0]-pts[i-1][0])*t, pts[i-1][1]+(pts[i][1]-pts[i-1][1])*t]; } a+=d; } return pts[0]; }
function snapHit(latlng,net){ const p=map.latLngToContainerPoint(latlng); let best=null, bd=18;
  for(const it of items.values()) for(const q of it.pts){ const d=p.distanceTo(map.latLngToContainerPoint(ll(q))); if(d<bd){ bd=d; best=q; } }
  return best ? [best[0],best[1]] : null; }

/* ---------- seguir a rua (OSRM / OpenStreetMap) ---------- */
let road = lsGet('road', true), busy = Promise.resolve(), pending = 0, failT = 0;
const OSRM = 'https://routing.openstreetmap.de/routed-foot';
async function osrm(path){ const ctl=new AbortController(), t=setTimeout(()=>ctl.abort(),8000);
  try{ const r=await fetch(OSRM+path,{signal:ctl.signal}); if(!r.ok) throw new Error('osrm'); return await r.json(); } finally{ clearTimeout(t); } }
function roadFail(){ if(Date.now()-failT>20000){ failT=Date.now(); toast('Sem acesso às ruas agora — ligando os pontos em linha reta'); } }
async function toRoad(p){
  try{ const j=await osrm(`/nearest/v1/foot/${p[1]},${p[0]}?number=1`); const w=j.waypoints&&j.waypoints[0];
    if(w && w.distance<40) return [r7(w.location[1]),r7(w.location[0])]; }catch(e){ roadFail(); }
  return p; }
async function roadPath(a,b){
  try{ const j=await osrm(`/route/v1/foot/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`); const rt=j.routes&&j.routes[0];
    const straight=map.distance(ll(a),ll(b));
    if(rt && rt.geometry && rt.distance <= straight*1.6+40){ let c=rt.geometry.coordinates.map(q=>[r7(q[1]),r7(q[0])]); c[0]=a; c[c.length-1]=b;
      const k=Math.cos(a[0]*Math.PI/180)*111320, m=c.map(p=>[p[1]*k,p[0]*110540]), keep=new Set(rdp(m,1.5).map(p=>m.indexOf(p)));
      c=c.filter((_,i)=>keep.has(i)); return c.slice(1); } }
  catch(e){ roadFail(); }
  return [b]; }
function addDraftPoint(p, exact){
  if(!draft) draft={net:mode,pts:[],segs:[]};
  const d=draft;
  if(!road){ d.pts.push(p); d.segs.push(1); drawDraft(); updBar(); return; }
  pending++; updBar();
  busy = busy.then(async()=>{
    const q = exact ? p : await toRoad(p);
    if(draft!==d) return;
    if(!d.pts.length){ d.pts.push(q); d.segs.push(1); return; }
    const add = await roadPath(d.pts[d.pts.length-1], q);
    if(draft!==d) return;
    d.pts.push(...add); d.segs.push(add.length);
  }).catch(()=>{}).then(()=>{ pending--; drawDraft(); updBar(); });
}

/* ---------- desenho ---------- */
let curPolys=[];
function render(){
  gNet.clearLayers(); gEdit.clearLayers(); curPolys=[]; lineDisp=[];
  const z=map.getZoom(), order={desativada:0,existente:1,projetada:2,executada:3};
  const list=[...items.values()].filter(i=>!(cur&&cur.id===i.id)); if(cur) list.push(cur);
  drawLines(list.filter(i=>i.kind==='line'&&show[i.net]));
  drawLabels(z);
  list.filter(i=>i.kind==='point'&&show[i.net]).forEach(drawPoint);
  if(cur && mode==='sel' && cur.kind==='line') drawHandles();
}
/* redes lado a lado: água de um lado do eixo, esgoto do outro (deslocamento só no desenho) */
const SIDE={agua:1,esgoto:-1};
function sideOffset(px,net,d){
  const q=[]; for(const p of px){ const l=q[q.length-1]; if(!l||Math.hypot(p[0]-l[0],p[1]-l[1])>.5) q.push(p); }
  if(q.length<2) return {pts:q.length?q:px,s:SIDE[net]};
  const cx=q[q.length-1][0]-q[0][0], cy=q[q.length-1][1]-q[0][1];
  const s=SIDE[net]*((cx<-1e-6||(Math.abs(cx)<=1e-6&&cy<0))?-1:1), off=d*s;
  const seg=[]; for(let i=0;i<q.length-1;i++){ const dx=q[i+1][0]-q[i][0], dy=q[i+1][1]-q[i][1], L1=Math.hypot(dx,dy); seg.push([-dy/L1,dx/L1]); }
  const pts=q.map((p,i)=>{ const a=seg[Math.max(0,i-1)], b=seg[Math.min(seg.length-1,i)]; let mx=a[0]+b[0], my=a[1]+b[1]; const ml=Math.hypot(mx,my);
    if(ml<1e-6){ mx=b[0]; my=b[1]; } else { mx/=ml; my/=ml; } const k=off/Math.max(mx*b[0]+my*b[1],.5); return [p[0]+mx*k,p[1]+my*k]; });
  return {pts,s};
}
function midNorm(px,fr){ fr=fr==null?.5:fr; let T=0; for(let i=1;i<px.length;i++) T+=Math.hypot(px[i][0]-px[i-1][0],px[i][1]-px[i-1][1]);
  let a=0; for(let i=1;i<px.length;i++){ const dx=px[i][0]-px[i-1][0], dy=px[i][1]-px[i-1][1], d=Math.hypot(dx,dy);
    if(d>0 && a+d>=T*fr){ const t=(T*fr-a)/d; return [px[i-1][0]+dx*t, px[i-1][1]+dy*t, -dy/d, dx/d]; } a+=d; }
  return [px[0][0],px[0][1],0,-1]; }
function dispLL(pts,net,d){
  const r=sideOffset(pts.map(p=>{ const q=map.latLngToLayerPoint(ll(p)); return [q.x,q.y]; }),net,d);
  return {ll:r.pts.map(p=>map.layerPointToLatLng(L.point(p[0],p[1]))), px:r.pts, s:r.s};
}
const fmL=m=>m.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+' m';
function labelOf(it){ const t=[]; if(rot.dn&&it.dn) t.push('DN '+it.dn); if(rot.len) t.push(fmL(len(it.pts))); return t.join(' · '); }
/* nomes de rua: mesma rua escrita de jeitos diferentes conta como uma só */
const ruaKey=r=>String(r||'').trim().replace(/\s+/g,' ').replace(/^R\.?\s+/i,'Rua ').replace(/^Av\.?\s+/i,'Avenida ').replace(/^Tv\.?\s+|^Trav\.?\s+/i,'Travessa ').replace(/^Estr\.?\s+/i,'Estrada ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
function ruaGroups(list){ const g=new Map();
  for(const it of list){ if(!it.rua) continue; const k=ruaKey(it.rua); if(!g.has(k)) g.set(k,new Map()); const m=g.get(k); m.set(it.rua.trim(),(m.get(it.rua.trim())||0)+1); }
  const disp=new Map(); for(const [k,m] of g) disp.set(k,[...m.entries()].sort((a,b)=>b[1]-a[1]||b[0].length-a[0].length)[0][0]);
  return disp; }
/* posiciona rótulos sem sobrepor: nome da rua uma vez por rua (ou de novo só bem mais à frente), DN/metragem por trecho */
/* junta trechos seguidos (pontas encostadas) que têm a mesma chave numa linha só */
function chains(entries,keyFn,tol){
  const groups=new Map(); for(const e of entries){ if(e.px.length<2) continue; const k=keyFn(e); if(k==null) continue; if(!groups.has(k)) groups.set(k,[]); groups.get(k).push(e); }
  const out=[], near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<=tol;
  for(const [k,list] of groups){ const left=list.slice();
    while(left.length){ const first=left.shift(); let px=first.px.slice(); let grew=true;
      while(grew){ grew=false;
        for(let i=0;i<left.length;i++){ const q=left[i].px, A=px[0], B=px[px.length-1], qa=q[0], qb=q[q.length-1];
          if(near(B,qa)) px=px.concat(q.slice(1)); else if(near(B,qb)) px=px.concat(q.slice(0,-1).reverse());
          else if(near(A,qb)) px=q.slice(0,-1).concat(px); else if(near(A,qa)) px=q.slice(1).reverse().concat(px); else continue;
          left.splice(i,1); grew=true; break; } }
      out.push({key:k,it:first.it,px,s:first.s}); } }
  return out; }
function layoutLabels(entries,o){
  const placed=[], out=[], disp=ruaGroups(entries.map(e=>e.it)), seen=new Map();
  const box=(x,y,w,h,a)=>{ const c=Math.abs(Math.cos(a)), sn=Math.abs(Math.sin(a)), W=w*c+h*sn, H=w*sn+h*c; return [x-W/2-2,y-H/2-2,x+W/2+2,y+H/2+2]; };
  const hit=b=>placed.some(p=>!(b[2]<p[0]||b[0]>p[2]||b[3]<p[1]||b[1]>p[3]));
  const plen=px=>{ let T=0; for(let i=1;i<px.length;i++) T+=Math.hypot(px[i][0]-px[i-1][0],px[i][1]-px[i-1][1]); return T; };
  if(rot.rua){
    const byLen=chains(entries.filter(e=>e.it.rua),e=>e.it.net+'|'+ruaKey(e.it.rua),o.tol).map(e=>({...e,L:plen(e.px)})).sort((a,b)=>b.L-a.L);
    for(const e of byLen){ const k=ruaKey(e.it.rua), text=disp.get(k), w=o.measure(text,true), h=o.hs;
      if(e.L<w*.6) continue;
      const prev=seen.get(k)||[];
      for(const fr of [.5,.3,.7]){ const m=midNorm(e.px,fr);
        if(prev.some(q=>Math.hypot(q[0]-m[0],q[1]-m[1])<o.repeat)) break;
        let a=Math.atan2(-m[2],m[3]); if(a>Math.PI/2) a-=Math.PI; if(a<=-Math.PI/2) a+=Math.PI;
        const x=m[0]-m[2]*e.s*o.ks, y=m[1]-m[3]*e.s*o.ks, b=box(x,y,w,h,a);
        if(hit(b)) continue;
        placed.push(b); prev.push([x,y]); seen.set(k,prev); out.push({x,y,a,text,street:true}); break; } } }
  const dnEntries = rot.len ? entries : chains(entries,e=>labelOf(e.it)?[e.it.net,e.it.st,labelOf(e.it),ruaKey(e.it.rua)].join('|'):null,o.tol);
  for(const e of dnEntries){ const t=labelOf(e.it); if(!t||e.px.length<2) continue; const w=o.measure(t,false), h=o.hd;
    for(const fr of [.5,.35,.65,.2,.8]){ const m=midNorm(e.px,fr), x=m[0]+m[2]*e.s*o.kd, y=m[1]+m[3]*e.s*o.kd, b=box(x,y,w,h,0);
      if(hit(b)) continue; placed.push(b); out.push({x,y,a:0,text:t,street:false,color:e.it.st==='desativada'?'#5b6570':COL[e.it.net]}); break; } }
  return out; }
/* deixa a linha reta: tira zigue-zagues menores que eps (Douglas-Peucker) */
function rdp(px,eps){ if(px.length<3) return px;
  const keep=new Uint8Array(px.length); keep[0]=keep[px.length-1]=1; const st=[[0,px.length-1]];
  while(st.length){ const [a,b]=st.pop(); let md=-1, mi=-1; const ax=px[a][0], ay=px[a][1], dx=px[b][0]-ax, dy=px[b][1]-ay, L2=dx*dx+dy*dy;
    for(let i=a+1;i<b;i++){ let t=L2?((px[i][0]-ax)*dx+(px[i][1]-ay)*dy)/L2:0; t=Math.max(0,Math.min(1,t)); const d=Math.hypot(px[i][0]-(ax+t*dx),px[i][1]-(ay+t*dy)); if(d>md){ md=d; mi=i; } }
    if(md>eps){ keep[mi]=1; st.push([a,mi],[mi,b]); } }
  return px.filter((_,i)=>keep[i]); }
const LWm=it=>it.net==='esgoto'?(it.st==='executada'?6:4):(it.st==='executada'?5:3);
/* trechos seguidos da mesma rede e situação viram uma linha contínua e reta */
function drawLines(ls){
  const order={desativada:0,existente:1,projetada:2,executada:3};
  const raw=ls.map(it=>({it,px:it.pts.map(p=>{ const q=map.latLngToLayerPoint(ll(p)); return [q.x,q.y]; }),s:1}));
  const ch=chains(raw,e=>e.it.net+'|'+e.it.st,6).sort((a,b)=>(a.it.net===b.it.net?0:a.it.net==='esgoto'?-1:1)||order[a.it.st]-order[b.it.st]);
  for(const c of ch){ const it=c.it, r=sideOffset(rdp(c.px,2.5),it.net,2);
    L.polyline(r.pts.map(p=>map.layerPointToLatLng(L.point(p[0],p[1]))),{renderer:canvas,color:it.st==='desativada'?'#8a9299':COL[it.net],weight:LWm(it),opacity:it.st==='projetada'?.5:.95,lineCap:'round',lineJoin:'round',interactive:false}).addTo(gNet); }
  for(const it of ls) drawLine(it);
}
let lineDisp=[];
function drawLine(it,z){
  const sel=cur&&cur.id===it.id, w=LWm(it);
  const c=it.st==='desativada'?'#8a9299':COL[it.net], op=it.st==='projetada'?.5:.95, disp=dispLL(it.pts,it.net,2);
  if(sel) curPolys.push(L.polyline(disp.ll,{renderer:canvas,color:'#d81b60',opacity:.3,weight:w+12,interactive:false}).addTo(gNet));
  if(sel) curPolys.push(L.polyline(disp.ll,{renderer:canvas,color:c,weight:w,opacity:op,lineCap:'round',lineJoin:'round',interactive:false}).addTo(gNet));
  const pl=L.polyline(disp.ll,{renderer:canvas,color:c,weight:w+10,opacity:0,bubblingMouseEvents:false}).addTo(gNet); // área de toque
  pl.on('click',e=>itemClick(it.id,e.latlng));
  lineDisp.push({it,px:disp.px,s:disp.s});
}
function drawLabels(z){
  if(z<16) return;
  const labs=layoutLabels(lineDisp,{measure:(t,st)=>t.length*(st?6.1:6.0)+5,hs:14,hd:13,ks:11,kd:10,repeat:600,tol:6});
  for(const l of labs) L.marker(map.layerPointToLatLng(L.point(l.x,l.y)),{interactive:false,keyboard:false,
    icon:L.divIcon({className:'dn'+(l.street?' st':''),iconSize:[0,0],html:`<span style="${l.street?`transform:translate(-50%,-50%) rotate(${(l.a*180/Math.PI).toFixed(1)}deg)`:`color:${l.color}`}">${esc(l.text)}</span>`})}).addTo(gNet);
}
function drawPoint(it){
  const sel=cur&&cur.id===it.id;
  const m=L.marker(ll(it.pts[0]),{draggable:sel&&mode==='sel',keyboard:false,icon:L.divIcon({className:'pm'+(sel?' sel':''),iconSize:[30,30],
    html:`<div class="${it.net==='agua'?'sq':'ci'} ${it.st}" style="background:${COL[it.net]}">${esc(it.pt)}</div>`})}).addTo(gNet);
  m.on('click',e=>itemClick(it.id,e.latlng));
  if(sel) m.on('dragend',()=>{ const p=m.getLatLng(); cur.pts[0]=[r7(p.lat),r7(p.lng)]; metaRefresh(); });
}
function drawHandles(){
  const pts=cur.pts;
  pts.forEach((p,i)=>{
    const v=L.marker(ll(p),{draggable:true,keyboard:false,icon:L.divIcon({className:'vx',iconSize:[26,26],html:'<div></div>'})}).addTo(gEdit);
    v.on('drag',()=>{ const q=v.getLatLng(); cur.pts[i]=[r7(q.lat),r7(q.lng)]; curPolys.forEach(pl=>pl.setLatLngs(cur.pts)); });
    v.on('dragend',()=>{ metaRefresh(); render(); });
    v.on('click',()=>{ if(cur.pts.length<=2){ toast('Um trecho precisa de pelo menos 2 pontos'); return; }
      toast('Remover este vértice?','Remover',()=>{ cur.pts.splice(i,1); metaRefresh(); render(); }); });
  });
  for(let i=1;i<pts.length;i++){
    const mpt=[(pts[i-1][0]+pts[i][0])/2,(pts[i-1][1]+pts[i][1])/2];
    const h=L.marker(ll(mpt),{draggable:true,keyboard:false,icon:L.divIcon({className:'mdh',iconSize:[22,22],html:'<div>+</div>'})}).addTo(gEdit);
    let ins=false;
    h.on('dragstart',()=>{ cur.pts.splice(i,0,mpt.slice()); ins=true; });
    h.on('drag',()=>{ const q=h.getLatLng(); cur.pts[i]=[r7(q.lat),r7(q.lng)]; curPolys.forEach(pl=>pl.setLatLngs(cur.pts)); });
    h.on('dragend',()=>{ metaRefresh(); render(); });
    h.on('click',()=>{ if(!ins){ cur.pts.splice(i,0,[r7(mpt[0]),r7(mpt[1])]); metaRefresh(); render(); } });
  }
}
function drawDraft(){
  gDraft.clearLayers(); if(!draft) return;
  const c=COL[draft.net];
  if(draft.pts.length===1) L.circleMarker(ll(draft.pts[0]),{renderer:canvas,radius:4,stroke:false,fillColor:c,fillOpacity:1,interactive:false}).addTo(gDraft);
  else L.polyline(dispLL(draft.pts,draft.net,2).ll,{renderer:canvas,color:c,weight:draft.net==='esgoto'?4:3,opacity:.95,lineCap:'round',lineJoin:'round',interactive:false}).addTo(gDraft);
}

/* ---------- toques ---------- */
map.on('click',e=>tapAt(e.latlng,true));
function itemClick(id,latlng){ if(mode==='sel'){ if(!cur||cur.id!==id) openItem(id); } else tapAt(latlng,true); }
function tapAt(latlng,doSnap){
  const net = (mode==='agua'||mode==='esgoto') ? mode : mode==='ponto' ? PT[ptype].net : null;
  const hit = doSnap ? snapHit(latlng,net) : null, p = hit || [r7(latlng.lat),r7(latlng.lng)];
  if(mode==='sel'){ if(cur) closeSheet(true); $('#results').hidden=true; }
  else if(mode==='agua'||mode==='esgoto') addDraftPoint(p, !!hit);
  else if(mode==='ponto') placePoint(p, !!hit);
}
async function placePoint(p, exact){
  if(road && !exact){ pending++; updBar(); try{ p = await toRoad(p); } finally{ pending--; updBar(); } }
  if(mode==='ponto') newPoint(p);
}
function hereOk(){
  if(!me){ toast('Aguardando sinal do GPS…'); startGPS(); return null; }
  if(me.acc>30) toast('Atenção: precisão do GPS está em ±'+Math.round(me.acc)+' m');
  return [r7(me.lat),r7(me.lng)];
}

/* ---------- modos ---------- */
function setMode(m){
  if(cur) closeSheet(true);
  if(draft && draft.pts.length>1 && m!==draft.net) saveDraftQuiet();
  draft=null; drawDraft(); mode=m;
  document.querySelectorAll('.tool').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===m));
  map.getContainer().style.cursor = m==='sel' ? '' : 'crosshair';
  updBar(); render();
}
document.querySelectorAll('.tool').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
const roadBtn=()=>`<button class="btn tgl" data-a="road" aria-pressed="${road}">${road?'✓ ':''}Seguir a rua</button>`;
function updBar(){
  const bar=$('#drawbar'); let h='';
  if(mode==='agua'||mode==='esgoto'){
    const n=draft?draft.segs.length:0, nm=NET[mode];
    const info = pending ? 'Buscando a rua…' : !n ? `<b style="color:${COL[mode]}">${nm}:</b> toque no início da rede e depois no fim de cada trecho${road?' — a linha acompanha a rua':''}.` : `<b>${n} ponto${n>1?'s':''}</b> · ${fmM(len(draft.pts))}`;
    h = `<p>${info}</p>${roadBtn()}<button class="btn gpsb" data-a="here">+ Aqui (GPS)</button>`
      + (n ? `<button class="btn" data-a="undo">Desfazer</button><button class="btn" data-a="cancel">Cancelar</button><button class="btn pri" data-a="done"${n<2&&!pending?' disabled':''}>Concluir</button>` : '');
  } else if(mode==='ponto'){
    h = `<div class="pts">${Object.entries(PT).map(([k,v])=>`<button class="pt" data-pt="${k}" style="--c:${COL[v.net]}" aria-pressed="${k===ptype}">${k} · ${v.n}</button>`).join('')}</div><p>${pending?'Buscando a rua…':'Escolha o tipo e toque no mapa, ou marque onde você está.'}</p>${roadBtn()}<button class="btn gpsb" data-a="herePt">Marcar aqui (GPS)</button>`;
  } else if(!items.size){
    h = `<p><b>Comece:</b> toque em <b style="color:var(--agua)">Rede de água</b> ou <b style="color:var(--esg)">Rede de esgoto</b> e marque o traçado no mapa. Toque numa rede já desenhada para editar.</p>`;
  }
  bar.innerHTML=h; bar.hidden=!h;
}
$('#drawbar').addEventListener('click',e=>{
  const b=e.target.closest('button'); if(!b) return;
  if(b.dataset.pt){ ptype=b.dataset.pt; updBar(); return; }
  const a=b.dataset.a;
  if(a==='road'){ road=!road; lsSet('road',road); toast(road?'A linha vai acompanhar a rua':'Linha reta entre os pontos'); updBar(); return; }
  if(a==='here'){ const p=hereOk(); if(!p) return; map.panTo(ll(p)); addDraftPoint(p,false); return; }
  else if(a==='herePt'){ const p=hereOk(); if(!p) return; map.panTo(ll(p)); placePoint(p,false); return; }
  else if(a==='undo'){ if(pending) return; const k=draft.segs.pop()||1; draft.pts.splice(-k); if(!draft.segs.length) draft=null; }
  else if(a==='cancel') draft=null;
  else if(a==='done'){ busy.then(()=>finishDraft()); return; }
  drawDraft(); updBar();
});
document.addEventListener('keydown',e=>{ if(e.target.closest('input,textarea'))return;
  if(e.key==='Escape'){ if(cur) closeSheet(true); else if(!$('#panel').hidden) $('#panel').hidden=true; else { draft=null; drawDraft(); updBar(); } }
  if(e.key==='Enter'&&draft) busy.then(()=>finishDraft()); });

/* ---------- ficha ---------- */
const sheetEl=$('#sheet'), panelEl=$('#panel');
const readOnlyRua=it=>false;
function finishDraft(){
  if(!draft||draft.pts.length<2){ toast('Marque pelo menos 2 pontos'); return; }
  const L1=last[draft.net];
  cur={id:uid(),kind:'line',net:draft.net,pt:'',pts:draft.pts,st:L1.st,dn:L1.dn,mat:L1.mat,rua:L1.rua,prof:'',obs:'',upd:0};
  draft=null; drawDraft(); curNew=true; updBar(); showSheet(); render();
}
function saveDraftQuiet(){
  const L1=last[draft.net], id=uid();
  items.set(id,{id,kind:'line',net:draft.net,pt:'',pts:draft.pts,st:L1.st,dn:L1.dn,mat:L1.mat,rua:L1.rua,prof:'',obs:'',upd:Date.now()});
  persist(); toast('Trecho de '+NET[draft.net].toLowerCase()+' salvo — toque nele para completar a ficha');
}
function newPoint(p){
  if(cur) closeSheet(true);
  const net=PT[ptype].net, L1=last[net];
  cur={id:uid(),kind:'point',net,pt:ptype,pts:[p],st:L1.st,dn:'',mat:'',rua:L1.rua,prof:'',obs:'',upd:0};
  curNew=true; showSheet(); render();
}
function openItem(id){ if(cur) closeSheet(true); const it=items.get(id); if(!it) return; panelEl.hidden=true; cur=JSON.parse(JSON.stringify(it)); curNew=false; showSheet(); render(); }
const seg=(k,opts,v,cls)=>`<div class="seg" data-k="${k}">${Object.entries(opts).map(([a,b])=>`<button type="button" data-v="${a}" class="${cls?cls(a):''}" aria-pressed="${a===v}">${esc(b)}</button>`).join('')}</div>`;
function metaHtml(){
  const it=cur;
  if(it.kind==='line') return `Extensão <b>${fmM(len(it.pts))}</b> · ${it.pts.length} vértices · ${it.upd?'atualizado '+esc(fmDate(it.upd)):'ainda não salvo'}`;
  const [la,lo]=it.pts[0];
  return `${la.toFixed(6)}, ${lo.toFixed(6)} · <a href="https://www.google.com/maps?q=${la},${lo}" target="_blank" rel="noopener">abrir no Google Maps</a> · ${it.upd?'atualizado '+esc(fmDate(it.upd)):'ainda não salvo'}`;
}
function metaRefresh(){ const m=sheetEl.querySelector('.meta'); if(m) m.innerHTML=metaHtml(); }
function showSheet(){
  const it=cur, line=it.kind==='line'; armDel=false;
  sheetEl.innerHTML=`<div class="grab"></div><h2>${esc(line?'Rede de '+NET[it.net].toLowerCase():PT[it.pt].n)}${curNew?' · novo':''}</h2><p class="meta">${metaHtml()}</p>
  ${line?`<div class="f"><span>Rede</span>${seg('net',NET,it.net,a=>a==='agua'?'a':'e')}</div>`
        :`<div class="f"><span>Tipo</span>${seg('pt',Object.fromEntries(Object.entries(PT).map(([k,v])=>[k,k+' · '+v.n])),it.pt,a=>PT[a].net==='agua'?'a':'e')}</div>`}
  <div class="f"><span>Situação</span>${seg('st',ST,it.st)}</div>
  <div class="row2"><label class="f"><span>Diâmetro DN (mm)</span><input data-k="dn" inputmode="numeric" list="dlDn" value="${esc(it.dn)}"></label>
  ${line?`<label class="f"><span>Material</span><input data-k="mat" list="dlMat" value="${esc(it.mat)}"></label>`
        :`<label class="f"><span>Profundidade (m)</span><input data-k="prof" inputmode="decimal" value="${esc(it.prof)}"></label>`}</div>
  <label class="f"><span>Logradouro</span><input data-k="rua" list="dlRua" value="${esc(it.rua)}" placeholder="Ex.: Av. Canal das Taxas"></label>
  <label class="f"><span>Observação</span><textarea data-k="obs" placeholder="Ex.: assentada hoje, aguardando reaterro">${esc(it.obs)}</textarea></label>
  <p class="note">${line?'No mapa: arraste os círculos para corrigir o traçado, puxe o “+” para criar uma curva, toque num círculo para removê-lo.':'Arraste o ponto no mapa para corrigir a posição.'} Fechar a ficha salva.</p>
  <div class="acts"><button class="btn pri" data-a="ok">Pronto</button>${curNew?'<button class="btn" data-a="discard">Descartar</button>':'<button class="btn dan" data-a="del">Excluir</button>'}</div>`;
  sheetEl.hidden=false;
  if(curNew && !readOnlyRua(it)){ ruaTyped=false; const id=it.id; streetAt(it).then(n=>{ if(!n||!cur||cur.id!==id||ruaTyped) return; cur.rua=n; const inp=sheetEl.querySelector('[data-k=rua]'); if(inp) inp.value=n; }); }
}
sheetEl.addEventListener('click',e=>{
  const b=e.target.closest('button'); if(!b||!cur) return;
  const sg=b.closest('.seg');
  if(sg){ const k=sg.dataset.k; cur[k]=b.dataset.v; if(k==='pt') cur.net=PT[b.dataset.v].net; showSheet(); render(); return; }
  const a=b.dataset.a;
  if(a==='ok') closeSheet(true);
  else if(a==='discard') closeSheet(false);
  else if(a==='del'){ if(!armDel){ armDel=true; b.classList.add('arm'); b.textContent='Toque de novo para excluir'; return; } delItem(cur.id); }
});
sheetEl.addEventListener('input',e=>{ const k=e.target.dataset.k; if(k==='rua') ruaTyped=true; if(k&&cur){ cur[k]=e.target.value.slice(0,400); if(k==='dn') render(); } });
const body=it=>({kind:it.kind,net:it.net,pt:it.pt||'',pts:it.pts,st:it.st,dn:String(it.dn||'').trim(),mat:String(it.mat||'').trim(),rua:String(it.rua||'').trim(),prof:String(it.prof||'').trim(),obs:String(it.obs||'').trim()});
/* nome da rua automático (OpenStreetMap) */
let ruaTyped=false;
async function streetAt(it){
  const p = it.kind==='line' ? midLL(it.pts) : it.pts[0];
  let n = await nearestName(p);
  if(!n){ try{ const j=await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=pt-BR&lat=${p[0]}&lon=${p[1]}`).then(r=>r.json()); n=(j.address&&(j.address.road||j.address.pedestrian||j.address.footway))||''; }catch(e){} }
  return n ? String(n).slice(0,120) : '';
}
async function fillMissingRuas(list, quiet){
  const todo=list.filter(it=>!it.rua); if(!todo.length) return 0; let n=0;
  if(!quiet) toast('Buscando o nome das ruas…');
  for(const it of todo){ const name=await streetAt(it); const cur2=items.get(it.id);
    if(name && cur2 && !cur2.rua){ cur2.rua=name; n++; } }
  if(n){ persist(); fillRuas(); render(); if(!panelEl.hidden) renderPanel(); }
  if(!quiet) toast(n ? n+' logradouro'+(n>1?'s':'')+' preenchido'+(n>1?'s':'') : 'Sem internet ou rua não encontrada — preencha à mão');
  return n;
}
function closeSheet(save){
  const it=cur, isNew=curNew; cur=null; curNew=false; sheetEl.hidden=true;
  if(it&&save){ const prev=items.get(it.id), b=body(it);
    if(isNew||!prev||JSON.stringify(body(prev))!==JSON.stringify(b)){
      items.set(it.id,{...b,id:it.id,upd:Date.now()});
      last[it.net]={st:b.st,dn:it.kind==='line'?b.dn:last[it.net].dn,mat:it.kind==='line'?b.mat:last[it.net].mat,rua:b.rua}; lsSet('last',last);
      persist(); fillRuas(); if(isNew) toast('Salvo no aparelho');
      if(!b.rua) fillMissingRuas([items.get(it.id)], true); } }
  updBar(); render();
}
function delItem(id){
  const prev=items.get(id); cur=null; curNew=false; sheetEl.hidden=true; items.delete(id); persist(); updBar(); render();
  if(prev) toast('Elemento excluído','Desfazer',()=>{ items.set(id,prev); persist(); updBar(); render(); });
}
function fillRuas(){ const s=new Set(RUAS); for(const it of items.values()) if(it.rua) s.add(it.rua); $('#dlRua').innerHTML=[...s].map(r=>`<option value="${esc(r)}">`).join(''); }

/* ---------- GPS ---------- */
let meDot=null, meAcc=null;
function setGps(c,t){ const el=$('#gps'); el.className='gps '+c; el.textContent=t; }
function updLoc(){ $('#btnLoc').classList.toggle('on',follow); }
function startGPS(){
  if(!('geolocation' in navigator)){ setGps('warn','Sem GPS'); return; }
  if(!window.isSecureContext){ setGps('warn','GPS exige https'); toast('Abra o app pelo endereço https para usar o GPS'); return; }
  if(watchId!=null) return;
  setGps('busy','Buscando GPS…');
  watchId=navigator.geolocation.watchPosition(pos=>{
    me={lat:pos.coords.latitude,lng:pos.coords.longitude,acc:pos.coords.accuracy};
    const p=ll([me.lat,me.lng]);
    if(!meDot){ meAcc=L.circle(p,{radius:me.acc,color:'#1a73e8',weight:1,opacity:.4,fillOpacity:.12,interactive:false}).addTo(gMe);
      meDot=L.marker(p,{interactive:false,keyboard:false,zIndexOffset:1000,icon:L.divIcon({className:'me',iconSize:[26,26],html:'<div></div>'})}).addTo(gMe); }
    else { meDot.setLatLng(p); meAcc.setLatLng(p).setRadius(me.acc); }
    setGps(me.acc<=10?'ok':'warn','GPS ±'+Math.round(me.acc)+' m');
    if(!gotFix){ gotFix=true; if(follow||!lsGet('view',null)) map.setView(p,Math.max(map.getZoom(),18)); }
    else if(follow) map.panTo(p);
    if(draft) updBar();
  },err=>{
    if(err.code===1){ setGps('warn','Localização bloqueada'); toast('Permita a localização para este site nas configurações do navegador'); navigator.geolocation.clearWatch(watchId); watchId=null; }
    else setGps('warn','Sem sinal de GPS');
  },{enableHighAccuracy:true,maximumAge:3000,timeout:25000});
}
$('#btnLoc').onclick=()=>{ follow=true; updLoc(); startGPS(); if(me) map.setView(ll([me.lat,me.lng]),Math.max(map.getZoom(),18)); };

/* ---------- pesquisa ---------- */
$('#fSearch').addEventListener('submit',async e=>{
  e.preventDefault(); const q=$('#q').value.trim(), box=$('#results'); if(!q) return;
  const m=q.match(/^\s*(-?\d{1,2}[.,]\d+)\s*[,; ]\s*(-?\d{1,3}[.,]\d+)\s*$/);
  if(m){ const p=[+m[1].replace(',','.'),+m[2].replace(',','.')]; box.hidden=true; follow=false; updLoc(); map.setView(ll(p),19); $('#q').blur(); return; }
  box.innerHTML='<button type="button" disabled>Pesquisando…</button>'; box.hidden=false;
  try{
    const c=map.getCenter();
    const url='https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=br&accept-language=pt-BR&q='+encodeURIComponent(q)
      +`&viewbox=${c.lng-0.3},${c.lat+0.3},${c.lng+0.3},${c.lat-0.3}`;
    const r=await fetch(url); const j=await r.json();
    box.innerHTML = j.length ? j.map(x=>`<button type="button" data-lat="${esc(x.lat)}" data-lng="${esc(x.lon)}">${esc(x.name||String(x.display_name).split(',')[0])}<small>${esc(x.display_name)}</small></button>`).join('')
      : '<button type="button" disabled>Nada encontrado</button>';
  }catch(_){ box.innerHTML='<button type="button" disabled>Sem internet para pesquisar</button>'; }
});
$('#results').addEventListener('click',e=>{ const b=e.target.closest('button[data-lat]'); if(!b) return;
  $('#results').hidden=true; $('#q').blur(); follow=false; updLoc(); map.setView(ll([+b.dataset.lat,+b.dataset.lng]),18); });

/* ---------- resumo e exportação ---------- */
$('#btnPanel').onclick=()=>{ if(!panelEl.hidden){ panelEl.hidden=true; return; } if(cur) closeSheet(true); renderPanel(); panelEl.hidden=false; };
function renderPanel(){
  const its=[...items.values()].filter(i=>show[i.net]), bounds=map.getBounds();
  let rows='';
  for(const n of ['agua','esgoto']){ let tot=0, tc=0;
    for(const st of Object.keys(ST)){ const ls=its.filter(i=>i.kind==='line'&&i.net===n&&i.st===st); if(!ls.length) continue;
      const m=ls.reduce((a,i)=>a+len(i.pts),0); tot+=m; tc+=ls.length;
      rows+=`<tr><td><span class="sw" style="--c:${COL[n]}"></span>${NET[n]} · ${ST[st]}</td><td class="n">${ls.length} trecho${ls.length>1?'s':''}</td><td class="n">${fmM(m)}</td></tr>`; }
    if(tc) rows+=`<tr class="tot"><td>Total ${NET[n].toLowerCase()}</td><td class="n">${tc} trecho${tc>1?'s':''}</td><td class="n">${fmM(tot)}</td></tr>`; }
  rows+=Object.keys(PT).map(k=>[k,its.filter(i=>i.kind==='point'&&i.pt===k).length]).filter(x=>x[1])
    .map(([k,c])=>`<tr><td><span class="sw" style="--c:${COL[PT[k].net]}"></span>${PT[k].n}</td><td class="n">${c} un.</td><td></td></tr>`).join('');
  const recent=its.slice().sort((a,b)=>(b.upd||0)-(a.upd||0)).slice(0,80);
  const onScreen=its.filter(i=>i.pts.some(p=>bounds.contains(ll(p)))).length;
  panelEl.innerHTML=`<div class="grab"></div><h2>Resumo ${view==='ambas'?'do cadastro':'— só '+NET[view].toLowerCase()}</h2>
  <p class="meta">${its.length} elementos cadastrados · ${onScreen} na área visível do mapa</p>
  ${rows?`<table>${rows}</table>`:'<p class="note">Nada cadastrado ainda.</p>'}
  <div class="sec">Atualizações recentes</div>
  <div class="list">${recent.map(i=>`<button data-go="${esc(i.id)}"><span class="sw" style="--c:${COL[i.net]}"></span><span>${esc(i.kind==='line'?'Rede de '+NET[i.net].toLowerCase()+(i.dn?' DN '+i.dn:''):PT[i.pt].n)} · ${esc(ST[i.st])}<small>${esc(i.rua||'sem logradouro')}${i.kind==='line'?' · '+fmM(len(i.pts)):''}${i.upd?' · '+esc(fmDate(i.upd)):''}</small></span></button>`).join('')||'<p class="note">—</p>'}</div>
  <div class="sec">Rótulos no mapa e na imagem</div>
  <div class="wrap">${[['rua','Nome da rua'],['dn','DN'],['len','Metragem de cada trecho'],['tot','Totais no topo da imagem'],['exe','Ruas executadas no topo da imagem']].map(([k,t])=>`<button class="btn tgl" data-rot="${k}" aria-pressed="${!!rot[k]}">${rot[k]?'✓ ':''}${t}</button>`).join('')}</div>
  <p class="note">Os rótulos dos trechos aparecem no mapa a partir de um zoom de quarteirão e sempre na imagem da área.</p>
  <div class="sec">Exportar e compartilhar</div>
  <div class="ex"><span><b>Imagem da área marcada</b><small>Mapa com todas as redes visíveis, legenda, escala e data — para imprimir ou mandar</small></span><button class="btn" data-x="png">Baixar</button><button class="btn" data-x="png" data-share="1">Enviar</button></div>
  <div class="ex"><span>Planilha (CSV)<small>Abre no Excel: extensões, DN, material, coordenadas</small></span><button class="btn" data-x="csv">Baixar</button><button class="btn" data-x="csv" data-share="1">Enviar</button></div>
  <div class="ex"><span>Google Earth / My Maps (KML)<small>Redes coloridas sobre o mapa do Google</small></span><button class="btn" data-x="kml">Baixar</button><button class="btn" data-x="kml" data-share="1">Enviar</button></div>
  <div class="ex"><span><b>Projeto completo</b><small>Guarda tudo: traçados, ruas, DN, material, situação, observações e rótulos. Para abrir depois ou em outro celular.</small></span><button class="btn" data-x="geojson">Salvar</button><button class="btn" data-x="geojson" data-share="1">Enviar</button></div>
  <div class="wrap"><span class="btn file pri">Abrir projeto<input type="file" id="imp"></span>${its.some(i=>!i.rua)?`<button class="btn" data-a="ruas">Preencher ruas vazias (${its.filter(i=>!i.rua).length})</button>`:''}</div>
  <p class="note">${view==='ambas'?'':'Imagem, planilha e KML saem só com a rede de '+NET[view].toLowerCase()+' (escolhida no topo do mapa). '}O projeto completo leva sempre tudo. Os dados ficam guardados neste celular: faça um backup de vez em quando.</p>
  <div class="sec">Legenda</div>
  <p class="note"><b>Linha normal</b> existente · <b>linha mais grossa</b> executada · <b>linha clara</b> projetada · <b>linha cinza</b> desativada. Quadrado azul = água (RG registro, HD hidrante, LA ligação). Círculo laranja = esgoto (PV poço de visita, CI caixa de inspeção, LE ligação).</p>
  <div class="acts"><button class="btn pri" data-a="closep">Fechar</button></div>`;
}
panelEl.addEventListener('click',e=>{
  const go=e.target.closest('[data-go]');
  if(go){ const it=items.get(go.dataset.go); if(it){ panelEl.hidden=true; follow=false; updLoc();
      if(it.kind==='line') map.fitBounds(L.latLngBounds(it.pts.map(ll)),{padding:[60,60],maxZoom:19}); else map.setView(ll(it.pts[0]),19);
      openItem(it.id); } return; }
  const b=e.target.closest('button'); if(!b) return;
  if(b.dataset.a==='closep'){ panelEl.hidden=true; return; }
  if(b.dataset.a==='ruas'){ fillMissingRuas([...items.values()].filter(i=>!i.rua)); return; }
  if(b.dataset.rot){ const k=b.dataset.rot; rot[k]=!rot[k]; lsSet('rotulos',rot); render(); renderPanel(); return; }
  const x=b.dataset.x; if(!x) return;
  const share=!!b.dataset.share, base='redes-'+stamp();
  if(x==='png'){ printArea(share); return; }
  if(x==='csv') out(base+'.csv','﻿'+csv(),'text/csv',share);
  if(x==='kml') out(base+'.kml',kml(),'application/vnd.google-earth.kml+xml',share);
  if(x==='geojson') out('projeto-'+base+'.geojson',JSON.stringify(geojson()),'application/geo+json',share);
});
panelEl.addEventListener('change',async e=>{
  if(e.target.id!=='imp') return; const f=e.target.files&&e.target.files[0]; e.target.value=''; if(!f) return;
  try{ const j=JSON.parse(await f.text()); let n=0;
    for(const ft of (j.features||[])){ const g=ft&&ft.geometry, pr=(ft&&ft.properties)||{}; if(!g) continue;
      const net=pr.rede==='esgoto'||pr.rede==='Esgoto'?'esgoto':'agua';
      let v=null;
      if(g.type==='LineString') v={kind:'line',pts:g.coordinates.map(c=>[c[1],c[0]])};
      else if(g.type==='Point') v={kind:'point',pts:[[g.coordinates[1],g.coordinates[0]]],pt:PT[pr.codigo]?pr.codigo:(net==='esgoto'?'PV':'RG')};
      if(!v) continue;
      Object.assign(v,{net:v.pt?PT[v.pt].net:net,st:pr.situacao_cod||'existente',dn:pr.dn,mat:pr.material,rua:pr.logradouro,prof:pr.profundidade_m,obs:pr.observacao,upd:typeof pr.atualizado_ms==='number'?pr.atualizado_ms:Date.now()});
      const id=typeof pr.id==='string'&&/^[\w-]{1,60}$/.test(pr.id)?pr.id:uid();
      if(valid(v)){ items.set(id,clean(v,id)); n++; } }
    const cfg=j.redes_app;
    if(cfg&&typeof cfg==='object'){
      if(cfg.rotulos&&typeof cfg.rotulos==='object') for(const k of Object.keys(rot)) if(typeof cfg.rotulos[k]==='boolean') rot[k]=cfg.rotulos[k];
      lsSet('rotulos',rot);
      if(bases[cfg.base]&&cfg.base!==baseName){ map.removeLayer(bases[baseName]); baseName=cfg.base; bases[baseName].addTo(map); lsSet('base',baseName); updBaseBtn(); }
      if(['ambas','agua','esgoto'].includes(cfg.visao)) setView(cfg.visao); }
    persist(); fillRuas(); updBar(); render(); renderPanel(); toast(n+' elementos importados');
    const imported=[...items.values()];
    if(imported.length){ map.fitBounds(L.latLngBounds(imported.flatMap(i=>i.pts.map(ll))),{padding:[40,40],maxZoom:18}); }
    setTimeout(()=>fillMissingRuas(imported.filter(i=>!i.rua)),2700);
  }catch(_){ toast('Arquivo inválido — abra o arquivo de projeto salvo pelo app (.geojson)'); }
});
function props(it){ return {id:it.id,elemento:it.kind==='line'?'Trecho de rede':PT[it.pt].n,codigo:it.pt,rede:it.net,situacao:ST[it.st],situacao_cod:it.st,
  dn:it.dn,material:it.mat,logradouro:it.rua,profundidade_m:it.prof,observacao:it.obs,extensao_m:it.kind==='line'?Math.round(len(it.pts)*10)/10:null,
  atualizado:it.upd?fmDate(it.upd):'',atualizado_ms:it.upd||0}; }
function geojson(){ return {type:'FeatureCollection',redes_app:{versao:2,salvo:new Date().toLocaleString('pt-BR'),rotulos:rot,visao:view,base:baseName},features:[...items.values()].map(it=>({type:'Feature',
  geometry:it.kind==='line'?{type:'LineString',coordinates:it.pts.map(p=>[p[1],p[0]])}:{type:'Point',coordinates:[it.pts[0][1],it.pts[0][0]]},properties:props(it)}))}; }
function csv(){
  const H=['elemento','codigo','rede','situacao','dn_mm','material','logradouro','extensao_m','profundidade_m','lat_inicio','lon_inicio','lat_fim','lon_fim','observacao','atualizado'];
  const rows=[...items.values()].filter(i=>show[i.net]).map(it=>{ const a=it.pts[0], z=it.pts[it.pts.length-1], m=it.kind==='line'?len(it.pts):null;
    return [it.kind==='line'?'Trecho de rede':PT[it.pt].n,it.pt,NET[it.net],ST[it.st],it.dn,it.mat,it.rua,m==null?'':m.toFixed(1).replace('.',','),it.prof,
      String(a[0]).replace('.',','),String(a[1]).replace('.',','),it.kind==='line'?String(z[0]).replace('.',','):'',it.kind==='line'?String(z[1]).replace('.',','):'',it.obs,it.upd?fmDate(it.upd):'']; });
  return [H,...rows].map(r=>r.map(v=>{ v=String(v??''); return /[;"\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; }).join(';')).join('\n');
}
function kml(){
  const x=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const kc={agua:'ffd86515',esgoto:'ff007def'};
  const st=Object.keys(kc).map(n=>`<Style id="${n}"><LineStyle><color>${kc[n]}</color><width>4</width></LineStyle><IconStyle><color>${kc[n]}</color><scale>0.8</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle></Style>`).join('');
  const pm=[...items.values()].filter(i=>show[i.net]).map(it=>{ const p=props(it);
    const name=it.kind==='line'?`${NET[it.net]}${it.dn?' DN '+it.dn:''} · ${ST[it.st]}`:`${it.pt} · ${PT[it.pt].n}`;
    const desc=[['Situação',p.situacao],['DN',p.dn],['Material',p.material],['Logradouro',p.logradouro],['Extensão (m)',p.extensao_m],['Profundidade (m)',p.profundidade_m],['Obs.',p.observacao],['Atualizado',p.atualizado]].filter(r=>r[1]!==''&&r[1]!=null).map(r=>r[0]+': '+r[1]).join('\n');
    const geo=it.kind==='line'?`<LineString><tessellate>1</tessellate><coordinates>${it.pts.map(q=>q[1]+','+q[0]+',0').join(' ')}</coordinates></LineString>`:`<Point><coordinates>${it.pts[0][1]},${it.pts[0][0]},0</coordinates></Point>`;
    return `<Placemark><name>${x(name)}</name><description>${x(desc)}</description><styleUrl>#${it.net}</styleUrl>${geo}</Placemark>`; }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Redes de água e esgoto ${stamp()}</name>${st}\n${pm}\n</Document></kml>`;
}
async function out(name,text,mime,share){
  const blob=text instanceof Blob ? text : new Blob([text],{type:mime});
  if(share){ try{ const file=new File([blob],name,{type:mime});
      if(navigator.canShare&&navigator.canShare({files:[file]})){ await navigator.share({files:[file],title:name}); return; } }
    catch(e){ if(e&&e.name==='AbortError') return; }
    toast('Este aparelho não permite enviar direto — o arquivo foi baixado'); }
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click();
  setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },3000);
}

/* ---------- imagem da área marcada ---------- */
const TILE={ruas:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',sat:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'};
const loadImg=u=>new Promise(res=>{ const i=new Image(); i.crossOrigin='anonymous'; i.onload=()=>res(i); i.onerror=()=>res(null); i.src=u; });
let printing=false;
async function nearestName(p){
  try{ const j=await osrm(`/nearest/v1/foot/${p[1]},${p[0]}?number=1`); const w=j.waypoints&&j.waypoints[0]; return w&&w.distance<40&&w.name?String(w.name).slice(0,80):''; }
  catch(e){ return ''; } }
async function executedStreets(its){
  const out={};
  for(const n of ['agua','esgoto']){ if(!show[n]) continue;
    const ls=its.filter(i=>i.kind==='line'&&i.net===n&&i.st==='executada');
    const names=await Promise.all(ls.map(it=>it.rua&&it.rua.trim()?Promise.resolve(it.rua.trim()):nearestName(midLL(it.pts))));
    const tmp=names.filter(Boolean).map(r=>({rua:r})), dm=ruaGroups(tmp), u=[...dm.values()].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    if(ls.length) out[n]={names:u,count:ls.length,m:ls.reduce((a,i)=>a+len(i.pts),0)}; }
  return out; }
function wrapText(g,text,maxW){ const words=text.split(' '), lines=[]; let cur='';
  for(const wd of words){ const t=cur?cur+' '+wd:wd; if(g.measureText(t).width>maxW && cur){ lines.push(cur); cur=wd; } else cur=t; }
  if(cur) lines.push(cur); return lines; }
async function printArea(share){
  if(printing) return;
  const its=[...items.values()].filter(i=>show[i.net]);
  if(!its.length){ toast('Nada marcado para gerar a imagem'); return; }
  printing=true; toast('Gerando a imagem da área…');
  try{
    let b=L.latLngBounds(its.flatMap(i=>i.pts.map(ll)));
    if(map.distance(b.getNorthWest(),b.getSouthEast())<60) b=b.getCenter().toBounds(120);
    b=b.pad(.12);
    const MAX=2200; let z=19, p1, p2;
    for(;z>=10;z--){ p1=map.project(b.getNorthWest(),z); p2=map.project(b.getSouthEast(),z); if(p2.x-p1.x<=MAX && p2.y-p1.y<=MAX) break; }
    let x0=Math.floor(p1.x), y0=Math.floor(p1.y), w=Math.ceil(p2.x-p1.x), h=Math.ceil(p2.y-p1.y);
    if(w<1100){ x0-=Math.round((1100-w)/2); w=1100; } if(h<800){ y0-=Math.round((800-h)/2); h=800; }
    // ruas executadas (bloco no topo)
    const ex=rot.exe?await executedStreets(its):{}, exLines=[];
    { const mg=document.createElement('canvas').getContext('2d'); mg.font='500 19px Barlow, sans-serif';
      for(const n of Object.keys(ex)){ const e=ex[n], head=`${NET[n]}: `;
        const body=e.names.length?e.names.join(', '):'logradouro não informado';
        wrapText(mg,head+body,Math.max(w-90,500)).forEach((t,i)=>exLines.push({n,t,first:i===0})); } }
    const EXH=exLines.length?40+exLines.length*27:0;
    const HEAD=170+EXH, FOOT=70, cv=document.createElement('canvas'); cv.width=w; cv.height=h+HEAD+FOOT;
    const g=cv.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,cv.width,cv.height); g.fillStyle='#e9edf0'; g.fillRect(0,HEAD,w,h);
    g.save(); g.beginPath(); g.rect(0,HEAD,w,h); g.clip();
    const jobs=[], tx1=Math.floor((x0+w)/256), ty1=Math.floor((y0+h)/256);
    for(let tx=Math.floor(x0/256); tx<=tx1; tx++) for(let ty=Math.floor(y0/256); ty<=ty1; ty++)
      jobs.push(loadImg(TILE[baseName].replace('{z}',z).replace('{x}',tx).replace('{y}',ty)+'?print=1').then(im=>{ if(im) g.drawImage(im,tx*256-x0,HEAD+ty*256-y0); }));
    await Promise.all(jobs);
    const P=q=>{ const pt=map.project(ll(q),z); return [pt.x-x0, pt.y-y0+HEAD]; };
    g.lineCap='round'; g.lineJoin='round';
    const order={desativada:0,existente:1,projetada:2,executada:3};
    const lines=its.filter(i=>i.kind==='line').sort((a,c)=>(a.net===c.net?0:a.net==='esgoto'?-1:1)||order[a.st]-order[c.st]);
    const LW=it=>it.net==='esgoto'?(it.st==='executada'?7.5:5):(it.st==='executada'?6:4);
    const off=new Map(lines.map(it=>[it.id,sideOffset(it.pts.map(P),it.net,4.5)]));
    const pch=chains(lines.map(it=>({it,px:it.pts.map(P),s:1})),e=>e.it.net+'|'+e.it.st,8).sort((a,c)=>(a.it.net===c.it.net?0:a.it.net==='esgoto'?-1:1)||order[a.it.st]-order[c.it.st])
      .map(c=>({it:c.it,pts:sideOffset(rdp(c.px,3.5),c.it.net,4.5).pts}));
    const path=pts=>{ g.beginPath(); pts.forEach((q,i)=>i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])); };
    for(const c of pch){ path(c.pts); g.strokeStyle='#fff'; g.globalAlpha=.85; g.lineWidth=LW(c.it)+1.5; g.stroke(); }
    g.globalAlpha=1;
    for(const c of pch){ path(c.pts); g.strokeStyle=c.it.st==='desativada'?'#8a9299':COL[c.it.net]; g.globalAlpha=c.it.st==='projetada'?.55:1; g.lineWidth=LW(c.it); g.stroke(); g.globalAlpha=1; }
    g.font='700 17px Barlow, sans-serif'; g.textAlign='center'; g.textBaseline='middle';
    const FS='italic 600 13px Barlow, sans-serif', FD='700 12px Barlow, sans-serif';
    const labs=layoutLabels(lines.map(it=>({it,px:off.get(it.id).pts,s:off.get(it.id).s})),{measure:(t,st)=>{ g.font=st?FS:FD; return g.measureText(t).width; },hs:15,hd:14,ks:12,kd:11,repeat:600,tol:8});
    for(const l of labs){ g.save(); g.translate(l.x,l.y); g.rotate(l.a); g.font=l.street?FS:FD; g.lineWidth=3.5; g.strokeStyle='#fff'; g.strokeText(l.text,0,0);
      g.fillStyle=l.street?'#1f2933':l.color; g.fillText(l.text,0,0); g.restore(); }
    g.font='700 13px Barlow, sans-serif';
    for(const it of its.filter(i=>i.kind==='point')){ const [x,y]=P(it.pts[0]), r=15;
      g.fillStyle=it.st==='desativada'?'#8a9299':COL[it.net]; g.strokeStyle='#fff'; g.lineWidth=3; g.globalAlpha=it.st==='projetada'?.6:1;
      g.beginPath(); if(it.net==='esgoto') g.arc(x,y,r,0,Math.PI*2); else if(g.roundRect) g.roundRect(x-r,y-r,2*r,2*r,5); else g.rect(x-r,y-r,2*r,2*r);
      g.fill(); g.stroke(); g.globalAlpha=1; g.fillStyle='#fff'; g.fillText(it.pt,x,y+1); }
    g.restore();
    // cabeçalho
    g.textAlign='left'; g.textBaseline='alphabetic'; g.fillStyle='#15191d';
    g.font='700 38px "Barlow Condensed", Barlow, sans-serif'; g.fillText('Cadastro de redes de água e esgoto',28,52);
    g.font='500 19px Barlow, sans-serif'; g.fillStyle='#5b6570'; g.fillText('Gerado em '+new Date().toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}),28,82);
    let lx=28; const ly=128;
    for(const n of ['agua','esgoto']){ if(!show[n]) continue;
      const ls=its.filter(i=>i.kind==='line'&&i.net===n), m=ls.reduce((a,i)=>a+len(i.pts),0), np=its.filter(i=>i.kind==='point'&&i.net===n).length;
      const t=rot.tot?`${NET[n]}: ${ls.length} trecho${ls.length===1?'':'s'} · ${fmM(m)}${np?` · ${np} ponto${np===1?'':'s'}`:''}`:NET[n];
      g.fillStyle=COL[n]; g.fillRect(lx,ly-9,36,8); g.fillStyle='#15191d'; g.font='600 20px Barlow, sans-serif'; g.fillText(t,lx+46,ly); lx+=g.measureText(t).width+90; }
    g.font='500 16px Barlow, sans-serif'; g.fillStyle='#5b6570';
    if(exLines.length){ let y=170; g.fillStyle='#15191d'; g.font='700 20px "Barlow Condensed", Barlow, sans-serif'; g.fillText('RUAS COM REDE EXECUTADA',28,y);
      g.font='500 19px Barlow, sans-serif';
      for(const L2 of exLines){ y+=27; if(L2.first){ g.fillStyle=COL[L2.n]; g.fillRect(28,y-12,14,14); } g.fillStyle='#15191d'; g.fillText(L2.t,52,y); }
      g.fillStyle='#5b6570'; g.font='500 16px Barlow, sans-serif'; }
    g.fillText('Situação: mais grossa = executada · mais clara = projetada · cinza = desativada',28,HEAD-12);
    // rodapé: escala, norte e créditos
    const mpp=40075016.686*Math.cos(b.getCenter().lat*Math.PI/180)/Math.pow(2,z+8);
    const nice=[5,10,20,25,50,100,200,250,500,1000,2000].find(v=>v/mpp>=120)||2000, bw=nice/mpp, fy=HEAD+h+42;
    g.fillStyle='#15191d'; g.fillRect(28,fy,bw,6); g.fillRect(28,fy-8,3,14); g.fillRect(28+bw-3,fy-8,3,14);
    g.font='600 17px Barlow, sans-serif'; g.fillText(nice>=1000?(nice/1000)+' km':nice+' m',38+bw,fy+7);
    g.font='700 22px Barlow, sans-serif'; g.textAlign='center'; g.fillText('N',w/2,fy+6);
    g.beginPath(); g.moveTo(w/2,fy-30); g.lineTo(w/2-8,fy-14); g.lineTo(w/2+8,fy-14); g.closePath(); g.fill();
    g.textAlign='right'; g.font='500 14px Barlow, sans-serif'; g.fillStyle='#5b6570';
    g.fillText(baseName==='sat'?'Imagens © Esri, Maxar':'Mapa © colaboradores do OpenStreetMap',w-24,fy+7);
    const blob=await new Promise(res=>cv.toBlob(res,'image/png'));
    if(!blob) throw new Error('canvas');
    await out('redes-area-'+stamp()+'.png',blob,'image/png',share);
  }catch(e){ toast('Não foi possível gerar a imagem agora. Verifique a internet e tente de novo.'); }
  finally{ printing=false; }
}

/* ---------- camadas e aviso ---------- */
function setView(v){ if(!['ambas','agua','esgoto'].includes(v)) v='ambas'; view=v; show={agua:v!=='esgoto',esgoto:v!=='agua'}; lsSet('view-redes',v);
  document.querySelectorAll('.tg').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===v));
  if(cur&&!show[cur.net]) closeSheet(true); render(); if(!panelEl.hidden) renderPanel(); }
document.querySelectorAll('.tg').forEach(b=>b.onclick=()=>setView(b.dataset.view));
setView(view);
let tt=0;
function toast(msg,act,fn){ const t=$('#toast'); t.querySelector('span').textContent=msg; const b=t.querySelector('button'); b.textContent=act||'';
  b.onclick=()=>{ t.classList.remove('on'); fn&&fn(); }; t.classList.add('on'); clearTimeout(tt); tt=setTimeout(()=>t.classList.remove('on'),act?6000:2600); }
window.addEventListener('online',()=>toast('Internet de volta'));
window.addEventListener('offline',()=>toast('Sem internet — o cadastro continua salvando no aparelho'));

fillRuas(); updBar(); render(); startGPS();
if('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
