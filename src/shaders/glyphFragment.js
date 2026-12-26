export const glyphSolidFragmentShader = /* glsl */ `
precision mediump float;

uniform sampler2D uAtlas;

varying vec2 vAtlasUv;
varying vec3 vLitColor;
varying float vAlpha;

void main() {
  float alpha = texture2D(uAtlas, vAtlasUv).a * vAlpha;
  if (alpha < 0.18) discard;
  gl_FragColor = vec4(vLitColor, 1.0);
}
`;

export const glyphAuraFragmentShader = /* glsl */ `
precision mediump float;

uniform sampler2D uAtlas;

varying vec2 vAtlasUv;
varying vec3 vLitColor;
varying float vAlpha;

void main() {
  float alpha = texture2D(uAtlas, vAtlasUv).a * vAlpha;
  gl_FragColor = vec4(vLitColor, alpha);
}
`;
