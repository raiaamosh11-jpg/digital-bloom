export const trailVertexShader = /* glsl */ `
uniform float uTime;
uniform float uReveal;
uniform float uGridSize;

attribute vec3 aOrigin;
attribute vec3 aVel;
attribute vec3 aColor;
attribute vec4 aMeta; // (glyphIndex, baseScale, birthTime, lifeDuration)
attribute float aSeed;

varying vec2 vAtlasUv;
varying vec3 vLitColor;
varying float vAlpha;

void main() {
  float glyphIndex = aMeta.x;
  float baseScale = aMeta.y;
  float birthTime = aMeta.z;
  float lifeDuration = aMeta.w;

  float age = uTime - birthTime;
  float ageNorm = clamp(age / max(0.001, lifeDuration), 0.0, 1.0);
  float alive = step(0.0, birthTime) * step(0.0, age) * step(age, lifeDuration);

  // Gentle drift + delicate curl turbulence as sparkles trail behind wings
  vec3 worldPos = aOrigin + aVel * age;
  worldPos.x += sin(uTime * 1.8 + aSeed * 18.85 + age * 2.2) * 0.022 * ageNorm;
  worldPos.y -= 0.028 * age * age;
  worldPos.z += cos(uTime * 1.6 + aSeed * 12.56 + age * 2.0) * 0.022 * ageNorm;

  // Smooth fade-in, lingering shimmer, gentle fade-out + brisk sparkle twinkle
  float envelope = sin(ageNorm * 3.14159265);
  float twinkle = 0.45 + 0.55 * sin(uTime * (6.5 + aSeed * 4.5) + aSeed * 42.0);
  float sparkleScale = baseScale * (0.65 + 0.55 * envelope) * (0.78 + 0.35 * twinkle) * alive;

  vec3 viewCenter = (viewMatrix * vec4(worldPos, 1.0)).xyz;
  float ang = aSeed * 6.28318 + age * (aSeed - 0.5) * 1.8;
  float c = cos(ang);
  float s = sin(ang);
  vec2 rotQuad = vec2(
    position.x * c - position.y * s,
    position.x * s + position.y * c
  );

  gl_Position = projectionMatrix * vec4(viewCenter + vec3(rotQuad * sparkleScale, 0.0), 1.0);

  // Per-vertex 8x8 atlas cell UV
  float cellIndex = floor(glyphIndex + 0.5);
  float col = mod(cellIndex, uGridSize);
  float row = floor(cellIndex / uGridSize);
  vec2 localUv = vec2(uv.x, 1.0 - uv.y);
  vec2 clampedUv = mix(vec2(0.05), vec2(0.95), localUv);
  vAtlasUv = (vec2(col, row) + clampedUv) / uGridSize;

  vec3 linearOut = max(aColor * (0.85 + 0.45 * twinkle), vec3(0.0001));
  vLitColor = pow(linearOut, vec3(0.4545));

  vAlpha = alive * envelope * (0.38 + 0.62 * twinkle) * uReveal;
}
`;

export const trailFragmentShader = /* glsl */ `
precision mediump float;

uniform sampler2D uAtlas;

varying vec2 vAtlasUv;
varying vec3 vLitColor;
varying float vAlpha;

void main() {
  vec4 tex = texture2D(uAtlas, vAtlasUv);
  float intensity = tex.r * 0.34 + tex.a * 1.0;
  gl_FragColor = vec4(vLitColor, intensity * vAlpha);
}
`;
