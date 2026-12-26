export const glyphVertexShader = /* glsl */ `
uniform float uTime;
uniform float uReveal;
uniform float uScatterPhase;
uniform vec3 uScatterOrigin;
uniform float uIsAura;
uniform float uGridSize;

attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aTangent;
attribute vec3 aColor;
attribute vec4 aMeta; // (glyphIndex, baseScale, flowerId, partType)
attribute vec4 aAnim; // (revealDelay, randomSeed, scatterWeight, rimFactor)

varying vec2 vAtlasUv;
varying vec3 vLitColor;
varying float vAlpha;

float easeInOutQuint(float t) {
  if (t < 0.5) {
    return 16.0 * t * t * t * t * t;
  }
  float inv = 2.0 - 2.0 * t;
  return 1.0 - (inv * inv * inv * inv * inv) * 0.5;
}

void main() {
  float glyphIndex = aMeta.x;
  float baseScale = aMeta.y;
  float flowerId = aMeta.z;
  float partType = aMeta.w;

  float delay = aAnim.x;
  float seed = aAnim.y;
  float scatterWeight = aAnim.z;
  float rimFactor = aAnim.w;
  float isAura = step(3.5, partType);

  // 1. Gentle vertical opening emergence from pure #000000 black
  float revealLocal = 1.0;
  float revealLift = 0.0;
  if (uReveal < 0.999) {
    revealLocal = smoothstep(delay * 0.45, delay * 0.45 + 0.55, uReveal);
    revealLift = -0.08 * (1.0 - revealLocal);
  }

  // 2. Slow, poised botanical motion (unified flower sway + leaf arch + petal breath)
  float hFactor = clamp((aPos.y + 2.02) / 3.4, 0.0, 1.2);
  float isLeaf = step(9.5, flowerId);
  float swayPhase = uTime * 0.48 + flowerId * 2.1;
  float swayAmp = mix(0.032, 0.026, isLeaf) * (hFactor * hFactor);

  vec3 localOffset = vec3(
    sin(swayPhase) * swayAmp + sin(uTime * 0.27 + flowerId * 1.3) * 0.008 * hFactor,
    revealLift + cos(uTime * 0.39 + flowerId * 1.7) * 0.006 * hFactor,
    cos(swayPhase * 0.86) * swayAmp * 0.82
  );

  // Gentle petal breathing along surface normal
  if (partType < 0.5 || isAura > 0.5) {
    float breath = sin(uTime * 0.62 + flowerId * 1.9 + aPos.y * 0.7) * 0.010 * rimFactor;
    localOffset += aNormal * breath;
  }

  // Subtle individual character drift along botanical tangent
  float microDrift = sin(uTime * 0.85 + seed * 12.56637) * 0.0035;
  localOffset += aTangent * microDrift;

  vec3 localPos = aPos + localOffset;
  vec4 worldBase = modelMatrix * vec4(localPos, 1.0);
  vec3 worldNormal = normalize(mat3(modelMatrix) * aNormal);
  vec3 worldTangent = normalize(mat3(modelMatrix) * aTangent);

  // 3. Controlled subtle scatter & smooth quintic reconstruction on tap
  float scatterSpin = 0.0;
  float scatterAlpha = 1.0;
  if (uScatterPhase > 0.001) {
    float dist = length(worldBase.xyz - uScatterOrigin);
    float waveDelay = clamp(dist * 0.085, 0.0, 0.20);
    float lp = clamp((uScatterPhase - waveDelay) / (1.0 - waveDelay), 0.0, 1.0);

    // Quick soft lift to peak (~0.34), weightless pause, silky quintic reconstruction
    float env;
    if (lp < 0.34) {
      env = easeInOutQuint(lp / 0.34);
    } else if (lp < 0.44) {
      env = 1.0;
    } else {
      env = easeInOutQuint(clamp((1.0 - lp) / 0.56, 0.0, 1.0));
    }

    vec3 outDir = normalize(worldNormal + vec3(0.0, 0.24, 0.0) + (worldBase.xyz - uScatterOrigin) * 0.26);
    vec3 helix = vec3(-outDir.z, 0.34, outDir.x);
    float maxDisp = (0.14 + seed * 0.15) * scatterWeight;
    vec3 disp = (outDir * 0.72 + helix * (0.28 * sin(seed * 6.28318 + lp * 2.4))) * maxDisp;

    worldBase.xyz += disp * env;
    scatterSpin = env * (seed - 0.5) * 1.4;
    scatterAlpha = 1.0 - env * (isAura > 0.5 ? 0.28 : 0.08);
  }

  // 4. Fast atan-free hybrid 3D-tangent billboard orientation
  vec3 viewCenter = (viewMatrix * worldBase).xyz;
  vec2 projTan = (mat3(viewMatrix) * worldTangent).xy;
  float projLen = length(projTan);
  vec2 tanUp = projLen > 0.08 ? (projTan / projLen) : vec2(0.0, 1.0);
  if (tanUp.y < 0.0) tanUp = -tanUp;
  float alignWeight = (partType > 0.5 && partType < 2.5) ? 0.78 : (partType < 0.5 ? 0.54 : 0.28);
  vec2 blendedUp = normalize(mix(vec2(0.0, 1.0), tanUp, alignWeight));
  vec2 blendedRight = vec2(blendedUp.y, -blendedUp.x);

  float microOsc = sin(uTime * 0.68 + seed * 18.8495) * 0.045;
  float extraAngle = (seed - 0.5) * (isAura > 0.5 ? 0.85 : 0.14) + microOsc + scatterSpin;
  float c = cos(extraAngle);
  float s = sin(extraAngle);
  vec2 localSpin = vec2(
    position.x * c - position.y * s,
    position.x * s + position.y * c
  );
  vec2 rotatedQuad = blendedRight * localSpin.x + blendedUp * localSpin.y;

  vec3 viewNormal = normalize(mat3(viewMatrix) * worldNormal);
  float tiltDepth = clamp(dot(rotatedQuad, viewNormal.xy) * -0.42, -0.022, 0.022);
  vec3 offsetView = vec3(rotatedQuad * baseScale, tiltDepth * baseScale * 7.5);
  gl_Position = projectionMatrix * vec4(viewCenter + offsetView, 1.0);

  // 5. Per-vertex atlas cell UV
  float cellIndex = floor(glyphIndex + 0.5);
  float col = mod(cellIndex, uGridSize);
  float row = floor(cellIndex / uGridSize);
  vec2 localUv = vec2(uv.x, 1.0 - uv.y);
  vec2 clampedUv = mix(vec2(0.05), vec2(0.95), localUv);
  vAtlasUv = (vec2(col, row) + clampedUv) / uGridSize;

  // 6. Delicate studio illumination: soft key, warm crimson translucency, restrained rim
  vec3 toCam = cameraPosition - worldBase.xyz;
  float camDist = length(toCam);
  vec3 viewDir = camDist > 0.0001 ? toCam / camDist : vec3(0.0, 0.0, 1.0);

  vec3 keyDir = vec3(0.405, 0.703, 0.586);
  vec3 fillDir = vec3(-0.707, -0.381, -0.598);

  float ndl = dot(worldNormal, keyDir);
  float keyLight = max(0.0, ndl);
  float backLight = max(0.0, -ndl) * 0.42;
  float fillLight = max(0.0, dot(worldNormal, fillDir));
  float ndv = clamp(1.0 - abs(dot(worldNormal, viewDir)), 0.0, 1.0);
  float fresnel = ndv * ndv;

  vec3 litColor;
  if (uIsAura < 0.5) {
    float shade = 0.58 + 0.64 * keyLight + 0.34 * backLight + 0.16 * fillLight;
    litColor = aColor * shade;
    // Restrained delicate rose-to-pale-pink grazing rim on petals; subtle emerald lift on leaves/stems
    vec3 petalRim = mix(vec3(0.76, 0.20, 0.40), vec3(0.98, 0.78, 0.87), rimFactor);
    vec3 leafRim = vec3(0.24, 0.54, 0.38);
    vec3 rimTint = (partType > 0.5 && partType < 2.5) ? leafRim : petalRim;
    litColor += rimTint * (fresnel * (0.22 + 0.30 * rimFactor));
  } else {
    float glowPulse = 0.88 + 0.12 * sin(uTime * 0.9 + seed * 12.566);
    litColor = aColor * (0.90 + 0.28 * fresnel) * glowPulse;
  }

  float depthFade = smoothstep(11.0, 4.2, camDist);
  vec3 linearOut = max(litColor * mix(0.44, 1.0, depthFade), vec3(0.0001));
  vLitColor = pow(linearOut, vec3(0.4545));

  float baseAlpha = isAura > 0.5 ? 0.65 : 1.0;
  vAlpha = baseAlpha * revealLocal * scatterAlpha;
}
`;
