import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { GameAudio } from '../dist/audio.js';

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
    $,localStorage,document,GameAudio,screen:'home',world:null,renderer:null,
    showModal(){},closeModal(){},clickSound(){},syncObjectiveHints(){},
    autoBuyNote:()=>({text:'',warn:false})
  });
  const change=(id,type,props)=>{
    const control=$('#setting-'+id);
    Object.assign(control,props);
    control.handlers.get(type)({target:control});
  };
  return {audio,change,reset:()=>$('#settings-reset').handlers.get('click')()};
}

function memoryStorage(initial=null) {
  let value=initial;
  return {
    getItem(key){assert.equal(key,settingsKey);return value;},
    setItem(key,next){assert.equal(key,settingsKey);value=next;}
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
