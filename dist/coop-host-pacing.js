// The timer owns wall time; the existing authority still owns every fixed 1/30 s
// World.step and publication. No Worker, second physics clock or extra render tick.
export function makeHostPacing() {
  let previous=null, due=0, phase=0, calls=0, steps=0, discarded=0, maxDebt=0;
  let level=0, frames=0, drawn=0, skipped=0, lastFrame=null, lastDraw=null;
  let gapEMA=1000/60, costEMA=0, transitions=0;

  // Only completed, not-yet-sampled taps need buffering. Analog move events
  // within one held contact coalesce into its latest vector. Cap input debt.
  let contact=null, sampled=false, overflow=0;
  const taps=[];
  // First reserve render turns and cut effects, then spend pixels in 5% steps.
  const qualities=['low','medium','high'], scales=[1,1,1,.95,.90,.85];
  const quality=manual=>qualities[Math.min(qualities.includes(manual)?qualities.indexOf(manual):2,Math.max(0,2-level))];
  const entries=scales.map(()=>0), gaps=[];
  let lastSend=null, windowStart=null, lateSends=0, intervals=0, downshifts=0, dirty=false;
  function resetSends(){
    lastSend=windowStart=null;
    gaps.length=0;
  }
  // Successful snapshot dispatch timestamps, all in the parent page clock.
  // Nominal period is 100ms. Ignore one-off stalls and catch-up bursts.
  function noteSend(ms){
    if(!Number.isFinite(ms))return;
    const gap=ms-lastSend;
    if(lastSend===null||gap<0||gap>5000){
      resetSends();lastSend=windowStart=ms;return;
    }
    lastSend=ms;intervals++;
    if(gap>135)lateSends++;
    gaps.push(gap);
    if(gaps.length>9)gaps.shift();
    const pressure=level<scales.length-1&&ms-windowStart>=800&&
      gaps.slice(-6).filter(x=>x>135).length>=3;
    const stable=level>0&&ms-windowStart>=900&&gaps.length===9&&
      gaps.every(x=>x<=135)&&gaps.filter(x=>x<=120).length>=8;
    if(!pressure&&!stable)return;
    level+=pressure?1:-1;
    if(pressure)downshifts++;
    entries[level]++;transitions++;dirty=true;
    gaps.length=0;windowStart=ms;
  }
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
    pulse, noteSend, resetSends, step(){steps++;},
    latch,
    sampleVector,
    resetClock(){resetSends();previous=null;due=phase=0;clearInput();},
    alpha(ms){return Math.max(0,Math.min(1,phase+(previous===null?0:Math.max(0,ms-previous)*.03)));},
    quality, get scale(){return scales[level];}, get level(){return level;},
    frame(ms){
      frames++;const dt=lastFrame===null?0:ms-lastFrame;lastFrame=ms;
      if(dt>0&&dt<=1000)gapEMA+=(Math.min(dt,300)-gapEMA)*(1-Math.exp(-dt/310));
      const changed=dirty;dirty=false;
      return changed;
    },
    allowDraw(ms,force=false){
      // Severe overload reserves main-thread turns for timer and send callbacks.
      // Always honor layout/settlement redraws; never reduce guest or solo draws.
      if(!force&&level>0&&lastDraw!==null&&ms-lastDraw<Math.max(level===1?32:49, Math.min(160, 2.4*costEMA))){skipped++;return false;}
      return true;
    },
    didDraw(ms,cost){
      lastDraw=ms;drawn++;
      if(Number.isFinite(cost)&&cost>=0)costEMA+=(Math.min(300,cost)-costEMA)*.22;
    },
    view(manual){return {level,quality:quality(manual),renderScale:scales[level],frames,drawn,skipped,
      rafGapEmaMs:gapEMA,drawCostEmaMs:costEMA,timerCalls:calls,steps,backlogMs:due,maxDebtMs:maxDebt,
      discardedMs:discarded,inputOverflow:overflow,pendingTaps:taps.length,transitions,downshifts,entries:[...entries],intervals,lateSends};}
  };
}
