import * as THREE from 'three';
import { trailFragmentShader, trailVertexShader } from '../shaders/trailShaders.js';
import { evalFlightPos } from './ButterflySystem.js';

const SPARKLE_GLYPH_INDICES = [
  48, 55, 56, 57, 58, 59, 60, 61, 62, 63, // · ° ′ ″ ∶ ∷ ∴ ∙ ∘ ∗
  32, 33, 36, 40, // π φ ω √
];

const EMIT_INTERVAL = 0.042; // ~24 emission ticks/sec across 3 butterflies -> silky ribbon of sparkles

/**
 * GPU-instanced ring-buffer particle trail system leaving twinkling character sparkles
 * behind all 3 flying butterflies (1 single additive Early-Z draw call).
 */
export class ButterflyTrailSystem {
  constructor(profile, atlas) {
    this.group = new THREE.Group();
    this.group.name = 'ButterflySparkleTrails';

    this.butterflyCount = profile.butterflyCount || 3;
    this.maxParticles = profile.tier === 'low' ? 210 : profile.tier === 'high' ? 360 : 300;
    this.cursor = 0;
    this.lastEmitTime = -1;

    this.basePlane = new THREE.PlaneGeometry(0.84, 0.90);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = this.basePlane.index;
    geometry.attributes.position = this.basePlane.attributes.position;
    geometry.attributes.uv = this.basePlane.attributes.uv;

    const count = this.maxParticles;
    this.aOrigin = new Float32Array(count * 3);
    this.aVel = new Float32Array(count * 3);
    this.aColor = new Float32Array(count * 3);
    this.aMeta = new Float32Array(count * 4);
    this.aSeed = new Float32Array(count);

    // Initialize all birthTimes to -10 so unspawned slots stay invisible
    for (let i = 0; i < count; i += 1) {
      this.aMeta[i * 4 + 2] = -10.0;
      this.aMeta[i * 4 + 3] = 1.6;
    }

    this.attrOrigin = new THREE.InstancedBufferAttribute(this.aOrigin, 3);
    this.attrOrigin.setUsage(THREE.DynamicDrawUsage);
    this.attrVel = new THREE.InstancedBufferAttribute(this.aVel, 3);
    this.attrVel.setUsage(THREE.DynamicDrawUsage);
    this.attrColor = new THREE.InstancedBufferAttribute(this.aColor, 3);
    this.attrColor.setUsage(THREE.DynamicDrawUsage);
    this.attrMeta = new THREE.InstancedBufferAttribute(this.aMeta, 4);
    this.attrMeta.setUsage(THREE.DynamicDrawUsage);
    this.attrSeed = new THREE.InstancedBufferAttribute(this.aSeed, 1);
    this.attrSeed.setUsage(THREE.DynamicDrawUsage);

    geometry.setAttribute('aOrigin', this.attrOrigin);
    geometry.setAttribute('aVel', this.attrVel);
    geometry.setAttribute('aColor', this.attrColor);
    geometry.setAttribute('aMeta', this.attrMeta);
    geometry.setAttribute('aSeed', this.attrSeed);
    geometry.instanceCount = count;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 5.0);

    this.uniforms = {
      uAtlas: { value: atlas.texture },
      uGridSize: { value: atlas.gridSize },
      uTime: { value: 0 },
      uReveal: { value: 0 },
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: trailVertexShader,
      fragmentShader: trailFragmentShader,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
    });

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.group.add(this.mesh);

    // Pre-converted linear sparkle colors
    this._colors = [
      new THREE.Color('#fff0f7'), // starlight blush
      new THREE.Color('#fde0ee'), // pale pink
      new THREE.Color('#f79ac2'), // luminous rose-pink
    ];
    this._tmpColor = new THREE.Color();
    this._pCur = new THREE.Vector3();
    this._pNext = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);

    // Deterministic fast PRNG
    this._rngState = 135792468;
  }

  _rand() {
    this._rngState = (this._rngState * 1664525 + 1013904223) >>> 0;
    return this._rngState / 4294967296;
  }

  _spawnParticle(px, py, pz, vx, vy, vz, t) {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxParticles;

    const i3 = idx * 3;
    const i4 = idx * 4;

    this.aOrigin[i3] = px;
    this.aOrigin[i3 + 1] = py;
    this.aOrigin[i3 + 2] = pz;

    this.aVel[i3] = vx;
    this.aVel[i3 + 1] = vy;
    this.aVel[i3 + 2] = vz;

    const cIdx = Math.floor(this._rand() * this._colors.length);
    this._tmpColor.copy(this._colors[cIdx]);
    if (this._rand() < 0.25) {
      this._tmpColor.lerp(this._colors[0], 0.5);
    }
    this.aColor[i3] = this._tmpColor.r;
    this.aColor[i3 + 1] = this._tmpColor.g;
    this.aColor[i3 + 2] = this._tmpColor.b;

    const gIdx = SPARKLE_GLYPH_INDICES[Math.floor(this._rand() * SPARKLE_GLYPH_INDICES.length)];
    this.aMeta[i4] = gIdx;
    this.aMeta[i4 + 1] = 0.032 + this._rand() * 0.030;
    this.aMeta[i4 + 2] = t;
    this.aMeta[i4 + 3] = 2.2 + this._rand() * 1.2;

    this.aSeed[idx] = this._rand();
  }

  update(state) {
    const t = state.time;
    this.uniforms.uTime.value = t;
    this.uniforms.uReveal.value = state.reveal;

    if (state.reveal < 0.15) return;

    if (this.lastEmitTime < 0) {
      this.lastEmitTime = t;
    }

    if (t - this.lastEmitTime >= EMIT_INTERVAL) {
      this.lastEmitTime = t;

      for (let id = 0; id < this.butterflyCount; id += 1) {
        evalFlightPos(id, t, this._pCur);
        evalFlightPos(id, t + 0.05, this._pNext);
        this._fwd.subVectors(this._pNext, this._pCur).normalize();
        this._right.crossVectors(this._up, this._fwd);
        if (this._right.lengthSq() < 1e-6) {
          this._right.set(1, 0, 0);
        } else {
          this._right.normalize();
        }

        // Emit 2-3 delicate sparkles slightly behind body & wingtips
        const count = this._rand() < 0.5 ? 3 : 2;
        for (let k = 0; k < count; k += 1) {
          const wingSide = this._rand() < 0.5 ? -1 : 1;
          const lateral = wingSide * (0.04 + this._rand() * 0.16);
          const back = -(0.04 + this._rand() * 0.10);
          const vert = (this._rand() - 0.4) * 0.07;

          const px = this._pCur.x + this._right.x * lateral + this._fwd.x * back;
          const py = this._pCur.y + vert;
          const pz = this._pCur.z + this._right.z * lateral + this._fwd.z * back;

          const vx = -this._fwd.x * 0.035 + (this._rand() - 0.5) * 0.048;
          const vy = -0.012 + (this._rand() - 0.5) * 0.035;
          const vz = -this._fwd.z * 0.035 + (this._rand() - 0.5) * 0.048;

          this._spawnParticle(px, py, pz, vx, vy, vz, t);
        }
      }

      this.attrOrigin.needsUpdate = true;
      this.attrVel.needsUpdate = true;
      this.attrColor.needsUpdate = true;
      this.attrMeta.needsUpdate = true;
      this.attrSeed.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.basePlane.dispose();
  }
}
