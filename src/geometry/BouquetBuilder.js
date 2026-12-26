import * as THREE from 'three';
import {
  evaluateLeafPoint,
  evaluatePetalPoint,
  sampleTulipStamens,
} from './TulipMathematics.js';

/**
 * Deterministic PRNG for repeatable, handcrafted bouquet composition.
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
 * Low-discrepancy Halton sequence helper for natural, non-grid surface coverage.
 */
function halton(index, base) {
  let f = 1;
  let r = 0;
  let i = index;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

/**
 * Converts a petal/leaf/stem sample list into tightly packed GPU attribute arrays
 * with a deterministic Fisher-Yates shuffle so scaling `instanceCount` uniformly
 * thins density across the entire sculpture with zero structural gaps.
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
 * Hand-tuned 5-tulip 360° florist's spiral bouquet layout:
 * 1 tall central crown bloom + 4 well-separated outer goblets leaving crisp
 * #000000 negative space around every tulip silhouette.
 */
function createTulipConfigs(tulipCount = 5) {
  const configs5 = [
    { id: 0, az: 0.18, radius: 0.12, headY: 1.24, baseR: 0.24, baseY: -2.02, height: 0.86, maxR: 0.31, openness: 0.28 },
    { id: 1, az: 5.32, radius: 0.72, headY: 0.90, baseR: 0.33, baseY: -1.94, height: 0.81, maxR: 0.29, openness: 0.36 },
    { id: 2, az: 2.28, radius: 0.70, headY: 0.82, baseR: 0.32, baseY: -1.90, height: 0.80, maxR: 0.29, openness: 0.34 },
    { id: 3, az: 1.22, radius: 0.64, headY: 0.46, baseR: 0.30, baseY: -1.84, height: 0.77, maxR: 0.28, openness: 0.44 },
    { id: 4, az: 3.92, radius: 0.66, headY: 0.54, baseR: 0.31, baseY: -1.88, height: 0.78, maxR: 0.27, openness: 0.24 },
  ];

  return configs5.slice(0, tulipCount);
}

/**
 * Generates both the sculptural body glyph dataset (alpha-cutout depth-written)
 * and the delicate floating rim aura glyph dataset (additive soft-magenta halo).
 */
export function buildBouquetData(profile) {
  const rng = mulberry32(20261225);
  const tulipConfigs = createTulipConfigs(profile.tulipCount);

  const solidItems = [];
  const auraItems = [];

  const solidBudget = profile.solidGlyphBudget;
  const auraBudget = profile.auraGlyphBudget;

  const cDeepCrimson = new THREE.Color('#6e0724');
  const cMidCrimson = new THREE.Color('#be1544');
  const cRosePink = new THREE.Color('#ef3c78');
  const cSoftMagenta = new THREE.Color('#ff72b0');
  const cBlushHighlight = new THREE.Color('#ffd0e8');
  const cStamenCore = new THREE.Color('#ffdce9');
  const cStamenAnther = new THREE.Color('#ff96c4');

  const cStemDark = new THREE.Color('#163829');
  const cStemMid = new THREE.Color('#357254');
  const cStemTipBounce = new THREE.Color('#7d4860');
  const cLeafDark = new THREE.Color('#143325');
  const cLeafMid = new THREE.Color('#316b4e');
  const cLeafEdge = new THREE.Color('#5da17d');
  const cLeafRoseKiss = new THREE.Color('#914d6a');

  const tempColor = new THREE.Color();
  const upAxis = new THREE.Vector3(0, 1, 0);

  // Per-part budgets weighted toward petals and stems for unmistakable silhouettes
  const petalSolidTotal = Math.floor(solidBudget * 0.68);
  const stamenSolidTotal = Math.floor(solidBudget * 0.04);
  const stemSolidTotal = Math.floor(solidBudget * 0.12);
  const leafSolidTotal = solidBudget - petalSolidTotal - stamenSolidTotal - stemSolidTotal;

  const petalsPerTulip = Math.floor(petalSolidTotal / tulipConfigs.length);
  const stamensPerTulip = Math.floor(stamenSolidTotal / tulipConfigs.length);
  const stemsPerTulip = Math.floor(stemSolidTotal / tulipConfigs.length);
  const auraPerTulip = Math.floor(auraBudget / tulipConfigs.length);

  // Scale slightly larger on sparser budgets so silhouettes remain lush & continuous
  const densityScaleBoost = THREE.MathUtils.clamp(Math.sqrt(5400 / Math.max(2000, solidBudget)), 0.92, 1.32);

  for (let ti = 0; ti < tulipConfigs.length; ti += 1) {
    const cfg = tulipConfigs[ti];
    const cosA = Math.cos(cfg.az);
    const sinA = Math.sin(cfg.az);

    const waistAngle = cfg.az - 0.58;
    const waistR = 0.11 + (ti % 3) * 0.028;

    const p0 = new THREE.Vector3(
      Math.cos(cfg.az - 1.15) * cfg.baseR,
      cfg.baseY,
      Math.sin(cfg.az - 1.15) * cfg.baseR
    );
    const p1 = new THREE.Vector3(
      Math.cos(waistAngle) * waistR,
      -1.06 + (rng() - 0.5) * 0.14,
      Math.sin(waistAngle) * waistR
    );
    const p2 = new THREE.Vector3(
      cosA * cfg.radius * 0.58,
      -0.12 + cfg.headY * 0.25,
      sinA * cfg.radius * 0.58
    );
    const p3 = new THREE.Vector3(
      cosA * cfg.radius,
      cfg.headY,
      sinA * cfg.radius
    );

    const stemCurve = new THREE.CatmullRomCurve3([p0, p1, p2, p3]);
    const receptacle = stemCurve.getPoint(1.0);
    const stemTopTangent = stemCurve.getTangent(1.0).normalize();
    const blossomQuat = new THREE.Quaternion().setFromUnitVectors(upAxis, stemTopTangent);
    const hueShift = (rng() - 0.5) * 0.028;

    // --- 1. Stem cylindrical characters ---
    const stemRadiusBase = 0.036;
    const stemRadiusTop = 0.045;
    for (let s = 0; s < stemsPerTulip; s += 1) {
      const t = Math.pow(rng(), 0.94);
      const center = stemCurve.getPoint(t);
      const tang = stemCurve.getTangent(t).normalize();

      const helper = Math.abs(tang.y) < 0.9 ? upAxis : new THREE.Vector3(1, 0, 0);
      const binorm = new THREE.Vector3().crossVectors(tang, helper).normalize();
      const norm = new THREE.Vector3().crossVectors(binorm, tang).normalize();

      const theta = rng() * Math.PI * 2;
      const r = THREE.MathUtils.lerp(stemRadiusBase, stemRadiusTop, t) * (0.86 + rng() * 0.26);
      const radialDir = norm.multiplyScalar(Math.cos(theta)).addScaledVector(binorm, Math.sin(theta)).normalize();
      const pos = center.addScaledVector(radialDir, r);

      tempColor.copy(cStemDark).lerp(cStemMid, 0.28 + 0.58 * t);
      if (t > 0.72) {
        tempColor.lerp(cStemTipBounce, ((t - 0.72) / 0.28) * 0.58);
      }

      const useMath = rng() < 0.22;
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
        scale: (0.056 + rng() * 0.024) * densityScaleBoost,
        flowerId: cfg.id,
        partType: 1.0,
        delay: 0.06 + (1.0 - t) * 0.22 + rng() * 0.14,
        seed: rng(),
        scatterWeight: 0.26 + t * 0.34,
        rimFactor: 0.18 + t * 0.22,
      });
    }

    // --- 2. Inner Stamens & 3-lobed Pistil ---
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

      tempColor.copy(st.isAnther ? cStamenCore : cStamenAnther);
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
        scale: (st.isAnther ? 0.068 + rng() * 0.022 : 0.056 + rng() * 0.018) * densityScaleBoost,
        flowerId: cfg.id,
        partType: 3.0,
        delay: 0.26 + rng() * 0.22,
        seed: rng(),
        scatterWeight: 0.85 + rng() * 0.35,
        rimFactor: st.isAnther ? 0.92 : 0.55,
      });
    }

    // --- 3. Sculpted 6-Tepal Tulip Corolla (3 inner + 3 outer overlapping petals) ---
    const rotBase = rng() * Math.PI * 2;
    const petalsPerFlower = 6;
    const ptsPerPetal = Math.floor(petalsPerTulip / petalsPerFlower);
    const auraPerPetal = Math.floor(auraPerTulip / petalsPerFlower);

    for (let pi = 0; pi < petalsPerFlower; pi += 1) {
      const isOuter = pi % 2 === 1;
      const whorlIdx = Math.floor(pi / 2);
      const petalParams = {
        baseAngle: rotBase + (whorlIdx / 3) * Math.PI * 2 + (isOuter ? Math.PI / 3 : 0),
        height: cfg.height * (isOuter ? 0.98 + rng() * 0.05 : 1.02 + rng() * 0.04),
        maxRadius: cfg.maxR * (0.94 + rng() * 0.10),
        openness: cfg.openness * (isOuter ? 1.06 : 0.92),
        isOuter,
        twist: (rng() - 0.5) * 0.16,
        wavePhase: rng() * Math.PI * 2,
        waveAmp: 0.016 + rng() * 0.014,
        cupDepth: isOuter ? 0.072 : 0.062,
        widthScale: 0.97 + rng() * 0.08,
      };

      const nPts = pi === petalsPerFlower - 1 ? petalsPerTulip - ptsPerPetal * (petalsPerFlower - 1) : ptsPerPetal;
      // Local per-petal Halton seed guarantees even coverage on every petal independently
      const localBase = 11 + ti * 29 + pi * 13;

      for (let k = 0; k < nPts; k += 1) {
        const hIdx = localBase + k;
        let uRaw = halton(hIdx, 2) * 2 - 1;
        let vRaw = halton(hIdx, 3);
        uRaw = THREE.MathUtils.clamp(uRaw + (rng() - 0.5) * 0.08, -1, 1);
        vRaw = THREE.MathUtils.clamp(vRaw + (rng() - 0.5) * 0.06, 0.01, 0.998);

        const rBias = rng();
        let u = uRaw;
        let v = vRaw;
        if (rBias < 0.24) {
          u = Math.sign(uRaw || 1) * (0.74 + Math.pow(rng(), 0.75) * 0.26);
        } else if (rBias < 0.36) {
          v = 0.72 + Math.pow(rng(), 0.78) * 0.28;
        } else {
          u = Math.sign(uRaw) * Math.pow(Math.abs(uRaw), 0.86);
        }

        const evalPt = evaluatePetalPoint(u, v, petalParams);
        const wPos = evalPt.position.applyQuaternion(blossomQuat).add(receptacle);
        const wNorm = evalPt.normal.applyQuaternion(blossomQuat).normalize();
        const wTang = evalPt.tangent.applyQuaternion(blossomQuat).normalize();

        const grad = THREE.MathUtils.clamp(
          evalPt.vCoord * 0.78 + evalPt.edgeFactor * 0.30 + (isOuter ? 0.06 : -0.05),
          0,
          1
        );
        if (grad < 0.35) {
          tempColor.copy(cDeepCrimson).lerp(cMidCrimson, grad / 0.35);
        } else if (grad < 0.72) {
          tempColor.copy(cMidCrimson).lerp(cRosePink, (grad - 0.35) / 0.37);
        } else {
          tempColor.copy(cRosePink).lerp(cSoftMagenta, (grad - 0.72) / 0.28);
        }

        const tipGlow = Math.pow(evalPt.vCoord, 2.5) * 0.36 + Math.pow(evalPt.edgeFactor, 3.0) * 0.28;
        if (tipGlow > 0.06) {
          tempColor.lerp(cBlushHighlight, Math.min(0.68, tipGlow));
        }

        tempColor.multiplyScalar(evalPt.cupOcclusion * (0.94 + rng() * 0.14));
        if (hueShift !== 0) {
          tempColor.offsetHSL(hueShift, 0.02, 0.0);
        }

        const edgePick = rng();
        let band = 0;
        if (evalPt.edgeFactor > 0.80 || evalPt.vCoord > 0.82) {
          band = edgePick < 0.40 ? 2 : edgePick < 0.68 ? 3 : 0;
        } else if (edgePick < 0.24) {
          band = 2;
        } else if (edgePick < 0.42) {
          band = 1;
        }

        const isHeroGlyph = edgePick > 0.86;
        const scale = (isHeroGlyph ? 0.076 + rng() * 0.029 : 0.056 + rng() * 0.032) * densityScaleBoost;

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
          glyphIndex: pickGlyphIndex(band, rng),
          scale,
          flowerId: cfg.id,
          partType: 0.0,
          delay: 0.18 + cfg.id * 0.026 + evalPt.vCoord * 0.20 + rng() * 0.16,
          seed: rng(),
          scatterWeight: 0.72 + evalPt.vCoord * 0.46 + evalPt.edgeFactor * 0.25,
          rimFactor: Math.max(evalPt.edgeFactor * 0.85, Math.pow(evalPt.vCoord, 2.0)),
        });
      }

      // --- 4. Delicate Floating Rim Aura Glyphs (additive soft-magenta sublimation) ---
      const nAura = pi === petalsPerFlower - 1 ? auraPerTulip - auraPerPetal * (petalsPerFlower - 1) : auraPerPetal;
      for (let a = 0; a < nAura; a += 1) {
        const pickTip = rng() < 0.45;
        const u = pickTip
          ? (rng() * 2 - 1) * 0.96
          : (rng() < 0.5 ? -1 : 1) * (0.78 + rng() * 0.22);
        const v = pickTip ? 0.72 + rng() * 0.28 : 0.18 + rng() * 0.82;

        const evalPt = evaluatePetalPoint(u, v, petalParams);
        const wPos = evalPt.position.applyQuaternion(blossomQuat).add(receptacle);
        const wNorm = evalPt.normal.applyQuaternion(blossomQuat).normalize();
        const wTang = evalPt.tangent.applyQuaternion(blossomQuat).normalize();

        const driftDist = 0.015 + Math.pow(rng(), 1.35) * 0.080;
        const upLift = 0.010 + rng() * 0.045;
        wPos.addScaledVector(wNorm, driftDist * (0.55 + rng() * 0.65));
        wPos.addScaledVector(wTang, upLift);
        wPos.x += (rng() - 0.5) * 0.02;
        wPos.z += (rng() - 0.5) * 0.02;

        tempColor.copy(cSoftMagenta).lerp(cBlushHighlight, 0.28 + rng() * 0.58);
        if (rng() < 0.22) {
          tempColor.lerp(cRosePink, 0.55);
        }

        const band = rng() < 0.48 ? 3 : rng() < 0.82 ? 2 : 0;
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
          cr: tempColor.r,
          cg: tempColor.g,
          cb: tempColor.b,
          glyphIndex: pickGlyphIndex(band, rng),
          scale: (0.062 + rng() * 0.048) * densityScaleBoost,
          flowerId: cfg.id,
          partType: 4.0,
          delay: 0.36 + rng() * 0.36,
          seed: rng(),
          scatterWeight: 1.15 + rng() * 0.65,
          rimFactor: 1.0,
        });
      }
    }
  }

  // --- 5. Broad Folded Clasping Tulip Leaves (8 sculptural leaves wrapping 360°) ---
  const leafCount = profile.leafCount;
  const ptsPerLeaf = Math.floor(leafSolidTotal / leafCount);

  for (let li = 0; li < leafCount; li += 1) {
    const az = (li / leafCount) * Math.PI * 2 + (rng() - 0.5) * 0.22;
    const cosL = Math.cos(az);
    const sinL = Math.sin(az);
    const tierHigh = li % 2 === 0;

    const baseR = 0.08 + rng() * 0.06;
    const midR = (tierHigh ? 0.46 : 0.62) + rng() * 0.14;
    const tipR = (tierHigh ? 0.72 : 0.90) + rng() * 0.14;
    const baseY = -1.62 + (rng() - 0.5) * 0.26;
    const peakY = (tierHigh ? 0.28 : -0.18) + rng() * 0.28;
    const tipY = peakY + (tierHigh ? 0.18 : -0.16) + (rng() - 0.5) * 0.12;

    const l0 = new THREE.Vector3(cosL * baseR, baseY, sinL * baseR);
    const l1 = new THREE.Vector3(
      Math.cos(az + 0.08) * (baseR + midR * 0.42),
      THREE.MathUtils.lerp(baseY, peakY, 0.48),
      Math.sin(az + 0.08) * (baseR + midR * 0.42)
    );
    const l2 = new THREE.Vector3(
      Math.cos(az + 0.16) * midR,
      peakY,
      Math.sin(az + 0.16) * midR
    );
    const l3 = new THREE.Vector3(
      Math.cos(az + 0.22) * tipR,
      tipY,
      Math.sin(az + 0.22) * tipR
    );

    const spineCurve = new THREE.CatmullRomCurve3([l0, l1, l2, l3]);
    const leafParams = {
      maxWidth: 0.22 + rng() * 0.065,
      foldDepth: 0.085 + rng() * 0.032,
      twist: (rng() - 0.5) * 0.42,
      faceOffset: az,
    };

    const nPts = li === leafCount - 1 ? leafSolidTotal - ptsPerLeaf * (leafCount - 1) : ptsPerLeaf;
    const localBase = 17 + li * 31;

    for (let k = 0; k < nPts; k += 1) {
      const hIdx = localBase + k;
      let u = halton(hIdx, 2) * 2 - 1;
      let v = halton(hIdx, 3);
      u = THREE.MathUtils.clamp(u + (rng() - 0.5) * 0.07, -1, 1);
      v = THREE.MathUtils.clamp(v + (rng() - 0.5) * 0.06, 0.02, 0.99);

      const bias = rng();
      if (bias < 0.20) {
        u = Math.sign(u || 1) * (0.78 + rng() * 0.22);
      } else if (bias < 0.30) {
        u *= 0.20;
      }

      const pt = evaluateLeafPoint(u, v, spineCurve, leafParams);
      tempColor.copy(cLeafDark).lerp(cLeafMid, 0.26 + pt.vCoord * 0.56);
      tempColor.lerp(cLeafEdge, Math.pow(pt.edgeFactor, 2.2) * 0.44);
      if (pt.vCoord > 0.42) {
        tempColor.lerp(cLeafRoseKiss, Math.pow((pt.vCoord - 0.42) / 0.58, 1.5) * 0.34);
      }

      const band = pt.edgeFactor > 0.84 && rng() < 0.45 ? 3 : rng() < 0.62 ? 1 : 2;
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
        scale: (0.058 + rng() * 0.030) * densityScaleBoost,
        flowerId: li + 10,
        partType: 2.0,
        delay: 0.04 + pt.vCoord * 0.28 + rng() * 0.16,
        seed: rng(),
        scatterWeight: 0.48 + pt.vCoord * 0.48 + pt.edgeFactor * 0.20,
        rimFactor: pt.edgeFactor * 0.65 + pt.vCoord * 0.35,
      });
    }
  }

  return {
    solid: packInstances(solidItems, rng),
    aura: packInstances(auraItems, rng),
  };
}
