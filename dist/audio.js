/** Small, original Web Audio score and game effects. Audio starts only after unlock(). */
const clampVolume = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;

export class GameAudio {
  constructor() {
    this.ctx=null;
    this.master=null;
    this.sfxGain=null;
    this.musicGain=null;
    this.masterVolume=.8;
    this.sfxVolume=.9;
    this.musicVolume=.5;
    this.volume=this.masterVolume;
    this.muted=false;
    this.musicEnabled=false;
    this.active=new Set();
    this.last=new Map();
    this.nextMusic=0;
    this.musicBar=0;
    this.noiseBuffer=null;
  }
  async unlock() {
    try {
      if(!this.ctx) {
        const AC=(typeof window!=='undefined'&&(window.AudioContext||window.webkitAudioContext))||globalThis.AudioContext||globalThis.webkitAudioContext;
        if(!AC) return false;
        this.ctx=new AC();
        this.master=this.ctx.createGain();
        this.master.gain.value=this.muted?0:this.masterVolume*.38;
        this.sfxGain=this.ctx.createGain();
        this.sfxGain.gain.value=this.sfxVolume;
        this.musicGain=this.ctx.createGain();
        this.musicGain.gain.value=this.musicVolume;
        this.sfxGain.connect(this.master);
        this.musicGain.connect(this.master);
        const limiter=this.ctx.createDynamicsCompressor();
        limiter.threshold.value=-18; limiter.knee.value=18; limiter.ratio.value=5;
        limiter.attack.value=.003; limiter.release.value=.15;
        this.master.connect(limiter); limiter.connect(this.ctx.destination);
        const length=Math.floor(this.ctx.sampleRate*.65);
        this.noiseBuffer=this.ctx.createBuffer(1,length,this.ctx.sampleRate);
        const data=this.noiseBuffer.getChannelData(0);
        let seed=731;
        for(let i=0;i<data.length;i++) { seed=(seed*1664525+1013904223)>>>0; data[i]=(seed/4294967296)*2-1; }
      }
      if(this.ctx.state==='suspended') await this.ctx.resume();
      return this.ctx.state==='running';
    } catch { return false; }
  }
  setVolume(value) {
    const num=Number(value);
    this.masterVolume=Number.isFinite(num)?Math.max(0,Math.min(1,num)):0;
    this.volume=this.masterVolume;
    this._gain();
  }
  setVolumes({ master, sfx, music } = {}) {
    if(master!==undefined) {
      this.masterVolume=clampVolume(master,this.masterVolume);
      this.volume=this.masterVolume;
    }
    if(sfx!==undefined) this.sfxVolume=clampVolume(sfx,this.sfxVolume);
    if(music!==undefined) {
      const prev=this.musicVolume;
      this.musicVolume=clampVolume(music,this.musicVolume);
      if(prev<=0&&this.musicVolume>0&&this.musicEnabled) this.nextMusic=0;
    }
    this._gain();
  }
  setMuted(value) { this.muted=!!value; this._gain(); }
  _gain() {
    if(!this.ctx) return;
    const now=this.ctx.currentTime;
    if(this.master) this.master.gain.setTargetAtTime(this.muted?0:this.masterVolume*.38,now,.04);
    if(this.sfxGain) this.sfxGain.gain.setTargetAtTime(this.sfxVolume,now,.04);
    if(this.musicGain) this.musicGain.gain.setTargetAtTime(this.musicVolume,now,.04);
  }
  setMusic(value) { this.musicEnabled=!!value; if(value) this.nextMusic=0; }
  _tone(freq,duration=.15,type='sine',level=.2,delay=0,endFreq=null,bus='sfx') {
    if(!this.ctx||this.ctx.state!=='running') return;
    const busGain=bus==='music'?this.musicGain:this.sfxGain;
    const target=busGain||this.master;
    if(!target) return;
    const scaled=busGain?level:level*(bus==='music'?this.musicVolume:this.sfxVolume);
    if(scaled<=0) return;
    const t=this.ctx.currentTime+delay;
    const oscillator=this.ctx.createOscillator(), envelope=this.ctx.createGain();
    oscillator.type=type;
    oscillator.frequency.setValueAtTime(Math.max(20,freq),t);
    if(endFreq) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20,endFreq),t+duration);
    const attack=Math.min(.025,duration*.15);
    envelope.gain.setValueAtTime(.0001,t);
    envelope.gain.exponentialRampToValueAtTime(Math.max(.0002,scaled),t+attack);
    envelope.gain.exponentialRampToValueAtTime(.0001,t+duration);
    oscillator.connect(envelope); envelope.connect(target);
    this.active.add(oscillator);
    oscillator.onended=()=>{ this.active.delete(oscillator); oscillator.disconnect(); envelope.disconnect(); };
    oscillator.start(t); oscillator.stop(t+duration+.02);
  }
  _noise(duration=.12,level=.1,cutoff=1400,delay=0) {
    if(!this.ctx||!this.noiseBuffer||this.ctx.state!=='running') return;
    const target=this.sfxGain||this.master;
    if(!target) return;
    const scaled=this.sfxGain?level:level*this.sfxVolume;
    if(scaled<=0) return;
    const t=this.ctx.currentTime+delay, source=this.ctx.createBufferSource(), filter=this.ctx.createBiquadFilter(), gain=this.ctx.createGain();
    source.buffer=this.noiseBuffer; filter.type='lowpass'; filter.frequency.value=cutoff;
    gain.gain.setValueAtTime(Math.max(.0002,scaled),t); gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
    source.connect(filter); filter.connect(gain); gain.connect(target);
    this.active.add(source);
    source.onended=()=>{ this.active.delete(source); source.disconnect(); filter.disconnect(); gain.disconnect(); };
    source.start(t); source.stop(t+duration+.015);
  }
  /** Effect names: ui/start/attack/cast/hit/kill/death/tower/victory/defeat/recall/purchase and ann_* announce cues. */
  play(name,team='blue') {
    if(!this.ctx||this.ctx.state!=='running'||this.muted||this.masterVolume<=0||this.sfxVolume<=0) return;
    const now=this.ctx.currentTime;
    const limits={attack:.10,hit:.10,cast:.14,ui:.05,tower:.45,kill:.35,death:.6,purchase:.18};
    if(now-(this.last.get(name)??-999)<(limits[name]??.08)) return;
    this.last.set(name,now);
    const pitch=team==='red'?.84:1;
    const tone=(f,d,t,v,delay=0,end=null)=>this._tone(f*pitch,d,t,v,delay,end?end*pitch:null);
    switch(name) {
      case 'ui': tone(640,.085,'sine',.12,0,830); break;
      case 'start':
        [196,293.66,392,587.33].forEach((n,i)=>tone(n,.8,'triangle',.13,i*.13));
        tone(98,1.1,'sine',.22); this._noise(.28,.09,500); break;
      case 'attack': tone(230,.07,'triangle',.13,0,90); this._noise(.065,.045,2200); break;
      case 'hit': tone(108,.085,'triangle',.14,0,62); this._noise(.08,.07,1500); break;
      case 'cast':
        tone(350,.25,'sine',.14,0,980); tone(700,.28,'triangle',.055,.04,420); this._noise(.12,.035,3400); break;
      case 'kill':
        [392,493.88,587.33,783.99].forEach((n,i)=>tone(n,.32,'triangle',.15,i*.075)); tone(98,.4,'sine',.22); break;
      case 'death': tone(220,.65,'triangle',.15,0,55); tone(164.81,.65,'sine',.12,.08,41.2); this._noise(.2,.08,900); break;
      case 'tower': tone(82,.6,'sine',.3,0,35); this._noise(.5,.15,800); tone(147,.25,'triangle',.11,.08,62); break;
      case 'recall': [261.63,392,523.25].forEach((n,i)=>tone(n,.7,'sine',.08,i*.13)); break;
      case 'purchase': [784,1046.5,1318.5].forEach((n,i)=>tone(n,.16,'sine',.14,i*.075)); break;
      case 'victory':
        [261.63,329.63,392,523.25,659.25,783.99,1046.5].forEach((n,i)=>tone(n,1.1,'triangle',.14,i*.17));
        [130.81,196,261.63].forEach((n,i)=>tone(n,1.8,'sine',.15,.5+i*.13)); break;
      case 'defeat':
        [392,349.23,311.13,261.63,196].forEach((n,i)=>tone(n,.9,'triangle',.12,i*.2)); tone(65.41,1.6,'sine',.2,.2); break;
      case 'ann_first_blood':
        tone(440,.14,'triangle',.16,0,659.25); tone(880,.36,'triangle',.15,.08);
        tone(1318.5,.32,'sine',.09,.1); tone(146.83,.34,'sine',.2); this._noise(.09,.08,3600); break;
      case 'ann_double_kill':
        tone(523.25,.16,'triangle',.14,0); tone(659.25,.38,'triangle',.16,.11);
        tone(1046.5,.3,'sine',.08,.12); break;
      case 'ann_triple_kill':
        [523.25,659.25,783.99].forEach((n,i)=>tone(n,i===2?.46:.17,'triangle',.15,i*.105));
        tone(1567.98,.34,'sine',.07,.22); this._noise(.11,.05,3200,.2); break;
      case 'ann_quadra_kill':
        [440,554.37,659.25,880].forEach((n,i)=>tone(n,i===3?.62:.18,'triangle',.15,i*.1));
        tone(146.83,.58,'sine',.21,.28); tone(1318.5,.45,'sine',.08,.31); this._noise(.16,.065,2800,.29); break;
      case 'ann_penta_kill':
        [440,554.37,659.25,880,1108.73].forEach((n,i)=>tone(n,i===4?.95:.2,'triangle',.16,i*.1));
        [220,329.63,440,659.25].forEach((n,i)=>tone(n,1.15,'sine',.11,.4+i*.03));
        tone(1760,.65,'sine',.075,.46); tone(110,.9,'sine',.23,.4); this._noise(.26,.08,3400,.4); break;
      case 'ann_killing_spree':
        [587.33,587.33,739.99].forEach((n,i)=>tone(n,i===2?.4:.13,'triangle',.13,i*.11));
        tone(293.66,.35,'sine',.14,.22); break;
      case 'ann_unstoppable':
        [587.33,659.25,739.99,880].forEach((n,i)=>tone(n,i===3?.55:.15,'triangle',.145,i*.095));
        tone(220,.5,'sine',.18,.28); tone(1318.5,.35,'sine',.07,.3); break;
      case 'ann_legendary':
        [523.25,659.25,783.99,987.77,1046.5].forEach((n,i)=>tone(n,i===4?.85:.18,'triangle',.15,i*.095));
        [1567.98,2093].forEach((n,i)=>tone(n,.52,'sine',.07,.38+i*.07));
        tone(130.81,.85,'sine',.21,.36); this._noise(.2,.06,3000,.36); break;
      case 'ann_shutdown':
        tone(783.99,.18,'triangle',.15,0,659.25); tone(523.25,.45,'triangle',.15,.12,392);
        tone(130.81,.42,'sine',.2,.12,98); this._noise(.14,.09,1800,.06); break;
      case 'ann_ace':
        [146.83,146.83,220].forEach((n,i)=>tone(n,i===2?1.25:.26,'triangle',.15,i*.22));
        [110,164.81,220,329.63].forEach((n,i)=>tone(n,1.45,'sine',.13,.42+i*.04));
        tone(73.42,1.5,'sine',.25,0,65.41); this._noise(.45,.12,620,.38); break;
      case 'ann_tower_destroyed':
        tone(92,.65,'sine',.26,0,42); this._noise(.42,.13,720);
        tone(246.94,.24,'triangle',.13,.1); tone(369.99,.62,'triangle',.14,.32); break;
      case 'ann_match_start':
        [293.66,440,587.33,880].forEach((n,i)=>tone(n,i===3?.85:.24,'triangle',.14,i*.13));
        tone(146.83,.95,'sine',.2,0); tone(1174.66,.55,'sine',.07,.4); this._noise(.18,.06,2400,.38); break;
      case 'ann_minions_spawn':
        [392,392,523.25].forEach((n,i)=>tone(n,i===2?.44:.12,'triangle',.125,i*.11));
        tone(196,.42,'sine',.14,.22); break;
      case 'ann_super_minions':
        [220,261.63,329.63].forEach((n,i)=>tone(n,i===2?.62:.19,'triangle',.14,i*.14));
        tone(110,.7,'sine',.22,0,98); this._noise(.16,.07,1100,.26); break;
      case 'ann_epic_spawn':
        tone(98,1.15,'sine',.24,0,130.81); tone(233.08,.75,'triangle',.12,.16,293.66);
        tone(349.23,.85,'sine',.11,.36,392); this._noise(.42,.085,900,.08); break;
      case 'ann_epic_slain':
        [329.63,440,554.37,659.25].forEach((n,i)=>tone(n,i===3?.78:.17,'triangle',.15,i*.09));
        tone(164.81,.85,'sine',.22,.24); tone(1318.5,.5,'sine',.08,.3); this._noise(.22,.075,2600,.26); break;
      case 'ann_victory':
        tone(110,.38,'sine',.24,0,82.41);
        [329.63,493.88,659.25,987.77].forEach((n,i)=>tone(n,.46,'triangle',.15,i*.035));
        tone(1318.51,.42,'sine',.1,.12); this._noise(.18,.09,3800,0); break;
      case 'ann_defeat':
        tone(98,.52,'sine',.26,0,49);
        tone(220,.38,'triangle',.15,0,185);
        tone(164.81,.55,'triangle',.14,.14,130.81);
        this._noise(.32,.11,760,0); break;
      default: tone(480,.1,'sine',.09); break;
    }
  }
  /** Called from the render loop. Uses AudioContext time; no timers are needed. */
  update() {
    if(!this.musicEnabled||!this.ctx||this.ctx.state!=='running'||this.muted||this.masterVolume<=0||this.musicVolume<=0) return;
    const now=this.ctx.currentTime;
    if(now<this.nextMusic) return;
    this.nextMusic=now+4;
    const chord=[[130.81,196,261.63],[116.54,174.61,233.08],[103.83,155.56,207.65],[98,146.83,196]][this.musicBar++%4];
    chord.forEach((n,i)=>{ this._tone(n,3.8,'sine',.035,i*.03,null,'music'); this._tone(n*2,2.3,'triangle',.008,.35+i*.25,null,'music'); });
    const melody=[523.25,587.33,783.99,659.25,523.25,392,466.16,392];
    this._tone(melody[(this.musicBar*2)%melody.length],1.1,'sine',.025,.75,null,'music');
    this._tone(melody[(this.musicBar*2+1)%melody.length],1.5,'sine',.025,2.6,null,'music');
  }
  /** Stops scheduled effects without closing the reusable audio context. */
  stop() {
    for(const source of this.active) { try { source.stop(); } catch {} }
    this.active.clear(); this.nextMusic=0; this.musicBar=0; this.last.clear();
  }
}
