import * as THREE from 'three';

/**
 * Strictly monochrome Latin, Greek, mathematical, and typographic glyphs
 * partitioned into 4 semantic bands of 16 glyphs each (8 x 8 = 64 cells).
 * No emoji-capable codepoints are included to avoid color emoji rendering.
 */
export const GLYPH_BANDS = {
  petalBody: [
    'a', 'c', 'e', 'g', 'm', 'n', 'o', 'p',
    'r', 's', 'u', 'v', 'w', 'x', 'z', 'æ',
  ],
  stemAndFine: [
    'b', 'd', 'f', 'h', 'i', 'j', 'k', 'l',
    'q', 't', 'y', 'ƒ', 'λ', '∂', '∫', '§',
  ],
  mathSymbols: [
    'π', 'φ', 'ψ', 'ω', 'θ', 'σ', 'μ', '∑',
    '√', '∞', '≈', '±', '∆', '∇', '∈', '∝',
  ],
  delicateFragments: [
    '·', ':', ';', '~', '-', '/', '|', '°',
    '′', '″', '∶', '∷', '∴', '∙', '∘', '∗',
  ],
};

export const ATLAS_GRID_SIZE = 8;

const SERIF_STACK = '"Georgia", "Noto Serif", "Liberation Serif", "DejaVu Serif", serif';
const MONO_STACK = '"Courier New", "Liberation Mono", "DejaVu Sans Mono", monospace';

/**
 * Generates a cache-resident 512x512 8x8 high-contrast white-on-transparent glyph atlas texture.
 * @param {number} atlasSize Total square canvas dimension in pixels (default 512).
 * @returns {{ texture: THREE.CanvasTexture, gridSize: number, dispose: () => void }}
 */
export function createGlyphAtlas(atlasSize = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = atlasSize;
  canvas.height = atlasSize;

  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) {
    throw new Error('Unable to acquire 2D context for GlyphAtlas.');
  }

  ctx.clearRect(0, 0, atlasSize, atlasSize);

  const cellSize = atlasSize / ATLAS_GRID_SIZE;
  const allGlyphs = [
    ...GLYPH_BANDS.petalBody,
    ...GLYPH_BANDS.stemAndFine,
    ...GLYPH_BANDS.mathSymbols,
    ...GLYPH_BANDS.delicateFragments,
  ];

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';

  for (let i = 0; i < allGlyphs.length; i += 1) {
    const col = i % ATLAS_GRID_SIZE;
    const row = Math.floor(i / ATLAS_GRID_SIZE);
    const cx = (col + 0.5) * cellSize;
    const cy = (row + 0.5) * cellSize;
    const glyph = allGlyphs[i];
    const band = Math.floor(i / 16);

    let fontSpec;
    if (band === 0) {
      const weight = i % 3 === 0 ? '700' : '600';
      const style = i % 4 === 1 ? 'italic' : 'normal';
      fontSpec = `${style} ${weight} ${Math.round(cellSize * 0.70)}px ${SERIF_STACK}`;
    } else if (band === 1) {
      const style = i % 2 === 0 ? 'italic' : 'normal';
      const family = i >= 12 + 16 ? SERIF_STACK : i % 3 === 0 ? MONO_STACK : SERIF_STACK;
      fontSpec = `${style} 600 ${Math.round(cellSize * 0.69)}px ${family}`;
    } else if (band === 2) {
      const family = i % 3 === 0 ? MONO_STACK : SERIF_STACK;
      fontSpec = `normal 600 ${Math.round(cellSize * 0.68)}px ${family}`;
    } else {
      fontSpec = `normal 700 ${Math.round(cellSize * 0.72)}px ${MONO_STACK}`;
    }

    ctx.font = fontSpec;
    const metrics = ctx.measureText(glyph);
    let drawY = cy;
    if (
      typeof metrics.actualBoundingBoxAscent === 'number' &&
      typeof metrics.actualBoundingBoxDescent === 'number'
    ) {
      drawY = cy + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) * 0.5;
    }

    // Clamp glyph ink inside cell bounds leaving generous ~6px scaled safe margin
    const maxW = Math.max(8, cellSize - Math.max(12, Math.round(cellSize * 0.18)));
    ctx.fillText(glyph, cx, drawY, maxW);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.anisotropy = 1;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.premultiplyAlpha = false;
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;

  return {
    texture,
    gridSize: ATLAS_GRID_SIZE,
    dispose() {
      texture.dispose();
    },
  };
}
