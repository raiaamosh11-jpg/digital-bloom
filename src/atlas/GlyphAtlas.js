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

function getFontSpec(index, cellSize) {
  const band = Math.floor(index / 16);
  if (band === 0) {
    const weight = index % 3 === 0 ? '700' : '600';
    const style = index % 4 === 1 ? 'italic' : 'normal';
    return `${style} ${weight} ${Math.round(cellSize * 0.68)}px ${SERIF_STACK}`;
  }
  if (band === 1) {
    const style = index % 2 === 0 ? 'italic' : 'normal';
    const family = index >= 28 ? SERIF_STACK : index % 3 === 0 ? MONO_STACK : SERIF_STACK;
    return `${style} 600 ${Math.round(cellSize * 0.66)}px ${family}`;
  }
  if (band === 2) {
    const family = index % 3 === 0 ? MONO_STACK : SERIF_STACK;
    return `normal 600 ${Math.round(cellSize * 0.64)}px ${family}`;
  }
  return `normal 700 ${Math.round(cellSize * 0.68)}px ${MONO_STACK}`;
}

/**
 * Generates a dual-channel 512x512 RGBA glyph atlas (0 extra VRAM vs single-channel):
 *   R = smooth cell-clipped Gaussian-blurred optical aura halo (0 at cell border)
 *   G = 255, B = 255
 *   A = razor-sharp glyph stroke mask
 *
 * @param {number} atlasSize Total square canvas dimension in pixels (default 512).
 */
export function createGlyphAtlas(atlasSize = 512) {
  const cellSize = atlasSize / ATLAS_GRID_SIZE;
  const maxW = Math.max(8, cellSize - Math.max(12, Math.round(cellSize * 0.22)));
  const allGlyphs = [
    ...GLYPH_BANDS.petalBody,
    ...GLYPH_BANDS.stemAndFine,
    ...GLYPH_BANDS.mathSymbols,
    ...GLYPH_BANDS.delicateFragments,
  ];

  // Pass 1: razor-sharp glyph strokes
  const sharpCanvas = document.createElement('canvas');
  sharpCanvas.width = atlasSize;
  sharpCanvas.height = atlasSize;
  const sharpCtx = sharpCanvas.getContext('2d', { willReadFrequently: true });
  if (!sharpCtx) {
    throw new Error('Unable to acquire 2D context for GlyphAtlas sharp pass.');
  }

  // Pass 2: soft Gaussian-blurred optical aura clipped strictly inside each cell
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = atlasSize;
  glowCanvas.height = atlasSize;
  const glowCtx = glowCanvas.getContext('2d', { willReadFrequently: true });
  if (!glowCtx) {
    throw new Error('Unable to acquire 2D context for GlyphAtlas glow pass.');
  }

  sharpCtx.clearRect(0, 0, atlasSize, atlasSize);
  glowCtx.clearRect(0, 0, atlasSize, atlasSize);
  sharpCtx.textAlign = 'center';
  sharpCtx.textBaseline = 'middle';
  sharpCtx.fillStyle = '#ffffff';
  glowCtx.textAlign = 'center';
  glowCtx.textBaseline = 'middle';
  glowCtx.fillStyle = '#ffffff';

  const blurPx = Math.max(6, Math.round(cellSize * 0.22));

  for (let i = 0; i < allGlyphs.length; i += 1) {
    const col = i % ATLAS_GRID_SIZE;
    const row = Math.floor(i / ATLAS_GRID_SIZE);
    const cellX = col * cellSize;
    const cellY = row * cellSize;
    const cx = cellX + cellSize * 0.5;
    const cy = cellY + cellSize * 0.5;
    const glyph = allGlyphs[i];
    const fontSpec = getFontSpec(i, cellSize);

    sharpCtx.font = fontSpec;
    const metrics = sharpCtx.measureText(glyph);
    let drawY = cy;
    if (
      typeof metrics.actualBoundingBoxAscent === 'number' &&
      typeof metrics.actualBoundingBoxDescent === 'number'
    ) {
      drawY = cy + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) * 0.5;
    }

    sharpCtx.fillText(glyph, cx, drawY, maxW);

    // Clip aura strictly inside the cell so shadow blur never bleeds across neighbors
    glowCtx.save();
    glowCtx.beginPath();
    glowCtx.rect(cellX + 2, cellY + 2, cellSize - 4, cellSize - 4);
    glowCtx.clip();
    glowCtx.font = fontSpec;
    glowCtx.shadowColor = '#ffffff';
    glowCtx.shadowBlur = blurPx;
    glowCtx.shadowOffsetX = 0;
    glowCtx.shadowOffsetY = 0;
    glowCtx.fillText(glyph, cx, drawY, maxW);
    glowCtx.fillText(glyph, cx, drawY, maxW);
    glowCtx.restore();
  }

  // Combine sharp (A) + radial-faded soft aura (R) into one texture
  const sharpImg = sharpCtx.getImageData(0, 0, atlasSize, atlasSize);
  const glowImg = glowCtx.getImageData(0, 0, atlasSize, atlasSize);
  const sharpData = sharpImg.data;
  const glowData = glowImg.data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = atlasSize;
  outCanvas.height = atlasSize;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('Unable to acquire 2D context for GlyphAtlas output.');
  }
  const outImg = outCtx.createImageData(atlasSize, atlasSize);
  const outData = outImg.data;

  for (let y = 0; y < atlasSize; y += 1) {
    const localY = (y % cellSize + 0.5) / cellSize - 0.5;
    for (let x = 0; x < atlasSize; x += 1) {
      const localX = (x % cellSize + 0.5) / cellSize - 0.5;
      const dist = Math.hypot(localX, localY);
      // Smooth fade to exact zero before cell edge prevents any square halo seam
      const radialFade = Math.max(0, Math.min(1, (0.47 - dist) / 0.16));
      const idx = (y * atlasSize + x) * 4;
      const auraByte = Math.round(glowData[idx + 3] * radialFade);

      outData[idx] = auraByte;
      outData[idx + 1] = 255;
      outData[idx + 2] = 255;
      outData[idx + 3] = sharpData[idx + 3];
    }
  }

  outCtx.putImageData(outImg, 0, 0);

  const texture = new THREE.CanvasTexture(outCanvas);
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
