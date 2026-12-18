import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { GameAudio } from '../dist/audio.js';
import { normalizeScreenOrientation } from '../dist/display.js';

const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const settingsKey='sf-rebuild-settings';

function appSection(start,end) {
  const first=app.indexOf(start);
  const last=app.indexOf(end,first+start.length);
  assert.ok(first>=0&&last>first);
  return app.slice(first,last);
}

function startSettings(localStorage) {
  const controls=new Map();
  const $=id=>{
    if(!controls.has(id)) controls.set(id,{
      handlers:new Map(),
      classList:{toggle(){}},
      prepend(node){this.prepended=node;},
      addEventListener(type,listener){this.handlers.set(type,listener);}
    });
    return controls.get(id);
  };
  const document={createElement(){return {addEventListener(){}};}};
  const audio=runInNewContext([
    appSection('const clamp =','const fmt ='),
    appSection('const storage =','let musicReturnTimer='),
    appSection('function saveSettings()','let toastList='),
    appSection('const DISPLAY_QUALITY_HINTS','function showQuit()'),
    'openSettings(); audio;'
  ].join('\n'),{
    $,localStorage,document,GameAudio,normalizeScreenOrientation,screen:'home',world:null,renderer:null,
    showModal(type,html){
      for(const [,id,attrs] of html.matchAll(/<input id="(setting-[^"]+)"([^>]*)>/g)) {
        const control=$('#'+id);
        control.value=attrs.match(/ value="([^"]*)"/)?.[1];
        control.checked=/ checked(?:\s|$)/.test(attrs);
      }
      for(const [,id,label] of html.matchAll(/<span class="setting-val" id="([^"]+)">([^<]+)<\/span>/g)) {
        $('#'+id).textContent=label;
      }
    },
    closeModal(){},clickSound(){},syncObjectiveHints(){},
    autoBuyNote:()=>({text:'',warn:false})
  });
  const change=(id,type,props)=>{
    const control=$('#setting-'+id);
    Object.assign(control,props);
    control.handlers.get(type)({target:control});
  };
  return {audio,change,$,reset:()=>$('#settings-reset').handlers.get('click')()};
}

function memoryStorage(initial=null) {
  const values=new Map([[settingsKey,initial],['sf-rebuild-orientation',null]]);
  return {
    getItem(key){assert.ok(values.has(key),key);return values.get(key);},
    setItem(key,next){assert.ok(values.has(key),key);values.set(key,next);}
  };
}

const audioSettings=audio=>[
  audio.masterVolume,audio.sfxVolume,audio.musicVolume,audio.muted,audio.musicEnabled
];

test('audio controls persist independent volumes, mute and music across app startup',()=>{
  const storage=memoryStorage();
  const first=startSettings(storage);
  first.change('volume','input',{value:'60'});
  first.change('sfx-volume','input',{value:'35'});
  first.change('music-volume','input',{value:'0'});
  first.change('music','change',{checked:false});
  first.change('muted','change',{checked:true});
  assert.deepEqual(audioSettings(first.audio),[.6,.35,0,true,false]);
  assert.equal(first.audio.voice.volume,0);

  const stored=JSON.parse(storage.getItem(settingsKey));
  assert.deepEqual(
    [stored.masterVolume,stored.sfxVolume,stored.musicVolume,stored.muted,stored.music],
    [.6,.35,0,true,false]
  );
  const reloaded=startSettings(storage);
  assert.deepEqual(audioSettings(reloaded.audio),[.6,.35,0,true,false]);
  assert.equal(reloaded.audio.voice.volume,0);
  reloaded.change('muted','change',{checked:false});
  assert.deepEqual(audioSettings(startSettings(storage).audio),[.6,.35,0,false,false]);
  assert.equal(reloaded.audio.voice.volume,.6*.35);

  reloaded.reset();
  assert.deepEqual(audioSettings(startSettings(storage).audio),[.8,.9,.5,false,true]);
});

test('legacy master volume migrates on save and malformed values use safe defaults',()=>{
  const legacy=memoryStorage('{"volume":0,"sfxVolume":1.6,"musicVolume":"0.2","muted":"false"}');
  const settings=startSettings(legacy);
  assert.deepEqual(audioSettings(settings.audio),[0,1,.5,false,true]);
  settings.change('music-volume','input',{value:'25'});
  const saved=JSON.parse(legacy.getItem(settingsKey));
  assert.equal(saved.masterVolume,0);
  assert.equal(saved.musicVolume,.25);
  assert.deepEqual(audioSettings(startSettings(legacy).audio),[0,1,.25,false,true]);
  assert.deepEqual(audioSettings(startSettings(memoryStorage('{broken')).audio),[.8,.9,.5,false,true]);
});

test('muted slider edits synchronize labels and gains, and reset restores the saved controls',()=>{
  const storage=memoryStorage();
  const {audio,change,$,reset}=startSettings(storage);
  const gain=()=>({
    value:1,
    setTargetAtTime(value){this.value=value;}
  });
  audio.ctx={state:'running',currentTime:1};
  audio.outputGain={gain:gain()};
  audio.sfxGain={gain:gain()};
  audio.musicGain={gain:gain()};
  let previews=0;
  audio._tone=()=>previews++;
  audio._noise=()=>{};

  change('muted','change',{checked:true});
  change('volume','input',{value:'65'});
  change('sfx-volume','input',{value:'45'});
  change('music-volume','input',{value:'30'});
  change('sfx-volume','change',{});
  assert.equal(previews,0);
  assert.equal(audio.outputGain.gain.value,0);
  assert.equal(audio.sfxGain.gain.value,.45);
  assert.equal(audio.musicGain.gain.value,.30);
  assert.equal(audio.voice.volume,0);

  const ui=select=>[
    ...['volume','sfx-volume','music-volume'].map(id=>[
      select('#setting-'+id).value, select('#setting-'+id+'-val').textContent
    ]),
    select('#setting-muted').checked,select('#setting-music').checked
  ];
  assert.deepEqual(ui($),[['65','65'],['45','45'],['30','30'],true,true]);
  assert.deepEqual(ui(startSettings(storage).$),ui($));

  change('muted','change',{checked:false});
  assert.equal(audio.outputGain.gain.value,.65);
  assert.equal(audio.voice.volume,.65*.45);
  // GAP-543 (orig-ref Ny.play @94893): even a muted purchase preview
  // consumes its 180 ms cooldown; unmuting must not reset that clock.
  assert.equal(audio.last.get('purchase'),1);
  change('sfx-volume','change',{});
  assert.equal(previews,0,'same-time unmuted preview remains throttled');
  audio.ctx.currentTime=1.179;
  change('sfx-volume','change',{});
  assert.equal(previews,0,'preview remains throttled at 179 ms');
  assert.equal(audio.last.get('purchase'),1,'throttled retries do not extend cooldown');
  audio.ctx.currentTime=1+.18;
  change('sfx-volume','change',{});
  assert.ok(previews>0);
  change('music','change',{checked:false});
  change('music-volume','input',{value:'70'});
  assert.equal(audio.musicGain.gain.value,0);
  assert.equal(audio.musicVolume,.7);
  reset();
  assert.deepEqual(ui($),[['80','80'],['90','90'],['50','50'],false,true]);
  assert.deepEqual(ui(startSettings(storage).$),ui($));
  assert.equal(audio.musicGain.gain.value,.5);
});
