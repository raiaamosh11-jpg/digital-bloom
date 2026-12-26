import * as THREE from 'three';
import { buildButterfliesData } from '../geometry/ButterflyBuilder.js';
import { butterflyVertexShader } from '../shaders/butterflyVertex.js';
import {
  glyphAuraFragmentShader,
  glyphSolidFragmentShader,
} from '../shaders/glyphFragment.js';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

export function evalFlightPos(id, t, out) {
  if (id === 0) {
    // Upper-left / crown negative space above and beside tall center tulip
    const a = t * 0.24 + 2.35;
    const r = 0.72 + 0.10 * Math.sin(t * 0.62);
    const y = 1.68 + 0.18 * Math.sin(t * 0.48);
    return out.set(Math.cos(a) * r, y, Math.sin(a) * r * 0.68);
  }
  if (id === 1) {
    // Open black space framing the right/upper-middle area between center crown and right tulip
    const a = -t * 0.20 + 0.45;
    const r = 0.78 + 0.08 * Math.cos(t * 0.55);
    const y = 1.16 + 0.18 * Math.sin(t * 0.44 + 1.8);
    return out.set(Math.cos(a) * r, y, Math.sin(a) * r * 0.62);
  }
  // Open black space flanking the lower-left stems & arched leaves
  const a = t * 0.18 + 3.55;
  const r = 0.74 + 0.10 * Math.sin(t * 0.52 + 1.1);
  const y = -0.10 + 0.20 * Math.sin(t * 0.46 + 4.0);
  return out.set(Math.cos(a) * r, y, Math.sin(a) * r * 0.65);
}

function createButterflyMesh(dataset, basePlane, atlas, isAura) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = basePlane.index;
  geometry.attributes.position = basePlane.attributes.position;
  geometry.attributes.uv = basePlane.attributes.uv;

  geometry.setAttribute('aLocalPos', new THREE.InstancedBufferAttribute(dataset.aLocalPos, 3));
  geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(dataset.aColor, 3));
  geometry.setAttribute('aMeta', new THREE.InstancedBufferAttribute(dataset.aMeta, 4));
  geometry.setAttribute('aWing', new THREE.InstancedBufferAttribute(dataset.aWing, 4));

  geometry.instanceCount = dataset.count;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 4.5);

  const uniforms = {
    uAtlas: { value: atlas.texture },
    uGridSize: { value: atlas.gridSize },
    uTime: { value: 0 },
    uReveal: { value: 0 },
    uScatterPhase: { value: 0 },
    uScatterOrigin: { value: new THREE.Vector3(0, 0.4, 0) },
    uIsAura: { value: isAura ? 1.0 : 0.0 },
    uB0Pos: { value: new THREE.Vector3() },
    uB0Right: { value: new THREE.Vector3(1, 0, 0) },
    uB0Up: { value: new THREE.Vector3(0, 1, 0) },
    uB0Forward: { value: new THREE.Vector3(0, 0, 1) },
    uB0Flap: { value: 0 },
    uB1Pos: { value: new THREE.Vector3() },
    uB1Right: { value: new THREE.Vector3(1, 0, 0) },
    uB1Up: { value: new THREE.Vector3(0, 1, 0) },
    uB1Forward: { value: new THREE.Vector3(0, 0, 1) },
    uB1Flap: { value: 0 },
    uB2Pos: { value: new THREE.Vector3() },
    uB2Right: { value: new THREE.Vector3(1, 0, 0) },
    uB2Up: { value: new THREE.Vector3(0, 1, 0) },
    uB2Forward: { value: new THREE.Vector3(0, 0, 1) },
    uB2Flap: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: butterflyVertexShader,
    fragmentShader: isAura ? glyphAuraFragmentShader : glyphSolidFragmentShader,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: !isAura,
    transparent: isAura,
    blending: isAura ? THREE.AdditiveBlending : THREE.NormalBlending,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = isAura ? 4 : 3;

  return { mesh, geometry, material, uniforms, maxCount: dataset.count };
}

/**
 * Manages 3 orbiting, flapping, gliding 3D character butterflies with soft optical aura halos
 * (2 lightweight GPU instanced draw calls sharing the main GlyphAtlas).
 */
export class ButterflySystem {
  constructor(profile, atlas) {
    this.group = new THREE.Group();
    this.group.name = 'TypographicButterflies';

    this.butterflyCount = profile.butterflyCount || 3;
    this.basePlane = new THREE.PlaneGeometry(0.84, 0.90);
    const data = buildButterfliesData(this.butterflyCount);

    this.solid = createButterflyMesh(data.solid, this.basePlane, atlas, false);
    this.aura = createButterflyMesh(data.aura, this.basePlane, atlas, true);

    this.group.add(this.solid.mesh);
    this.group.add(this.aura.mesh);

    this.densityRatio = 1.0;

    // Reusable scratch vectors (zero per-frame heap allocations)
    this._pCur = new THREE.Vector3();
    this._pNext = new THREE.Vector3();
    this._pPrev = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._fwdNext = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._pitchQuat = new THREE.Quaternion();
    this._bankQuat = new THREE.Quaternion();
  }

  get totalGlyphs() {
    return this.solid.geometry.instanceCount + this.aura.geometry.instanceCount;
  }

  setDensityRatio(ratio) {
    this.densityRatio = THREE.MathUtils.clamp(ratio, 0.5, 1.0);
    this.solid.geometry.instanceCount = Math.floor(this.solid.maxCount * this.densityRatio);
    this.aura.geometry.instanceCount = Math.floor(this.aura.maxCount * this.densityRatio);
  }

  update(state) {
    const t = state.time;
    const passes = [this.solid.uniforms, this.aura.uniforms];
    const dtEps = 0.06;

    for (let id = 0; id < 3; id += 1) {
      evalFlightPos(id, t, this._pCur);
      evalFlightPos(id, t + dtEps, this._pNext);
      evalFlightPos(id, t - dtEps, this._pPrev);

      this._fwd.subVectors(this._pNext, this._pCur);
      const climbRate = this._fwd.y / dtEps;
      if (this._fwd.lengthSq() < 1e-8) {
        this._fwd.set(1, 0, 0);
      } else {
        this._fwd.normalize();
      }

      // Compute gentle banking from flight turn curvature
      this._fwdNext.subVectors(this._pCur, this._pPrev).normalize();
      const turnY = this._fwdNext.x * this._fwd.z - this._fwdNext.z * this._fwd.x;
      const bankAngle = THREE.MathUtils.clamp(turnY * 5.0, -0.26, 0.26);

      // Blend tangent slightly toward outward radial so wings display open 4-wing silhouette gracefully
      this._right.crossVectors(WORLD_UP, this._fwd);
      if (this._right.lengthSq() < 1e-6) {
        this._right.set(1, 0, 0);
      } else {
        this._right.normalize();
      }
      this._up.crossVectors(this._fwd, this._right).normalize();

      // Tilt dorsal wing plane ~52° upward so all 4 sculpted wings face the viewer cleanly
      const pitchAngle = -0.92;
      this._pitchQuat.setFromAxisAngle(this._right, pitchAngle);
      this._fwd.applyQuaternion(this._pitchQuat).normalize();
      this._up.applyQuaternion(this._pitchQuat).normalize();

      this._bankQuat.setFromAxisAngle(this._fwd, bankAngle);
      this._right.applyQuaternion(this._bankQuat).normalize();
      this._up.applyQuaternion(this._bankQuat).normalize();

      // Graceful open-wing V-flap rhythm (~1.4 Hz slow silk wingbeats between 0.08 and 0.62 rad)
      const phase = t * (1.4 * Math.PI * 2) + id * 2.15;
      const activeFlap = 0.28 + 0.34 * Math.sin(phase);
      const glideMix = THREE.MathUtils.smoothstep(climbRate, -0.14, 0.08);
      const flap = THREE.MathUtils.lerp(0.14 + 0.06 * Math.sin(phase * 0.5), activeFlap, glideMix);

      const prefix = `uB${id}`;
      for (let p = 0; p < passes.length; p += 1) {
        const u = passes[p];
        u[`${prefix}Pos`].value.copy(this._pCur);
        u[`${prefix}Right`].value.copy(this._right);
        u[`${prefix}Up`].value.copy(this._up);
        u[`${prefix}Forward`].value.copy(this._fwd);
        u[`${prefix}Flap`].value = flap;
      }
    }

    for (let p = 0; p < passes.length; p += 1) {
      const u = passes[p];
      u.uTime.value = t;
      u.uReveal.value = state.reveal;
      u.uScatterPhase.value = state.scatterPhase;
      u.uScatterOrigin.value.copy(state.scatterOrigin);
    }
  }

  dispose() {
    this.solid.geometry.dispose();
    this.solid.material.dispose();
    this.aura.geometry.dispose();
    this.aura.material.dispose();
    this.basePlane.dispose();
  }
}
