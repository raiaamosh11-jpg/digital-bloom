import * as THREE from 'three';
import { buildBouquetData } from '../geometry/BouquetBuilder.js';
import {
  glyphAuraFragmentShader,
  glyphSolidFragmentShader,
} from '../shaders/glyphFragment.js';
import { glyphVertexShader } from '../shaders/glyphVertex.js';

function createInstancedGlyphMesh(dataset, basePlane, atlas, isAura) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = basePlane.index;
  geometry.attributes.position = basePlane.attributes.position;
  geometry.attributes.uv = basePlane.attributes.uv;

  geometry.setAttribute('aPos', new THREE.InstancedBufferAttribute(dataset.aPos, 3));
  geometry.setAttribute('aNormal', new THREE.InstancedBufferAttribute(dataset.aNormal, 3));
  geometry.setAttribute('aTangent', new THREE.InstancedBufferAttribute(dataset.aTangent, 3));
  geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(dataset.aColor, 3));
  geometry.setAttribute('aMeta', new THREE.InstancedBufferAttribute(dataset.aMeta, 4));
  geometry.setAttribute('aAnim', new THREE.InstancedBufferAttribute(dataset.aAnim, 4));

  geometry.instanceCount = dataset.count;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.05, 0), 4.5);

  const uniforms = {
    uAtlas: { value: atlas.texture },
    uGridSize: { value: atlas.gridSize },
    uTime: { value: 0 },
    uReveal: { value: 0 },
    uScatterPhase: { value: 0 },
    uScatterOrigin: { value: new THREE.Vector3(0, 0.4, 0) },
    uIsAura: { value: isAura ? 1.0 : 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: glyphVertexShader,
    fragmentShader: isAura ? glyphAuraFragmentShader : glyphSolidFragmentShader,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: !isAura,
    transparent: isAura,
    blending: isAura ? THREE.AdditiveBlending : THREE.NormalBlending,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = isAura ? 2 : 1;

  return { mesh, geometry, material, uniforms, maxCount: dataset.count };
}

/**
 * Manages the 2-draw-call GPU instanced Phase 02 typographic tulip sculpture.
 */
export class BouquetSystem {
  constructor(profile, atlas) {
    this.group = new THREE.Group();
    this.group.name = 'TypographicTulipBouquet';

    this.basePlane = new THREE.PlaneGeometry(0.78, 0.88);
    const data = buildBouquetData(profile);

    this.solid = createInstancedGlyphMesh(data.solid, this.basePlane, atlas, false);
    this.aura = createInstancedGlyphMesh(data.aura, this.basePlane, atlas, true);

    this.group.add(this.solid.mesh);
    this.group.add(this.aura.mesh);

    this.densityRatio = 1.0;
  }

  get solidCount() {
    return this.solid.geometry.instanceCount;
  }

  get auraCount() {
    return this.aura.geometry.instanceCount;
  }

  setDensityRatio(ratio) {
    this.densityRatio = THREE.MathUtils.clamp(ratio, 0.48, 1.0);
    this.solid.geometry.instanceCount = Math.floor(this.solid.maxCount * this.densityRatio);
    this.aura.geometry.instanceCount = Math.floor(this.aura.maxCount * this.densityRatio);
  }

  updateUniforms(state) {
    const passes = [this.solid.uniforms, this.aura.uniforms];
    for (let i = 0; i < passes.length; i += 1) {
      const u = passes[i];
      u.uTime.value = state.time;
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
