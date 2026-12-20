/** Two actual DOM reads must visibly bracket one actual native compositor
 * frame. No extrapolation across long tasks, manufactured RAF, or late still. */
export const nativeLoadingMaxBracketMs=500;
export const midMeter = s => s?.visible===true && Number.isFinite(s.value) && s.value>=5 &&
  s.value<=95 && Number.isFinite(s.filledWidth) && s.filledWidth>0;
const matchingBox=(a,b)=>a&&b&&['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<1);
const matchingViewport=(a,b)=>a&&b&&a.width===b.width&&a.height===b.height&&a.scale===b.scale;
const reportState = s => s && ({
  atEpochMs:s.atEpochMs, readStartedAtEpochMs:s.readStartedAtEpochMs, source:s.source, visible:s.visible, value:s.value, filledWidth:s.filledWidth,
  box:s.box, viewport:s.viewport, timeOriginMs:s.timeOriginMs,
});
export function loadingBracket(frame,trace,loaderId) {
  const stamp=frame?.epochMs;
  if(!trace?.click?.trusted||!Number.isFinite(stamp)||stamp<trace.click.atEpochMs)
    return {ok:false,reason:'before-or-without-trusted-click'};
  if(frame.mode!=='native-screencast'||!loaderId||frame.loaderId!==loaderId)
    return {ok:false,reason:'wrong-native-source-or-document'};
  const states=trace.states;
  let before,after;
  // Preserve adjacency. An intervening hidden, layout-shifted, or 96% read
  // invalidates that bracket rather than searching outward for better states.
  for(let i=0;i<states.length-1;i++){
    const a=states[i],b=states[i+1];
    if(a.atEpochMs<=stamp && stamp<=b.atEpochMs && b.atEpochMs>a.atEpochMs) {
      before=a;after=b;
      if(a.atEpochMs===stamp) break;
      if(stamp<b.atEpochMs) break;
    }
  }
  if(!before||!after) return {ok:false,reason:'missing-adjacent-dom-read'};
  const telemetry={before:reportState(before),after:reportState(after),bracketMs:after.atEpochMs-before.atEpochMs,
    frameOffsetMs:stamp-before.atEpochMs};
  if(before.timeOriginMs!==trace.timeOriginMs||after.timeOriginMs!==trace.timeOriginMs||
     before.atEpochMs<trace.click.atEpochMs)
    return {ok:false,reason:'different-dom-document-or-before-click',...telemetry};
  if(!Number.isFinite(before.readStartedAtEpochMs)||!Number.isFinite(after.readStartedAtEpochMs)||
    before.readStartedAtEpochMs>before.atEpochMs||after.readStartedAtEpochMs>after.atEpochMs||
    after.readStartedAtEpochMs<stamp)
    return {ok:false,reason:'dom-read-straddled-native-frame',...telemetry};
  if(telemetry.bracketMs>nativeLoadingMaxBracketMs)
    return {ok:false,reason:'adjacent-dom-gap-over-500ms',...telemetry};
  if(!midMeter(before)||!midMeter(after)||after.value<before.value||after.filledWidth<before.filledWidth)
    return {ok:false,reason:'adjacent-state-not-visible-nonregressing-mid-progress',...telemetry};
  if(!matchingBox(before.box,after.box)||!matchingViewport(before.viewport,after.viewport))
    return {ok:false,reason:'native-region-geometry-changed',...telemetry};
  return {ok:true,reason:'same-document-native-frame-between-two-observed-mid-states',...telemetry};
}
