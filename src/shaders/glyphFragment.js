export const glyphSolidFragmentShader = /* glsl */ `
precision mediump float;

uniform sampler2D uAtlas;

varying vec2 vAtlasUv;
varying vec3 vLitColor;
varying float vAlpha;

void main() {
  float alpha = texture2D(uAtlas, vAtlasUv).a * vAlpha;
  if (alpha < 0.14) discard;
  float edgeSmooth = smoothstep(0.14, 0.48, alpha);
  gl_FragColor = vec4(vLitColor * edgeSmooth, 1.0);
}
`;

export const glyphAuraFragmentShader = /* glsl */ `
precision mediump float;

uniform sampler2D uAtlas;

varying vec2 vAtlasUv;
varying vec3 vLitColor;
varying float vAlpha;

void main() {
  vec4 tex = texture2D(uAtlas, vAtlasUv);
  float halo = tex.r * 0.26 + tex.a * 0.12;
  gl_FragColor = vec4(vLitColor, halo * vAlpha);
}
`;
