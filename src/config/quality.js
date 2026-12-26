/**
 * Hardware-adaptive quality tiers tuned primarily for the Samsung Galaxy A16
 * (Mali-G57 MC2 class mobile GPU, 360x800 to 412x915 portrait CSS viewport).
 */

const PROFILES = {
  low: {
    tier: 'low',
    maxDpr: 1.0,
    tulipCount: 5,
    leafCount: 6,
    solidGlyphBudget: 3200,
    auraGlyphBudget: 550,
    ambientDustCount: 60,
    atlasSize: 512,
  },
  mobile: {
    tier: 'mobile',
    maxDpr: 1.35,
    tulipCount: 5,
    leafCount: 6,
    solidGlyphBudget: 5400,
    auraGlyphBudget: 950,
    ambientDustCount: 90,
    atlasSize: 512,
  },
  high: {
    tier: 'high',
    maxDpr: 1.5,
    tulipCount: 5,
    leafCount: 6,
    solidGlyphBudget: 7400,
    auraGlyphBudget: 1250,
    ambientDustCount: 110,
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
 * Fast time-window governor thresholds for preventing lag and thermal throttling
 * on mobile and software GPUs.
 */
export const GOVERNOR_CONFIG = {
  warmupSeconds: 0.9,
  sampleWindowSeconds: 0.6,
  minComfortFps: 40,
  criticalFps: 28,
  fallbackDpr: 1.0,
  stage2Density: 0.68,
  stage3Density: 0.45,
  cooldownSeconds: 0.8,
};
