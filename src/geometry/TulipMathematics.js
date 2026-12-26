import * as THREE from 'three';

const _p0 = new THREE.Vector3();
const _pu = new THREE.Vector3();
const _pv = new THREE.Vector3();
const _tu = new THREE.Vector3();
const _tv = new THREE.Vector3();

/**
 * Returns the angular half-width of a tulip tepal at normalized height v in [0, 1].
 * Swells across the cupped belly around v ≈ 0.46 and tapers sharply to a pointed
 * ogive apex so the 6 petal tips form unmistakable V-shaped tulip clefts.
 */
export function evaluatePetalHalfAngle(v, isOuter = true, widthScale = 1.0) {
  const vc = Math.max(0, Math.min(1, v));
  const widthCurve = Math.sin(Math.pow(vc, 0.76) * Math.PI) * (1.0 - 0.28 * Math.pow(vc, 3.2));
  return (0.04 + (isOuter ? 0.66 : 0.60) * widthCurve) * widthScale;
}

/**
 * Evaluates raw 3D position on a single sculpted tulip tepal in blossom-local space
 * (local +Y points from calyx receptacle base toward pointed petal apex).
 */
function evalPetalSurface(u, v, p, out) {
  const {
    baseAngle,
    height,
    maxRadius,
    openness,
    isOuter,
    twist,
    wavePhase,
    waveAmp,
    cupDepth,
    widthScale,
  } = p;

  const vc = Math.max(0, Math.min(1, v));
  const uc = Math.max(-1, Math.min(1, u));
  const absU = Math.abs(uc);

  // Classic tulip S-curve wine-goblet profile:
  // tight calyx neck -> rounded lower belly (v ≈ 0.36) -> poised inward cup (v ≈ 0.72) -> delicate tip reflex
  const neckRadius = 0.036;
  const gobletSwell = Math.sin(Math.pow(vc, 0.64) * Math.PI * 0.90);
  const lowerBelly = Math.pow(vc, 0.50) * Math.exp(-Math.pow((vc - 0.34) / 0.48, 2) * 0.88);
  const inwardCup = Math.pow(Math.max(0, (vc - 0.34) / 0.66), 1.45) * 0.16;
  const tipReflex =
    Math.pow(Math.max(0, (vc - 0.58) / 0.42), 1.75) *
    openness *
    (isOuter ? 0.62 : 0.38);

  let radius =
    neckRadius * Math.pow(1.0 - vc, 1.8) +
    maxRadius * (0.58 * gobletSwell + 0.54 * lowerBelly - inwardCup + tipReflex);

  // 3D layered whorl separation: outer tepals wrap cleanly outside inner tepals
  const whorlOffset = isOuter
    ? 0.038 * Math.sin(Math.min(1, vc * 1.1) * Math.PI * 0.72) + 0.012
    : -0.010 * Math.sin(vc * Math.PI);
  radius += whorlOffset;

  // Pointed ogive tepal width tapering cleanly at apex for sharp V-clefts
  const halfAngle = evaluatePetalHalfAngle(vc, isOuter, widthScale);

  // Deep spooned transverse shell cupping + subtle central midrib ridge
  const spoonCup = Math.pow(absU, 1.9) * cupDepth * (0.28 + 0.72 * Math.sin(vc * Math.PI));
  const midrib = Math.exp(-absU * absU * 16.0) * 0.018 * Math.sin(vc * Math.PI * 0.92);
  const edgeWave =
    waveAmp *
    Math.pow(absU, 1.5) *
    Math.sin(vc * Math.PI) *
    Math.sin(vc * 7.2 + wavePhase + uc * 1.8);
  radius = Math.max(0.018, radius - spoonCup + midrib + edgeWave);

  // Subtle spiral twist + gentle tip curl
  const angle = baseAngle + uc * halfAngle + twist * Math.pow(vc, 1.25);
  const tipDroop =
    Math.pow(Math.max(0, (vc - 0.78) / 0.22), 2.0) *
    openness *
    (isOuter ? 0.048 : 0.022);
  const y =
    height * (vc * 0.95 + Math.sin(vc * Math.PI * 0.5) * 0.05) -
    tipDroop +
    absU * absU * Math.sin(vc * Math.PI) * 0.008;

  out.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
  return out;
}

/**
 * Evaluates a point, outward normal, growth tangent, and 3D shading cues on a tulip petal.
 */
export function evaluatePetalPoint(u, v, params) {
  const eps = 0.008;
  const uNext = Math.min(1, u + eps);
  const uPrev = Math.max(-1, u - eps);
  const vNext = Math.min(1, v + eps);
  const vPrev = Math.max(0, v - eps);

  evalPetalSurface(u, v, params, _p0);
  evalPetalSurface(uNext, v, params, _pu);
  evalPetalSurface(uPrev, v, params, _tu);
  _tu.subVectors(_pu, _tu);

  evalPetalSurface(u, vNext, params, _pv);
  evalPetalSurface(u, vPrev, params, _tv);
  _tv.subVectors(_pv, _tv);

  const normal = new THREE.Vector3().crossVectors(_tv, _tu);
  if (normal.lengthSq() < 1e-10) {
    normal.set(_p0.x, 0.25, _p0.z);
  }
  normal.normalize();

  if (normal.x * _p0.x + normal.z * _p0.z < 0) {
    normal.negate();
  }

  const tangent = _tv.lengthSq() > 1e-10 ? _tv.clone().normalize() : new THREE.Vector3(0, 1, 0);
  const edgeFactor = Math.abs(u);

  // Sculptural ambient occlusion: velvety deep shadows inside the lower cup & inner whorl
  const verticalOpen = Math.pow(v, 0.78);
  const whorlShade = params.isOuter ? 1.0 : 0.74 + 0.26 * v;
  const cupOcclusion = THREE.MathUtils.clamp(
    (0.26 + 0.74 * verticalOpen) * whorlShade + edgeFactor * 0.14,
    0.26,
    1.0
  );

  return {
    position: _p0.clone(),
    normal,
    tangent,
    vCoord: v,
    edgeFactor,
    cupOcclusion,
  };
}

/**
 * Generates structured botanical stamens (3-lobed central pistil + 6 filaments & anthers)
 * tucked deep inside the tulip cup in blossom-local space.
 */
export function sampleTulipStamens(params, rng, count) {
  const results = [];
  const { height, openness } = params;
  const pistilH = height * 0.34;
  const pistilCount = Math.max(9, Math.floor(count * 0.28));

  for (let i = 0; i < pistilCount; i += 1) {
    const t = (i + 0.5) / pistilCount;
    const lobeAngle = ((i % 3) / 3) * Math.PI * 2 + (rng() - 0.5) * 0.22;
    const isStigma = t > 0.76;
    const r = isStigma ? 0.020 + rng() * 0.018 : 0.012 + rng() * 0.006;
    const y = height * 0.06 + t * pistilH;
    results.push({
      position: new THREE.Vector3(Math.cos(lobeAngle) * r, y, Math.sin(lobeAngle) * r),
      normal: new THREE.Vector3(Math.cos(lobeAngle), isStigma ? 0.72 : 0.22, Math.sin(lobeAngle)).normalize(),
      tangent: new THREE.Vector3(0, 1, 0),
      isAnther: isStigma,
    });
  }

  const remaining = Math.max(6, count - pistilCount);
  const perFilament = Math.max(3, Math.floor(remaining / 6));
  const spread = 0.068 + openness * 0.04;

  for (let f = 0; f < 6; f += 1) {
    const baseAngle = (f / 6) * Math.PI * 2 + 0.26;
    const filH = height * (0.29 + (f % 2) * 0.04);
    const nPts = f === 5 ? Math.max(3, count - results.length) : perFilament;

    for (let i = 0; i < nPts; i += 1) {
      const t = (i + 0.4 + (rng() - 0.5) * 0.16) / nPts;
      const tc = THREE.MathUtils.clamp(t, 0.04, 0.98);
      const isAnther = tc > 0.66;
      const radial = 0.018 + Math.pow(tc, 0.85) * spread + (isAnther ? (rng() - 0.5) * 0.010 : 0);
      const ang = baseAngle + (rng() - 0.5) * (isAnther ? 0.09 : 0.03);
      const y = height * 0.06 + tc * filH;
      results.push({
        position: new THREE.Vector3(Math.cos(ang) * radial, y, Math.sin(ang) * radial),
        normal: new THREE.Vector3(Math.cos(ang), isAnther ? 0.5 : 0.2, Math.sin(ang)).normalize(),
        tangent: new THREE.Vector3(Math.cos(baseAngle) * 0.22, 0.97, Math.sin(baseAngle) * 0.22).normalize(),
        isAnther,
      });
    }
  }

  return results;
}

/**
 * Returns normalized half-width profile for a sword-shaped (lanceolate) sheathing tulip leaf.
 */
export function evaluateLeafWidthFactor(v) {
  const vc = Math.max(0.001, Math.min(0.999, v));
  const body = Math.sin(Math.pow(vc, 0.54) * Math.PI);
  const sheath = Math.pow(1.0 - vc, 2.2) * 0.22;
  return Math.max(0.04, sheath + body * 0.94);
}

/**
 * Evaluates a point, normal, and growth tangent on a broad, long, channelled tulip leaf
 * with a pronounced 3D U/V-trough fold along the central vein.
 */
export function evaluateLeafPoint(u, v, spineCurve, leafParams) {
  const { maxWidth, foldDepth, twist, faceOffset } = leafParams;
  const vc = Math.max(0.001, Math.min(0.999, v));
  const uc = Math.max(-1, Math.min(1, u));
  const absU = Math.abs(uc);

  const spinePos = spineCurve.getPoint(vc);
  const tangent = spineCurve.getTangent(vc).normalize();

  const radialOut = new THREE.Vector3(spinePos.x, 0, spinePos.z);
  if (radialOut.lengthSq() < 1e-5) {
    radialOut.set(Math.cos(faceOffset), 0, Math.sin(faceOffset));
  } else {
    radialOut.normalize();
  }

  const side = new THREE.Vector3().crossVectors(tangent, radialOut);
  if (side.lengthSq() < 1e-5) {
    side.set(-radialOut.z, 0, radialOut.x);
  } else {
    side.normalize();
  }

  const outNormal = new THREE.Vector3().crossVectors(side, tangent).normalize();
  if (outNormal.dot(radialOut) < 0) {
    outNormal.negate();
  }

  const twistAngle = twist * (vc - 0.35);
  const ct = Math.cos(twistAngle);
  const st = Math.sin(twistAngle);
  const twistedSide = side.clone().multiplyScalar(ct).addScaledVector(outNormal, st).normalize();
  const twistedOut = outNormal.clone().multiplyScalar(ct).addScaledVector(side, -st).normalize();

  const halfWidth = maxWidth * evaluateLeafWidthFactor(vc);

  // Pronounced sculptural U/V trough fold hugging the central midrib
  const foldOffset = Math.pow(absU, 1.55) * foldDepth * (0.40 + 0.60 * Math.sin(vc * Math.PI * 0.90));
  const wave = Math.sin(vc * 5.8 + faceOffset) * 0.012 * absU * vc;

  const position = spinePos
    .clone()
    .addScaledVector(twistedSide, uc * halfWidth)
    .addScaledVector(twistedOut, -foldOffset + wave);

  const normal = twistedOut
    .clone()
    .addScaledVector(twistedSide, Math.sign(uc) * Math.pow(absU, 0.58) * 0.56)
    .normalize();

  return {
    position,
    normal,
    tangent,
    edgeFactor: absU,
    vCoord: vc,
  };
}
