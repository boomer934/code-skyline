import type { BuildingLayout, CityLayout, DistrictLayout, RepoFile } from './types';

interface Rect {
  x: number;
  z: number;
  w: number;
  d: number;
}

interface WeightedItem<T> {
  item: T;
  weight: number;
}

export const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: '#4E8FBF',
  TSX: '#5AA4D6',
  JavaScript: '#C7A94E',
  JSX: '#D4B65E',
  Python: '#4F9E7A',
  Rust: '#C47752',
  Go: '#4BA6A6',
  CSS: '#7A73B5',
  HTML: '#C46C5B',
  JSON: '#6E7F91',
  YAML: '#7D8A99',
  TOML: '#8A8478',
  Markdown: '#7E8D9B',
  Shell: '#5E9970',
  SQL: '#8F6FA8',
  Dockerfile: '#5480A8',
  Other: '#677483',
};

/**
 * Simple deterministic squarified-style binary partition treemap layout.
 * Guarantees non-overlapping rectangles inside `bounds` for any positive weights.
 */
function partitionRect<T>(
  items: WeightedItem<T>[],
  bounds: Rect,
  gap: number
): Array<{ item: T; rect: Rect }> {
  if (items.length === 0) return [];
  if (items.length === 1) {
    const first = items[0]!;
    return [{ item: first.item, rect: bounds }];
  }

  const total = items.reduce((sum, x) => sum + x.weight, 0);
  if (total <= 0) return [];

  // Sort descending for well-proportioned blocks
  const sorted = [...items].sort((a, b) => b.weight - a.weight);

  // Split into two balanced halves
  let leftSum = 0;
  let splitIdx = 1;
  const half = total / 2;
  for (let i = 0; i < sorted.length - 1; i++) {
    leftSum += sorted[i]!.weight;
    splitIdx = i + 1;
    if (leftSum >= half) break;
  }

  const leftItems = sorted.slice(0, splitIdx);
  const rightItems = sorted.slice(splitIdx);
  const ratio = Math.max(0.18, Math.min(0.82, leftSum / total));

  const splitHorizontal = bounds.w >= bounds.d;
  const effectiveGap =
    splitHorizontal
      ? Math.min(gap, bounds.w * 0.12)
      : Math.min(gap, bounds.d * 0.12);

  let leftRect: Rect;
  let rightRect: Rect;

  if (splitHorizontal) {
    const usable = Math.max(0.01, bounds.w - effectiveGap);
    const lw = usable * ratio;
    const rw = usable - lw;
    leftRect = { x: bounds.x, z: bounds.z, w: lw, d: bounds.d };
    rightRect = { x: bounds.x + lw + effectiveGap, z: bounds.z, w: rw, d: bounds.d };
  } else {
    const usable = Math.max(0.01, bounds.d - effectiveGap);
    const ld = usable * ratio;
    const rd = usable - ld;
    leftRect = { x: bounds.x, z: bounds.z, w: bounds.w, d: ld };
    rightRect = { x: bounds.x, z: bounds.z + ld + effectiveGap, w: bounds.w, d: rd };
  }

  return [
    ...partitionRect(leftItems, leftRect, gap),
    ...partitionRect(rightItems, rightRect, gap),
  ];
}

export function buildCityLayout(files: RepoFile[]): CityLayout {
  if (files.length === 0) {
    return {
      districts: [],
      buildings: [],
      bounds: { width: 20, depth: 20, maxHeight: 8, radius: 14 },
    };
  }

  // Group files by district
  const groups = new Map<string, RepoFile[]>();
  for (const file of files) {
    const list = groups.get(file.district) ?? [];
    list.push(file);
    groups.set(file.district, list);
  }

  const districtEntries: WeightedItem<{ name: string; files: RepoFile[] }>[] = [];
  for (const [name, dFiles] of groups.entries()) {
    const totalAreaWeight = dFiles.reduce((acc, f) => {
      const complexityWeight = Math.max(1.2, Math.sqrt(Math.max(1, f.complexity + f.lines * 0.08)));
      return acc + complexityWeight;
    }, 0);
    districtEntries.push({
      item: { name, files: dFiles },
      weight: totalAreaWeight + dFiles.length * 0.9,
    });
  }

  // Choose city footprint scaled cleanly to file count
  const totalWeight = districtEntries.reduce((s, e) => s + e.weight, 0);
  const citySize = Math.max(22, Math.min(72, Math.sqrt(totalWeight) * 5.2));
  const cityWidth = citySize * 1.16;
  const cityDepth = citySize * 0.96;

  const districtRects = partitionRect(
    districtEntries,
    { x: -cityWidth / 2, z: -cityDepth / 2, w: cityWidth, d: cityDepth },
    2.4
  );

  const districts: DistrictLayout[] = [];
  const buildings: BuildingLayout[] = [];
  let maxHeight = 0;

  districtRects.forEach(({ item, rect }, idx) => {
    const pad = Math.min(0.85, rect.w * 0.1, rect.d * 0.1);
    const innerRect: Rect = {
      x: rect.x + pad,
      z: rect.z + pad,
      w: Math.max(0.5, rect.w - pad * 2),
      d: Math.max(0.5, rect.d - pad * 2),
    };

    const weightedFiles: WeightedItem<RepoFile>[] = item.files.map((f) => ({
      item: f,
      weight: Math.max(1, Math.sqrt(Math.max(1, f.complexity * 1.4 + f.lines * 0.05 + f.importedBy.length * 2))),
    }));

    const buildingGap = Math.min(0.55, Math.min(innerRect.w, innerRect.d) * 0.08);
    const fileRects = partitionRect(weightedFiles, innerRect, buildingGap);

    let totalLines = 0;
    let heatSum = 0;
    let maxRisk = 0;

    for (const { item: file, rect: fRect } of fileRects) {
      totalLines += file.lines;
      heatSum += file.commitHeat;
      maxRisk = Math.max(maxRisk, file.riskScore);

      // Leave crisp breathing margin around every building footprint
      const margin = Math.min(0.28, fRect.w * 0.16, fRect.d * 0.16);
      const rawW = Math.max(0.6, fRect.w - margin * 2);
      const rawD = Math.max(0.6, fRect.d - margin * 2);

      // Cap footprint max width/depth so large files read as graceful towers, not flat warehouses
      const bw = Math.min(rawW, 4.6);
      const bd = Math.min(rawD, 4.6);

      // Clamp footprint aspect ratio so buildings never become razor-thin walls
      const maxRatio = 2.2;
      const finalW = bw > bd * maxRatio ? bd * maxRatio : bw;
      const finalD = bd > bw * maxRatio ? bw * maxRatio : bd;

      // Architectural logarithmic height so skyscrapers form a dramatic skyline
      const locHeight = Math.log10(Math.max(10, file.lines) + 6) * 5.2;
      const degreeBonus = Math.min(4.2, (file.importedBy.length + file.imports.length) * 0.42);
      const height = Math.max(1.1, Math.min(22, locHeight + degreeBonus - 3.6));
      if (height > maxHeight) maxHeight = height;

      buildings.push({
        filePath: file.path,
        district: file.district,
        x: fRect.x + fRect.w / 2,
        z: fRect.z + fRect.d / 2,
        width: finalW,
        depth: finalD,
        height,
        baseColor: LANGUAGE_COLORS[file.language] ?? LANGUAGE_COLORS.Other!,
        heat: file.commitHeat,
        riskScore: file.riskScore,
        highestSeverity: file.highestSeverity,
      });
    }

    districts.push({
      name: item.name,
      x: rect.x + rect.w / 2,
      z: rect.z + rect.d / 2,
      width: rect.w,
      depth: rect.d,
      fileCount: item.files.length,
      totalLines,
      avgHeat: item.files.length > 0 ? heatSum / item.files.length : 0,
      riskScore: maxRisk,
      colorIndex: idx,
    });
  });

  const radius = Math.hypot(cityWidth / 2, cityDepth / 2);

  return {
    districts,
    buildings,
    bounds: {
      width: cityWidth,
      depth: cityDepth,
      maxHeight: Math.max(4, maxHeight),
      radius,
    },
  };
}
