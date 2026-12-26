import * as THREE from 'three';

const _p0 = new THREE.Vector3();
const _pu = new THREE.Vector3();
const _pv = new THREE.Vector3();
const _tu = new THREE.Vector3();
const _tv = new THREE.Vector3();

/**
 * Evaluates raw 3D position on a single tulip tepal in blossom-local space
 * (local +Y points from receptacle base toward petal apex).
 *
 * @param {number} u Lateral coordinate in [-1, 1] (margin to margin).
 * @param {number} v Longitudinal coordinate in [0, 1] (receptacle to tip).
 * @param {object} p Petal parameters.
 * @param {THREE.Vector3} out Target vector.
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

  // Classic tulip goblet profile: tight stem neck -> full rounded belly -> gentle inward cup -> delicate flare
  const neckRadius = 0.042;
  const swell = Math.sin(Math.pow(vc, 0.72) * Math.PI * 0.90);
  const belly = Math.pow(vc, 0.60) * Math.exp(-Math.pow((vc - 0.38) / 0.56, 2) * 0.68);
  const upperCup = Math.pow(vc, 1.85);
  const rimFlare = Math.pow(Math.max(0, (vc - 0.56) / 0.44), 2.15) * openness * (isOuter ? 0.52 : 0.30);

  let radius =
    neckRadius * (1.0 - vc * 0.7) +
    maxRadius * (swell * (0.58 + openness * 0.48) + belly * 0.32 - upperCup * (0.24 - openness * 0.28)) +
    maxRadius * rimFlare;

  // Outer whorl wraps cleanly around inner whorl for real imbricate depth
  const layerOffset = (isOuter ? 0.036 : -0.008) * Math.sin(Math.min(1, vc * 1.15) * Math.PI * 0.62) + (isOuter ? 0.008 : 0.0);
  radius += layerOffset;

  // Ogive petal silhouette width taper: connects seamlessly at base, wide overlapping belly, sculpted tulip tip
  const silhouetteWidth = Math.pow(Math.sin(Math.pow(vc, 0.68) * Math.PI), 0.52);
  const baseHalfAngle = isOuter ? 0.68 : 0.63;
  const halfAngle = (0.14 + baseHalfAngle * silhouetteWidth) * widthScale;

  // Transverse petal cupping so each tepal curves inward like a real spooned shell
  const edgeCup = Math.pow(absU, 1.85) * cupDepth * (0.35 + 0.65 * Math.sin(vc * Math.PI));
  radius -= edgeCup;

  // Delicate center midrib ridge bulge and organic upper-edge undulation
  const rib = Math.exp(-absU * absU * 14.0) * 0.018 * Math.sin(vc * Math.PI * 0.92);
  const marginWave =
    waveAmp *
    Math.pow(absU, 1.4) *
    Math.pow(vc, 1.3) *
    Math.sin(vc * 7.8 + wavePhase + uc * 2.2);
  radius += rib + marginWave;

  // Gentle vertical spiral twist and tip recurve
  const angle = baseAngle + uc * halfAngle + twist * Math.pow(vc, 1.3);
  const tipDroop = Math.pow(Math.max(0, (vc - 0.72) / 0.28), 2.0) * openness * (isOuter ? 0.075 : 0.035);
  const y =
    height * (vc * 0.94 + Math.sin(vc * Math.PI * 0.5) * 0.06) -
    tipDroop +
    Math.pow(absU, 2.0) * Math.pow(vc, 0.8) * 0.012;

  out.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
  return out;
}

/**
 * Evaluates a point, outward normal, growth tangent, and shading cues on a tulip petal.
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
    normal.set(_p0.x, 0.2, _p0.z);
  }
  normal.normalize();

  // Guarantee outward normal points away from blossom central axis
  const radialDot = normal.x * _p0.x + normal.z * _p0.z;
  if (radialDot < 0) {
    normal.negate();
  }

  const tangent = _tv.lengthSq() > 1e-10 ? _tv.clone().normalize() : new THREE.Vector3(0, 1, 0);
  const edgeFactor = Math.abs(u);

  // Darker deep inside the lower inner cup for true sculptural depth
  const verticalOpen = Math.pow(v, 0.82);
  const innerShade = params.isOuter ? 1.0 : 0.78 + 0.22 * v;
  const cupOcclusion = THREE.MathUtils.clamp((0.28 + 0.72 * verticalOpen) * innerShade + edgeFactor * 0.14, 0.22, 1.0);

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
 * Generates botanical stamens (central 3-lobed pistil + 6 filaments & anthers)
 * tucked inside a tulip cup in blossom-local space.
 */
export function sampleTulipStamens(params, rng, count) {
  const results = [];
  const { height, openness } = params;
  const pistilHeight = height * 0.36;
  const pistilCount = Math.max(8, Math.floor(count * 0.30));

  // Central 3-lobed pistil column
  for (let i = 0; i < pistilCount; i += 1) {
    const t = rng();
    const lobeAngle = (Math.floor(rng() * 3) / 3) * Math.PI * 2 + (rng() - 0.5) * 0.55;
    const isStigma = t > 0.78;
    const r = isStigma ? 0.022 + rng() * 0.032 : 0.014 + rng() * 0.015;
    const y = height * 0.06 + t * pistilHeight;
    results.push({
      position: new THREE.Vector3(Math.cos(lobeAngle) * r, y, Math.sin(lobeAngle) * r),
      normal: new THREE.Vector3(Math.cos(lobeAngle), isStigma ? 0.7 : 0.25, Math.sin(lobeAngle)).normalize(),
      tangent: new THREE.Vector3(0, 1, 0),
      isAnther: isStigma,
    });
  }

  // 6 filaments crowned with luminous anthers
  const filamentTotal = count - pistilCount;
  const perFilament = Math.max(4, Math.floor(filamentTotal / 6));
  const spread = 0.075 + openness * 0.045;

  for (let f = 0; f < 6; f += 1) {
    const baseAngle = (f / 6) * Math.PI * 2 + 0.26 + (rng() - 0.5) * 0.08;
    const filH = height * (0.28 + rng() * 0.07);
    const nPts = f === 5 ? count - results.length : perFilament;

    for (let i = 0; i < nPts; i += 1) {
      const t = rng();
      const isAnther = t > 0.62;
      const radial =
        0.022 + Math.pow(t, 0.85) * spread + (isAnther ? (rng() - 0.5) * 0.016 : (rng() - 0.5) * 0.008);
      const jitterAngle = baseAngle + (rng() - 0.5) * (isAnther ? 0.16 : 0.06);
      const y = height * 0.05 + t * filH;
      results.push({
        position: new THREE.Vector3(Math.cos(jitterAngle) * radial, y, Math.sin(jitterAngle) * radial),
        normal: new THREE.Vector3(Math.cos(jitterAngle), isAnther ? 0.45 : 0.2, Math.sin(jitterAngle)).normalize(),
        tangent: new THREE.Vector3(Math.cos(baseAngle) * 0.25, 0.96, Math.sin(baseAngle) * 0.25).normalize(),
        isAnther,
      });
    }
  }

  return results;
}

/**
 * Evaluates a point, normal, and growth tangent on a broad lanceolate tulip leaf
 * with a realistic 3D V/U-trough fold along the central midrib.
 */
export function evaluateLeafPoint(u, v, spineCurve, leafParams) {
  const { maxWidth, foldDepth, twist, faceOffset } = leafParams;
  const vc = Math.max(0.001, Math.min(0.999, v));
  const uc = Math.max(-1, Math.min(1, u));
  const absU = Math.abs(uc);

  const spinePos = spineCurve.getPoint(vc);
  const tangent = spineCurve.getTangent(vc).normalize();

  // Construct stable side/outward frame around the arching leaf spine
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

  // Orthogonal outward normal facing away from bouquet center
  const outNormal = new THREE.Vector3().crossVectors(side, tangent).normalize();
  if (outNormal.dot(radialOut) < 0) {
    outNormal.negate();
  }

  // Slight organic twist along leaf length
  const twistAngle = twist * (vc - 0.35);
  const ct = Math.cos(twistAngle);
  const st = Math.sin(twistAngle);
  const twistedSide = side.clone().multiplyScalar(ct).addScaledVector(outNormal, st).normalize();
  const twistedOut = outNormal.clone().multiplyScalar(ct).addScaledVector(side, -st).normalize();

  // Broad clasping tulip leaf width profile tapering smoothly to a pointed tip
  const widthProfile = Math.sin(Math.pow(vc, 0.56) * Math.PI);
  const claspFlare = (1.0 - vc) * 0.22;
  const halfWidth = maxWidth * (0.16 * claspFlare + widthProfile * 0.96);

  // V/U-trough fold curling edges slightly inward around the midrib
  const foldOffset = Math.pow(absU, 1.45) * foldDepth * (0.45 + 0.55 * Math.sin(vc * Math.PI * 0.88));
  const wave = Math.sin(vc * 6.5 + faceOffset) * 0.018 * absU * vc;

  const position = spinePos
    .clone()
    .addScaledVector(twistedSide, uc * halfWidth)
    .addScaledVector(twistedOut, -foldOffset + wave);

  // Tilted normal across the folded trough so lighting distinguishes the two leaf halves
  const normal = twistedOut
    .clone()
    .addScaledVector(twistedSide, Math.sign(uc) * Math.pow(absU, 0.55) * 0.52)
    .normalize();

  return {
    position,
    normal,
    tangent,
    edgeFactor: absU,
    vCoord: vc,
  };
}
