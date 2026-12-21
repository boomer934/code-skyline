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

/**
 * Renders a crisp blueprint-style district label directly onto a CanvasTexture
 * so labels live inside WebGL (no React portal z-index bleed or unmount races).
 */
export function createDistrictLabelTexture(
  label: string,
  theme: 'dusk' | 'day'
): { texture: THREE.CanvasTexture; aspect: number } {
  const fontSize = 36;
  const padX = 24;
  const padY = 12;
  const canvas = document.createElement('canvas');
  const measureCtx = canvas.getContext('2d');
  const font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;

  let textWidth = label.length * 22;
  if (measureCtx) {
    measureCtx.font = font;
    textWidth = Math.ceil(measureCtx.measureText(label).width);
  }

  canvas.width = Math.max(128, textWidth + padX * 2);
  canvas.height = fontSize + padY * 2 + 8;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Subtle engraved pill backing
    ctx.fillStyle =
      theme === 'dusk' ? 'rgba(11, 15, 20, 0.86)' : 'rgba(250, 248, 244, 0.9)';
    ctx.strokeStyle =
      theme === 'dusk' ? 'rgba(148, 169, 196, 0.28)' : 'rgba(24, 31, 40, 0.18)';
    ctx.lineWidth = 2;

    const r = 10;
    const w = canvas.width - 2;
    const h = canvas.height - 2;
    ctx.beginPath();
    ctx.moveTo(1 + r, 1);
    ctx.lineTo(1 + w - r, 1);
    ctx.quadraticCurveTo(1 + w, 1, 1 + w, 1 + r);
    ctx.lineTo(1 + w, 1 + h - r);
    ctx.quadraticCurveTo(1 + w, 1 + h, 1 + w - r, 1 + h);
    ctx.lineTo(1 + r, 1 + h);
    ctx.quadraticCurveTo(1, 1 + h, 1, 1 + h - r);
    ctx.lineTo(1, 1 + r);
    ctx.quadraticCurveTo(1, 1, 1 + r, 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.font = font;
    ctx.fillStyle =
      theme === 'dusk' ? 'rgba(226, 236, 248, 0.92)' : 'rgba(24, 31, 40, 0.88)';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, aspect: canvas.width / canvas.height };
}
