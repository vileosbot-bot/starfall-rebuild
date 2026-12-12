const DISPLAY_TIERS = {
  low: { dprCap: 1, msaaSamples: 0, groundDetail: 0 },
  medium: { dprCap: 1.5, msaaSamples: 2, groundDetail: 1 },
  high: { dprCap: 2, msaaSamples: 4, groundDetail: 2 },
};

// Resolve the renderer settings on each quality change or resize.
// msaaSamples is a request; the renderer chooses a supported sample count.
export function resolveDisplayTier(quality, deviceDpr = 1, { msaaSamples } = {}) {
  const tier = Object.hasOwn(DISPLAY_TIERS, quality) ? DISPLAY_TIERS[quality] : DISPLAY_TIERS.high;
  const nativeDpr = Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1;
  const samples = msaaSamples === undefined ? tier.msaaSamples : msaaSamples;
  if (samples !== 0 && samples !== 2 && samples !== 4) {
    throw new RangeError('MSAA samples must be 0, 2, or 4');
  }
  return {
    dprCap: tier.dprCap,
    dpr: Math.max(0.5, Math.min(nativeDpr, tier.dprCap)),
    msaaSamples: samples,
    groundDetail: tier.groundDetail,
  };
}

// Request fullscreen while the click still has user activation. Orientation can
// only be locked once fullscreen has been granted on supporting mobile browsers.
export function canFullscreen(root) {
  return typeof root.requestFullscreen === 'function' && root.ownerDocument.fullscreenEnabled !== false;
}

export async function enterLandscape(root, orientation, mobile) {
  try {
    if (!root.ownerDocument.fullscreenElement) {
      if (!canFullscreen(root)) return false;
      await root.requestFullscreen();
    }
    if (mobile) {
      if (typeof orientation?.lock !== 'function') return false;
      await orientation.lock('landscape');
    }
    return true;
  } catch {
    return false;
  }
}
