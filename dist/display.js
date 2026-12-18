const DISPLAY_TIERS = {
  low: {
    dprCap: 1, msaaSamples: 0, groundDetail: 0,
    effects: {
      shadows: false, shadowMapSize: 0, shadowType: 'pcfsoft', shadowRadius: 1,
      post: false, bloom: 0, bloomLevels: 0, bloomThreshold: 1.35, grade: false, haze: 0,
      pointLights: 0, foliage: 0.5, motes: 0.4, atmos: 0, waterDetail: 0,
      unitPatterns: false, unitOutlines: false, props: 0.5, sceneryRank: 1, shadowRank: 0,
      particleCapacity: 2048, particleDensity: 0.45, decalFill: 0.6,
    },
  },
  medium: {
    dprCap: 1.5, msaaSamples: 2, groundDetail: 1,
    effects: {
      shadows: true, shadowMapSize: 1024, shadowType: 'pcfsoft', shadowRadius: 1,
      post: true, bloom: 0.4, bloomLevels: 4, bloomThreshold: 1.35, grade: true, haze: 0.05,
      pointLights: 2, foliage: 0.75, motes: 0.7, atmos: 1, waterDetail: 1,
      unitPatterns: true, unitOutlines: true, props: 0.75, sceneryRank: 2, shadowRank: 0,
      particleCapacity: 4096, particleDensity: 0.7, decalFill: 0.9,
    },
  },
  high: {
    dprCap: 2, msaaSamples: 4, groundDetail: 2,
    effects: {
      shadows: true, shadowMapSize: 2048, shadowType: 'pcf', shadowRadius: 2,
      post: true, bloom: 0.55, bloomLevels: 5, bloomThreshold: 1.35, grade: true, haze: 0.06,
      pointLights: 4, foliage: 1, motes: 1, atmos: 2, waterDetail: 2,
      unitPatterns: true, unitOutlines: true, props: 1, sceneryRank: 3, shadowRank: 3,
      particleCapacity: 6144, particleDensity: 1, decalFill: 1,
    },
  },
};

const RESOLUTION_SCALES = [1, 0.85, 0.85 ** 2, 0.85 ** 3, 0.6];
const FPS_WINDOW = 0.5;
const RESOLUTION_WINDOW = 1.5;
const WINDOW_EPSILON = 1e-9; // Seconds, for accumulated floating-point frame intervals.
const DOWNSHIFT_FPS = 26;
const UPSHIFT_FPS = 50;
const SLOW_WINDOWS = 3;
const FAST_WINDOWS = 4;

function displayTier(quality) {
  return Object.hasOwn(DISPLAY_TIERS, quality) ? DISPLAY_TIERS[quality] : DISPLAY_TIERS.high;
}

// Resolve the renderer settings on each quality change or resize.
// msaaSamples is a request; the renderer chooses a supported sample count.
export function resolveDisplayTier(quality, deviceDpr = 1, { msaaSamples, resolutionScale = 1 } = {}) {
  const tier = displayTier(quality);
  const nativeDpr = Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1;
  const samples = msaaSamples === undefined ? tier.msaaSamples : msaaSamples;
  if (samples !== 0 && samples !== 2 && samples !== 4) {
    throw new RangeError('MSAA samples must be 0, 2, or 4');
  }
  const scale = Number.isFinite(resolutionScale)
    ? Math.max(RESOLUTION_SCALES.at(-1), Math.min(1, resolutionScale))
    : 1;
  return {
    dprCap: tier.dprCap,
    dpr: Math.max(0.5, Math.min(nativeDpr, tier.dprCap) * scale),
    msaaSamples: samples,
    groundDetail: tier.groundDetail,
  };
}

export function resolveDisplayEffects(quality) {
  return { ...displayTier(quality).effects };
}

export class DisplayPerformance {
  #adaptiveResolution;
  #fps = 60;
  #fpsTime = 0;
  #fpsFrames = 0;
  #resolutionTime = 0;
  #resolutionFrames = 0;
  #resolutionStep = 0;
  #windowStreak = 0;

  constructor({ adaptiveResolution = true } = {}) {
    this.#adaptiveResolution = adaptiveResolution;
  }

  get fps() {
    return this.#fps;
  }

  get resolutionScale() {
    return RESOLUTION_SCALES[this.#resolutionStep];
  }

  // Use after a pause or other break in rendering. Keep the last published FPS
  // and current scale. Start a new instance for each match or manual tier change.
  resetSamples() {
    this.#fpsTime = 0;
    this.#fpsFrames = 0;
    this.#resolutionTime = 0;
    this.#resolutionFrames = 0;
    this.#windowStreak = 0;
  }

  // Pass the elapsed seconds between consecutive rendered frames.
  // A true result means the caller should resolve DPR again and resize.
  sampleFrame(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return false;

    this.#fpsTime += seconds;
    this.#fpsFrames++;
    if (this.#fpsTime + WINDOW_EPSILON >= FPS_WINDOW) {
      this.#fps = Math.round(this.#fpsFrames / this.#fpsTime);
      this.#fpsTime = 0;
      this.#fpsFrames = 0;
    }

    if (!this.#adaptiveResolution) return false;
    this.#resolutionTime += seconds;
    this.#resolutionFrames++;
    if (this.#resolutionTime + WINDOW_EPSILON < RESOLUTION_WINDOW) return false;

    const elapsed = this.#resolutionTime;
    const frames = this.#resolutionFrames;
    this.#resolutionTime = 0;
    this.#resolutionFrames = 0;
    if (elapsed > frames / DOWNSHIFT_FPS + WINDOW_EPSILON &&
        this.#resolutionStep < RESOLUTION_SCALES.length - 1) {
      this.#windowStreak = Math.max(0, this.#windowStreak) + 1;
    } else if (elapsed <= frames / UPSHIFT_FPS + WINDOW_EPSILON && this.#resolutionStep > 0) {
      this.#windowStreak = Math.min(0, this.#windowStreak) - 1;
    } else {
      this.#windowStreak = 0;
    }

    if (this.#windowStreak === SLOW_WINDOWS) {
      this.#resolutionStep++;
    } else if (this.#windowStreak === -FAST_WINDOWS) {
      this.#resolutionStep--;
    } else {
      return false;
    }
    this.#windowStreak = 0;
    return true;
  }
}

// Request fullscreen while the click still has user activation. Orientation can
// only be locked once fullscreen has been granted on supporting mobile browsers.
export function canFullscreen(root) {
  return typeof root.requestFullscreen === 'function' && root.ownerDocument.fullscreenEnabled !== false;
}

export const DEFAULT_SCREEN_ORIENTATION = 'landscape';
export const normalizeScreenOrientation = value => value === 'portrait' ? 'portrait' : DEFAULT_SCREEN_ORIENTATION;

export async function enterGameDisplay(root, orientation, shouldLock, preferred, isCurrent = () => true) {
  try {
    if (!isCurrent()) return false;
    if (!root.ownerDocument.fullscreenElement) {
      if (!canFullscreen(root)) return false;
      await root.requestFullscreen();
    }
    // The fullscreen permission prompt can outlive its draft, connected frame,
    // visibility epoch or preferred orientation. Do not lock on stale grants.
    if (!isCurrent()) return false;
    if (shouldLock) {
      if (typeof orientation?.lock !== 'function') return false;
      await orientation.lock(normalizeScreenOrientation(preferred));
    }
    return isCurrent();
  } catch {
    return false;
  }
}

// Keep the fixed-landscape helper for callers that do not expose a preference.
export const enterLandscape = (root, orientation, mobile) => enterGameDisplay(root, orientation, mobile, DEFAULT_SCREEN_ORIENTATION);
