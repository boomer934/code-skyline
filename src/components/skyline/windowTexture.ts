import * as THREE from 'three';

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface FacadeTexturePair {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates paired albedo (`map`) and selective `emissiveMap` architectural curtain-wall textures.
 * Structural spandrels and mullions remain dark in the emissive map so only real glass panes glow.
 */
export function createFacadeTextures(options: {
  theme: 'dusk' | 'day';
  variantSeed: number;
  litRatio: number;
}): FacadeTexturePair {
  const { theme, variantSeed, litRatio } = options;
  const width = 256;
  const height = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const aCtx = albedoCanvas.getContext('2d');

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = width;
  emissiveCanvas.height = height;
  const eCtx = emissiveCanvas.getContext('2d');

  if (aCtx && eCtx) {
    const rand = seededRandom(variantSeed);

    if (theme === 'dusk') {
      // Subtle vertical twilight reflection gradient on the steel/glass base
      const grad = aCtx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#2e415e');
      grad.addColorStop(0.55, '#1e2c42');
      grad.addColorStop(1, '#141e2e');
      aCtx.fillStyle = grad;
      aCtx.fillRect(0, 0, width, height);

      // Emissive starts pure black so structural mullions never glow
      eCtx.fillStyle = '#000000';
      eCtx.fillRect(0, 0, width, height);
    } else {
      const grad = aCtx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#f3efe8');
      grad.addColorStop(0.6, '#e6dfd4');
      grad.addColorStop(1, '#d8d0c3');
      aCtx.fillStyle = grad;
      aCtx.fillRect(0, 0, width, height);

      eCtx.fillStyle = '#000000';
      eCtx.fillRect(0, 0, width, height);
    }

    const cols = 8;
    const rows = 20;
    const padX = 10;
    const padY = 12;
    const cellW = (width - padX * 2) / cols;
    const cellH = (height - padY * 2) / rows;

    // Horizontal architectural floor spandrel bands
    for (let r = 0; r <= rows; r++) {
      const y = padY + r * cellH;
      aCtx.fillStyle =
        theme === 'dusk' ? 'rgba(12, 19, 30, 0.72)' : 'rgba(148, 140, 128, 0.28)';
      aCtx.fillRect(0, y - 2, width, 4);
    }

    // Vertical structural mullions
    for (let c = 0; c <= cols; c++) {
      const x = padX + c * cellW;
      aCtx.fillStyle =
        theme === 'dusk' ? 'rgba(16, 24, 38, 0.55)' : 'rgba(140, 132, 120, 0.2)';
      aCtx.fillRect(x - 1.5, 0, 3, height);
    }

    // Office bay window panes (occasionally lit in contiguous office clusters)
    for (let r = 0; r < rows; r++) {
      const isMechFloor = r === 0 || r === Math.floor(rows * 0.55);
      const floorBias = isMechFloor ? 0.14 : 1;
      const floorWarmth = rand() > 0.34 ? 'warm' : rand() > 0.5 ? 'ivory' : 'cool';
      let clusterBoost = rand() < 0.28 ? 0.25 : 0;

      for (let c = 0; c < cols; c++) {
        if (c > 0 && rand() < 0.25) {
          clusterBoost = rand() < 0.3 ? 0.22 : -0.1;
        }
        const isLit = rand() < Math.max(0.02, litRatio * floorBias + clusterBoost * floorBias);
        const x = padX + c * cellW + 3;
        const y = padY + r * cellH + 4;
        const w = Math.max(6, cellW - 6);
        const h = Math.max(5, cellH - 8);

        if (theme === 'dusk') {
          if (isLit) {
            const intensity = 0.55 + rand() * 0.4;
            let color: string;
            if (floorWarmth === 'warm') {
              color = `rgba(247, 197, 120, ${intensity})`;
            } else if (floorWarmth === 'ivory') {
              color = `rgba(255, 241, 214, ${intensity * 0.9})`;
            } else {
              color = `rgba(124, 201, 247, ${intensity * 0.9})`;
            }
            aCtx.fillStyle = color;
            aCtx.fillRect(x, y, w, h);

            eCtx.fillStyle = color;
            eCtx.fillRect(x, y, w, h);
          } else {
            // Unlit glass catching soft blue-hour sky reflection
            const refl = 0.28 + rand() * 0.2;
            aCtx.fillStyle = `rgba(56, 82, 118, ${refl})`;
            aCtx.fillRect(x, y, w, h);
          }
        } else {
          if (isLit) {
            aCtx.fillStyle = `rgba(48, 102, 148, ${0.42 + rand() * 0.22})`;
          } else {
            aCtx.fillStyle = `rgba(108, 122, 138, ${0.18 + rand() * 0.14})`;
          }
          aCtx.fillRect(x, y, w, h);
        }
      }
    }

    // Subtle crisp roof cornice shadow band at top
    aCtx.fillStyle = theme === 'dusk' ? 'rgba(9, 14, 22, 0.65)' : 'rgba(92, 86, 78, 0.25)';
    aCtx.fillRect(0, 0, width, 10);
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;
  emissiveMap.needsUpdate = true;

  return {
    map,
    emissiveMap,
    dispose: () => {
      map.dispose();
      emissiveMap.dispose();
    },
  };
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

    ctx.fillStyle =
      theme === 'dusk' ? 'rgba(15, 22, 34, 0.92)' : 'rgba(250, 248, 244, 0.92)';
    ctx.strokeStyle =
      theme === 'dusk' ? 'rgba(165, 192, 224, 0.34)' : 'rgba(24, 31, 40, 0.18)';
    ctx.lineWidth = 2.5;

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
    ctx.fillStyle = theme === 'dusk' ? '#dbe9f8' : 'rgba(24, 31, 40, 0.9)';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, aspect: canvas.width / canvas.height };
}
