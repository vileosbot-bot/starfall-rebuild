// The timer owns wall time; the existing authority still owns every fixed 1/30 s
// World.step and publication. No Worker, second physics clock or extra render tick.
export function makeHostPacing() {
  let previous=null, due=0, phase=0, calls=0, steps=0, discarded=0, maxDebt=0;
  let level=0, frames=0, drawn=0, skipped=0, lastFrame=null, lastDraw=null;
  let gapEMA=1000/60, costEMA=0, highSince=null, lowSince=null, lastChange=-Infinity;
  let congestedFrames=0, clearFrames=0, transitions=0;
  // Only completed, not-yet-sampled taps need buffering. Analog move events
  // within one held contact coalesce into its latest vector. Cap input debt.
  let contact=null, sampled=false, overflow=0;
  const taps=[];
  const qualities=['low','medium','high'], scales=[1,.8,.6];
  const quality=manual=>qualities[Math.min(qualities.includes(manual)?qualities.indexOf(manual):2,2-level)];
  function latch(v){
    if(v.x||v.y){
      if(!contact)sampled=false;
      contact={x:v.x,y:v.y};
    }else if(contact){
      if(!sampled){
        if(taps.length===8){taps.shift();overflow++;}
        taps.push(contact);
      }
      contact=null;sampled=false;
    }
  }
  function clearInput(){contact=null;sampled=false;taps.length=0;}
  function sampleVector(vector,blocked=false){
    if(blocked){clearInput();return {x:0,y:0};}
    if(taps.length)return taps.shift();
    if(contact)sampled=true;
    return vector;
  }
  function pulse(ms,advance){
    if(!Number.isFinite(ms))return;
    if(previous===null){previous=ms;return;}
    const dt=Math.max(0,ms-previous);previous=ms;calls++;
    // Don't replay minutes of offline physics on a suspended/resumed tab.
    if(dt>5000){discarded+=dt+due;due=phase=0;clearInput();return;}
    due+=dt;maxDebt=Math.max(maxDebt,due);
    // The bridge accepts <=160ms in one call. Preserve the remainder for the
    // next event-loop turn rather than losing ticks or monopolizing input.
    const slice=Math.min(due,400/3);due-=slice;
    if(slice>0){
      const result=advance(slice/1000);
      if(Number.isFinite(result))phase=Math.max(0,Math.min(1,result));
    }
  }
  return {
    pulse, step(){steps++;},
    latch,
    sampleVector,
    resetClock(){previous=null;due=phase=0;clearInput();},
    alpha(ms){return Math.max(0,Math.min(1,phase+(previous===null?0:Math.max(0,ms-previous)*.03)));},
    quality, get scale(){return scales[level];}, get level(){return level;},
    frame(ms){
      frames++;const dt=lastFrame===null?0:ms-lastFrame;lastFrame=ms;
      if(dt<=0||dt>1000){highSince=lowSince=null;congestedFrames=clearFrames=0;return false;}
      // Measure all RAF opportunities, not intentional skipped draws; otherwise
      // a recovered device would stay pinned to low quality forever.
      const gain=1-Math.exp(-dt/310);
      gapEMA+=(Math.min(dt,300)-gapEMA)*gain;
      const high=level<2&&(gapEMA>(level?41:29)||costEMA>(level?23:18));
      const low=level>0&&gapEMA<22&&costEMA<13;
      highSince=high?(highSince??ms):null;lowSince=low?(lowSince??ms):null;
      congestedFrames=high?congestedFrames+1:0;clearFrames=low?clearFrames+1:0;
      if((high&&congestedFrames>=3&&ms-highSince>=320&&ms-lastChange>=450)||
         (low&&clearFrames>=48&&ms-lowSince>=3200&&ms-lastChange>=3500)){
        level+=high?1:-1;transitions++;lastChange=ms;highSince=lowSince=null;congestedFrames=clearFrames=0;return true;
      }
      return false;
    },
    allowDraw(ms,force=false){
      // Severe overload reserves main-thread turns for timer and send callbacks.
      // Always honor layout/settlement redraws; never reduce guest or solo draws.
      if(!force&&level===2&&lastDraw!==null&&ms-lastDraw<Math.max(49, Math.min(160, 2.4*costEMA))){skipped++;return false;}
      return true;
    },
    didDraw(ms,cost){
      lastDraw=ms;drawn++;
      if(Number.isFinite(cost)&&cost>=0)costEMA+=(Math.min(300,cost)-costEMA)*.22;
    },
    view(manual){return {level,quality:quality(manual),renderScale:scales[level],frames,drawn,skipped,
      rafGapEmaMs:gapEMA,drawCostEmaMs:costEMA,timerCalls:calls,steps,backlogMs:due,maxDebtMs:maxDebt,
      discardedMs:discarded,inputOverflow:overflow,pendingTaps:taps.length,transitions};}
  };
}
