// Controlled, seeded GPU study; NOT a network substitute. Use all 4 RTC E2E bins separately.
// node tests/tools-crowd-render.mjs <repo-root> <output-dir> [red|blue] [sample-count]
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import process from 'node:process';
const [root,out,viewer='red',n='96']=process.argv.slice(2);
if(!root||!out||!['red','blue'].includes(viewer)||!(+n>=30))throw Error('usage: <root> <out> [red|blue] [samples >=30]');
const {chromium}=process.env.PLAYWRIGHT_MODULE?createRequire(path.join(process.env.PLAYWRIGHT_MODULE,'noop.js'))('playwright'):await import('playwright');
const dist=path.resolve(root,'dist');
await fs.mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
  if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><style>*{margin:0}canvas{position:absolute;inset:0;width:520px;height:315px}</style><canvas id="c"></canvas><canvas id="o"></canvas>');return}
  const target=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);
  if(!target.startsWith(dist+'/')||!target.endsWith('.js')){res.writeHead(404);res.end();return}
  try{const buf=await fs.readFile(target);res.writeHead(200,{'content-type':'text/javascript'});res.end(buf)}catch{res.writeHead(404);res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const pg=await browser.newPage({viewport:{width:520,height:315},deviceScaleFactor:1});pg.on('pageerror',e=>console.error(e));
  await pg.goto('http://127.0.0.1:'+server.address().port+'/');
  const result=await pg.evaluate(async({n,viewer})=>{
    let seed=0xd315; Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
    const {World}=await import('/sim.js'),{Renderer3D}=await import('/render3d.js');
    await import('/blender-assets.js').catch(()=>{});await import('/blender-assets-extra.js').catch(()=>{});
    const R=new Renderer3D(document.querySelector('#c'),document.querySelector('#o'),{groundDetail:0,antialias:false,viewerTeam:viewer});
    R.resize(520,315,1);R.viewSign=viewer==='red'?-1:1;
    const W=new World({heroId:'fighter',seed:572596});
    const hs=W.entities.filter(e=>e.type==='hero');for(const [i,e] of hs.entries()){e.x=(i%5)-2; e.y=i<5?-2:2}
    for(let i=0;i<30;i++)W._spawnMinion({team:i<15?'blue':'red',lane:'mid',variant:i%3?'melee':'ranged',x:i%6-3,y:Math.floor(i/6)-2});
    const original=W.player;W.player=hs.find(e=>e.team===viewer&&e.heroId==='fighter');W._buildGrid();W._updateVisibility();R.resetCamera(W.player);
    const gl=R.gl,ext=gl.getExtension('EXT_disjoint_timer_query_webgl2'),debug=gl.getExtension('WEBGL_debug_renderer_info'),pending=[];
    let prev=null;const rows=[];const raf=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    for(let i=0;i<n+18;i++){
      const ts=await raf(),started=performance.now();W.step(1/30);const simMs=performance.now()-started;
      let q=null;
      if(ext) {
        for(let j=pending.length-1;j>=0;j--){const [x,row]=pending[j];if(gl.getQueryParameter(x,gl.QUERY_RESULT_AVAILABLE)){if(!gl.getParameter(ext.GPU_DISJOINT_EXT))row.gpuMs=gl.getQueryParameter(x,gl.QUERY_RESULT)/1e6;gl.deleteQuery(x);pending.splice(j,1)}}
        q=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,q)
      }
      const d=performance.now();R.draw(W,{quality:'low',dt:1/30,alpha:1,fps:60,fpsTier:'low'});const cpuMs=performance.now()-d;
      const row={i,ts,gapMs:prev==null?null:ts-prev,cpuMs,simMs,tick:i+1,units:R.stats.units,fx:W.effects.length,calls:R.stats.drawCalls,triangles:R.stats.triangles};
      if(q){gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push([q,row])}
      prev=ts;if(i>=18)rows.push(row)
    }
    return {viewer,samples:rows.length,warmup:18,worldSeed:572596,randomSeed:0xd315,renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),gpuTimer:!!ext,rows};
  },{viewer,n:+n});
  await pg.screenshot({path:path.join(out,viewer+'.png')});await fs.writeFile(path.join(out,viewer+'.json'),JSON.stringify(result));
  const f=(key)=>{const vs=result.rows.map(row=>row[key]).filter(Number.isFinite).sort((a,b)=>a-b);
    return {n:vs.length,p50:vs[Math.ceil(vs.length*.50)-1],p95:vs[Math.ceil(vs.length*.95)-1],max:vs.at(-1)}};
  console.log(JSON.stringify({viewer,renderer:result.renderer,samples:result.samples,rafGap:f('gapMs'),gpuTimer:f('gpuMs'),cpuDraw:f('cpuMs'),sim:f('simMs')}));
}finally{await browser?.close();await new Promise(r=>server.close(r))}
