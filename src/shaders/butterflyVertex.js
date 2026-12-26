export const butterflyVertexShader = /* glsl */ `
uniform float uTime;
uniform float uReveal;
uniform float uScatterPhase;
uniform vec3 uScatterOrigin;
uniform float uGridSize;
uniform float uIsAura;

// Explicit per-butterfly uniforms (100% WebGL1 GLSL ES 1.00 safe — zero dynamic array indexing)
uniform vec3 uB0Pos;
uniform vec3 uB0Right;
uniform vec3 uB0Up;
uniform vec3 uB0Forward;
uniform float uB0Flap;

uniform vec3 uB1Pos;
uniform vec3 uB1Right;
uniform vec3 uB1Up;
uniform vec3 uB1Forward;
uniform float uB1Flap;

uniform vec3 uB2Pos;
uniform vec3 uB2Right;
uniform vec3 uB2Up;
uniform vec3 uB2Forward;
uniform float uB2Flap;

attribute vec3 aLocalPos;
attribute vec3 aColor;
attribute vec4 aMeta; // (glyphIndex, baseScale, butterflyId, wingSide)
attribute vec4 aWing; // (isHind, spanRatio, seed, isAura)

varying vec2 vAtlasUv;
varying vec3 vLitColor;
varying float vAlpha;

float easeInOutQuint(float t) {
  if (t < 0.5) return 16.0 * t * t * t * t * t;
  float inv = 2.0 - 2.0 * t;
  return 1.0 - (inv * inv * inv * inv * inv) * 0.5;
}

void main() {
  float glyphIndex = aMeta.x;
  float baseScale = aMeta.y;
  float bId = aMeta.z;
  float wingSide = aMeta.w;

  float isHind = aWing.x;
  float spanRatio = aWing.y;
  float seed = aWing.z;

  vec3 bPos;
  vec3 bRight;
  vec3 bUp;
  vec3 bForward;
  float flap;

  if (bId < 0.5) {
    bPos = uB0Pos;
    bRight = uB0Right;
    bUp = uB0Up;
    bForward = uB0Forward;
    flap = uB0Flap;
  } else if (bId < 1.5) {
    bPos = uB1Pos;
    bRight = uB1Right;
    bUp = uB1Up;
    bForward = uB1Forward;
    flap = uB1Flap;
  } else {
    bPos = uB2Pos;
    bRight = uB2Right;
    bUp = uB2Up;
    bForward = uB2Forward;
    flap = uB2Flap;
  }

  // Hinge-rotate wings smoothly around body Z-axis with flexible silk wingtip lag
  vec3 p = aLocalPos;
  if (abs(wingSide) > 0.5) {
    float wingAngle = wingSide * (flap - isHind * 0.16 - 0.08 * spanRatio * spanRatio * flap);
    float cw = cos(wingAngle);
    float sw = sin(wingAngle);
    float rx = p.x * cw - p.y * sw;
    float ry = p.x * sw + p.y * cw;
    p.x = rx;
    p.y = ry;
  }

  // Transform butterfly-local coordinates into world space
  vec3 worldPos = bPos + bRight * p.x + bUp * p.y + bForward * p.z;

  // Gentle tap scatter shimmer when bouquet is tapped
  float scatterAlpha = 1.0;
  if (uScatterPhase > 0.001) {
    float lp = clamp(uScatterPhase, 0.0, 1.0);
    float env = lp < 0.34
      ? easeInOutQuint(lp / 0.34)
      : (lp < 0.44 ? 1.0 : easeInOutQuint(clamp((1.0 - lp) / 0.56, 0.0, 1.0)));
    vec3 delta = worldPos - uScatterOrigin;
    float dLen = length(delta);
    float proximity = smoothstep(2.2, 0.15, dLen);
    vec3 pushDir = dLen > 0.001 ? delta / dLen : bUp;
    worldPos += pushDir * (env * proximity * (0.08 + seed * 0.10));
    scatterAlpha = 1.0 - env * proximity * 0.15;
  }

  // Camera-facing glyph quad with subtle shimmer rotation
  vec3 viewCenter = (viewMatrix * vec4(worldPos, 1.0)).xyz;
  float ang = (seed - 0.5) * 0.28 + sin(uTime * 1.4 + seed * 12.566) * 0.06;
  float cq = cos(ang);
  float sq = sin(ang);
  vec2 rotQuad = vec2(
    position.x * cq - position.y * sq,
    position.x * sq + position.y * cq
  );
  gl_Position = projectionMatrix * vec4(viewCenter + vec3(rotQuad * baseScale, 0.0), 1.0);

  // Per-vertex atlas cell UV
  float cellIndex = floor(glyphIndex + 0.5);
  float col = mod(cellIndex, uGridSize);
  float row = floor(cellIndex / uGridSize);
  vec2 localUv = vec2(uv.x, 1.0 - uv.y);
  vec2 clampedUv = mix(vec2(0.05), vec2(0.95), localUv);
  vAtlasUv = (vec2(col, row) + clampedUv) / uGridSize;

  // Delicate luminous butterfly glow (restrained aura prevents white streak blowout)
  float shimmer = 0.88 + 0.14 * sin(uTime * 2.1 + seed * 18.85 + spanRatio * 2.4);
  float glowGain = uIsAura > 0.5 ? 0.95 : (0.92 + 0.24 * spanRatio);
  vec3 linearOut = max(aColor * shimmer * glowGain, vec3(0.0001));
  vLitColor = pow(linearOut, vec3(0.4545));

  float revealLocal = smoothstep(0.18 + bId * 0.10, 0.65 + bId * 0.10, uReveal);
  float baseAlpha = uIsAura > 0.5 ? 0.62 : 1.0;
  vAlpha = baseAlpha * revealLocal * scatterAlpha;
}
`;
