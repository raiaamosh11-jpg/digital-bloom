import * as THREE from 'three';
import {
  evaluateLeafPoint,
  evaluateLeafWidthFactor,
  evaluatePetalHalfAngle,
  evaluatePetalPoint,
  sampleTulipStamens,
} from './TulipMathematics.js';

/**
 * Deterministic PRNG for repeatable, handcrafted studio composition.
 */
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

/**
 * Packs botanical instances into tightly aligned GPU attribute buffers
 * with a deterministic Fisher-Yates shuffle so runtime density scaling
 * thins every petal, stem, and leaf uniformly with zero holes.
 */
function packInstances(items, rng) {
  const count = items.length;
  for (let i = count - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }

  const aPos = new Float32Array(count * 3);
  const aNormal = new Float32Array(count * 3);
  const aTangent = new Float32Array(count * 3);
  const aColor = new Float32Array(count * 3);
  const aMeta = new Float32Array(count * 4);
  const aAnim = new Float32Array(count * 4);

  for (let i = 0; i < count; i += 1) {
    const it = items[i];
    const i3 = i * 3;
    const i4 = i * 4;

    aPos[i3] = it.px;
    aPos[i3 + 1] = it.py;
    aPos[i3 + 2] = it.pz;

    aNormal[i3] = it.nx;
    aNormal[i3 + 1] = it.ny;
    aNormal[i3 + 2] = it.nz;

    aTangent[i3] = it.tx;
    aTangent[i3 + 1] = it.ty;
    aTangent[i3 + 2] = it.tz;

    aColor[i3] = it.cr;
    aColor[i3 + 1] = it.cg;
    aColor[i3 + 2] = it.cb;

    aMeta[i4] = it.glyphIndex;
    aMeta[i4 + 1] = it.scale;
    aMeta[i4 + 2] = it.flowerId;
    aMeta[i4 + 3] = it.partType;

    aAnim[i4] = it.delay;
    aAnim[i4 + 1] = it.seed;
    aAnim[i4 + 2] = it.scatterWeight;
    aAnim[i4 + 3] = it.rimFactor;
  }

  return {
    count,
    aPos,
    aNormal,
    aTangent,
    aColor,
    aMeta,
    aAnim,
  };
}

function pickGlyphIndex(band, rng) {
  return band * 16 + Math.floor(rng() * 16);
}

/**
 * Three-flower Ikebana composition (Shin, Soe, Hikae) forming an asymmetric
 * 3D triangle with unmistakable separation throughout all 360° of rotation.
 */
function createTulipConfigs() {
  return [
    {
      // Tall center-back crown tulip (Shin) reaching y ≈ +1.99
      id: 0,
      p0: new THREE.Vector3(-0.10, -2.02, -0.06),
      p1: new THREE.Vector3(-0.02, -1.08, -0.04),
      p2: new THREE.Vector3(0.02, 0.05, -0.06),
      p3: new THREE.Vector3(0.04, 1.04, -0.08),
      height: 0.96,
      maxR: 0.34,
      openness: 0.44,
    },
    {
      // Mid-height left-forward arching tulip (Soe) reaching y ≈ +1.37
      id: 1,
      p0: new THREE.Vector3(0.20, -1.98, -0.14),
      p1: new THREE.Vector3(-0.07, -1.08, 0.05),
      p2: new THREE.Vector3(-0.34, -0.16, 0.18),
      p3: new THREE.Vector3(-0.56, 0.52, 0.26),
      height: 0.90,
      maxR: 0.32,
      openness: 0.52,
    },
    {
      // Lower right-side sculpted tulip (Hikae) reaching y ≈ +1.03
      id: 2,
      p0: new THREE.Vector3(-0.18, -1.95, 0.15),
      p1: new THREE.Vector3(0.08, -1.10, -0.03),
      p2: new THREE.Vector3(0.35, -0.34, -0.14),
      p3: new THREE.Vector3(0.58, 0.22, -0.22),
      height: 0.86,
      maxR: 0.31,
      openness: 0.38,
    },
  ];
}

/**
 * Generates the sculptural body glyph dataset (staggered botanical lattice,
 * dedicated razor-sharp petal contours, continuous helical stems, 5 sweeping leaves)
 * and the delicate cluster-glow aura dataset (restricted to brightest upper crests).
 */
export function buildBouquetData(profile) {
  const rng = mulberry32(20261226);
  const tulipConfigs = createTulipConfigs();

  const solidItems = [];
  const auraItems = [];

  const solidBudget = profile.solidGlyphBudget;
  const auraBudget = profile.auraGlyphBudget;

  // Refined delicate studio palette (stored in linear space by Three.js r188)
  const cDeepCrimson = new THREE.Color('#5a0821');
  const cMidCrimson = new THREE.Color('#9c173d');
  const cDeepRose = new THREE.Color('#cc2d60');
  const cLuminousPink = new THREE.Color('#ec6996');
  const cSoftPink = new THREE.Color('#f59bbd');
  const cPaleHighlight = new THREE.Color('#fcd8e6');

  const cStamenFilament = new THREE.Color('#c74470');
  const cStamenTip = new THREE.Color('#f9cfe0');

  // Pure botanical greens (continuous muted emerald reading crisply against #000000)
  const cStemDark = new THREE.Color('#113322');
  const cStemMid = new THREE.Color('#2c7453');
  const cStemUpper = new THREE.Color('#42916c');
  const cLeafDark = new THREE.Color('#0f2e1f');
  const cLeafDeep = new THREE.Color('#1b4a34');
  const cLeafEmerald = new THREE.Color('#2a6c4e');
  const cLeafSageEdge = new THREE.Color('#5a9f7d');

  const tempColor = new THREE.Color();
  const upAxis = new THREE.Vector3(0, 1, 0);

  // Per-part budgets: 66% petals, 4% stamens, 12% stems, 18% sweeping leaves
  const petalSolidTotal = Math.floor(solidBudget * 0.66);
  const stamenSolidTotal = Math.floor(solidBudget * 0.04);
  const stemSolidTotal = Math.floor(solidBudget * 0.12);
  const leafSolidTotal = solidBudget - petalSolidTotal - stamenSolidTotal - stemSolidTotal;

  const petalsPerTulip = Math.floor(petalSolidTotal / tulipConfigs.length);
  const stamensPerTulip = Math.floor(stamenSolidTotal / tulipConfigs.length);
  const stemsPerTulip = Math.floor(stemSolidTotal / tulipConfigs.length);
  const auraPerTulip = Math.floor(auraBudget / tulipConfigs.length);

  // Gentle adaptive scale boost on low tier so silhouettes stay cohesive
  const densityScaleBoost = THREE.MathUtils.clamp(
    Math.sqrt(5600 / Math.max(2600, solidBudget)),
    0.92,
    1.18
  );

  for (let ti = 0; ti < tulipConfigs.length; ti += 1) {
    const cfg = tulipConfigs[ti];
    const stemCurve = new THREE.CatmullRomCurve3([cfg.p0, cfg.p1, cfg.p2, cfg.p3]);

    // Exact stem-to-blossom receptacle alignment
    const receptacle = stemCurve.getPoint(1.0);
    const stemTopTangent = stemCurve.getTangent(1.0).normalize();
    const blossomQuat = new THREE.Quaternion().setFromUnitVectors(upAxis, stemTopTangent);
    const hueShift = (ti - 1) * 0.012;

    // --- 1. Continuous Staggered Helical Cylindrical Stems ---
    const stemCols = 3;
    const stemRings = Math.max(54, Math.round(stemsPerTulip / stemCols));
    for (let ring = 0; ring < stemRings; ring += 1) {
      const t = (ring + 0.35) / stemRings;
      const center = stemCurve.getPoint(t);
      const tang = stemCurve.getTangent(t).normalize();

      const helper = Math.abs(tang.y) < 0.9 ? upAxis : new THREE.Vector3(1, 0, 0);
      const binorm = new THREE.Vector3().crossVectors(tang, helper).normalize();
      const norm = new THREE.Vector3().crossVectors(binorm, tang).normalize();
      const baseAngleOffset = (ring % 2) * (Math.PI / stemCols) + t * 1.6;
      const r = THREE.MathUtils.lerp(0.026, 0.036, t);

      for (let cIdx = 0; cIdx < stemCols; cIdx += 1) {
        const theta = baseAngleOffset + (cIdx / stemCols) * Math.PI * 2 + (rng() - 0.5) * 0.12;
        const radialDir = norm
          .clone()
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(binorm, Math.sin(theta))
          .normalize();
        const pos = center.clone().addScaledVector(radialDir, r);

        tempColor.copy(cStemDark).lerp(cStemMid, 0.30 + 0.55 * t);
        if (t > 0.62) {
          tempColor.lerp(cStemUpper, ((t - 0.62) / 0.38) * 0.60);
        }
        tempColor.multiplyScalar(0.80 + 0.30 * rng());

        const useMath = rng() < 0.16;
        solidItems.push({
          px: pos.x,
          py: pos.y,
          pz: pos.z,
          nx: radialDir.x,
          ny: radialDir.y,
          nz: radialDir.z,
          tx: tang.x,
          ty: tang.y,
          tz: tang.z,
          cr: tempColor.r,
          cg: tempColor.g,
          cb: tempColor.b,
          glyphIndex: pickGlyphIndex(useMath ? 2 : 1, rng),
          scale: (0.052 + rng() * 0.012) * densityScaleBoost,
          flowerId: cfg.id,
          partType: 1.0,
          delay: 0.06 + (1.0 - t) * 0.24,
          seed: rng(),
          scatterWeight: 0.30 + t * 0.35,
          rimFactor: 0.16 + t * 0.18,
        });
      }
    }

    // --- 2. Structured Inner Stamens & 3-Lobed Pistil ---
    const stamenPts = sampleTulipStamens(
      { height: cfg.height, openness: cfg.openness },
      rng,
      stamensPerTulip
    );
    for (let i = 0; i < stamenPts.length; i += 1) {
      const st = stamenPts[i];
      const wPos = st.position.clone().applyQuaternion(blossomQuat).add(receptacle);
      const wNorm = st.normal.clone().applyQuaternion(blossomQuat).normalize();
      const wTang = st.tangent.clone().applyQuaternion(blossomQuat).normalize();

      tempColor.copy(st.isAnther ? cStamenTip : cStamenFilament);
      tempColor.multiplyScalar(0.84 + 0.24 * rng());

      solidItems.push({
        px: wPos.x,
        py: wPos.y,
        pz: wPos.z,
        nx: wNorm.x,
        ny: wNorm.y,
        nz: wNorm.z,
        tx: wTang.x,
        ty: wTang.y,
        tz: wTang.z,
        cr: tempColor.r,
        cg: tempColor.g,
        cb: tempColor.b,
        glyphIndex: pickGlyphIndex(st.isAnther ? 3 : 2, rng),
        scale: (st.isAnther ? 0.046 + rng() * 0.010 : 0.038 + rng() * 0.008) * densityScaleBoost,
        flowerId: cfg.id,
        partType: 3.0,
        delay: 0.28 + rng() * 0.16,
        seed: rng(),
        scatterWeight: 0.88 + rng() * 0.28,
        rimFactor: st.isAnther ? 0.85 : 0.45,
      });

      // Subtle glow ONLY on brightest anther tips
      if (st.isAnther && rng() < 0.45) {
        auraItems.push({
          px: wPos.x,
          py: wPos.y,
          pz: wPos.z,
          nx: wNorm.x,
          ny: wNorm.y,
          nz: wNorm.z,
          tx: wTang.x,
          ty: wTang.y,
          tz: wTang.z,
          cr: cPaleHighlight.r,
          cg: cPaleHighlight.g,
          cb: cPaleHighlight.b,
          glyphIndex: pickGlyphIndex(3, rng),
          scale: 0.052 * densityScaleBoost,
          flowerId: cfg.id,
          partType: 4.0,
          delay: 0.36 + rng() * 0.18,
          seed: rng(),
          scatterWeight: 1.05,
          rimFactor: 1.0,
        });
      }
    }

    // --- 3. Sculpted 6-Tepal Tulip Corolla (Staggered Botanical Lattice + Contour Pass) ---
    const rotBase = 0.22 + ti * 0.85;
    const petalsPerFlower = 6;
    const ptsPerPetal = Math.floor(petalsPerTulip / petalsPerFlower);
    const auraPerPetal = Math.floor(auraPerTulip / petalsPerFlower);

    for (let pi = 0; pi < petalsPerFlower; pi += 1) {
      const isOuter = pi % 2 === 1;
      const whorlIdx = Math.floor(pi / 2);
      const petalParams = {
        baseAngle: rotBase + (whorlIdx / 3) * Math.PI * 2 + (isOuter ? Math.PI / 3 : 0),
        height: cfg.height * (isOuter ? 0.98 : 1.03),
        maxRadius: cfg.maxR * (isOuter ? 1.02 : 0.90),
        openness: cfg.openness * (isOuter ? 1.08 : 0.88),
        isOuter,
        twist: (rng() - 0.5) * 0.09,
        wavePhase: rng() * Math.PI * 2,
        waveAmp: 0.011 + rng() * 0.008,
        cupDepth: isOuter ? 0.078 : 0.064,
        widthScale: isOuter ? 1.0 : 0.96,
      };

      // Reserve ~22% of per-petal budget for a razor-defined curved edge contour pass
      const contourPairs = Math.max(9, Math.floor((ptsPerPetal * 0.22) / 2));
      const bodyBudget = Math.max(36, ptsPerPetal - contourPairs * 2);

      // Compute row allocation along v ∈ [0.025, 0.985] proportional to local petal arc width
      const rows = Math.max(14, Math.round(Math.sqrt(bodyBudget * 1.65)));
      const rowWidths = [];
      let widthSum = 0;
      for (let rIdx = 0; rIdx < rows; rIdx += 1) {
        const v = 0.025 + (rIdx / Math.max(1, rows - 1)) * 0.96;
        const w = evaluatePetalHalfAngle(v, isOuter, petalParams.widthScale);
        rowWidths.push(w);
        widthSum += w;
      }

      const maxRowWidth = Math.max(...rowWidths);
      const petalBodyStart = solidItems.length;

      for (let rIdx = 0; rIdx < rows; rIdx += 1) {
        const vBase = 0.025 + (rIdx / Math.max(1, rows - 1)) * 0.96;
        const vStep = 0.96 / Math.max(1, rows - 1);
        const wNorm = rowWidths[rIdx] / Math.max(0.01, widthSum);
        const cols = Math.max(2, Math.round(wNorm * bodyBudget));
        const brickShift = (rIdx % 2) * 0.5;
        const bellyFactor = rowWidths[rIdx] / Math.max(0.01, maxRowWidth);

        for (let cIdx = 0; cIdx < cols; cIdx += 1) {
          const frac = (cIdx + 0.5 + (brickShift - 0.25) * 0.5 + (rng() - 0.5) * 0.28) / cols;
          const u = THREE.MathUtils.clamp(frac * 1.88 - 0.94, -0.95, 0.95);
          const v = THREE.MathUtils.clamp(vBase + (rng() - 0.5) * vStep * 0.28, 0.02, 0.985);

          const evalPt = evaluatePetalPoint(u, v, petalParams);
          const wPos = evalPt.position.applyQuaternion(blossomQuat).add(receptacle);
          const wNormVec = evalPt.normal.applyQuaternion(blossomQuat).normalize();
          const wTang = evalPt.tangent.applyQuaternion(blossomQuat).normalize();

          // Delicate tonal gradient: velvety crimson -> deep rose -> soft luminous pink -> pale edge blush
          const grad = THREE.MathUtils.clamp(
            evalPt.vCoord * 0.72 + evalPt.edgeFactor * 0.24 + (isOuter ? 0.08 : -0.06),
            0,
            1
          );
          if (grad < 0.28) {
            tempColor.copy(cDeepCrimson).lerp(cMidCrimson, grad / 0.28);
          } else if (grad < 0.58) {
            tempColor.copy(cMidCrimson).lerp(cDeepRose, (grad - 0.28) / 0.30);
          } else if (grad < 0.84) {
            tempColor.copy(cDeepRose).lerp(cLuminousPink, (grad - 0.58) / 0.26);
          } else {
            tempColor.copy(cLuminousPink).lerp(cSoftPink, (grad - 0.84) / 0.16);
          }

          // Subtle pale pink highlights along upper ridges & pointed crests (<= 0.55 weight)
          const ridgeGlow =
            Math.pow(evalPt.vCoord, 2.4) * 0.34 +
            Math.pow(evalPt.edgeFactor, 2.8) * 0.20 +
            Math.exp(-u * u * 12.0) * 0.10 * evalPt.vCoord;
          if (ridgeGlow > 0.04) {
            tempColor.lerp(cPaleHighlight, Math.min(0.52, ridgeGlow));
          }

          // Intentional luminance variation across glyphs (avoid flat uniform brightness)
          const lumSeed = rng();
          tempColor.multiplyScalar(evalPt.cupOcclusion * (0.72 + 0.36 * lumSeed));
          if (hueShift !== 0) {
            tempColor.offsetHSL(hueShift, 0.0, 0.0);
          }

          const bandRoll = rng();
          let band = 0;
          if (evalPt.vCoord > 0.82 && bandRoll < 0.36) band = 2;
          else if (bandRoll < 0.20) band = 2;
          else if (bandRoll < 0.34) band = 1;

          // Controlled physical scales: smaller near base & tip, slightly fuller across mid-belly
          const scale =
            (0.042 + 0.016 * bellyFactor + rng() * 0.006) * densityScaleBoost;

          solidItems.push({
            px: wPos.x,
            py: wPos.y,
            pz: wPos.z,
            nx: wNormVec.x,
            ny: wNormVec.y,
            nz: wNormVec.z,
            tx: wTang.x,
            ty: wTang.y,
            tz: wTang.z,
            cr: tempColor.r,
            cg: tempColor.g,
            cb: tempColor.b,
            glyphIndex: pickGlyphIndex(band, rng),
            scale,
            flowerId: cfg.id,
            partType: 0.0,
            delay: 0.14 + ti * 0.08 + evalPt.vCoord * 0.22,
            seed: rng(),
            scatterWeight: 0.65 + evalPt.vCoord * 0.35 + evalPt.edgeFactor * 0.15,
            rimFactor: Math.max(evalPt.edgeFactor * 0.72, Math.pow(evalPt.vCoord, 2.0)),
          });
        }
      }

      // Dedicated fine-glyph curved margin contour pass (u = ±0.97) for razor-sharp petal edges & tips
      for (let cp = 0; cp < contourPairs; cp += 1) {
        const v = 0.08 + (cp / Math.max(1, contourPairs - 1)) * 0.91;
        for (let side = -1; side <= 1; side += 2) {
          const u = cp === contourPairs - 1 && side === 1 ? 0.0 : side * 0.97;
          const vc = cp === contourPairs - 1 && side === 1 ? 0.996 : v;
          const evalPt = evaluatePetalPoint(u, vc, petalParams);
          const wPos = evalPt.position.applyQuaternion(blossomQuat).add(receptacle);
          const wNormVec = evalPt.normal.applyQuaternion(blossomQuat).normalize();
          const wTang = evalPt.tangent.applyQuaternion(blossomQuat).normalize();

          tempColor.copy(cDeepRose).lerp(cSoftPink, 0.32 + vc * 0.62);
          tempColor.lerp(cPaleHighlight, Math.min(0.48, Math.pow(vc, 2.0) * 0.44));
          tempColor.multiplyScalar(evalPt.cupOcclusion * (0.86 + 0.22 * rng()));

          const band = rng() < 0.58 ? 3 : rng() < 0.85 ? 2 : 0;
          solidItems.push({
            px: wPos.x,
            py: wPos.y,
            pz: wPos.z,
            nx: wNormVec.x,
            ny: wNormVec.y,
            nz: wNormVec.z,
            tx: wTang.x,
            ty: wTang.y,
            tz: wTang.z,
            cr: tempColor.r,
            cg: tempColor.g,
            cb: tempColor.b,
            glyphIndex: pickGlyphIndex(band, rng),
            scale: (0.038 + rng() * 0.010) * densityScaleBoost,
            flowerId: cfg.id,
            partType: 0.0,
            delay: 0.20 + ti * 0.08 + vc * 0.24,
            seed: rng(),
            scatterWeight: 0.82 + vc * 0.32,
            rimFactor: 0.95,
          });
        }
      }

      // Cohesive ~10% soft optical aura enveloping the tulip corolla (82% of aura budget)
      const nAura = Math.max(12, Math.floor((auraPerPetal * 0.82)));
      for (let a = 0; a < nAura; a += 1) {
        const u = (rng() * 2 - 1) * 0.90;
        const v = 0.16 + Math.pow(rng(), 0.78) * 0.83;
        const evalPt = evaluatePetalPoint(u, v, petalParams);
        const wPos = evalPt.position.applyQuaternion(blossomQuat).add(receptacle);
        const wNormVec = evalPt.normal.applyQuaternion(blossomQuat).normalize();
        const wTang = evalPt.tangent.applyQuaternion(blossomQuat).normalize();

        const driftDist = 0.014 + rng() * 0.042;
        wPos.addScaledVector(wNormVec, driftDist);
        wPos.addScaledVector(wTang, 0.006 + rng() * 0.018);

        tempColor.copy(cLuminousPink).lerp(cSoftPink, 0.28 + v * 0.55);
        if (v > 0.60) {
          tempColor.lerp(cPaleHighlight, (v - 0.60) * 1.0);
        }
        tempColor.multiplyScalar(0.76 + 0.30 * evalPt.cupOcclusion);
        const band = rng() < 0.52 ? 0 : rng() < 0.82 ? 2 : 3;
        auraItems.push({
          px: wPos.x,
          py: wPos.y,
          pz: wPos.z,
          nx: wNormVec.x,
          ny: wNormVec.y,
          nz: wNormVec.z,
          tx: wTang.x,
          ty: wTang.y,
          tz: wTang.z,
          cr: tempColor.r,
          cg: tempColor.g,
          cb: tempColor.b,
          glyphIndex: pickGlyphIndex(band, rng),
          scale: (0.132 + rng() * 0.068) * densityScaleBoost,
          flowerId: cfg.id,
          partType: 4.0,
          delay: 0.26 + ti * 0.08 + rng() * 0.22,
          seed: rng(),
          scatterWeight: 0.90 + rng() * 0.25,
          rimFactor: 1.0,
        });
      }

      // Silence unused lint check in case inspected later
      void petalBodyStart;
    }
  }

  // --- 4. Five Long Sheathing Folded Botanical Leaves (Balanced 360° Arching Blades) ---
  const leafConfigs = [
    { az: 0.42, baseY: -1.78, midR: 0.48, peakY: -0.05, tipR: 0.72, tipY: 0.44, maxWidth: 0.20, foldDepth: 0.084 },
    { az: 1.72, baseY: -1.68, midR: 0.56, peakY: -0.22, tipR: 0.86, tipY: 0.14, maxWidth: 0.22, foldDepth: 0.090 },
    { az: 2.95, baseY: -1.82, midR: 0.44, peakY: 0.08, tipR: 0.68, tipY: 0.48, maxWidth: 0.19, foldDepth: 0.078 },
    { az: 4.18, baseY: -1.62, midR: 0.54, peakY: -0.28, tipR: 0.84, tipY: -0.06, maxWidth: 0.21, foldDepth: 0.086 },
    { az: 5.42, baseY: -1.74, midR: 0.50, peakY: -0.10, tipR: 0.78, tipY: 0.28, maxWidth: 0.20, foldDepth: 0.082 },
  ];

  const leafCount = Math.min(profile.leafCount, leafConfigs.length);
  const ptsPerLeaf = Math.floor(leafSolidTotal / leafCount);

  for (let li = 0; li < leafCount; li += 1) {
    const lc = leafConfigs[li];
    const bR = 0.085;
    const lCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(lc.az) * bR, lc.baseY, Math.sin(lc.az) * bR),
      new THREE.Vector3(
        Math.cos(lc.az + 0.06) * (bR + lc.midR * 0.40),
        THREE.MathUtils.lerp(lc.baseY, lc.peakY, 0.52),
        Math.sin(lc.az + 0.06) * (bR + lc.midR * 0.40)
      ),
      new THREE.Vector3(
        Math.cos(lc.az + 0.12) * lc.midR,
        lc.peakY,
        Math.sin(lc.az + 0.12) * lc.midR
      ),
      new THREE.Vector3(
        Math.cos(lc.az + 0.16) * lc.tipR,
        lc.tipY,
        Math.sin(lc.az + 0.16) * lc.tipR
      ),
    ]);

    const leafParams = {
      maxWidth: lc.maxWidth,
      foldDepth: lc.foldDepth,
      twist: (li % 2 === 0 ? 1 : -1) * 0.24,
      faceOffset: lc.az,
    };

    const rows = Math.max(16, Math.round(Math.sqrt(ptsPerLeaf * 2.1)));
    const widths = [];
    let wTotal = 0;
    for (let rIdx = 0; rIdx < rows; rIdx += 1) {
      const v = 0.02 + (rIdx / Math.max(1, rows - 1)) * 0.96;
      const w = evaluateLeafWidthFactor(v);
      widths.push(w);
      wTotal += w;
    }

    for (let rIdx = 0; rIdx < rows; rIdx += 1) {
      const vBase = 0.02 + (rIdx / Math.max(1, rows - 1)) * 0.96;
      const vStep = 0.96 / Math.max(1, rows - 1);
      const cols = Math.max(1, Math.round((widths[rIdx] / Math.max(0.01, wTotal)) * ptsPerLeaf));
      const brickShift = (rIdx % 2) * 0.5;

      for (let cIdx = 0; cIdx < cols; cIdx += 1) {
        const frac =
          cols === 1
            ? 0.5
            : (cIdx + 0.5 + (brickShift - 0.25) * 0.45 + (rng() - 0.5) * 0.22) / cols;
        const u = THREE.MathUtils.clamp(frac * 1.94 - 0.97, -0.98, 0.98);
        const v = THREE.MathUtils.clamp(vBase + (rng() - 0.5) * vStep * 0.26, 0.015, 0.988);

        const pt = evaluateLeafPoint(u, v, lCurve, leafParams);
        tempColor.copy(cLeafDark).lerp(cLeafDeep, 0.20 + pt.vCoord * 0.55);
        tempColor.lerp(cLeafEmerald, 0.28 + pt.vCoord * 0.52);
        // Restrained muted sage-emerald highlight along folded edges (<= 0.35 weight)
        const edgeHi = Math.pow(pt.edgeFactor, 2.2) * 0.34;
        if (edgeHi > 0.04) {
          tempColor.lerp(cLeafSageEdge, Math.min(0.35, edgeHi));
        }
        // Subtle organic luminance variation across leaf glyphs
        tempColor.multiplyScalar(0.72 + 0.36 * rng());

        const band = pt.edgeFactor > 0.85 && rng() < 0.38 ? 3 : rng() < 0.68 ? 1 : 2;
        solidItems.push({
          px: pt.position.x,
          py: pt.position.y,
          pz: pt.position.z,
          nx: pt.normal.x,
          ny: pt.normal.y,
          nz: pt.normal.z,
          tx: pt.tangent.x,
          ty: pt.tangent.y,
          tz: pt.tangent.z,
          cr: tempColor.r,
          cg: tempColor.g,
          cb: tempColor.b,
          glyphIndex: pickGlyphIndex(band, rng),
          scale: (0.044 + 0.012 * (1 - pt.edgeFactor * 0.35) + rng() * 0.008) * densityScaleBoost,
          flowerId: li + 10,
          partType: 2.0,
          delay: 0.04 + pt.vCoord * 0.28,
          seed: rng(),
          scatterWeight: 0.45 + pt.vCoord * 0.40,
          rimFactor: pt.edgeFactor * 0.55 + pt.vCoord * 0.25,
        });
      }
    }

    // Subtle muted-emerald aura (~18% of aura budget) along arched leaf crests & upper bends
    const leafAuraCount = Math.max(10, Math.floor((auraBudget * 0.18) / leafCount));
    for (let la = 0; la < leafAuraCount; la += 1) {
      const u = (rng() * 2 - 1) * 0.85;
      const v = 0.42 + rng() * 0.55;
      const pt = evaluateLeafPoint(u, v, lCurve, leafParams);
      tempColor.copy(cLeafEmerald).lerp(cLeafSageEdge, 0.35 + rng() * 0.45);
      tempColor.multiplyScalar(0.55);
      auraItems.push({
        px: pt.position.x + pt.normal.x * 0.014,
        py: pt.position.y + pt.normal.y * 0.014,
        pz: pt.position.z + pt.normal.z * 0.014,
        nx: pt.normal.x,
        ny: pt.normal.y,
        nz: pt.normal.z,
        tx: pt.tangent.x,
        ty: pt.tangent.y,
        tz: pt.tangent.z,
        cr: tempColor.r,
        cg: tempColor.g,
        cb: tempColor.b,
        glyphIndex: pickGlyphIndex(rng() < 0.6 ? 1 : 3, rng),
        scale: (0.082 + rng() * 0.042) * densityScaleBoost,
        flowerId: li + 10,
        partType: 4.0,
        delay: 0.18 + pt.vCoord * 0.24,
        seed: rng(),
        scatterWeight: 0.55 + pt.vCoord * 0.25,
        rimFactor: 0.6,
      });
    }
  }

  return {
    solid: packInstances(solidItems, rng),
    aura: packInstances(auraItems, rng),
  };
}
