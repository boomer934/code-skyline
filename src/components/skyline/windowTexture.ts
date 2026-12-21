import * as THREE from 'three';

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Generates an architectural facade window-grid canvas texture.
 * Lit windows scale naturally with repository commit heat.
 */
export function createFacadeTexture(options: {
  theme: 'dusk' | 'day';
  variantSeed: number;
  litRatio: number;
}): THREE.CanvasTexture {
  const { theme, variantSeed, litRatio } = options;
  const width = 128;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  const rand = seededRandom(variantSeed);

  if (theme === 'dusk') {
    ctx.fillStyle = '#0e1520';
    ctx.fillRect(0, 0, width, height);

    const cols = 6;
    const rows = 18;
    const padX = 6;
    const padY = 6;
    const cellW = (width - padX * 2) / cols;
    const cellH = (height - padY * 2) / rows;

    for (let r = 0; r < rows; r++) {
      // Leave top mechanical floor slightly darker
      const floorBias = r === 0 ? 0.25 : 1;
      for (let c = 0; c < cols; c++) {
        const isLit = rand() < litRatio * floorBias;
        const x = padX + c * cellW + 2;
        const y = padY + r * cellH + 2;
        const w = Math.max(4, cellW - 4);
        const h = Math.max(3, cellH - 4);

        if (isLit) {
          const warm = rand() > 0.35;
          ctx.fillStyle = warm
            ? `rgba(244, 198, 128, ${0.45 + rand() * 0.45})`
            : `rgba(148, 206, 240, ${0.38 + rand() * 0.4})`;
        } else {
          ctx.fillStyle = 'rgba(26, 38, 56, 0.72)';
        }
        ctx.fillRect(x, y, w, h);
      }
    }
  } else {
    ctx.fillStyle = '#e8e2d8';
    ctx.fillRect(0, 0, width, height);

    const cols = 6;
    const rows = 18;
    const padX = 6;
    const padY = 6;
    const cellW = (width - padX * 2) / cols;
    const cellH = (height - padY * 2) / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const active = rand() < litRatio;
        const x = padX + c * cellW + 2;
        const y = padY + r * cellH + 2;
        const w = Math.max(4, cellW - 4);
        const h = Math.max(3, cellH - 4);

        ctx.fillStyle = active
          ? 'rgba(54, 108, 152, 0.34)'
          : 'rgba(120, 114, 104, 0.14)';
        ctx.fillRect(x, y, w, h);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
