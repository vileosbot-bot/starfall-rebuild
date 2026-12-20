/** Exercise the real 1A/1B CLIs on four fresh, local-only Pages artifacts. */
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const repo = fileURLToPath(new URL('../',import.meta.url));
const sha256 = data => createHash('sha256').update(data).digest('hex');
const names = ['good','missing-loading-controller','missing-dual-entry','stale-html'];
const expectedChecks = ['homepage-and-room','slow-3g-match-load','inside-landscape','inside-portrait','outside-landscape','outside-portrait'];
const images = ['loading-slow-3g.png','inventory-inside-landscape-1104x920.png','inventory-inside-portrait-920x1104.png',
  'inventory-outside-landscape-844x390.png','inventory-outside-portrait-390x844.png'];
const dump = (file,value) => writeFile(file,JSON.stringify(value,null,2)+'\n');
const json = async file => JSON.parse(await readFile(file,'utf8'));
function once(text,from,to) {
  assert.equal(text.split(from).length,2,'expected exactly one known final-artifact marker: '+from);
  return text.replace(from,()=>to);
}

function child(program,args,{env=process.env,limit=60_000,cwd=repo}={}) {
  return new Promise((resolve,reject)=>{
    const proc=spawn(program,args,{cwd,env,stdio:['ignore','pipe','pipe'],detached:process.platform!=='win32'});
    const stdout=[], stderr=[];
    proc.stdout.on('data',x=>stdout.push(x));
    proc.stderr.on('data',x=>stderr.push(x));
    let timedOut=false;
    const clock=setTimeout(()=>{
      timedOut=true;
      try { if(process.platform==='win32') proc.kill('SIGKILL'); else process.kill(-proc.pid,'SIGKILL'); }
      catch (err) { if(err.code!=='ESRCH') reject(err); }
    },limit);
    proc.once('error',err=>{ clearTimeout(clock); reject(err); });
    proc.once('close',(exitCode,signal)=>{
      clearTimeout(clock);
      resolve({exitCode,signal,timedOut,stdout:Buffer.concat(stdout).toString(),stderr:Buffer.concat(stderr).toString()});
    });
  });
}
async function record(dir,label,p) {
  const result=await p;
  await Promise.all([
    writeFile(join(dir,label+'.stdout.log'),result.stdout),
    writeFile(join(dir,label+'.stderr.log'),result.stderr),
  ]);
  return result;
}
function reseal(html,oldId) {
  const slots=html.split(oldId);
  assert.equal(slots.length,3,'expected exactly two canonical build ID occurrences');
  const normalizedSha256=sha256(slots.join(''));
  const buildId=oldId.replace(/-[a-f0-9]{8}$/,()=>'-'+normalizedSha256.slice(0,8));
  assert.notEqual(buildId,oldId,'negative fixture must change the normalized digest');
  const packed=slots.join(buildId);
  return {html:packed,version:{buildId,normalizedSha256,sha256:sha256(packed)}};
}

async function loopback(root,doc,sidecar,log) {
  const type = new Map([['html','text/html; charset=utf-8'],['js','text/javascript; charset=utf-8'],['json','application/json']]);
  const resources=new Map([
    ['/',{body:Buffer.from(doc),type:type.get('html')}],
    ['/index.html',{body:Buffer.from(doc),type:type.get('html')}],
    ['/version.json',{body:Buffer.from(JSON.stringify(sidecar)),type:type.get('json')}],
  ]);
  for (const name of await readdir(root)) {
    if (['index.html','version.json'].includes(name) || !/^[a-z0-9-]+\.(?:html|js)$/.test(name)) continue;
    resources.set('/'+name,{body:await readFile(join(root,name)),type:type.get(name.split('.').at(-1))});
  }
  const traffic=[];
  const server=createServer((req,res)=>{
    // Serve only known artifact files. Never proxy, redirect or accept a query.
    const file=resources.get(req.url);
    const status=req.url.includes('?') ? 400 : !['GET','HEAD'].includes(req.method) ? 405 : file ? 200 : 404;
    const row={method:req.method,url:req.url,status};
    traffic.push(row);
    appendFileSync(log,JSON.stringify(row)+'\n');
    if(status!==200) { res.writeHead(status,{'Content-Length':0}); res.end(); return; }
    res.writeHead(200,{'Content-Type':file.type,'Content-Length':file.body.length,'Cache-Control':'no-store'});
    res.end(req.method==='HEAD' ? undefined : file.body);
  });
  await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok);});
  return {
    root:'http://127.0.0.1:'+server.address().port+'/',traffic,
    close:()=>new Promise(ok=>{server.close(ok);server.closeAllConnections();}),
  };
}

function assertStatic(name,bundle,result) {
  assert.equal(result.timedOut,false,'static gate timed out');
  if(name==='good') { assert.equal(result.exitCode,0); assert.equal(bundle.ok,true); return; }
  assert.equal(result.exitCode,1);
  assert.equal(bundle.ok,false);
  const group={'missing-loading-controller':'loading-progress','missing-dual-entry':'dual-entry','stale-html':'fingerprint'}[name];
  assert.ok(bundle.failures.length && bundle.failures.every(f=>f.id===group),'unexpected static rejection: '+JSON.stringify(bundle.failures));
  assert.equal(bundle.checks.fingerprint,name!=='stale-html','wrong fingerprint result for '+name);
}
async function assertLive(name,live,result,server,expect,older,dir) {
  assert.equal(result.timedOut,false,'browser gate timed out');
  assert.equal(result.exitCode,name==='good' ? 0 : 1);
  assert.equal(live.status,name==='good' ? 'passed' : 'failed');
  assert.equal(live.expectedBuildId,expect);
  assert.equal(live.rootUrl,server.root);
  assert.equal(live.target,'loopback');
  assert.ok(live.browser,'real Chromium version required');
  assert.equal(live.version.at(-1)?.result,'MATCH');
  assert.equal(live.version.at(-1)?.buildId,expect);
  assert.ok(server.traffic.some(r=>r.url==='/version.json'&&r.status===200));
  assert.ok(server.traffic.some(r=>r.url==='/'&&r.status===200));
  assert.ok(server.traffic.every(r=>!r.url.includes('?')),'must use query-free artifacts and homepage');
  const room=live.checks[0];
  assert.equal(room.name,'homepage-and-room');
  assert.equal(room.requestedUrl,server.root);
  assert.equal(room.finalUrl,server.root);
  assert.equal(room.readOnly,true);
  if(name==='stale-html') {
    assert.equal(room.buildId,older);
    assert.notEqual(room.buildId,expect);
    assert.equal(live.error?.phase,'homepage-and-room');
    assert.equal(live.error?.code,'VERSION_MISMATCH');
    assert.equal(live.checks.length,1);
  } else {
    assert.equal(room.buildId,expect);
  }
  if(name==='missing-dual-entry') {
    assert.equal(live.error?.phase,'homepage-and-room');
    assert.equal(room.status,'failed');
    assert.equal(live.checks.length,1);
    // e301 reports a locator timeout rather than a custom missing-link code.
    // It must stop before observing an enabled link, href, click, or room GET.
    const error=room.error;
    assert.ok(error?.code==='BROWSER_CHECK_FAILED' && /^locator\.waitFor: Timeout .* exceeded/.test(error.message),
      'unexpected entry error: '+JSON.stringify(error));
    assert.equal(room.enabledBeforeClick,undefined);
    assert.equal(room.href,undefined);
    assert.ok(server.traffic.every(r=>!r.url.startsWith('/coop-game')));
  }
  if(name==='good'||name==='missing-loading-controller') {
    assert.equal(room.status,'passed');
    assert.equal(room.panelVisible,true);
    assert.ok(server.traffic.some(r=>r.url==='/coop-game.html'&&r.status===200));
    if(name==='missing-loading-controller') {
      const loading=live.checks.find(x=>x.name==='slow-3g-match-load');
      assert.equal(live.error?.phase,'ui');
      assert.equal(live.error?.code,'LOADING_PROGRESS_ABSENT');
      assert.equal(live.slowReplay.actualAttempts,1,'missing controller must not gain retry allowances');
      assert.equal(loading?.error?.code,'LOADING_PROGRESS_ABSENT');
      assert.equal(loading.cdpAccepted,true);
      assert.equal(loading.frames?.click?.trusted,true);
      assert.ok(!loading.frames.states.some(state=>state.visible && state.value>0),
        'missing controller must not produce visible advancing progress');
    } else {
      assert.deepEqual(live.checks.map(x=>x.name),expectedChecks);
      assert.ok(live.checks.every(x=>x.status==='passed'));
      const files=(await readdir(dir)).filter(x=>x.endsWith('.png')).sort();
      const equipment=images.slice(1).map(n=>n.replace(/^inventory-/,'hud-equipment-'));
      assert.deepEqual(files.filter(name=>!name.startsWith('diagnostic-')),[...images,...equipment].sort());
      assert.ok(live.checks.slice(2).every(c=>c.skillText?.length===7&&c.skillText.every(t=>t.passed)&&
        c.equipmentText?.pixels?.passed&&c.equipmentText.state?.click.trusted&&c.equipmentText.screenshot?.file&&
        c.equipmentText.pixels.panelPassed&&c.equipmentText.pixels.description.passed&&
        c.equipmentText.pixels.six.length===6&&c.equipmentText.pixels.six.every(s=>s.passed)),
      'actual main images need skill-text pixels, and equipment text requires separate trusted original gear-slot evidence');
      assert.equal(live.checks[1].screenshot?.capture?.mode,'native-screencast');
      assert.equal(live.checks[1].progressWitness,true);
      assert.ok(live.checks[1].pixels?.passed);
      const loading=live.checks[1], association=loading.association;
      assert.equal(loading.loadingBracketMaxMs,500);
      assert.equal(live.slowReplay.maxAttempts,4);
      assert.equal(live.slowReplay.proofWallBudgetMs,270_000);
      assert.ok(live.slowReplay.actualAttempts>=1&&live.slowReplay.actualAttempts<=4);
      assert.equal((loading.priorAttempts?.length??0)+1,live.slowReplay.actualAttempts);
      assert.ok(loading.slowReplay.admissionElapsedMs<=270_000,'late native evidence cannot pass');
      assert.equal(association.loaderId,loading.nativeDocument.loaderId);
      assert.equal(loading.nativeDocument.loaderId,loading.nativeDocument.endLoaderId);
      assert.equal(loading.nativeDocument.changes.length,0);
      assert.ok(association.startEpochMs<=association.nativeFrameEpochMs &&
        association.nativeFrameEpochMs<=association.endEpochMs && association.endEpochMs-association.startEpochMs<=500,
      'a recognized native frame must have two actual close observations, not a late still or widened window');
      assert.ok(loading.candidateFrames.some(f=>f.epochMs===association.nativeFrameEpochMs&&f.temporal&&f.tests?.passed));
      assert.ok(live.checks.slice(2).every(c=>c.geometry.renderer?.startsWith('webgl') && c.pixels.some(p=>p.tint==='minimap'&&p.fraction===1)),
        'formal browser suite requires the game WebGL renderer and a drawn minimap in every device image');
      assert.ok(live.checks.slice(1).every(c=>['native-screencast','native-surface'].includes(c.screenshot?.capture?.mode)),
        'positive proof must contain real compositor capture metadata');
    }
  }
}

async function main() {
  const { values: args }=parseArgs({options:{
    out:{type:'string',default:'gate1-drills'},case:{type:'string'},
    'live-timeout-seconds':{type:'string',default:'900'},'shop-negative':{type:'string'},'slow-controls':{type:'boolean'},
  }});
  const limit=Number(args['live-timeout-seconds'])*1000;
  const negative=args['shop-negative']?resolve(args['shop-negative']):null;
  assert.ok(Number.isInteger(limit)&&limit>=60_000&&limit<=900_000,'live timeout must be 60..900 seconds');
  assert.ok(!args.case||names.includes(args.case),'unknown drill case');
  assert.ok(!args['slow-controls']||(!args.case&&!negative),'diagnostic controls are not a formal gate');
  const out=resolve(args.out);
  await mkdir(out,{recursive:true});
  const runDir=await mkdtemp(join(out,'run-'));
  const temp=await mkdtemp(join(tmpdir(),'sf1c-'));
  const summary={schemaVersion:1,startedAt:new Date().toISOString(),target:'loopback',mode:args['slow-controls']?'slow-controls-diagnostic-only':args.case?'focused':'three-bad-one-good',
    passed:false,fullSuitePassed:false,cases:[]};
  try {
    // A short private profile/runtime path avoids long Unix socket names.
    const home=join(temp,'home'), scratch=join(temp,'tmp'), runtime=join(temp,'run');
    await Promise.all([home,scratch,runtime].map(p=>mkdir(p,{mode:0o700})));
    const env={...process.env,HOME:home,TMPDIR:scratch,XDG_RUNTIME_DIR:runtime};
    if (!env.PLAYWRIGHT_BROWSERS_PATH&&!env.CHROMIUM_PATH)
      env.PLAYWRIGHT_BROWSERS_PATH=join(homedir(),'.cache','ms-playwright');
    if(env.CHROMIUM_PATH&&!isAbsolute(env.CHROMIUM_PATH)) env.CHROMIUM_PATH=resolve(env.CHROMIUM_PATH);
    const git=await record(runDir,'git',child('git',['rev-parse','--verify','HEAD']));
    assert.equal(git.exitCode,0);
    const commit=summary.commit=git.stdout.trim();
    assert.match(commit,/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
    const oldRoot=join(temp,'old'), root=join(temp,'current');
    for (const [label,site] of [['old',oldRoot],['current',root]]) {
      const build=await record(runDir,'build-'+label,child(process.execPath,['scripts/build-pages.mjs',repo,site],{limit:90_000}));
      assert.equal(build.exitCode,0,'build-pages failed; see build-'+label+' logs');
    }
    const raw=await readFile(join(root,'index.html'),'utf8');
    const older=await readFile(join(oldRoot,'index.html'),'utf8');
    const current=await json(join(root,'version.json')), previous=await json(join(oldRoot,'version.json'));
    assert.notEqual(current.buildId,previous.buildId,'independently built F generations must differ');
    assert.equal(current.normalizedSha256,previous.normalizedSha256,'generation control must have the same unstamped payload');
    assert.equal(previous.sha256,sha256(older));
    assert.equal(current.sha256,sha256(raw));
    summary.builds={current,previous};
    const cases={
      good:()=>({html:raw,version:current}),
      // Remove the existing observer installation, not the surrounding HUD,
      // meter markup, app bootstrap or the observer's function definition.
      'missing-loading-controller':()=>reseal(once(raw,
        'new MutationObserver(renderLoading).observe(loading,{attributes:!0,attributeFilter:["hidden"]})','0'),current.buildId),
      'missing-dual-entry':()=>{
        const entry=raw.match(/<a\b(?=[^>]*\sid="dual-mode")(?=[^>]*\shref="\/coop-game\.html")[^>]*>双人模式<\/a>/)?.[0];
        assert.ok(entry,'F final entry marker not found');
        return reseal(once(raw,entry,''),current.buildId);
      },
      'stale-html':()=>({html:older,version:current}),
    };
    if(args['slow-controls']) {
      const labels=['on','off','off','on']; // two balanced ordered pairs; no result-dependent enrolment
      const controlLimit=105_000;
      summary.diagnosticOnly=true;
      summary.controlOrder=labels;
      summary.controlPerArmBudgetMs=controlLimit;
      summary.controlBatchBudgetMs=labels.length*controlLimit;
      summary.controlSource={sameBuildId:current.buildId,htmlSha256:sha256(raw),normalizedSha256:current.normalizedSha256};
      const server=await loopback(root,raw,current,join(runDir,'control-requests.jsonl'));
      summary.loopback=server.root;
      try {
        for(const [i,control] of labels.entries()) {
          const name=`pair-${Math.floor(i/2)+1}-${i+1}-${control}`,dir=join(runDir,name);
          await mkdir(dir);
          const row={name,control,pair:Math.floor(i/2)+1,startedAt:new Date().toISOString(),
            requestIndexFrom:server.traffic.length,status:'failed'};
          summary.cases.push(row);
          const browser=await record(dir,'observe',child(process.execPath,
            ['scripts/verify-live.mjs','--url',server.root,'--expect',current.buildId,'--out',dir,
              '--attempts','1','--slow-control',control],{env,limit:controlLimit}));
          row.browserProcess={exitCode:browser.exitCode,signal:browser.signal,timedOut:browser.timedOut};
          row.endedAt=new Date().toISOString();
          row.requestIndexTo=server.traffic.length;
          try {
            const r=await json(join(dir,'live-verify-report.json'));
            row.observation=r.status;
            row.error=r.error??null;
            if(browser.exitCode===0&&r.status==='diagnostic'&&r.diagnosticOnly&&r.slowControl===control&&
              r.checks[0]?.diagnosticFinished&&r.checks[0]?.frames?.click?.trusted) row.status='observed';
          } catch(error){row.error=error.message;}
          await dump(join(dir,'control-arm-outcome.json'),row);
        }
      } finally {await server.close();}
      summary.passed=summary.cases.length===labels.length&&summary.cases.every(r=>r.status==='observed');
      // For a diagnostic command only, success means observations were
      // produced. It is never a release gate pass.
      summary.fullSuitePassed=false;
      return;
    }
    for (const name of args.case?[args.case]:names) {
      const row={name,status:'failed'};
      summary.cases.push(row);
      const dir=join(runDir,name), stage=join(temp,name);
      await Promise.all([mkdir(dir),mkdir(stage)]);
      let server;
      try {
        const fixture=cases[name]();
        row.served={htmlSha256:sha256(fixture.html),sidecar:fixture.version};
        await Promise.all([writeFile(join(stage,'index.html'),fixture.html),dump(join(stage,'version.json'),fixture.version)]);
        const bundle=await record(dir,'verify-bundle',child(process.execPath,
          ['scripts/verify-bundle.mjs',join(stage,'index.html'),'--expected-commit',commit]));
        const parsed=JSON.parse(bundle.stdout);
        row.static={exitCode:bundle.exitCode,ok:parsed.ok,failureIds:[...new Set(parsed.failures.map(f=>f.id))]};
        server=await loopback(root,fixture.html,fixture.version,join(dir,'requests.jsonl'));
        console.error('browser drill:',name,server.root);
        const browser=await record(dir,'verify-live',child(process.execPath,
          ['scripts/verify-live.mjs','--url',server.root,'--expect',fixture.version.buildId,'--out',dir,'--attempts','1',
           ...(negative?['--shop-negative',negative]:[])],
          {env,limit}));
        row.browserProcess={exitCode:browser.exitCode,signal:browser.signal,timedOut:browser.timedOut,
          timeoutMs:limit,reportPresent:false};
        await dump(join(dir,'browser-exit.json'),row.browserProcess);
        const live=await json(join(dir,'live-verify-report.json'));
        row.browserProcess.reportPresent=true;
        await dump(join(dir,'browser-exit.json'),row.browserProcess);
        if(negative&&name==='good'&&live.status==='passed') {
          const neg=live.checks.find(c=>c.name==='outside-landscape')?.equipmentText?.fixedR7Negative;
          assert.equal(neg?.outcome?.passed,false,'formal outside-landscape must retain the fixed R7 rejection');
        }
        row.live={exitCode:browser.exitCode,status:live.status,error:live.error??null,browser:live.browser,
          rootUrl:live.rootUrl,browserBuildId:live.checks[0]?.buildId??null};
        assertStatic(name,parsed,bundle);
        await assertLive(name,live,browser,server,fixture.version.buildId,previous.buildId,dir);
        row.status='matched';
      } catch(error) { row.error=error.message; console.error('drill did not match:',name,error.message); }
      finally { await server?.close(); row.evidenceDir=relative(out,dir); }
    }
    summary.passed=summary.cases.length>0&&summary.cases.every(c=>c.status==='matched');
    summary.fullSuitePassed=!args.case&&summary.cases.length===names.length&&summary.passed;
  } catch(error) { summary.error=error.message; console.error('drill preparation failed:',error.message); }
  finally {
    summary.finishedAt=new Date().toISOString();
    await rm(temp,{recursive:true,force:true});
    await dump(join(runDir,'gate1-drills.json'),summary);
    await dump(join(out,'gate1-drills.json'),summary);
    console.log(JSON.stringify(summary,null,2));
    if(!summary.passed) process.exitCode=1;
  }
}
main().catch(error=>{ console.error(error.message); process.exitCode=1; });
