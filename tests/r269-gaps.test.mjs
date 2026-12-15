import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {scheduleAnnounces,planAnnounceBatch,ANNOUNCE_MAX_PER_BATCH,ANNOUNCE_MAX_WAIT_SEC,ANNOUNCE_VOICE_DELAY_SEC} from '../dist/audio.js';

const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
function section(start,end){
  const a=app.indexOf(start),b=app.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,`${start} -> ${end}`);
  return app.slice(a,b);
}
function clock(){
  let now=0,id=0;const tasks=new Map();
  return {performance:{now:()=>now},setTimeout(fn,ms){const k=++id;tasks.set(k,{fn,at:now+ms});return k;},
    clearTimeout(k){tasks.delete(k);},advance(ms){const end=now+ms;for(;;){const next=[...tasks].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>end)break;now=next[1].at;tasks.delete(next[0]);next[1].fn();}now=end;},
    pending:()=>tasks.size};
}
function audioHarness(accept=()=>true,speech=()=>true){
  const time=clock(),plays=[],voices=[],ducks=[],visual=[],stops=[];
  const keys=['ace','first_blood','double_kill','shutdown','victory','defeat'];
  const state={...time,screen:'battle',scheduleAnnounces,planAnnounceBatch,ANNOUNCE_MAX_PER_BATCH,ANNOUNCE_MAX_WAIT_SEC,ANNOUNCE_VOICE_DELAY_SEC,
    ANNOUNCE_BANNERS:Object.fromEntries(keys.map(key=>[key,{sound:`ann_${key}`}])) ,
    announceTone:team=>team==='red'?'foe':'ally',showAnnounceBanner:event=>visual.push(event.key),
    audio:{play(sound,team){const key=sound.replace(/^ann_/,'');plays.push({key,team,at:time.performance.now()});return accept(key,plays);},
      sayAnnounce(key,team,delay){voices.push({key,team,delay,at:time.performance.now()});return speech(key,voices);},
      duck(ratio,hold){ducks.push({ratio,hold,at:time.performance.now()});},voice:{stop(){stops.push(time.performance.now());}}}};
  runInNewContext(section('let announceSlots=[];','const ANNOUNCE_PENDING_MAX=4;')+'\nthis.readSlots=()=>JSON.stringify(announceSlots);',state);
  const batch=(...entries)=>state.playAnnounceBatch(entries.map(([key,prio,team='blue'])=>({event:{key,team},pairedKill:null,prio})));
  return {state,time,batch,plays,voices,ducks,visual,stops,slots:()=>JSON.parse(state.readSlots())};
}

test('GAP-493 rejected immediate SFX preserves visual but owns no slot, TTS or duck',()=>{
  const f=audioHarness(key=>key!=='ace');
  f.batch(['ace',90]);
  assert.deepEqual(f.visual,['ace']);assert.deepEqual(f.plays,[{key:'ace',team:'blue',at:0}]);
  assert.deepEqual(f.voices,[]);assert.deepEqual(f.ducks,[]);assert.deepEqual(f.slots(),[]);assert.equal(f.time.pending(),0);
  f.batch(['double_kill',70,'red']);
  assert.deepEqual(f.plays.at(-1),{key:'double_kill',team:'red',at:0});
  assert.deepEqual(f.voices,[{key:'double_kill',team:'red',delay:ANNOUNCE_VOICE_DELAY_SEC,at:0}]);
  assert.deepEqual(f.ducks,[{ratio:.5,hold:1.3*.75,at:0}]);
  assert.equal(f.slots().length,1);
});

test('GAP-493 a rejected candidate does not consume the two-success cap or delay later candidates',()=>{
  const f=audioHarness(key=>key!=='ace');
  f.batch(['first_blood',60],['ace',90],['double_kill',70]);
  assert.deepEqual(f.visual,['ace','double_kill','first_blood']);
  assert.deepEqual(f.plays.map(p=>[p.key,p.at]),[['ace',0],['double_kill',0]]);
  assert.equal(f.voices.length,1);assert.equal(f.voices[0].key,'double_kill');
  assert.equal(f.ducks.length,1);assert.equal(f.slots().length,2);
  f.time.advance(974);assert.equal(f.plays.length,2);
  f.time.advance(2);assert.deepEqual(f.plays.map(p=>p.key),['ace','double_kill','first_blood']);
  assert.ok(f.plays[2].at>=975&&f.plays[2].at<=976);
  assert.equal(f.voices.length,1,'keep first available voice per batch');assert.equal(f.ducks.length,2);
  assert.equal(f.slots().length,1);assert.equal(f.time.pending(),0);
});

test('GAP-493 delayed rejection frees its reservation and immediately advances the next batch',()=>{
  const f=audioHarness(key=>key!=='double_kill');
  f.batch(['first_blood',90]);f.batch(['double_kill',80]);f.batch(['shutdown',70]);
  assert.deepEqual(f.plays.map(p=>p.key),['first_blood']);
  assert.deepEqual(f.voices.map(v=>v.key),['first_blood']);assert.equal(f.ducks.length,1);
  assert.equal(f.slots().length,3);assert.equal(f.time.pending(),1);
  f.time.advance(1424);assert.equal(f.plays.length,1);
  f.time.advance(2);
  assert.deepEqual(f.plays.map(p=>p.key),['first_blood','double_kill','shutdown']);
  assert.equal(f.plays[1].at,f.plays[2].at,'failed cue must not add another occupancy interval');
  assert.deepEqual(f.voices.map(v=>v.key),['first_blood','shutdown']);assert.equal(f.ducks.length,2);
  assert.equal(f.slots().length,1);assert.equal(f.slots()[0].priority,70);
});

test('GAP-493 a long replacement cannot make a later admitted batch exceed its original maximum wait',()=>{
  const f=audioHarness(key=>key!=='double_kill');
  f.batch(['first_blood',90],['double_kill',80],['ace',75]);
  f.batch(['shutdown',70]);
  assert.equal(f.slots().length,3);
  f.time.advance(1426);
  assert.deepEqual(f.plays.map(p=>p.key),['first_blood','double_kill','shutdown']);
  assert.equal(f.plays[1].at,f.plays[2].at);
  assert.deepEqual(f.voices.map(v=>v.key),['first_blood','shutdown']);
  assert.equal(f.slots().length,1);
});

test('GAP-493 interrupt still cancels pending SFX, terminal success does not duck',()=>{
  const f=audioHarness();
  f.batch(['double_kill',70],['shutdown',65]);
  assert.equal(f.time.pending(),1);
  f.batch(['victory',100]);
  assert.deepEqual(f.stops,[0]);assert.equal(f.time.pending(),0);
  assert.deepEqual(f.plays.map(p=>p.key),['double_kill','victory']);
  assert.deepEqual(f.voices.map(v=>v.key),['double_kill','victory']);assert.equal(f.ducks.length,1);
  f.time.advance(6000);assert.equal(f.plays.length,2);
  f.state.clearAnnounceAudio();assert.deepEqual(f.slots(),[]);
});

test('GAP-493 successful SFX without available speech still occupies/ducks; next successful voice may speak',()=>{
  const f=audioHarness(()=>true,key=>key!=='double_kill');
  f.batch(['double_kill',70],['shutdown',65]);
  assert.equal(f.slots().length,2);assert.equal(f.ducks.length,1);
  f.time.advance(1000);
  assert.deepEqual(f.voices.map(v=>v.key),['double_kill','shutdown']);assert.equal(f.ducks.length,2);
});

function keyHarness(){
  const calls=[],handlers={},overlay={inert:false};
  const state={modalType:null,screen:'selection',document:{fullscreenElement:null,getElementById:()=>overlay},
    window:{addEventListener:(key,fn)=>handlers[key]=fn},startMatch:()=>calls.push('start'),cycleHero:dir=>calls.push(dir)};
  runInNewContext(section("window.addEventListener('keydown',e=>{","window.addEventListener('keyup',e=>{"),state);
  function key({focusVisible=false,hero=false,editable=false,repeat=false,code='Enter',value='Enter',button=''}={}){
    let prevented=false;
    const focused={id:button,matches:s=>s==='.hero-card'&&hero};
    const target={matches:s=>editable&&s.includes('input'),closest:s=>s==='button:focus-visible'&&focusVisible?focused:null};
    handlers.keydown({key:value,code,repeat,target,preventDefault(){prevented=true;}});
    return prevented;
  }
  return {state,calls,key,overlay};
}

test('GAP-498 focused non-hero selection buttons retain native Enter, hero card and general shortcut start exactly once',()=>{
  const f=keyHarness();
  for(const button of ['back-home','settings','hero-prev','hero-next','difficulty','detail-skill','enter-match']){
    assert.equal(f.key({focusVisible:true,button}),false,button);
    assert.deepEqual(f.calls,[],button);
  }
  assert.equal(f.key({focusVisible:true,hero:true}),true);
  assert.equal(f.key(),true);
  assert.equal(f.key({focusVisible:false,button:'back-home',code:'NumpadEnter'}),true);
  assert.deepEqual(f.calls,['start','start','start']);
});

test('GAP-498 repeat, editable controls, open/closing modal do not start; arrow navigation remains',()=>{
  const f=keyHarness();
  f.key({repeat:true});f.key({focusVisible:true,hero:true,repeat:true});f.key({editable:true});
  f.state.modalType='settings';f.key();f.state.modalType=null;
  f.overlay.inert=true;assert.equal(f.key(),true);f.overlay.inert=false;
  assert.deepEqual(f.calls,[]);
  assert.equal(f.key({value:'ArrowLeft',code:'ArrowLeft'}),true);
  assert.deepEqual(f.calls,[-1]);
});
