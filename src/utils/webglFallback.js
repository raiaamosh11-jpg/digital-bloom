/**
 * Checks whether WebGL2 or WebGL1 can be created safely.
 * Supports `?forceFallback=1` for deterministic fallback verification.
 */
export function isWebGLAvailable() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('forceFallback') === '1') {
    return false;
  }

  try {
    const testCanvas = document.createElement('canvas');
    const gl =
      testCanvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      testCanvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
      testCanvas.getContext('experimental-webgl');

    if (!gl) {
      return false;
    }

    const loseExt = gl.getExtension('WEBGL_lose_context');
    if (loseExt) {
      loseExt.loseContext();
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Hides the WebGL canvas and displays the pure-black typographic fallback.
 */
export function showWebGLFallback() {
  const canvas = document.getElementById('bloom-canvas');
  const fallback = document.getElementById('webgl-fallback');
  if (canvas) {
    canvas.style.display = 'none';
  }
  if (fallback) {
    fallback.hidden = false;
  }
}
