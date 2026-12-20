import {strict as assert} from 'node:assert';
import test from 'node:test';
import {loadingBracket,nativeLoadingMaxBracketMs} from './verify-live-timing.mjs';
const doc=100000;
const box={x:34,y:375,width:776,height:4};
const view={width:844,height:390,scale:1};
function row(at,over={}) {
  return {atEpochMs:doc+at,readStartedAtEpochMs:doc+at-.1,
    visible:true,value:30,filledWidth:232.8,source:'observed-event-loop',timeOriginMs:doc,box,viewport:view,...over};
}
const trace=(...states)=>({timeOriginMs:doc,click:{trusted:true,atEpochMs:doc+1000},states});
const frame=(at,over={})=>({epochMs:doc+at,mode:'native-screencast',loaderId:'real-doc-A',...over});
const check=(samples,native=frame(1250))=>loadingBracket(native,samples,'real-doc-A');

test('two actually sampled mid states accept a native stamp in a bounded bracket',()=>{
  const a=check(trace(row(1100),row(1450,{value:32,filledWidth:248})));
  assert.equal(a.ok,true);
  assert.equal(a.bracketMs,350);
  assert.equal(a.frameOffsetMs,150);
});
test('real after-read must start at or after the native stamp',()=>{
  const a=check(trace(row(1100),row(1350,{readStartedAtEpochMs:doc+1220})));
  assert.equal(a.reason,'dom-read-straddled-native-frame');
});
test('500ms fixed limit, not a long held interval or mere temporal proximity',()=>{
  assert.equal(nativeLoadingMaxBracketMs,500);
  assert.equal(check(trace(row(1100),row(1600))).ok,true);
  assert.equal(check(trace(row(1100),row(1601))).reason,'adjacent-dom-gap-over-500ms');
  assert.equal(check(trace(row(1100),row(12100))).ok,false);
  assert.equal(check(trace(row(1100))).reason,'missing-adjacent-dom-read');
});
test('cannot skip contradictory intervening sample, hidden, full, or retreating progress',()=>{
  assert.equal(check(trace(row(1100),row(1230,{visible:false}),row(1300))).ok,false);
  assert.equal(check(trace(row(1100),row(1300,{value:100,filledWidth:776}))).ok,false);
  assert.equal(check(trace(row(1100),row(1300,{value:25,filledWidth:194}))).ok,false);
});
test('reject different document, pre-click, changed geometry, and static readback',()=>{
  assert.equal(check(trace(row(1100),row(1300)),frame(1250,{loaderId:'other'})).reason,'wrong-native-source-or-document');
  assert.equal(check(trace(row(1100),row(1300,{timeOriginMs:doc+1}))).reason,'different-dom-document-or-before-click');
  assert.equal(check(trace(row(900),row(1100)),frame(980)).reason,'before-or-without-trusted-click');
  assert.equal(check(trace(row(1100),row(1300,{box:{...box,x:36}}))).reason,'native-region-geometry-changed');
  assert.equal(check(trace(row(1100),row(1300)),frame(1250,{mode:'native-surface'})).reason,'wrong-native-source-or-document');
});
