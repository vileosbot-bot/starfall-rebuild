/**
 * Post-deployment smoke gate. Default: node scripts/verify-live.mjs --expect BUILD_ID
 * Loopback fixtures only: add --url http://127.0.0.1:PORT/ (not a deployment input).
 * Exit nonzero on every failed assertion; the JSON records failures and partial evidence.
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { battlePixels, labelPixels, loadingBracketPixels, nativePng, shopPixels } from './verify-live-pixels.mjs';
import { loadingBracket, midMeter, nativeLoadingMaxBracketMs } from './verify-live-timing.mjs';

const production = 'https://starfall-961.pages.dev/';
const viewports = [
  { name: 'inside-landscape', width: 1104, height: 920 },
  { name: 'inside-portrait', width: 920, height: 1104 },
  { name: 'outside-landscape', width: 844, height: 390 },
  { name: 'outside-portrait', width: 390, height: 844 },
];
const slow3g = {
  offline: false, latency: 200, downloadThroughput: 500_000 / 8,
  uploadThroughput: 500_000 / 8, connectionType: 'cellular3g',
};
const slowReplayMaximum = 4;
const slowReplayProofDeadlineMs = 270_000;
const isBuildId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,159}$/.test(value);
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

function rootUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { fail('BAD_TARGET', 'Expected the production root or an explicit loopback HTTP root'); }
  const loopback = url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname) && url.port &&
    url.href === `${url.origin}/`;
  if (url.href !== production && !loopback) {
    fail('BAD_TARGET', 'Only the exact production root or an explicit loopback HTTP root is allowed; no credentials, path, query or fragment');
  }
  return url.href;
}

async function waitForVersion(base, expect, attempts, observations) {
  const version = new URL('/version.json', base);
  for (let i = 1; i <= attempts; i++) {
    const row = { attempt: i, at: new Date().toISOString(), url: version.href };
    observations.push(row);
    try {
      // No cache-busting query, no fallback or redirect to another resource.
      const response = await fetch(version, { redirect: 'error', signal: AbortSignal.timeout(8_000) });
      row.httpStatus = response.status;
      row.contentType = response.headers.get('content-type');
      row.cacheStatus = response.headers.get('cf-cache-status');
      row.age = response.headers.get('age');
      if (response.status !== 200 || !/^application\/json(?:\s*;|$)/i.test(row.contentType || '')) {
        await response.body?.cancel();
        row.result = 'VERSION_UNAVAILABLE';
      } else {
        const json = await response.json();
        if (!isBuildId(json?.buildId)) row.result = 'VERSION_UNAVAILABLE';
        else {
          row.buildId = json.buildId;
          row.result = row.buildId === expect ? 'MATCH' : 'VERSION_MISMATCH';
        }
      }
    } catch {
      row.result = 'VERSION_UNAVAILABLE';
    }
    console.log(`[version ${i}/${attempts}] ${row.result} ${row.httpStatus ?? ''} ${row.buildId ?? row.contentType ?? ''}`.trimEnd());
    if (row.result === 'MATCH') return;
    if (i < attempts) await sleep(5_000);
  }
  const last = observations.at(-1);
  if (last.result === 'VERSION_MISMATCH') fail(last.result, `version.json expected ${expect}, received ${last.buildId}`);
  fail('VERSION_UNAVAILABLE', 'No matching version.json; the last response was not a usable build sidecar');
}

async function usingPage(browser, base, viewport, task, { touch = false } = {}) {
  const context = await browser.newContext({
    viewport, screen: viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch,
    serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(60_000);
    // Only initiate same-origin navigations to the root or room landing page.
    // Final destinations are also checked; no room creation/join action.
    const lobbyRoutes = ['/', '/coop-game.html', '/coop-game', '/coop-game/'];
    await page.route('**/*', route => {
      if (!route.request().isNavigationRequest()) return route.continue();
      const to = new URL(route.request().url());
      return to.origin === new URL(base).origin && lobbyRoutes.includes(to.pathname) && to.href === to.origin + to.pathname
        ? route.continue() : route.abort('blockedbyclient');
    });
    return await task(page, context);
  } finally {
    await context.close();
  }
}

async function home(page, base, expect, observation) {
  // `commit` exposes an unexpected destination early, but wait for the real
  // document to boot before comparing the direct, read-only build string.
  const response = await page.goto(base, { waitUntil: 'commit' });
  observation.requestedUrl = base;
  observation.finalUrl = page.url();
  observation.httpStatus = response?.status() ?? null;
  if (page.url() !== base || !response?.ok()) fail('HOME_UNAVAILABLE', 'The exact unparameterized homepage did not return successfully');
  await page.waitForLoadState('domcontentloaded', { timeout: 60_000 });
  observation.finalUrl = page.url();
  if (page.url() !== base) fail('HOME_UNAVAILABLE', 'The homepage no longer has the exact unparameterized URL');
  const build = await page.evaluate(() => {
    const desc = Object.getOwnPropertyDescriptor(window, '__STARFALL_BUILD__');
    const value = window.__STARFALL_BUILD__;
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      buildId: typeof value === 'string' ? value : null,
      readOnly: !!desc && 'value' in desc && !desc.writable && !desc.configurable,
      navigation: nav && {
        receiveMs: nav.responseEnd - nav.responseStart, encodedBodyBytes: nav.encodedBodySize,
      },
    };
  });
  Object.assign(observation, build);
  if (build.buildId !== expect) {
    fail('VERSION_MISMATCH', `homepage expected ${expect}, received ${JSON.stringify(build.buildId?.slice(0, 160) ?? null)}`);
  }
  if (!build.readOnly) fail('VERSION_MUTABLE', 'Homepage build ID is not a read-only own data property');
}

async function checkLobby(page, base, expect, evidence) {
  await home(page, base, expect, evidence);
  const link = page.getByRole('link', { name: '双人模式', exact: true });
  await link.waitFor({ state: 'visible' });
  evidence.enabledBeforeClick = await link.isEnabled();
  if (!evidence.enabledBeforeClick) fail('ROOM_PANEL', 'The two-player entrance is disabled');
  evidence.href = await link.evaluate(el => el.href);
  const href = new URL(evidence.href);
  if (href.origin !== new URL(base).origin || href.href !== href.origin + href.pathname ||
      !['/coop-game.html', '/coop-game', '/coop-game/'].includes(href.pathname)) {
    fail('ROOM_PANEL', 'The entry does not point to the expected same-origin room panel without arguments');
  }
  if (await page.locator('#lobby').isVisible()) fail('ROOM_PANEL', 'Room panel must not be visible before the click');
  await link.click(); // Playwright actionability and trusted input; no force/JS click.
  const panel = page.locator('main#lobby');
  await panel.getByRole('heading', { name: '正式联机房间' }).waitFor({ state: 'visible' });
  for (const name of ['新建房间', '加入房间']) {
    const button = panel.getByRole('button', { name, exact: true });
    if (!await button.isVisible() || !await button.isEnabled()) fail('ROOM_PANEL', `${name} is missing or disabled`);
  }
  evidence.panelUrl = page.url();
  const landed = new URL(evidence.panelUrl);
  if (landed.origin !== href.origin || landed.href !== landed.origin + landed.pathname ||
      !['/coop-game.html', '/coop-game', '/coop-game/'].includes(landed.pathname)) {
    fail('ROOM_PANEL', 'Clicked entry did not stay on the expected room landing route');
  }
  evidence.panelVisible = true;
}

async function selectSolo(page, touch = false) {
  // Use the real UI. Fresh contexts do not share storage. No multiplayer match.
  const start = page.getByRole('button', { name: '单人模式', exact: true });
  if (touch) await start.tap();
  else await start.click();
  await page.locator('#enter-match').waitFor({ state: 'visible' });
}

async function installObservers(page,{denseTiming=false,coalesceReads=false}={}) {
  await page.evaluate(({denseTiming,coalesceReads}) => {
    const nativeNow = () => performance.timeOrigin + performance.now();
    const state = { timeOriginMs:performance.timeOrigin, click:null, states:[], droppedDOMReads:0, rafEpochMs:[],
      longTasks:[], longTaskSupported:false, denseTiming, coalesceReads, skippedRedundantReads:0 };
    window.__liveGateObservation = state;
    let observer;
    const appendLong = entries => {
      for (const t of entries) if (state.longTasks.length < 1000) state.longTasks.push({
        startEpochMs:performance.timeOrigin+t.startTime,durationMs:t.duration,
      });
    };
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      observer=new PerformanceObserver(list=>appendLong(list.getEntries()));
      observer.observe({type:'longtask',buffered:true});
      state.longTaskSupported=true;
    }
    window.__liveGateDrain = () => { if(observer) appendLong(observer.takeRecords()); return state; };
    const enter=document.querySelector('#enter-match'), panel=document.querySelector('#match-loading');
    const track=document.querySelector('#loading-track'), percent=document.querySelector('#loading-percent');
    let timer, everVisible=false, start=Infinity,lastActualRead=-Infinity;
    const sample = (source) => {
      const readStartedAtEpochMs=nativeNow();
      // Coalesce only redundant scheduled reads. Mutation observations
      // (including hide/visibility) remain unthrottled. A skipped callback
      // does not create a DOM observation and cannot fill a bracket.
      const isScheduled=source==='native-event-loop-timer'||source==='natural-raf';
      if(coalesceReads&&isScheduled&&readStartedAtEpochMs-lastActualRead<25) {
        state.skippedRedundantReads++;
        return true;
      }
      lastActualRead=readStartedAtEpochMs;
      const box = track.getBoundingClientRect(), text = percent.textContent;
      const fill = parseFloat(getComputedStyle(track,'::before').width);
      const visible = document.visibilityState==='visible' && !panel.hidden && !panel.classList.contains('is-closing') &&
        [track,percent].every(el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true})) &&
        box.width>0 && box.height>0 && box.left>=0 && box.top>=0 && box.right<=innerWidth && box.bottom<=innerHeight &&
        panel.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
      if (state.states.length < 4096) state.states.push({
        readStartedAtEpochMs,atEpochMs:nativeNow(),source,hidden:panel.hidden,visible,timeOriginMs:performance.timeOrigin,
        value:/^\d+%$/.test(text)?Number(text.slice(0,-1)):null,
        filledWidth:Number.isFinite(fill)?fill:null, box:{x:box.x,y:box.y,width:box.width,height:box.height},
        viewport:{width:visualViewport.width,height:visualViewport.height,scale:visualViewport.scale},
      }); else state.droppedDOMReads++;
      everVisible ||= visible;
      const finished=(everVisible&&panel.hidden)||performance.now()-start>45_000;
      if(finished && timer!==undefined) {clearInterval(timer);timer=undefined;}
      return !finished;
    };
    enter.addEventListener('click', e => {
      state.click={trusted:e.isTrusted,atEpochMs:nativeNow(),eventEpochMs:performance.timeOrigin+e.timeStamp};
      start=performance.now();
      sample('trusted-click-capture');
      // Neither process advances time or supplies a reading for a blocked
      // renderer. Timer observations can occur when no RAF was scheduled.
      if(denseTiming) timer=setInterval(()=>sample('native-event-loop-timer'),coalesceReads?60:40);
      const meter=new MutationObserver(()=>sample('mutation'));
      meter.observe(panel,{attributes:true,attributeFilter:['class','hidden']});
      meter.observe(track,{attributes:true,attributeFilter:['style']});
      meter.observe(percent,{subtree:true,childList:true,characterData:true});
      const raf = t => {
        if(state.rafEpochMs.length<2048) {
          state.rafEpochMs.push(performance.timeOrigin+t);
          if(denseTiming && (!everVisible || !panel.hidden) && performance.now()-start<=45_000) sample('natural-raf');
          requestAnimationFrame(raf);
        }
      };
      requestAnimationFrame(raf);
    },{capture:true,once:true,passive:true});
  },{denseTiming,coalesceReads});
}

async function startScreencast(session,{everyNthFrame=1,loaderId=null,ackDelayMs=0,instrumentAcks=false}={}) {
  const frames = [], metadata = [];
  const wallNow = () => performance.timeOrigin + performance.now();
  const stats = { received:0,timestamped:0,ackFailures:0,evicted:0,startedAtEpochMs:wallNow(),metadata,everyNthFrame,loaderId,ackDelayMs };
  let serial=0, bytes=0, closed=false;
  const ackTimers=new Map();
  const ack=(sessionId,row)=>{
    if(!instrumentAcks) return session.send('Page.screencastFrameAck',{sessionId}).catch(()=>{stats.ackFailures++;});
    row.ackSentAtEpochMs=wallNow();
    return session.send('Page.screencastFrameAck',{sessionId}).then(()=>{
      row.ackResolvedAtEpochMs=wallNow();
    },()=>{
      stats.ackFailures++;
      row.ackErrorAtEpochMs=wallNow();
    });
  };
  const onFrame = ({data,metadata:info,sessionId}) => {
    if(!instrumentAcks&&!ackDelayMs) void ack(sessionId);
    const receivedAtEpochMs=wallNow();
    stats.received++;
    const row={serial:++serial,receivedAtEpochMs,epochMs:Number.isFinite(info.timestamp)?info.timestamp*1000:null,
      width:info.deviceWidth,height:info.deviceHeight,scale:info.pageScaleFactor,mode:'native-screencast',loaderId};
    if(instrumentAcks) row.ackQueuedAtEpochMs=wallNow();
    if(ackDelayMs) {
      const timer=setTimeout(()=>{ ackTimers.delete(timer); void ack(sessionId,row); },ackDelayMs);
      ackTimers.set(timer,{sessionId,row});
    } else if(instrumentAcks) void ack(sessionId,row);
    metadata.push(row);
    if(row.epochMs===null) return;
    stats.timestamped++;
    frames.push({...row,data});
    bytes+=data.length;
    // Never discard a special fixed "first" frame. Report any actual capacity loss.
    while (frames.length>240||bytes>128*1024*1024) {
      bytes-=frames.shift().data.length; stats.evicted++;
    }
  };
  session.on('Page.screencastFrame',onFrame);
  await session.send('Page.startScreencast',{format:'png',everyNthFrame});
  return { frames, stats, async close() {
    if(closed) return;
    closed=true;
    for(const [timer,{sessionId,row}] of ackTimers) {clearTimeout(timer);void ack(sessionId,row);}
    ackTimers.clear();
    try { await session.send('Page.stopScreencast'); }
    finally {
      session.off('Page.screencastFrame',onFrame);
      stats.endedAtEpochMs=wallNow();
      const stamped=metadata.map(f=>f.epochMs).filter(Number.isFinite).sort((a,b)=>a-b);
      stats.frameIntervalsMs=stamped.slice(1).map((v,i)=>v-stamped[i]);
    }
  }};
}

async function nativeRafFence(page) {
  // This is scheduling, not proof of compositor content and not synthetic
  // beginFrame. Keep native frames and pixel witnesses as the actual gate.
  const value=await Promise.race([
    page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(a=>requestAnimationFrame(b=>
      resolve({firstEpochMs:performance.timeOrigin+a,secondEpochMs:performance.timeOrigin+b}))))),
    sleep(7500,null,{ref:false}),
  ]);
  return value??{timedOut:true};
}

async function battleSurface(session, geometry, evidence,timeoutMs=18_000) {
  const clock=()=>performance.timeOrigin+performance.now();
  const requestedAtEpochMs=clock();
  evidence.surfaceAttempt={requestedAtEpochMs,timeoutMs};
  try {
    const {data}=await Promise.race([
      session.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false,optimizeForSpeed:true}),
      sleep(timeoutMs,null,{ref:false}).then(()=>fail('SURFACE_TIMEOUT',`No native surface within ${timeoutMs}ms after capture request`)),
    ]);
    const completedAtEpochMs=clock();
    Object.assign(evidence.surfaceAttempt,{completedAtEpochMs,commandMs:completedAtEpochMs-requestedAtEpochMs});
    return {data,epochMs:null,requestedAtEpochMs,completedAtEpochMs,mode:'native-surface',
      width:geometry.viewport.width,height:geometry.viewport.height,scale:geometry.viewport.scale};
  } catch(error) {
    evidence.surfaceAttempt.error={code:error.code??'SURFACE_READBACK',message:String(error.message).split('\n')[0]};
    return null;
  }
}

async function saveFrame(frame, dir, filename) {
  const png = Buffer.from(frame.data, 'base64');
  if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    fail('INVALID_SCREENSHOT', filename + ' is not a PNG');
  }
  await writeFile(join(dir, filename), png);
  return {
    file: filename, bytes: png.length, width: png.readUInt32BE(16), height: png.readUInt32BE(20),
    frameEpochMs: frame.epochMs,
    capture: { mode:frame.mode, requestedAtEpochMs:frame.requestedAtEpochMs,completedAtEpochMs:frame.completedAtEpochMs },
    nativeViewport: { width: frame.width, height: frame.height, scale: frame.scale },
    sha256: createHash('sha256').update(png).digest('hex'),
  };
}

// Write independent, immutable-by-stage files. They are useful if the drill
// runner has to stop a browser before final report completion.
async function checkpoint(out,entry,stage) {
  const base=join(out,'stages',`${entry.name}-attempt-${entry.attempt}-${stage}.json`);
  await writeFile(base+'.tmp',JSON.stringify({stage,at:new Date().toISOString(),entry},null,2)+'\n');
  await rename(base+'.tmp',base);
}
async function keepOriginal(out,entry,shot) {
  if(shot) await copyFile(join(out,shot.file),join(out,'stages',`${entry.name}-attempt-${entry.attempt}-${shot.file}`));
}

const screenshotFits = (shot, viewport) =>
  shot.width === viewport.width && shot.height === viewport.height &&
  shot.nativeViewport.width === viewport.width && shot.nativeViewport.height === viewport.height &&
  shot.nativeViewport.scale === 1;
const sameBox = (a,b) => ['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<1);
const sameViewport = (a,b) => a.width===b.width && a.height===b.height && a.scale===b.scale;
const isFrameFor = (f,v) => f.width===v.width && f.height===v.height && f.scale===1;
const pngFor = (frame,v) => {
  if(!isFrameFor(frame,v)) throw new Error('Native frame metadata disagrees with viewport');
  const png=nativePng(frame.data);
  if(png.width!==v.width||png.height!==v.height) throw new Error('Native PNG dimensions disagree with viewport');
  return png;
};

function recordObservation(evidence,trace) {
  evidence.frames=trace;
  evidence.rafIntervalsMs=trace.rafEpochMs.slice(1).map((v,i)=>v-trace.rafEpochMs[i]);
}
const loadingAdvanced = trace => trace.click?.trusted && trace.states.some((s,i)=>midMeter(s) &&
  trace.states.slice(0,i).some(a=>a.visible&&a.value!=null&&a.value<s.value&&a.filledWidth<s.filledWidth));

async function checkSlowLoad(page, context, base, expect, evidence, out, attempt, control=null) {
  const diagnosticOnly=control!==null;
  evidence.slowObserverPolicy=diagnosticOnly?'R9-reference-uncoalesced':'R10-coalesce-scheduled-only';
  evidence.captureControl=control;
  evidence.diagnosticOnly=diagnosticOnly;
  const session=await context.newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.setCacheDisabled',{cacheDisabled:true});
  await session.send('Network.emulateNetworkConditions',slow3g);
  await session.send('Page.enable');
  if(diagnosticOnly) await session.send('Performance.enable');
  evidence.cdpAccepted=true;
  await home(page,base,expect,evidence);
  await selectSolo(page);
  await installObservers(page,{denseTiming:true,coalesceReads:!diagnosticOnly});
  // Subscribe before the real match-entry click, not during loading and
  // never from a late screenshot. Preserve this top-level document identity.
  const {frame:{loaderId,id}}=(await session.send('Page.getFrameTree')).frameTree;
  const documentChanges=[];
  session.on('Page.frameNavigated',({frame})=>{
    if(frame.id===id && frame.loaderId!==loaderId) documentChanges.push({loaderId:frame.loaderId});
  });
  evidence.nativeDocument={loaderId,frameId:id,changes:documentChanges};
  const cast=control==='off'?null:await startScreencast(session,{loaderId,instrumentAcks:true});
  evidence.screencast=cast?.stats??null;
  if(!diagnosticOnly) {
    // Wait briefly for a genuine frame before *entering* through the normal
    // UI. No delay is injected into the game or into any loading progress.
    const cap=performance.now()+1800;
    while(!cast.frames.length&&performance.now()<cap) await sleep(50);
    evidence.nativePreEntry={received:cast.stats.received,timestamped:cast.stats.timestamped,
      firstNativeEpochMs:cast.frames[0]?.epochMs??null,waitLimitMs:1800};
  } else {
    evidence.cdpPerformanceBefore=await session.send('Performance.getMetrics');
  }
  await checkpoint(out,evidence,'loading-armed');
  let near,accepted;
  try {
    await page.getByRole('button',{name:'开始对战',exact:true}).click();
    const battleDeadline=performance.now()+65_000;
    evidence.battleReadyBudgetMs=65_000;
    await page.waitForFunction(minGameSeconds=>{
      const t=window.__liveGateObservation,b=document.querySelector('#battle');
      return t.click&&document.querySelector('#match-loading').hidden&&
        b.dataset.matchState==='running'&&Number(b.dataset.matchTime)>=minGameSeconds;
    },diagnosticOnly ? .35 : 0,{timeout:65_000}).catch(error=>{
      if(error.name!=='TimeoutError') throw error;
      evidence.waitForBattleTimedOut=true;
    });
    const trace=await page.evaluate(()=>window.__liveGateDrain());
    if(diagnosticOnly) evidence.cdpPerformanceAfter=await session.send('Performance.getMetrics');
    // No more PNG encoding during local image analysis. Drain events already
    // in transit briefly, then close at the moment loading is over, before
    // the heavy live-battle period. Late frames still cannot pass a bracket.
    if(!diagnosticOnly) await sleep(300);
    await cast?.close();
    if(!diagnosticOnly&&!evidence.waitForBattleTimedOut) {
      const remaining=Math.max(0,battleDeadline-performance.now());
      if(remaining<1) evidence.waitForBattleTimedOut=true;
      else await page.waitForFunction(()=>{
        const b=document.querySelector('#battle');
        return document.querySelector('#match-loading').hidden&&b.dataset.matchState==='running'&&Number(b.dataset.matchTime)>=.35;
      },null,{timeout:remaining}).catch(error=>{
        if(error.name!=='TimeoutError') throw error;
        evidence.waitForBattleTimedOut=true;
      });
    }
    const current=(await session.send('Page.getFrameTree')).frameTree.frame;
    evidence.nativeDocument.endLoaderId=current.loaderId;
    evidence.nativeDocument.endFrameId=current.id;
    recordObservation(evidence,trace);
    evidence.progressWitness=!!loadingAdvanced(trace);
    evidence.loadingBracketMaxMs=nativeLoadingMaxBracketMs;
    if(diagnosticOnly) {
      evidence.diagnosticFinished=true;
      evidence.diagnosticPolicy='Do not decode/evaluate candidate images; never a release verdict';
      await checkpoint(out,evidence,'loading-control');
      if(evidence.waitForBattleTimedOut) fail('SLOW_CONTROL_READ_TIMEOUT','Diagnostic document did not naturally reach its observed endpoint');
      return;
    }

    const inClick=cast.frames.filter(f=>trace.click&&f.epochMs>=trace.click.atEpochMs);
    const candidates=evidence.candidateFrames=[];
    const scoredFrames=[];
    evidence.nodeImageScoringStartedAtEpochMs=performance.timeOrigin+performance.now();
    for(const frame of inClick.sort((l,r)=>l.epochMs-r.epochMs)) {
      const bracket=loadingBracket(frame,trace,loaderId);
      const row={serial:frame.serial,epochMs:frame.epochMs,receivedAtEpochMs:frame.receivedAtEpochMs,
        temporal:bracket.ok,rule:bracket.reason,bracket};
      candidates.push(row);
      if(bracket.before&&bracket.after && midMeter(bracket.before)&&midMeter(bracket.after))
        near=frame;
      if(!bracket.ok||accepted) continue;
      scoredFrames.push({frame,row});
      try { row.tests=loadingBracketPixels(pngFor(frame,evidence.viewport),bracket); }
      catch(error){row.error=String(error.message);continue;}
      if(evidence.progressWitness&&row.tests.passed) accepted={frame,bracket,row};
    }
    evidence.nodeImageScoringEndedAtEpochMs=performance.timeOrigin+performance.now();
    // Export the same bytes actually scored, not merely the nearest frame.
    // Capture is already closed, scoring complete and criteria unchanged.
    for(const {frame,row} of scoredFrames) {
      const name=`${evidence.name}-attempt-${evidence.attempt}-scored-${frame.serial}.png`;
      try { row.originalPng=await saveFrame(frame,join(out,'stages'),name); }
      catch(error) { row.originalPngError=String(error.message); }
    }
    const counts={};
    for(const c of candidates) counts[c.rule]=(counts[c.rule]??0)+1;
    evidence.bracketReasons=counts;
    await checkpoint(out,evidence,'loading-timing');
    if(documentChanges.length||current.loaderId!==loaderId||current.id!==id)
      fail('LOADING_DOCUMENT_CHANGED','Loading evidence did not remain in the same CDP document');
    if(!evidence.progressWitness) fail('LOADING_PROGRESS_ABSENT','No advancing visible mid-load DOM progress after trusted action');
    if(!inClick.length) fail('LOADING_NO_COMPOSITOR_FRAME','No timestamped native compositor frame after trusted action');
    if(!candidates.some(c=>c.temporal)) fail('LOADING_FRAME_TIME_UNMATCHED','Native frames exist but none had two actual adjacent visible mid-load DOM reads within 500ms');
    if(!accepted) fail('LOADING_FRAME_PIXELS_FAILED','Native frame bracketed by two actual mid-load readings did not pass both mid-bar pixel witnesses');
    const {frame,bracket,row}=accepted;
    evidence.association={startEpochMs:bracket.before.atEpochMs,endEpochMs:bracket.after.atEpochMs,
      nativeFrameEpochMs:frame.epochMs,stateValue:bracket.before.value,stateValueAfter:bracket.after.value,
      source:bracket.before.source,sourceAfter:bracket.after.source,bracketMs:bracket.bracketMs,loaderId,
      track:bracket.before.box,policy:'same-document adjacent native mid-state reads <=500ms + original independent PNG witnesses'};
    evidence.pixels=row.tests;
    evidence.screenshot=await saveFrame(frame,out,'loading-slow-3g.png');
    await keepOriginal(out,evidence,evidence.screenshot);
    await checkpoint(out,evidence,'loading-pixels');
    if(!screenshotFits(evidence.screenshot,evidence.viewport)) fail('INVALID_SCREENSHOT','Loading image viewport mismatch');
    if(evidence.waitForBattleTimedOut) fail('BATTLE_NOT_READY','A loading frame was found but the battle did not become ready');
  } finally {
    if(!diagnosticOnly&&!accepted&&(near??cast?.frames.at(-1))) evidence.diagnosticScreenshot=await saveFrame(
      near??cast?.frames.at(-1),out,`diagnostic-loading-attempt-${attempt}.png`).catch(()=>null);
    await cast?.close();
  }
}

const readBattle = page => page.evaluate(measureBattle);

function measureBattle() {
  const box = r => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
  function measureLabels() {
    const box = r=>({x:r.x,y:r.y,width:r.width,height:r.height});
    return [...document.querySelectorAll('#skill-controls .sk small,#shop-inventory > span')].map(el=>{
      const range=document.createRange();range.selectNodeContents(el);
      const b=range.getBoundingClientRect(), style=getComputedStyle(el);
      const result=style.color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
      const owner=el.closest('button,#shop-inventory');
      return {type:el.matches('#shop-inventory > span')?'equipment':'skill',text:el.textContent.trim(),box:box(b),
        visible:document.visibilityState==='visible'&&el.checkVisibility({opacityProperty:true,visibilityProperty:true})&&
          b.width>=6&&b.height>=6&&b.left>=0&&b.top>=0&&b.right<=innerWidth&&b.bottom<=innerHeight&&
          (!el.matches('#shop-inventory > span')||owner?.contains(hit)),
        color:result?result.slice(1).map(Number):null,
      };
    });
  }
  const viewport = { left: visualViewport.offsetLeft, top: visualViewport.offsetTop,
    right: visualViewport.offsetLeft + visualViewport.width, bottom: visualViewport.offsetTop + visualViewport.height,
    width: visualViewport.width, height: visualViewport.height, scale: visualViewport.scale };
  const fits = (r, outer, x = true, y = true) =>
    (!x || r.left >= outer.left && r.right <= outer.right) && (!y || r.top >= outer.top && r.bottom <= outer.bottom);
  const geometry = el => {
    const rect = box(el.getBoundingClientRect());
    const visible = el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const clippedBy = [];
    if (!fits(rect, viewport)) clippedBy.push('visual-viewport');
    for (let p = el; p; p = p.parentElement) {
      const style = getComputedStyle(p);
      const name = p.id ? '#' + p.id : p.tagName.toLowerCase();
      if (style.clipPath !== 'none') clippedBy.push(name + ' clip-path');
      if (p === el || ['HTML', 'BODY'].includes(p.tagName)) continue;
      const clipX = style.overflowX !== 'visible', clipY = style.overflowY !== 'visible';
      if (!clipX && !clipY) continue;
      const r = p.getBoundingClientRect();
      const left = r.left + p.clientLeft, top = r.top + p.clientTop;
      if (!fits(rect, { left, top, right: left + p.clientWidth, bottom: top + p.clientHeight }, clipX, clipY)) clippedBy.push(name);
    }
    return { rect, visible, clippedBy };
  };
  const overlapArea = (a, b) =>
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const battle = document.querySelector('#battle');
  const inventory = geometry(document.querySelector('#inventory'));
  const slotNodes = Array.from(document.querySelectorAll('#inventory button'));
  const slots = slotNodes.map(geometry);
  const slotHit = slotNodes.map((slot, index) => {
    const r = slots[index].rect;
    return slot.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2));
  });
  const meterBox = selector => {
    const r = document.querySelector(selector).getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  };
  const cluster = geometry(document.querySelector('#skill-controls'));
  const skills = Array.from(document.querySelectorAll('#skill-controls button'), geometry);
  const overlap = [inventory, ...slots].map(({ rect }) =>
    skills.map(skill => overlapArea(rect, skill.rect)));
  const labels=measureLabels().filter(l=>l.type==='skill');
  return {
    viewport,labels,devicePixelRatio, renderer: battle.dataset.renderer, gameSeconds: Number(battle.dataset.matchTime),
    playing: document.visibilityState === 'visible' && !battle.hidden && battle.dataset.matchState === 'running' &&
      document.querySelector('#match-loading').hidden,
    measuredAtEpochMs: performance.timeOrigin + performance.now(), timeOriginMs: performance.timeOrigin,
    inventory, slots, slotHit, cluster, skills, overlap,
    health: meterBox('#health-fill'), mana: meterBox('#mana-fill'), battlefield: meterBox('#battlefield'), minimap: meterBox('#minimap'),
  };
}

const foldReady = g => g.playing && g.gameSeconds>=.45 && g.slots.length===6 && g.slotHit.length===6 &&
  g.slotHit.every(Boolean) && g.inventory.visible && g.slots.every(slot=>slot.visible && !slot.clippedBy.length);
const sameFoldRect = (a,b) => ['left','top','width','height'].every(key=>Math.abs(a[key]-b[key])<1);

function measureShop(portrait) {
  const modal=document.querySelector('#modal.shop-modal'), header=modal?.querySelector('.modal-header');
  const inventory=modal?.querySelector('#shop-inventory');
  const equipment=portrait?modal?.querySelector('.setting-note'):inventory?.querySelector(':scope > span');
  const expected=portrait?'装备上限 6 件 · 鞋类可升级 · 出售返还 60% 金币':'当前装备';
  const rect=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
  const nativeTime=()=>performance.timeOrigin+performance.now();
  const viewport={width:visualViewport.width,height:visualViewport.height,scale:visualViewport.scale};
  const fullyInside=(r,outer)=>r.width>0&&r.height>0&&r.x>=outer.x&&r.y>=outer.y&&
    r.x+r.width<=outer.x+outer.width&&r.y+r.height<=outer.y+outer.height;
  const text=(el,owner,{header=false}={})=>{
    if(!el) return null;
    const range=document.createRange();range.selectNodeContents(el);
    const b=range.getBoundingClientRect(),box=rect(b), c=getComputedStyle(el).color;
    const rgb=c.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
    // F styles the shop title with background-clip: text (gold gradient)
    // and transparent foreground. Keep the same glyph threshold, using its
    // native gradient's representative gold instead of transparent black.
    const color=header&&getComputedStyle(el).backgroundClip==='text'?[235,212,148]:
      rgb&&rgb[4]!=='0'?rgb.slice(1,4).map(Number):null;
    const hit=owner?.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    return {text:el.textContent.trim(),box,color,
      visible:el.checkVisibility({opacityProperty:true,visibilityProperty:true})&&hit&&
        fullyInside(box,{x:0,y:0,width:innerWidth,height:innerHeight})};
  };
  const panel=modal&&rect(modal.getBoundingClientRect());
  const slots=[...(inventory?.querySelectorAll(':scope > button')??[])].map(el=>{
    const box=rect(el.getBoundingClientRect());
    return {box, visible:!!panel&&fullyInside(box,panel)&&fullyInside(box,{x:0,y:0,width:innerWidth,height:innerHeight})&&
      el.checkVisibility({opacityProperty:true,visibilityProperty:true})&&el.contains(document.elementFromPoint(
        box.x+box.width/2,box.y+box.height/2))};
  });
  return {atEpochMs:nativeTime(),timeOriginMs:performance.timeOrigin,click:window.__liveGateGearClick,viewport,
    rendered:!!modal&&modal.checkVisibility()&&document.visibilityState==='visible',
    panel,header:header&&rect(header.getBoundingClientRect()), heading:text(header?.querySelector('h2'),header,{header:true}),
    descriptionMode:portrait?'portrait-native-equipment-note':'landscape-native-inventory-title',
    label:text(equipment,modal),expected,slots};
}

function shopReady(g) {
  return g?.click?.trusted && g.rendered && g.panel && g.panel.width>0 && g.panel.height>0 &&
    g.label?.visible&&g.label.text===g.expected&&
    g.slots.length===6&&g.slots.every(s=>s.visible);
}
function stableShop(a,b) {
  return shopReady(a)&&shopReady(b)&&a.timeOriginMs===b.timeOriginMs&&
    a.click.atEpochMs===b.click.atEpochMs&&sameViewport(a.viewport,b.viewport)&&a.label.text===b.label.text&&
    sameBox(a.panel,b.panel)&&sameBox(a.label.box,b.label.box)&&a.slots.every((slot,i)=>sameBox(slot.box,b.slots[i].box));
}

async function checkEquipmentLabel(page,context,viewport,entry,out,attempt,negative) {
  const inside=viewport.name.startsWith('inside-');
  // Do not re-use the battle screencast session for a different native
  // surface phase; its encoder may have a stopped/outstanding subscription.
  const session=await context.newCDPSession(page);
  await session.send('Page.enable');
  const evidence=entry.equipmentText={};
  const cast=await startScreencast(session,inside?{everyNthFrame:1,ackDelayMs:65}:{everyNthFrame:3});
  evidence.screencast=cast.stats;
  let diagnostic,selected;
  try {
    const slot=page.locator('#inventory button').first();
    evidence.slotLabel=await slot.getAttribute('aria-label');
    await page.evaluate(()=>{
      const slot=document.querySelector('#inventory button');
      slot.addEventListener('click',e=>{window.__liveGateGearClick={trusted:e.isTrusted,atEpochMs:performance.timeOrigin+performance.now()};},
        {capture:true,passive:true,once:true});
    });
    if(inside) {
      const deadline=performance.now()+3000;
      while(!cast.frames.length&&performance.now()<deadline) await sleep(90);
      evidence.rawPreTap={received:cast.stats.received,timestamped:cast.stats.timestamped,
        firstEpochMs:cast.frames[0]?.epochMs??null};
      await checkpoint(out,entry,'equipment-armed');
    }
    await slot.tap();
    const portrait=viewport.width<viewport.height;
    const label=portrait?page.locator('#modal.shop-modal .setting-note'):page.locator('#modal.shop-modal #shop-inventory > span');
    await label.waitFor({state:'visible'});
    await label.scrollIntoViewIfNeeded();
    const read=()=>page.evaluate(measureShop,portrait);
    await page.waitForFunction(({portrait})=>{
      const m=document.querySelector('#modal.shop-modal'), inv=m?.querySelector('#shop-inventory');
      const label=portrait?m?.querySelector('.setting-note'):inv?.querySelector(':scope > span');
      return label?.checkVisibility()&&inv.querySelectorAll(':scope > button').length===6;
    },{portrait},{timeout:6_000});
    const ready=await read();
    evidence.state=ready;
    await checkpoint(out,entry,'equipment-geometry');
    if(!shopReady(ready)) fail('HUD_EQUIPMENT_GEOMETRY','Visible native shop panel, equipment description and six slot geometry did not agree');
    if(negative && viewport.name==='outside-landscape') {
      const old=shopPixels(nativePng(negative.data),ready);
      evidence.fixedR7Negative={sha256:negative.sha256,outcome:old};
      await checkpoint(out,entry,'equipment-fixed-negative');
      if(old.passed) fail('R7_FALSE_POSITIVE_REACCEPTED','Frozen R7 pre-shop image passed the combined shop witness');
    }
    const candidateFrames=evidence.candidateFrames=[];
    const tried=new Set();
    const check=f=>{
      diagnostic=f;
      const row={serial:f.serial,epochMs:f.epochMs,mode:f.mode,
        requestedAtEpochMs:f.requestedAtEpochMs,completedAtEpochMs:f.completedAtEpochMs};
      candidateFrames.push(row);
      try {
        row.pixels=shopPixels(pngFor(f,viewport),ready);
        if(row.pixels.passed){selected=f;evidence.pixels=row.pixels;}
      } catch(error){row.error=String(error.message);}
    };
    const until=performance.now()+9_000;
    while(!selected&&performance.now()<until) {
      for(const f of [...cast.frames].sort((a,b)=>a.epochMs-b.epochMs)) {
        if(f.epochMs<ready.atEpochMs||tried.has(f.serial)) continue;
        tried.add(f.serial); check(f);
        if(selected) break;
      }
      if(!selected) await sleep(125);
    }
    if(!selected) {
      await cast.close();
      evidence.castStoppedForSurface=true;
      for(let i=0;!selected&&i<2;i++) {
        const naturalRaf=await nativeRafFence(page);
        const before=await read();
        if(!stableShop(ready,before)) break;
        const surfaceSession=inside?await context.newCDPSession(page):session;
        const f=await battleSurface(surfaceSession,before,evidence,inside?24_000:18_000);
        const after=await read();
        evidence.surfaceAttempt.naturalRaf=naturalRaf;
        evidence.surfaceAttempt.before=before;
        evidence.surfaceAttempt.after=after;
        (evidence.surfaceAttempts??=[]).push(evidence.surfaceAttempt);
        if(f&&stableShop(ready,after)) check(f);
        if(evidence.surfaceAttempt.error?.code==='SURFACE_TIMEOUT') break;
        if(!selected) await sleep(350);
      }
    }
    if(!selected) {
      const raw=candidateFrames.length;
      const timeout=evidence.surfaceAttempts?.some(a=>a.error?.code==='SURFACE_TIMEOUT');
      evidence.nativeFailureDetail={postGeometryNativeCandidates:raw,readbackTimedOut:!!timeout,
        activeSubscriptionBeforeTap:evidence.rawPreTap?.timestamped??null};
      if(!raw&&timeout) fail('HUD_EQUIPMENT_NATIVE_CAPTURE_TIMEOUT','No timestamped native equipment frame after visible geometry; stable surface readback timed out');
      if(!raw) fail('HUD_EQUIPMENT_NATIVE_NO_FRAME','No actual native equipment frame after visible geometry');
      fail('HUD_EQUIPMENT_JOINT_PIXELS_FAILED','Native candidates exist but no single image showed shop panel, equipment text and six slots');
    }
    evidence.screenshot=await saveFrame(selected,out,`hud-equipment-${viewport.name}-${viewport.width}x${viewport.height}.png`);
    if(!screenshotFits(evidence.screenshot,viewport)) fail('INVALID_SCREENSHOT','Equipment label image viewport mismatch');
    await keepOriginal(out,entry,evidence.screenshot);
    await checkpoint(out,entry,'equipment-pixels');
  } finally {
    if(!evidence.castStoppedForSurface) await cast.close();
    if(!selected&&(diagnostic??cast.frames.at(-1))) evidence.diagnosticScreenshot=await saveFrame(
      diagnostic??cast.frames.at(-1),out,`diagnostic-hud-equipment-${viewport.name}-attempt-${attempt}.png`).catch(()=>null);
    await checkpoint(out,entry,'equipment-result');
  }
}

async function checkFold(page, context, base, expect, viewport, evidence, out, attempt, negative) {
  const inside=viewport.name.startsWith('inside-');
  await home(page,base,expect,evidence);
  const session=await context.newCDPSession(page);
  // Loading keeps every frame. For rendered WebGL views sample every 3rd
  // native presentation to reduce callback/PNG pressure in SwiftShader.
  const cast=await startScreencast(session,inside?{everyNthFrame:1,ackDelayMs:65}:{everyNthFrame:3});
  evidence.screencast=cast.stats;
  const filename=`inventory-${viewport.name}-${viewport.width}x${viewport.height}.png`;
  const read=()=>readBattle(page);
  let picked, diagnostic, inspectTrace=false;
  try {
    await selectSolo(page,true);
    await installObservers(page);
    inspectTrace=true;
    await page.getByRole('button',{name:'开始对战',exact:true}).tap();
    await page.waitForFunction(minGameSeconds=>{
      const b=document.querySelector('#battle'), s=[...document.querySelectorAll('#inventory button')];
      return b.dataset.matchState==='running' && Number(b.dataset.matchTime)>=minGameSeconds &&
        document.querySelector('#match-loading').hidden && s.length===6 && s.every(el=>{
          const r=el.getBoundingClientRect();
          return r.width>0 && r.height>0 && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        });
    },inside ? .80 : .45,{timeout:65_000});
    const g=await read();
    evidence.geometry=g;
    await checkpoint(out,evidence,'battle-geometry');
    if(g.labels.length!==7||g.labels.some(label=>!label.visible||!label.text))
      fail('HUD_SKILL_TEXT_NOT_VISIBLE',viewport.name+': not all seven skill/action labels have visible literal text');
    const candidates=evidence.candidateFrames=[];
    const tried=new Set();
    const evaluate=(frame,geometry)=>{
      diagnostic=frame;
      const row={serial:frame.serial,epochMs:frame.epochMs,mode:frame.mode,
        requestedAtEpochMs:frame.requestedAtEpochMs,completedAtEpochMs:frame.completedAtEpochMs};
      candidates.push(row);
      try {
        const png=pngFor(frame,viewport);
        row.tests=battlePixels(png,geometry);
        row.skillText=geometry.labels.map(l=>labelPixels(png,l));
        if(row.tests.every(t=>t.fraction>=.5)&&row.skillText.length===7&&row.skillText.every(t=>t.passed)) {
          picked=frame;
          evidence.geometry=geometry;
          evidence.pixels=row.tests;
          evidence.skillText=row.skillText;
        }
      } catch(error) { row.error=String(error.message); }
    };
    const until=performance.now()+15_000;
    while(!picked && performance.now()<until) {
      for(const f of [...cast.frames].sort((a,b)=>a.epochMs-b.epochMs)) {
        if(f.epochMs<g.measuredAtEpochMs || tried.has(f.serial)) continue;
        tried.add(f.serial);
        evaluate(f,g);
        if(picked) break;
      }
      if(!picked) await sleep(125);
    }
    // Supplement stable battle evidence only. Never use a later CDP still for
    // loading. Test the still with precisely the same four pixel witnesses.
    if(!picked) {
      await cast.close();
      evidence.castStoppedForBattleSurface=true;
      for(let i=0;!picked&&i<2;i++) {
        // Let Chromium render naturally with the cast stopped before a static
        // surface. Never advance game time or manipulate the DOM.
        const previousGameSeconds=(await read()).gameSeconds;
        await page.waitForFunction(min=>{
          const b=document.querySelector('#battle');
          return b.dataset.matchState==='running'&&Number(b.dataset.matchTime)>=min;
        },previousGameSeconds+.50,{timeout:14_000}).catch(error=>{if(error.name!=='TimeoutError') throw error;});
        const naturalRaf=await nativeRafFence(page);
        const before=await read();
        if(!foldReady(before)) break;
        const surfaceSession=inside?await context.newCDPSession(page):session;
        const f=await battleSurface(surfaceSession,before,evidence,inside?24_000:18_000);
        const after=await read();
        evidence.surfaceAttempt.naturalRaf=naturalRaf;
        evidence.surfaceAttempt.before=before;
        evidence.surfaceAttempt.after=after;
        (evidence.surfaceAttempts??=[]).push(evidence.surfaceAttempt);
        if(f&&foldReady(after)&&before.timeOriginMs===after.timeOriginMs&&after.gameSeconds>=before.gameSeconds&&
           sameViewport(before.viewport,after.viewport)&&sameFoldRect(before.inventory.rect,after.inventory.rect)&&
           before.slots.every((slot,i)=>sameFoldRect(slot.rect,after.slots[i].rect))&&
           ['health','mana','battlefield','minimap'].every(k=>sameBox(before[k],after[k]))&&
           before.labels.length===7&&after.labels.length===7&&before.labels.every((l,i)=>l.visible&&after.labels[i].visible&&
             l.text===after.labels[i].text&&sameBox(l.box,after.labels[i].box))) evaluate(f,after);
        else if(f) diagnostic=f;
        if(evidence.surfaceAttempt.error?.code==='SURFACE_TIMEOUT') break;
      }
    }
    if(!picked && candidates.some(c=>c.tests?.every(p=>p.fraction>=.5)))
      fail('HUD_SKILL_TEXT_PIXELS_FAILED',viewport.name+': actual battle frames do not show all seven label pixels');
    if(!picked) {
      const raw=candidates.length,timeout=evidence.surfaceAttempts?.some(a=>a.error?.code==='SURFACE_TIMEOUT');
      evidence.nativeFailureDetail={postGeometryNativeCandidates:raw,readbackTimedOut:!!timeout};
      if(!raw&&timeout) fail('BATTLE_NATIVE_CAPTURE_TIMEOUT',viewport.name+': no native frame after visible geometry; stable surface readback timed out');
      if(!raw) fail('BATTLE_NATIVE_NO_FRAME',viewport.name+': no actual native frame after visible geometry');
      fail('BATTLE_NOT_CAPTURED',viewport.name+': native candidates exist but actual HUD, scene and minimap pixels did not all agree');
    }
    evidence.screenshot=await saveFrame(picked,out,filename);
    await keepOriginal(out,evidence,evidence.screenshot);
    await checkpoint(out,evidence,'battle-pixels');
  } finally {
    if(!evidence.castStoppedForBattleSurface) await cast.close();
    if(inspectTrace) recordObservation(evidence,await page.evaluate(()=>window.__liveGateDrain()));
    if(!picked && (diagnostic??cast.frames.at(-1))) evidence.diagnosticScreenshot=await saveFrame(
      diagnostic??cast.frames.at(-1),out,`diagnostic-attempt-${attempt}-${filename}`).catch(()=>null);
  }
  const g = evidence.geometry, view = g.viewport;
  const hasArea = el => el.visible && el.rect.width > 0 && el.rect.height > 0;
  const fullyVisible = el => hasArea(el) && !el.clippedBy.length;
  if (view.width !== viewport.width || view.height !== viewport.height || view.scale !== 1 || g.devicePixelRatio !== 1 ||
      !screenshotFits(evidence.screenshot, viewport) ||
      g.slots.length !== 6 || !g.slotHit.every(Boolean) || g.skills.length < 7 || ![g.cluster, ...g.skills].every(hasArea) ||
      ![g.inventory, ...g.slots].every(fullyVisible) || g.overlap.flat().some(area => area > 0)) {
    fail('FOLD_GEOMETRY', `${viewport.name}: wrong viewport, hidden/clipped inventory, or overlap with skill controls`);
  }
  await checkEquipmentLabel(page,context,viewport,evidence,out,attempt,negative);
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      expect: { type: 'string' }, url: { type: 'string', default: production },
      out: { type: 'string', default: 'live-verify' }, attempts: { type: 'string', default: '24' }, 'shop-negative': {type:'string'}, 'slow-control': {type:'string'},
    },
  });
  const attempts = Number(args.attempts);
  const out = args.out;
  await mkdir(out, { recursive: true });
  await rm(join(out,'stages'),{recursive:true,force:true});
  await mkdir(join(out,'stages'));
  const inventoryImages = viewports.map(v => `inventory-${v.name}-${v.width}x${v.height}.png`);
  const equipmentImages = viewports.map(v => `hud-equipment-${v.name}-${v.width}x${v.height}.png`);
  for (const filename of ['loading-slow-3g.png', 'diagnostic-loading-nearest.png',
    ...equipmentImages,...[1,2].flatMap(n=>viewports.map(v=>`diagnostic-hud-equipment-${v.name}-attempt-${n}.png`)),
    ...inventoryImages, ...inventoryImages.map(filename => 'diagnostic-' + filename),
    ...[1,2].flatMap(n=>[`diagnostic-loading-attempt-${n}.png`,...inventoryImages.map(filename=>`diagnostic-attempt-${n}-${filename}`)])]) {
    await rm(join(out, filename), { force: true });
  }
  const report = {
    schemaVersion: 1, startedAt: new Date().toISOString(), status: 'failed',
    expectedBuildId: isBuildId(args.expect) ? args.expect : null, version: [], checks: [],
    captureMode: 'native-screencast+stable-battle-surface',
    slow3g: { latencyMs: 200, downloadKbps: 500, uploadKbps: 500 },
  };
  let phase = 'arguments';
  try {
    if (!report.expectedBuildId || !Number.isInteger(attempts) || attempts < 1 || attempts > 24) {
      fail('BAD_ARGUMENTS', 'Usage: node scripts/verify-live.mjs --expect BUILD_ID [--out DIR] [--attempts 1..24] [--url LOOPBACK_ROOT]');
    }
    const base = report.rootUrl = rootUrl(args.url);
    report.target = base === production ? 'production' : 'loopback';
    const control=args['slow-control'];
    if(control!==undefined&&(!['on','off'].includes(control)||report.target!=='loopback'||args['shop-negative']))
      fail('BAD_SLOW_CONTROL','Only on/off diagnostic arms on exact loopback are supported');
    let negative;
    if(args['shop-negative']) {
      if(report.target!=='loopback') fail('BAD_TARGET','Frozen R7 PNG holdout is permitted only for local drill target');
      const data=await readFile(args['shop-negative']);
      const sha256=createHash('sha256').update(data).digest('hex');
      if(sha256!=='f694b3d4dfceb0eba0ea68b8a413cf0964e29d0a20ca8c368ebcc88e2d711838')
        fail('BAD_SHOP_NEGATIVE','Expected exact original R7 outside-landscape false-positive PNG');
      negative={data,sha256}; report.localShopNegativeSha256=sha256;
    }
    phase = 'version';
    await waitForVersion(base, report.expectedBuildId, attempts, report.version);
    phase = 'browser-launch';
    const { chromium } = await import('playwright-core');
    const desktop = { width: 1280, height: 720 };
    const check = async (name, viewport, fn, options = {}) => {
      const attempts = [];
      const capturePhase = name !== 'homepage-and-room'&&name!=='slow-3g-control';
      const slowFormal=name==='slow-3g-match-load';
      const limit=slowFormal?slowReplayMaximum:capturePhase?2:1;
      const slowStarted=slowFormal?performance.now():null;
      const slowDeadline=slowFormal?slowStarted+slowReplayProofDeadlineMs:null;
      if(slowFormal) report.slowReplay={maxAttempts:limit,proofWallBudgetMs:slowReplayProofDeadlineMs,
        strictlyBounded:true,notes:'hard eligibility cutoff including launch, fresh attempts and verification; teardown/JSON writing can extend past cutoff, whole child retains outer 900s in drills'};
      for (let n = 1; n <= limit; n++) {
        const entry = { name, viewport, status: 'failed', attempt:n };
        attempts.push(entry);
        let browser,active,timer,deadlineFired=false;
        if(slowFormal) entry.slowReplay={index:n,maxAttempts:limit,proofWallBudgetMs:slowReplayProofDeadlineMs,
          remainingAtLaunchMs:Math.max(0,slowDeadline-performance.now())};
        const perform=async()=>{
          if(slowFormal&&performance.now()>=slowDeadline)
            fail('LOADING_ATTEMPT_BUDGET_EXCEEDED','Slow-load proof budget exhausted before launch');
          const dimensions = `${viewport.width}x${viewport.height}`;
          browser = await chromium.launch({
            headless: true, executablePath: process.env.CHROMIUM_PATH || undefined,
            ...(slowFormal?{timeout:Math.max(1,Math.min(30_000,slowDeadline-performance.now()))}:{}),
            args: [`--window-size=${viewport.width},${viewport.height}`, `--screen-info={0,0 ${dimensions}}`,
              '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
              '--ignore-gpu-blocklist', '--disable-dev-shm-usage'],
          });
          entry.browser = browser.version();
          await checkpoint(out,entry,'started');
          report.browser ??= entry.browser;
          await usingPage(browser,base,viewport,(page,context)=>fn(page,context,entry,n),options);
        };
        try {
          active=perform();
          if(slowFormal) {
            const alarm=new Promise((_,reject)=>{timer=setTimeout(()=>{
              deadlineFired=true;
              reject(Object.assign(new Error('Slow-load proof hard wall budget exhausted'),{code:'LOADING_ATTEMPT_BUDGET_EXCEEDED'}));
            },Math.max(0,slowDeadline-performance.now()));});
            await Promise.race([active,alarm]);
            if(performance.now()>slowDeadline)
              fail('LOADING_ATTEMPT_BUDGET_EXCEEDED','Slow-load result returned after its absolute proof deadline');
          } else await active;
          entry.status = 'passed';
          console.log(`[pass] ${name} (attempt ${n})`);
        } catch (error) {
          entry.error = { code: error.code || 'BROWSER_CHECK_FAILED', message: String(error.message).split('\n')[0] };
          console.error(`[${entry.error.code}] ${name} attempt ${n}: ${entry.error.message}`);
        } finally {
          clearTimeout(timer);
          if(slowFormal) {
            entry.slowReplay.admissionElapsedMs=performance.now()-slowStarted;
            entry.slowReplay.abortedForDeadline=deadlineFired||
              entry.error?.code==='LOADING_ATTEMPT_BUDGET_EXCEEDED';
            if(entry.slowReplay.abortedForDeadline) {
              // Cancel only this private browser; never allow a late result.
              await browser?.close().catch(()=>{});
              await active?.catch(()=>{});
              await browser?.close().catch(()=>{});
              if(entry.screenshot) {
                const filename=`diagnostic-loading-deadline-attempt-${n}.png`;
                await rename(join(out,entry.screenshot.file),join(out,filename));
                entry.slowReplay.rejectedDeadlineImage={...entry.screenshot,file:filename};
                delete entry.screenshot;
              }
            }
          }
          await checkpoint(out,entry,'result');
          if(!entry.slowReplay?.abortedForDeadline) await browser?.close().catch(() => {});
        }
        const originalCaptureErrors=['LOADING_NO_COMPOSITOR_FRAME','LOADING_FRAME_TIME_UNMATCHED','LOADING_FRAME_PIXELS_FAILED','BATTLE_NOT_CAPTURED','BATTLE_NATIVE_NO_FRAME','BATTLE_NATIVE_CAPTURE_TIMEOUT','HUD_SKILL_TEXT_PIXELS_FAILED','HUD_EQUIPMENT_JOINT_PIXELS_FAILED','HUD_EQUIPMENT_NATIVE_NO_FRAME','HUD_EQUIPMENT_NATIVE_CAPTURE_TIMEOUT'];
        const repeatableSlow=['LOADING_NO_COMPOSITOR_FRAME','LOADING_FRAME_TIME_UNMATCHED','LOADING_FRAME_PIXELS_FAILED'];
        const retry=entry.status!=='passed'&&(slowFormal?
          n<limit&&performance.now()<slowDeadline&&entry.progressWitness===true&&repeatableSlow.includes(entry.error.code):
          n===1&&capturePhase&&originalCaptureErrors.includes(entry.error.code));
        if (retry) continue;
        if (attempts.length > 1) entry.priorAttempts = attempts.slice(0,-1);
        if(slowFormal) {
          report.slowReplay.actualAttempts=attempts.length;
          report.slowReplay.completedElapsedIncludingCleanupMs=performance.now()-slowStarted;
          report.slowReplay.allowedToStartAnotherAttempt=entry.status!=='passed'&&entry.progressWitness===true&&
            repeatableSlow.includes(entry.error?.code)&&attempts.length<limit&&performance.now()<slowDeadline;
          report.slowReplay.earlyStopReason=entry.status==='passed'?'first-qualified-native-proof':
            !repeatableSlow.includes(entry.error.code)?entry.error.code:
            entry.progressWitness!==true?'visible-progress-not-confirmed':
            attempts.length>=limit?'predeclared-attempt-limit':'predeclared-wall-deadline';
        }
        report.checks.push(entry);
        return entry;
      }
    };
    if(control!==undefined) {
      report.diagnosticOnly=true;
      report.slowControl=control;
      phase='slow-3g-control';
      const observed=await check('slow-3g-control',{width:844,height:390},
        (page,context,entry,attempt)=>checkSlowLoad(page,context,base,report.expectedBuildId,entry,out,attempt,control));
      if(observed.status!=='passed') fail(observed.error.code,observed.error.message);
      report.status='diagnostic';
      return;
    }
    phase = 'homepage-and-room';
    // A homepage version mismatch must not run UI tests against a stale build.
    const lobby = await check('homepage-and-room', desktop, (page, _ctx, entry) =>
      checkLobby(page, base, report.expectedBuildId, entry));
    if (lobby.status !== 'passed') fail(lobby.error.code, lobby.error.message);
    phase = 'ui';
    const loading = await check('slow-3g-match-load', { width: 844, height: 390 }, (page,context,entry,attempt)=>checkSlowLoad(page,context,base,report.expectedBuildId,entry,out,attempt));
    if(loading.error?.code==='LOADING_PROGRESS_ABSENT') fail(loading.error.code,loading.error.message);
    for (const viewport of viewports) {
      const { width, height } = viewport;
      await check(viewport.name, { width, height }, (page,context,entry,attempt)=>checkFold(page,context,base,report.expectedBuildId,viewport,entry,out,attempt,negative),{touch:true});
    }
    const failed = report.checks.find(entry => entry.status !== 'passed');
    if (failed) fail(failed.error.code, `${failed.name}: ${failed.error.message}`);
    report.status = 'passed';
  } catch (error) {
    report.error = { phase, code: error.code || 'LIVE_VERIFY_FAILED', message: String(error.message).split('\n')[0] };
    console.error(`[${report.error.code}] ${report.error.message}`);
    process.exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString();
    await writeFile(join(out, 'live-verify-report.json'), JSON.stringify(report, null, 2) + '\n');
  }
  if (report.status === 'passed') console.log(`live verification passed: ${report.rootUrl} @ ${report.expectedBuildId} (5 standard screenshots + 4 equipment-text views)`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
