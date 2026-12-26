import * as THREE from 'three';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickGlyph(band, rng) {
  return band * 16 + Math.floor(rng() * 16);
}

/**
 * Forewing polar radius envelope across θ in [-0.16, +1.06] rad.
 * Sweeps forward to an elegant rounded apex around θ ≈ 0.70 with delicate margin scalloping.
 */
function forewingRadius(theta, sizeScale) {
  const t = THREE.MathUtils.clamp((theta + 0.16) / (1.06 + 0.16), 0, 1);
  const apexBell = Math.exp(-Math.pow((theta - 0.70) / 0.44, 2));
  const broadShoulder = Math.exp(-Math.pow((theta - 0.22) / 0.52, 2)) * 0.52;
  const cornerRound = Math.pow(Math.sin(t * Math.PI), 0.34);
  const scallop = 1.0 + 0.035 * Math.sin(theta * 14.0);
  return sizeScale * (0.045 + 0.175 * (apexBell * 0.85 + broadShoulder * 0.48) * cornerRound) * scallop;
}

/**
 * Hindwing polar radius envelope across θ in [-1.28, -0.26] rad.
 * Clear notch separates hindwing from forewing; delicate swallowtail lobe near θ = -0.94.
 */
function hindwingRadius(theta, sizeScale) {
  const t = THREE.MathUtils.clamp((theta + 1.28) / (1.28 - 0.26), 0, 1);
  const body = Math.sin(t * Math.PI);
  const lobe = Math.exp(-Math.pow((theta + 0.94) / 0.13, 2)) * 0.034;
  const scallop = 1.0 + 0.040 * Math.sin(theta * 16.0);
  return sizeScale * (0.038 + 0.118 * Math.pow(body, 0.48) + lobe) * scallop;
}

function packButterflyItems(items) {
  const count = items.length;
  const aLocalPos = new Float32Array(count * 3);
  const aColor = new Float32Array(count * 3);
  const aMeta = new Float32Array(count * 4); // (glyphIndex, baseScale, butterflyId, wingSide)
  const aWing = new Float32Array(count * 4); // (isHind, spanRatio, seed, isAura)

  for (let i = 0; i < count; i += 1) {
    const it = items[i];
    const i3 = i * 3;
    const i4 = i * 4;

    aLocalPos[i3] = it.x;
    aLocalPos[i3 + 1] = it.y;
    aLocalPos[i3 + 2] = it.z;

    aColor[i3] = it.r;
    aColor[i3 + 1] = it.g;
    aColor[i3 + 2] = it.b;

    aMeta[i4] = it.glyphIndex;
    aMeta[i4 + 1] = it.scale;
    aMeta[i4 + 2] = it.butterflyId;
    aMeta[i4 + 3] = it.wingSide;

    aWing[i4] = it.isHind;
    aWing[i4 + 1] = it.spanRatio;
    aWing[i4 + 2] = it.seed;
    aWing[i4 + 3] = it.isAura;
  }

  return { count, aLocalPos, aColor, aMeta, aWing };
}

/**
 * Constructs 3 delicate 3D typographic character butterflies with 4 swept/swallowtail
 * wings, wing veins, filigree interior, slender spine body, curved antennae, and soft aura halos.
 */
export function buildButterfliesData(butterflyCount = 3) {
  const rng = mulberry32(20261227);
  const solid = [];
  const aura = [];

  const sizeScales = [1.42, 1.24, 1.12];

  const cRootRose = new THREE.Color('#a81d49');
  const cMidPink = new THREE.Color('#eb6896');
  const cSoftPink = new THREE.Color('#f59ec0');
  const cEdgeBlush = new THREE.Color('#fde2ee');
  const cEdgeTint = new THREE.Color('#f8b6d2');
  const cBodyPink = new THREE.Color('#f4bdd4');
  const cAuraGlow = new THREE.Color('#f7a2c8');
  const cAuraTip = new THREE.Color('#ffe0ee');

  const tmp = new THREE.Color();

  for (let b = 0; b < butterflyCount; b += 1) {
    const s = sizeScales[b % sizeScales.length];
    const maxForeR = 0.22 * s;
    const maxHindR = 0.16 * s;

    // --- 1. Left & Right Forewings + Hindwings ---
    for (let side = -1; side <= 1; side += 2) {
      // Forewing outline pass (~28 micro-glyphs)
      const foreOutline = 28;
      for (let i = 0; i < foreOutline; i += 1) {
        const frac = i / (foreOutline - 1);
        const theta = THREE.MathUtils.lerp(-0.16, 1.06, frac);
        const r = forewingRadius(theta, s);
        const spanRatio = Math.min(1, r / maxForeR);
        const x = side * (0.008 * s + Math.cos(theta) * r);
        const z = 0.022 * s + Math.sin(theta) * r;
        const y = 0.014 * s * Math.sin(Math.PI * 0.92);

        tmp.copy(cEdgeTint).lerp(cEdgeBlush, 0.35 + 0.65 * Math.sin(frac * Math.PI));
        const band = rng() < 0.45 ? 3 : rng() < 0.78 ? 2 : 0;
        solid.push({
          x, y, z,
          r: tmp.r, g: tmp.g, b: tmp.b,
          glyphIndex: pickGlyph(band, rng),
          scale: (0.022 + rng() * 0.008) * s,
          butterflyId: b,
          wingSide: side,
          isHind: 0,
          spanRatio,
          seed: rng(),
          isAura: 0,
        });

        // Soft aura along forewing margins & wingtips
        if (i % 2 === 0 || (theta > 0.42 && theta < 0.92)) {
          tmp.copy(cAuraGlow).lerp(cAuraTip, spanRatio * 0.75);
          aura.push({
            x: x + side * (rng() * 0.012),
            y: y + 0.004,
            z: z + (rng() - 0.5) * 0.012,
            r: tmp.r, g: tmp.g, b: tmp.b,
            glyphIndex: pickGlyph(3, rng),
            scale: (0.060 + rng() * 0.026) * s,
            butterflyId: b,
            wingSide: side,
            isHind: 0,
            spanRatio,
            seed: rng(),
            isAura: 1,
          });
        }
      }

      // Forewing interior veins (4 veins) & staggered filigree arcs (4 arcs) (~44 micro-glyphs)
      const foreVeinCount = 4;
      for (let v = 0; v < foreVeinCount; v += 1) {
        const thetaBase = THREE.MathUtils.lerp(0.0, 0.88, v / (foreVeinCount - 1));
        const steps = 6;
        for (let k = 1; k <= steps; k += 1) {
          const rf = k / (steps + 1);
          const theta = thetaBase + Math.sin(rf * Math.PI) * 0.06;
          const r = forewingRadius(theta, s) * rf;
          const spanRatio = Math.min(1, r / maxForeR);
          const x = side * (0.008 * s + Math.cos(theta) * r);
          const z = 0.022 * s + Math.sin(theta) * r;
          const y = 0.014 * s * Math.sin(rf * Math.PI);

          tmp.copy(cRootRose).lerp(cMidPink, Math.min(1, rf * 1.15));
          if (rf > 0.55) tmp.lerp(cSoftPink, (rf - 0.55) / 0.45);
          solid.push({
            x, y, z,
            r: tmp.r, g: tmp.g, b: tmp.b,
            glyphIndex: pickGlyph(rf < 0.45 ? 1 : 0, rng),
            scale: (0.021 + 0.008 * rf) * s,
            butterflyId: b,
            wingSide: side,
            isHind: 0,
            spanRatio,
            seed: rng(),
            isAura: 0,
          });
        }
      }
      for (let a = 0; a < 4; a += 1) {
        const rf = 0.34 + a * 0.16;
        const pts = 5;
        for (let k = 0; k < pts; k += 1) {
          const frac = (k + 0.5 + (a % 2) * 0.35) / pts;
          const theta = THREE.MathUtils.lerp(-0.04, 0.96, THREE.MathUtils.clamp(frac, 0.05, 0.95));
          const r = forewingRadius(theta, s) * rf;
          const spanRatio = Math.min(1, r / maxForeR);
          const x = side * (0.008 * s + Math.cos(theta) * r);
          const z = 0.022 * s + Math.sin(theta) * r;
          const y = 0.014 * s * Math.sin(rf * Math.PI);

          tmp.copy(cRootRose).lerp(cMidPink, Math.min(1, rf * 1.1));
          tmp.lerp(cSoftPink, rf * 0.55);
          solid.push({
            x, y, z,
            r: tmp.r, g: tmp.g, b: tmp.b,
            glyphIndex: pickGlyph(rng() < 0.38 ? 2 : 0, rng),
            scale: (0.022 + rng() * 0.007) * s,
            butterflyId: b,
            wingSide: side,
            isHind: 0,
            spanRatio,
            seed: rng(),
            isAura: 0,
          });

          if (a >= 1 && k % 2 === 0) {
            aura.push({
              x, y: y + 0.003, z,
              r: cAuraGlow.r, g: cAuraGlow.g, b: cAuraGlow.b,
              glyphIndex: pickGlyph(3, rng),
              scale: (0.056 + rng() * 0.022) * s,
              butterflyId: b,
              wingSide: side,
              isHind: 0,
              spanRatio,
              seed: rng(),
              isAura: 1,
            });
          }
        }
      }

      // Hindwing outline pass (~22 micro-glyphs)
      const hindOutline = 22;
      for (let i = 0; i < hindOutline; i += 1) {
        const frac = i / (hindOutline - 1);
        const theta = THREE.MathUtils.lerp(-1.28, -0.26, frac);
        const r = hindwingRadius(theta, s);
        const spanRatio = Math.min(1, r / maxHindR);
        const x = side * (0.006 * s + Math.cos(theta) * r);
        const z = -0.016 * s + Math.sin(theta) * r;
        const y = -0.004 * s + 0.009 * s * Math.sin(Math.PI * 0.88);

        tmp.copy(cEdgeTint).lerp(cEdgeBlush, 0.28 + 0.65 * Math.sin(frac * Math.PI));
        solid.push({
          x, y, z,
          r: tmp.r, g: tmp.g, b: tmp.b,
          glyphIndex: pickGlyph(rng() < 0.5 ? 3 : 2, rng),
          scale: (0.020 + rng() * 0.007) * s,
          butterflyId: b,
          wingSide: side,
          isHind: 1,
          spanRatio,
          seed: rng(),
          isAura: 0,
        });

        // Trailing swallowtail & margin aura
        if (i % 2 === 0 || Math.abs(theta + 0.94) < 0.16) {
          const trail = Math.abs(theta + 0.94) < 0.16 ? -0.020 * s : 0.0;
          tmp.copy(cAuraGlow).lerp(cAuraTip, 0.35 + spanRatio * 0.45);
          aura.push({
            x: x + side * (rng() - 0.3) * 0.012,
            y,
            z: z + trail - rng() * 0.018 * s,
            r: tmp.r, g: tmp.g, b: tmp.b,
            glyphIndex: pickGlyph(3, rng),
            scale: (0.055 + rng() * 0.024) * s,
            butterflyId: b,
            wingSide: side,
            isHind: 1,
            spanRatio,
            seed: rng(),
            isAura: 1,
          });
        }
      }

      // Hindwing interior filigree (~28 micro-glyphs)
      for (let row = 0; row < 4; row += 1) {
        const rf = 0.26 + row * 0.18;
        const count = 7;
        for (let k = 0; k < count; k += 1) {
          const frac = (k + 0.5 + (row % 2) * 0.3) / count;
          const theta = THREE.MathUtils.lerp(-1.20, -0.32, THREE.MathUtils.clamp(frac, 0.04, 0.96));
          const r = hindwingRadius(theta, s) * rf;
          const spanRatio = Math.min(1, r / maxHindR);
          const x = side * (0.006 * s + Math.cos(theta) * r);
          const z = -0.016 * s + Math.sin(theta) * r;
          const y = -0.004 * s + 0.009 * s * Math.sin(rf * Math.PI);

          tmp.copy(cRootRose).lerp(cMidPink, Math.min(1, rf * 1.1));
          tmp.lerp(cSoftPink, rf * 0.45);
          solid.push({
            x, y, z,
            r: tmp.r, g: tmp.g, b: tmp.b,
            glyphIndex: pickGlyph(rng() < 0.4 ? 1 : 0, rng),
            scale: (0.020 + 0.007 * rf) * s,
            butterflyId: b,
            wingSide: side,
            isHind: 1,
            spanRatio,
            seed: rng(),
            isAura: 0,
          });

          if (row >= 2 && k % 3 === 0) {
            aura.push({
              x, y, z: z - 0.010 * s,
              r: cAuraGlow.r, g: cAuraGlow.g, b: cAuraGlow.b,
              glyphIndex: pickGlyph(3, rng),
              scale: (0.056 + rng() * 0.020) * s,
              butterflyId: b,
              wingSide: side,
              isHind: 1,
              spanRatio,
              seed: rng(),
              isAura: 1,
            });
          }
        }
      }
    }

    // --- 2. Slender Typographic Body Spine (14 aligned glyphs) ---
    const spineIndices = [54, 54, 20, 23, 20, 23, 54, 58, 20, 58, 54, 48, 48, 48]; // |, i, l, ∶, ·
    for (let i = 0; i < 14; i += 1) {
      const t = i / 13;
      const z = THREE.MathUtils.lerp(-0.095, 0.068, t) * s;
      const y = (Math.sin(t * Math.PI) * 0.006 - (1 - t) * 0.008) * s;
      const isHead = i >= 11;
      solid.push({
        x: 0,
        y,
        z,
        r: isHead ? cEdgeBlush.r : cBodyPink.r,
        g: isHead ? cEdgeBlush.g : cBodyPink.g,
        b: isHead ? cEdgeBlush.b : cBodyPink.b,
        glyphIndex: spineIndices[i],
        scale: (isHead ? 0.028 : 0.024) * s,
        butterflyId: b,
        wingSide: 0,
        isHind: 0,
        spanRatio: 0,
        seed: rng(),
        isAura: 0,
      });
    }

    // --- 3. Two Curved 5-Glyph Filament Antennae ---
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 1; k <= 5; k += 1) {
        const t = k / 5;
        const x = side * (0.006 + 0.046 * Math.pow(t, 1.35)) * s;
        const y = (0.006 + 0.028 * Math.sin(t * Math.PI * 0.65)) * s;
        const z = (0.068 + 0.070 * t) * s;
        solid.push({
          x, y, z,
          r: cEdgeBlush.r, g: cEdgeBlush.g, b: cEdgeBlush.b,
          glyphIndex: k === 5 ? 48 : 54,
          scale: (k === 5 ? 0.022 : 0.018) * s,
          butterflyId: b,
          wingSide: 0,
          isHind: 0,
          spanRatio: 0,
          seed: rng(),
          isAura: 0,
        });
      }
    }

    // --- 4. Delicate Trailing Sparkle Aura Behind Butterfly Body ---
    for (let k = 0; k < 14; k += 1) {
      const t = (k + 1) / 14;
      aura.push({
        x: (rng() - 0.5) * 0.08 * s,
        y: (rng() - 0.5) * 0.04 * s,
        z: -(0.08 + t * 0.14) * s,
        r: cAuraGlow.r, g: cAuraGlow.g, b: cAuraGlow.b,
        glyphIndex: pickGlyph(3, rng),
        scale: (0.055 + rng() * 0.030) * s * (1.0 - t * 0.35),
        butterflyId: b,
        wingSide: 0,
        isHind: 1,
        spanRatio: 0.25,
        seed: rng(),
        isAura: 1,
      });
    }
  }

  return {
    solid: packButterflyItems(solid),
    aura: packButterflyItems(aura),
  };
}
