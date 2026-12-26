import * as THREE from 'three';

const dustVertexShader = /* glsl */ `
uniform float uReveal;
uniform float uGridSize;

attribute vec3 aBasePos;
attribute vec4 aParams; // (glyphIndex, scale, speed, phase)
attribute vec3 aColor;

varying vec2 vAtlasUv;
varying vec3 vColor;
varying float vAlpha;

void main() {
  float glyphIndex = aParams.x;
  float baseScale = aParams.y;
  float phase = aParams.w;

  float angle = phase * 6.28318;
  float c = cos(angle);
  float s = sin(angle);
  vec2 rot = vec2(
    position.x * c - position.y * s,
    position.x * s + position.y * c
  );

  vec4 viewCenter = modelViewMatrix * vec4(aBasePos, 1.0);
  viewCenter.xy += rot * baseScale;
  gl_Position = projectionMatrix * viewCenter;

  float cellIndex = floor(glyphIndex + 0.5);
  float col = mod(cellIndex, uGridSize);
  float row = floor(cellIndex / uGridSize);
  vec2 localUv = vec2(uv.x, 1.0 - uv.y);
  vec2 clampedUv = mix(vec2(0.05), vec2(0.95), localUv);
  vAtlasUv = (vec2(col, row) + clampedUv) / uGridSize;

  vColor = pow(max(aColor, vec3(0.0001)), vec3(0.4545));
  vAlpha = uReveal * (0.28 + 0.24 * phase);
}
`;

const dustFragmentShader = /* glsl */ `
precision mediump float;

uniform sampler2D uAtlas;

varying vec2 vAtlasUv;
varying vec3 vColor;
varying float vAlpha;

void main() {
  float alpha = texture2D(uAtlas, vAtlasUv).a * vAlpha;
  gl_FragColor = vec4(vColor, alpha);
}
`;

/**
 * Sparse ambient micro-glyph halo rotated slowly on CPU for 3D parallax depth at minimal GPU cost.
 */
export class AmbientDustSystem {
  constructor(count, atlas) {
    this.count = count;
    this.basePlane = new THREE.PlaneGeometry(0.78, 0.88);

    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = this.basePlane.index;
    geometry.attributes.position = this.basePlane.attributes.position;
    geometry.attributes.uv = this.basePlane.attributes.uv;

    const aBasePos = new Float32Array(count * 3);
    const aParams = new Float32Array(count * 4);
    const aColor = new Float32Array(count * 3);

    const cLow = new THREE.Color('#7a1c42');
    const cHigh = new THREE.Color('#f07ab0');
    const tmp = new THREE.Color();

    let seed = 918273645;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count; i += 1) {
      const angle = rand() * Math.PI * 2;
      const r = 0.85 + Math.pow(rand(), 0.72) * 1.45;
      aBasePos[i * 3] = Math.cos(angle) * r;
      aBasePos[i * 3 + 1] = (rand() - 0.5) * 4.8;
      aBasePos[i * 3 + 2] = Math.sin(angle) * r;

      const band = rand() < 0.72 ? 3 : 2;
      aParams[i * 4] = band * 16 + Math.floor(rand() * 16);
      aParams[i * 4 + 1] = 0.036 + rand() * 0.048;
      aParams[i * 4 + 2] = 0.35 + rand() * 0.9;
      aParams[i * 4 + 3] = rand();

      tmp.copy(cLow).lerp(cHigh, rand());
      aColor[i * 3] = tmp.r;
      aColor[i * 3 + 1] = tmp.g;
      aColor[i * 3 + 2] = tmp.b;
    }

    geometry.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(aBasePos, 3));
    geometry.setAttribute('aParams', new THREE.InstancedBufferAttribute(aParams, 4));
    geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(aColor, 3));
    geometry.instanceCount = count;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 5.0);

    this.uniforms = {
      uAtlas: { value: atlas.texture },
      uGridSize: { value: atlas.gridSize },
      uReveal: { value: 0 },
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: dustVertexShader,
      fragmentShader: dustFragmentShader,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
    });

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'AmbientVoidDust';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
  }

  setReveal(reveal) {
    this.uniforms.uReveal.value = reveal;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.basePlane.dispose();
  }
}
