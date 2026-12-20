/** Read the latest ten deploy.yml runs, their named Artifact and evidence. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { crc32, inflateRawSync } from 'node:zlib';

const repo='vileosbot-bot/starfall-rebuild', workflow='deploy.yml', artifactName='starfall-live-verify';
const api='https://api.github.com', root='https://starfall-961.pages.dev/', windowSize=10;
const mega=1024*1024, archiveCap=32*mega, entryCap=12*mega, jsonCap=3*mega;
const reportName='live-verify-report.json';
const screenshots=[
  ['slow-3g-match-load','loading-slow-3g.png',844,390],
  ['inside-landscape','inventory-inside-landscape-1104x920.png',1104,920],
  ['inside-portrait','inventory-inside-portrait-920x1104.png',920,1104],
  ['outside-landscape','inventory-outside-landscape-844x390.png',844,390],
  ['outside-portrait','inventory-outside-portrait-390x844.png',390,844],
];
const knownNames=new Set([reportName,...screenshots.map(([,file])=>file)]);
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const safeId=id=>Number.isSafeInteger(id)&&id>0;
const issue=(code,message)=>Object.assign(new Error(message),{code});
const requireEvidence=(ok,message)=>{if(!ok)throw issue('INVALID_REPORT',message);};
const note=e=>e instanceof Error ? e.message : String(e);

async function limitedBody(response,max) {
  if (Number(response.headers.get('content-length'))>max) {
    await response.body?.cancel(); throw issue('SIZE_LIMIT','response larger than byte quota');
  }
  if (!response.body) return Buffer.alloc(0);
  const reader=response.body.getReader(), chunks=[];
  let total=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>max){ await reader.cancel(); throw issue('SIZE_LIMIT','response exceeded byte quota'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks,total);
}
async function request(url,headers,{max=jsonCap}={}) {
  for(let attempt=0; attempt<3; attempt++) {
    let transient=false;
    try {
      const response=await fetch(url,{headers,redirect:'manual',signal:AbortSignal.timeout(12_000)});
      const status=response.status;
      if([301,302,303,307,308].includes(status)){
        await response.body?.cancel();
        return {status,location:response.headers.get('location')};
      }
      if(status<200||status>=300){
        await response.body?.cancel();
        transient=status>=500||status===429;
        throw issue('HTTP_'+status,'HTTP '+status);
      }
      return {status,bytes:await limitedBody(response,max)};
    } catch(e) {
      transient ||= e?.name==='TimeoutError'||e?.name==='AbortError'||e instanceof TypeError;
      if(!transient||attempt===2) throw e;
      await pause(350*(attempt+1));
    }
  }
}
async function fixtureFile(folder,file,max) {
  const path=join(folder,file);
  if((await stat(path)).size>max) throw issue('SIZE_LIMIT','fixture larger than byte quota');
  return readFile(path);
}
function sourceFor({fixture,token}) {
  const headers={Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'starfall-gate1-evidence'};
  if(token) headers.Authorization='Bearer '+token;
  async function readJson(url,name) {
    if(fixture) return JSON.parse(await fixtureFile(fixture,name,jsonCap));
    const result=await request(api+url,headers);
    if(result.status!==200) throw issue('HTTP_'+result.status,'unexpected API response HTTP '+result.status);
    return JSON.parse(result.bytes);
  }
  return {
    runs:()=>readJson(`/repos/${repo}/actions/workflows/${workflow}/runs?per_page=${windowSize}`,'runs.json'),
    artifacts:id=>readJson(`/repos/${repo}/actions/runs/${id}/artifacts?name=${artifactName}&per_page=100`,id+'.artifacts.json'),
    async zip(id) {
      if(fixture) return fixtureFile(fixture,id+'.zip',archiveCap);
      let reply=await request(`${api}/repos/${repo}/actions/artifacts/${id}/zip`,headers,{max:archiveCap});
      // Signed storage URLs may contain secrets. Never log them, and never
      // forward the API token after the GitHub API response.
      for(let hop=0;reply.location&&hop<3;hop++) {
        let url;
        try { url=new URL(reply.location,api); } catch { throw issue('ZIP_REDIRECT','malformed artifact redirect'); }
        const host=url.hostname;
        if(url.protocol!=='https:'||url.username||url.password||url.port||
            !/(^|\.)(?:blob\.core\.windows\.net|amazonaws\.com|githubusercontent\.com|github\.com)$/.test(host))
          throw issue('ZIP_REDIRECT','unexpected artifact storage destination');
        reply=await request(url,{'User-Agent':headers['User-Agent']},{max:archiveCap});
      }
      if(reply.status!==200) throw issue('HTTP_'+reply.status,'unexpected archive response HTTP '+reply.status);
      return reply.bytes;
    },
  };
}

// Parse ZIP32 entries into memory. No archive entries are written to a
// directory or executed; only fixed report/image filenames are consumed.
function readArchive(zip) {
  const bad=message=>{throw issue('INVALID_ARCHIVE',message);};
  let end=-1;
  for(let p=zip.length-22;p>=Math.max(0,zip.length-65_557);p--) {
    if(zip.readUInt32LE(p)===0x06054b50&&p+22+zip.readUInt16LE(p+20)===zip.length){end=p;break;}
  }
  if(end<0||zip.readUInt16LE(end+4)||zip.readUInt16LE(end+6)) bad('unsupported end of ZIP archive');
  const total=zip.readUInt16LE(end+10), size=zip.readUInt32LE(end+12), start=zip.readUInt32LE(end+16);
  if(total!==zip.readUInt16LE(end+8)||total>256||start+size!==end) bad('unexpected ZIP directory bounds');
  let pos=start;
  const entries=new Map(), paths=new Set();
  for(let i=0;i<total;i++){
    if(pos+46>end||zip.readUInt32LE(pos)!==0x02014b50) bad('malformed ZIP directory entry');
    const flags=zip.readUInt16LE(pos+8), method=zip.readUInt16LE(pos+10), check=zip.readUInt32LE(pos+16);
    const cSize=zip.readUInt32LE(pos+20), uSize=zip.readUInt32LE(pos+24);
    const nameSize=zip.readUInt16LE(pos+28), extra=zip.readUInt16LE(pos+30), comment=zip.readUInt16LE(pos+32);
    const local=zip.readUInt32LE(pos+42), next=pos+46+nameSize+extra+comment;
    if(next>end) bad('ZIP directory entry out of bounds');
    const filename=zip.subarray(pos+46,pos+46+nameSize).toString('utf8');
    pos=next;
    const parts=filename.replace(/\/$/,'').split('/');
    if(parts.some(p=>!p||p==='.'||p==='..'||!/^[a-zA-Z0-9_.-]+$/.test(p))||paths.has(filename))
      bad('unsafe or duplicate ZIP entry name');
    paths.add(filename);
    const leaf=parts.at(-1);
    if(!knownNames.has(leaf)) continue;
    if(parts.length>1 || filename.endsWith('/') || entries.has(leaf)) bad('unexpected or duplicate evidence filename');
    if((flags&1)||![0,8].includes(method)||uSize>(leaf===reportName?jsonCap:entryCap)||
        local+30>start||zip.readUInt32LE(local)!==0x04034b50||
        zip.readUInt16LE(local+6)!==flags||zip.readUInt16LE(local+8)!==method) bad('unsupported evidence ZIP entry');
    const names=zip.readUInt16LE(local+26), localExtra=zip.readUInt16LE(local+28), begin=local+30+names+localExtra;
    if(begin+cSize>start||zip.subarray(local+30,local+30+names).toString('utf8')!==filename)
      bad('inconsistent evidence ZIP header');
    const compressed=zip.subarray(begin,begin+cSize);
    let decoded;
    try { decoded=method===0 ? compressed : inflateRawSync(compressed,{maxOutputLength:Math.max(1,uSize)}); }
    catch { bad('invalid compressed evidence'); }
    if(decoded.length!==uSize||crc32(decoded)!==check) bad('evidence ZIP entry checksum or size mismatch');
    entries.set(leaf,decoded);
  }
  if(pos!==end) bad('ZIP directory trailing bytes');
  return entries;
}

// Legacy reports used frames.clicked. The native state-interval verifier
// records a trusted click and browser epoch timestamps. Never let an older
// alias override a malformed canonical event or let a modern report fall back.
function trustedLoadClick(report) {
  const state=report.checks?.[1]?.frames;
  if(!state||typeof state!=='object'||Array.isArray(state)) return false;
  const canonical=report.captureMode==='native-screencast+stable-battle-surface' ||
    report.checks.slice(2).some(c=>c&&typeof c==='object'&&('equipmentText' in c || 'skillText' in c));
  if(!Object.hasOwn(state,'click')) return !canonical && Object.hasOwn(state,'clicked') && state.clicked===true;
  const event=state.click;
  return !!event && typeof event==='object' && !Array.isArray(event) && event.trusted===true &&
    [state.timeOriginMs,event.eventEpochMs,event.atEpochMs].every(Number.isFinite) &&
    state.timeOriginMs>0 && state.timeOriginMs<=event.eventEpochMs && event.eventEpochMs<=event.atEpochMs &&
    (!Object.hasOwn(state,'clicked') || state.clicked===true);
}

function examine(row,entries) {
  const raw=entries.get(reportName);
  if(!raw) throw issue('REPORT_MISSING','live-verify-report.json absent from the Artifact');
  let report;
  try { report=JSON.parse(raw); } catch { throw issue('INVALID_REPORT','report JSON cannot be parsed'); }
  requireEvidence(report?.schemaVersion===1&&typeof report.status==='string','unexpected report schema');
  row.reportStatus=report.status;
  row.buildId=typeof report.expectedBuildId==='string'?report.expectedBuildId:null;
  row.screenshots=screenshots.filter(([,name])=>entries.has(name)).length;
  if(report.status==='bypassed'){ row.status='BYPASSED'; row.reason='rollback bypass is not browser evidence'; return; }
  if(report.status==='not-verified'){ row.status='NOT_VERIFIED'; row.reason='browser verification did not run or finish'; return; }
  if(report.status==='failed'){
    requireEvidence(typeof report.error?.code==='string','failed report missing gate error');
    row.status='GATE_FAILED';row.reason=report.error.code;return;
  }
  requireEvidence(report.status==='passed','unknown report status');
  if(row.workflowStatus!=='completed'||row.workflowConclusion!=='success'){
    row.status='RUN_NOT_SUCCESS';row.reason='passing report on a run not completed successfully';return;
  }
  const commit=typeof row.buildId==='string'?/^([a-f0-9]{12,64})-\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z-[a-f0-9]{8}$/.exec(row.buildId)?.[1]:null;
  requireEvidence(commit&&row.headSha?.startsWith(commit),'build ID does not match this workflow run commit');
  requireEvidence(report.target==='production'&&report.rootUrl===root&&typeof report.browser==='string'&&report.browser.length>0,
    'missing real production browser target');
  const v=Array.isArray(report.version)?report.version.at(-1):null;
  requireEvidence(v?.url===root+'version.json'&&v.httpStatus===200&&v.result==='MATCH'&&v.buildId===row.buildId,
    'missing production sidecar confirmation');
  const expected=['homepage-and-room',...screenshots.map(([name])=>name)];
  requireEvidence(Array.isArray(report.checks)&&report.checks.length===expected.length&&
    expected.every((name,i)=>report.checks[i]?.name===name&&report.checks[i].status==='passed'),
    'required six browser phases did not pass');
  const home=report.checks[0];
  requireEvidence(home.requestedUrl===root&&home.finalUrl===root&&home.buildId===row.buildId&&home.readOnly===true&&
    home.enabledBeforeClick===true&&home.panelVisible===true,'homepage/lobby confirmations missing');
  requireEvidence(report.slow3g?.latencyMs===200&&report.slow3g.downloadKbps===500&&report.slow3g.uploadKbps===500&&
    report.checks[1].cdpAccepted===true&&trustedLoadClick(report),'missing measured 500kbps / 200ms Slow 3G phase');
  for(let i=0;i<screenshots.length;i++){
    const [,file,width,height]=screenshots[i], shot=report.checks[i+1].screenshot, bytes=entries.get(file);
    if(!bytes) throw issue('SCREENSHOT_MISSING',file+' absent from Artifact');
    requireEvidence(bytes.length>=24&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&
      bytes.readUInt32BE(8)===13&&bytes.subarray(12,16).toString()==='IHDR'&&
      bytes.readUInt32BE(16)===width&&bytes.readUInt32BE(20)===height&&
      shot?.file===file&&shot.width===width&&shot.height===height&&shot.bytes===bytes.length&&shot.sha256===sha256(bytes),
      'screen image metadata or bytes mismatch: '+file);
  }
  row.status='PASSED';
  row.reason='production identity, six checks and five matching PNGs';
}

async function inspectRun(run,src) {
  const row={
    runId:run?.id??null,createdAt:run?.created_at??null,headSha:typeof run?.head_sha==='string'?run.head_sha:null,
    workflowStatus:run?.status??null,workflowConclusion:run?.conclusion??null,artifactId:null,
    reportStatus:null,buildId:null,screenshots:null,status:'RUN_METADATA_INVALID',reason:'',
  };
  if(!safeId(row.runId)){row.reason='invalid workflow run ID';return row;}
  let data;
  try {
    data=await src.artifacts(row.runId);
    if(!Array.isArray(data?.artifacts)||!Number.isSafeInteger(data.total_count)||data.total_count<0||
        data.total_count>data.artifacts.length) throw issue('BAD_LIST','incomplete Artifact list');
  } catch(e) { row.status='ARTIFACT_LIST_UNREADABLE';row.reason=note(e);return row; }
  const items=data.artifacts.filter(a=>a?.name===artifactName);
  if(!items.length){row.status='ARTIFACT_MISSING';row.reason=artifactName+' not listed';return row;}
  if(items.length!==1||!safeId(items[0]?.id)||typeof items[0].expired!=='boolean'){
    row.status='ARTIFACT_METADATA_INVALID';row.reason='ambiguous or invalid matching Artifact';return row;
  }
  const a=items[0];
  row.artifactId=a.id;
  if(a.expired){row.status='ARTIFACT_EXPIRED';row.reason='GitHub marked the Artifact expired';return row;}
  let archive;
  try { archive=await src.zip(a.id); }
  catch(e) {
    row.status=['HTTP_401','HTTP_403'].includes(e.code)?'ARTIFACT_ACCESS_DENIED':'ARTIFACT_DOWNLOAD_UNREADABLE';
    row.reason=note(e); return row;
  }
  try { examine(row,readArchive(archive)); }
  catch(e) { row.status=e.code??'INVALID_ARCHIVE';row.reason=note(e); }
  return row;
}

async function main() {
  const {values:args}=parseArgs({options:{
    out:{type:'string',default:'release-evidence'},fixture:{type:'string'},'token-env':{type:'string'},
  }});
  if(args.fixture&&args['token-env']) throw new Error('fixture mode never uses a token');
  const key=args['token-env'];
  if(key&&(!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(key)||!process.env[key])) throw new Error('specified token environment variable is not available');
  const out=resolve(args.out);
  await mkdir(out,{recursive:true});
  const result={
    schemaVersion:1,checkedAt:new Date().toISOString(),source:args.fixture?'synthetic-fixture':'github-live-read-only',repo,workflow,
    requestedRuns:windowSize,window:'latest workflow runs, including skipped/failed',rows:[],overall:'INSUFFICIENT_EVIDENCE',
  };
  const src=sourceFor({fixture:args.fixture&&resolve(args.fixture),token:key?process.env[key]:null});
  try {
    const listing=await src.runs();
    if(!Array.isArray(listing?.workflow_runs)||listing.workflow_runs.length>windowSize||
        !Number.isSafeInteger(listing.total_count)||listing.total_count<listing.workflow_runs.length)
      throw issue('BAD_RUN_LIST','unexpected deployment workflow listing');
    result.totalWorkflowRuns=listing.total_count;
    const ids=new Set();
    for(let i=0;i<listing.workflow_runs.length;i+=3) {
      const rows=await Promise.all(listing.workflow_runs.slice(i,i+3).map(run=>inspectRun(run,src)));
      for(const row of rows){
        if(ids.has(row.runId)){row.status='RUN_METADATA_INVALID';row.reason='duplicate workflow run ID';}
        ids.add(row.runId);result.rows.push(row);
      }
    }
  } catch(e) { result.listingError=note(e); }
  result.listedRuns=result.rows.length;
  result.windowMissing=windowSize-result.listedRuns;
  result.passedRuns=result.rows.filter(r=>r.status==='PASSED').length;
  result.counts=Object.fromEntries([...new Set(result.rows.map(r=>r.status))].sort().map(s=>[s,result.rows.filter(r=>r.status===s).length]));
  if(result.passedRuns===windowSize) result.overall='PASSED';
  const cell=x=>String(x??'—').replace(/[\r\n|<>]/g,' ').slice(0,250);
  const markdown=[
    '# Starfall – latest 10 deploy workflow runs',
    '',
    `Source: ${result.source}. Listed: ${result.listedRuns}/10. Verified with production evidence: ${result.passedRuns}/10. Window missing: ${result.windowMissing}. Result: ${result.overall}.`,
    ...(args.fixture?['Fixture output is synthetic and does not describe GitHub or production.']:[]),
    ...(result.listingError?['Workflow listing unavailable: '+cell(result.listingError)]:[]),
    '',
    '| Run | Created UTC | Workflow | Commit | Artifact | Report | Screenshots | Evidence decision |',
    '|---|---|---|---|---|---|---:|---|',
    ...result.rows.map(r=>'| '+[
      safeId(r.runId)&&!args.fixture?`[${r.runId}](https://github.com/${repo}/actions/runs/${r.runId})`:r.runId,
      r.createdAt,[r.workflowStatus,r.workflowConclusion].filter(Boolean).join('/'),r.headSha?.slice(0,12),
      r.artifactId,r.reportStatus,r.screenshots,r.status+' – '+r.reason,
    ].map(cell).join(' | ')+' |'),
    '',
  ].join('\n');
  await writeFile(join(out,'release-evidence.json'),JSON.stringify(result,null,2)+'\n');
  await writeFile(join(out,'release-evidence.md'),markdown+'\n');
  console.log(markdown);
  if(result.overall!=='PASSED') process.exitCode=1;
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
