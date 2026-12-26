export const glyphVertexShader = /* glsl */ `
uniform float uReveal;
uniform float uIsAura;
uniform float uGridSize;

attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aTangent;
attribute vec3 aColor;
attribute vec4 aMeta; // (glyphIndex, baseScale, flowerId, partType)
attribute vec4 aAnim; // (assemblyDelay, randomSeed, scatterWeight, rimFactor)

varying vec2 vAtlasUv;
varying vec3 vLitColor;
varying float vAlpha;

void main() {
  float glyphIndex = aMeta.x;
  float baseScale = aMeta.y;
  float partType = aMeta.w;

  float seed = aAnim.y;
  float rimFactor = aAnim.w;
  float isAura = step(3.5, partType);

  vec4 worldBase = modelMatrix * vec4(aPos, 1.0);
  vec3 worldNormal = normalize(mat3(modelMatrix) * aNormal);
  vec3 worldTangent = normalize(mat3(modelMatrix) * aTangent);

  // Fast atan-free hybrid 3D-tangent billboard orientation
  vec3 viewCenter = (viewMatrix * worldBase).xyz;
  vec2 projTan = (mat3(viewMatrix) * worldTangent).xy;
  float projLen = length(projTan);
  vec2 tanUp = projLen > 0.08 ? (projTan / projLen) : vec2(0.0, 1.0);
  if (tanUp.y < 0.0) tanUp = -tanUp;
  float alignWeight = (partType > 0.5 && partType < 2.5) ? 0.72 : (partType < 0.5 ? 0.48 : 0.26);
  vec2 blendedUp = normalize(mix(vec2(0.0, 1.0), tanUp, alignWeight));
  vec2 blendedRight = vec2(blendedUp.y, -blendedUp.x);

  float extraAngle = (seed - 0.5) * (isAura > 0.5 ? 1.8 : 0.18);
  float c = cos(extraAngle);
  float s = sin(extraAngle);
  vec2 localSpin = vec2(
    position.x * c - position.y * s,
    position.x * s + position.y * c
  );
  vec2 rotatedQuad = blendedRight * localSpin.x + blendedUp * localSpin.y;

  vec3 viewNormal = normalize(mat3(viewMatrix) * worldNormal);
  float tiltDepth = clamp(dot(rotatedQuad, viewNormal.xy) * -0.45, -0.025, 0.025);
  vec3 offsetView = vec3(rotatedQuad * baseScale, tiltDepth * baseScale * 8.0);
  gl_Position = projectionMatrix * vec4(viewCenter + offsetView, 1.0);

  // Per-vertex atlas cell UV (eliminates mod/floor per pixel)
  float cellIndex = floor(glyphIndex + 0.5);
  float col = mod(cellIndex, uGridSize);
  float row = floor(cellIndex / uGridSize);
  vec2 localUv = vec2(uv.x, 1.0 - uv.y);
  vec2 clampedUv = mix(vec2(0.05), vec2(0.95), localUv);
  vAtlasUv = (vec2(col, row) + clampedUv) / uGridSize;

  // Per-vertex 3D lighting, quadratic Fresnel magenta rim & pure-black depth fade
  vec3 toCam = cameraPosition - worldBase.xyz;
  float camDist = length(toCam);
  vec3 viewDir = camDist > 0.0001 ? toCam / camDist : vec3(0.0, 0.0, 1.0);

  vec3 keyDir = vec3(0.405, 0.703, 0.586);
  vec3 fillDir = vec3(-0.707, -0.381, -0.598);

  float ndl = dot(worldNormal, keyDir);
  float keyLight = max(0.0, ndl);
  float backLight = max(0.0, -ndl) * 0.45;
  float fillLight = max(0.0, dot(worldNormal, fillDir));
  float ndv = clamp(1.0 - abs(dot(worldNormal, viewDir)), 0.0, 1.0);
  float fresnel = ndv * ndv;

  vec3 litColor;
  if (uIsAura < 0.5) {
    float shade = 0.52 + 0.62 * keyLight + 0.34 * backLight + 0.14 * fillLight;
    litColor = aColor * shade;
    vec3 rimTint = mix(vec3(0.95, 0.24, 0.52), vec3(1.0, 0.68, 0.86), rimFactor);
    litColor += rimTint * (fresnel * (0.28 + 0.40 * rimFactor));
  } else {
    litColor = aColor * (0.90 + 0.35 * fresnel);
  }

  float depthFade = smoothstep(10.8, 3.6, camDist);
  vec3 linearOut = max(litColor * mix(0.48, 1.0, depthFade), vec3(0.0001));
  vLitColor = pow(linearOut, vec3(0.4545));

  float baseAlpha = isAura > 0.5 ? 0.54 : 1.0;
  vAlpha = baseAlpha * uReveal;
}
`;
