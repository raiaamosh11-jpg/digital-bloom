/**
 * Hardware-adaptive quality tiers tuned for Phase 02 (3 hero tulips + 5 sweeping leaves)
 * with primary target Samsung Galaxy A16 (Mali-G57 MC2, 360x800 to 412x915 portrait).
 */

const PROFILES = {
  low: {
    tier: 'low',
    maxDpr: 1.0,
    tulipCount: 3,
    leafCount: 5,
    butterflyCount: 3,
    solidGlyphBudget: 4400,
    auraGlyphBudget: 620,
    atlasSize: 512,
  },
  mobile: {
    tier: 'mobile',
    maxDpr: 1.4,
    tulipCount: 3,
    leafCount: 5,
    butterflyCount: 3,
    solidGlyphBudget: 5600,
    auraGlyphBudget: 900,
    atlasSize: 512,
  },
  high: {
    tier: 'high',
    maxDpr: 1.6,
    tulipCount: 3,
    leafCount: 5,
    butterflyCount: 3,
    solidGlyphBudget: 7400,
    auraGlyphBudget: 1150,
    atlasSize: 512,
  },
};

function probeGpuRenderer() {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false });
    if (!gl) return '';

    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');

    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();

    return renderer;
  } catch {
    return '';
  }
}

/**
 * Selects an initial quality profile based on URL override, GPU renderer string,
 * and device hardware hints.
 */
export function detectQualityProfile() {
  const params = new URLSearchParams(window.location.search);
  const forcedTier = params.get('tier');
  if (forcedTier && PROFILES[forcedTier]) {
    const profile = { ...PROFILES[forcedTier] };
    profile.dpr = Math.min(window.devicePixelRatio || 1, profile.maxDpr);
    return profile;
  }

  const rendererInfo = probeGpuRenderer().toLowerCase();
  const isSoftwareGpu = /swiftshader|llvmpipe|software|basic render|virgl/.test(rendererInfo);
  const isIntegratedOrMobileGpu = /intel|uhd|iris|mali|adreno|powervr/.test(rendererInfo);

  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 4;
  const minScreenDim = Math.min(window.innerWidth || 360, window.innerHeight || 800);
  const isTouchFirst = window.matchMedia?.('(pointer: coarse)').matches || minScreenDim <= 640;

  let chosen = PROFILES.mobile;
  if (isSoftwareGpu || memory <= 2 || cores <= 2) {
    chosen = PROFILES.low;
  } else if (isIntegratedOrMobileGpu || isTouchFirst) {
    chosen = PROFILES.mobile;
  } else if (cores >= 8 && memory >= 8) {
    chosen = PROFILES.high;
  }

  return {
    ...chosen,
    dpr: Math.min(window.devicePixelRatio || 1, chosen.maxDpr),
  };
}

/**
 * Fast time-window governor thresholds for preventing thermal throttling
 * on mobile and software GPUs while protecting tulip silhouette density.
 */
export const GOVERNOR_CONFIG = {
  warmupSeconds: 1.0,
  sampleWindowSeconds: 0.65,
  minComfortFps: 38,
  criticalFps: 26,
  fallbackDpr: 1.0,
  stage2Density: 0.72,
  stage3Density: 0.52,
  cooldownSeconds: 0.9,
};
