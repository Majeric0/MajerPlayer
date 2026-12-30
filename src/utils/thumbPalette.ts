import { PaletteColors } from '../types/customization';

export type AmbilightGrid = Array<[number, number, number]>; // 5 cols x 3 rows = 15 zones

export interface AnalyzedThumbnail {
  palette: PaletteColors;
  cropScale: number;
  grid: AmbilightGrid;
}

function boostTuple(r: number, g: number, b: number, fallback: [number, number, number] = [140, 95, 220]): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max < 24) {
    return fallback;
  }
  const lum = (r + g + b) / 3;
  const satGain = max - min < 22 ? 1.18 : 1.32;
  const brightGain = lum < 60 ? 1.55 : lum < 110 ? 1.26 : lum < 165 ? 1.08 : 1.0;
  const scale = (v: number) =>
    Math.max(12, Math.min(255, Math.round((lum + (v - lum) * satGain) * brightGain)));
  return [scale(r), scale(g), scale(b)];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function gridFromPalette(palette: PaletteColors): AmbilightGrid {
  const l = palette.left;
  const c = palette.center;
  const r = palette.right;
  const blend = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t)
  ];
  const row: [number, number, number][] = [
    l,
    blend(l, c, 0.5),
    c,
    blend(c, r, 0.5),
    r
  ];
  return [...row, ...row, ...row];
}

export function extractSpatialGridFromPixels(
  data: Uint8ClampedArray,
  SW: number,
  SH: number,
  fallbackPalette?: PaletteColors
): {
  grid: AmbilightGrid;
  palette: PaletteColors;
  top: number;
  bottom: number;
  left: number;
  right: number;
} {
  const isRowBar = (y: number) => {
    let sum = 0;
    let minB = 255;
    let maxB = 0;
    let count = 0;
    for (let x = 2; x < SW - 2; x += 2) {
      const i = (y * SW + x) * 4;
      const b = (data[i] + data[i + 1] + data[i + 2]) / 3;
      sum += b;
      if (b < minB) minB = b;
      if (b > maxB) maxB = b;
      count++;
    }
    const avg = sum / Math.max(1, count);
    return avg < 24 || (maxB - minB < 9 && avg < 82);
  };

  const isColBar = (x: number, yStart: number, yEnd: number) => {
    let sum = 0;
    let minB = 255;
    let maxB = 0;
    let count = 0;
    for (let y = yStart; y < yEnd; y += 2) {
      const i = (y * SW + x) * 4;
      const b = (data[i] + data[i + 1] + data[i + 2]) / 3;
      sum += b;
      if (b < minB) minB = b;
      if (b > maxB) maxB = b;
      count++;
    }
    if (!count) return false;
    const avg = sum / count;
    return avg < 24 || (maxB - minB < 9 && avg < 88);
  };

  let top = 0;
  while (top < Math.floor(SH * 0.36) && isRowBar(top)) top++;
  let bottom = SH - 1;
  while (bottom > Math.ceil(SH * 0.64) && isRowBar(bottom)) bottom--;

  let left = 0;
  while (left < Math.floor(SW * 0.32) && isColBar(left, top, bottom + 1)) left++;
  let right = SW - 1;
  while (right > Math.ceil(SW * 0.68) && isColBar(right, top, bottom + 1)) right--;

  const activeW = Math.max(1, right - left + 1);
  const activeH = Math.max(1, bottom - top + 1);

  const COLS = 5;
  const ROWS = 3;
  const buckets = Array.from({ length: COLS * ROWS }, () => ({ r: 0, g: 0, b: 0, w: 0 }));
  let totalR = 0;
  let totalG = 0;
  let totalB = 0;
  let totalW = 0;

  for (let y = top; y <= bottom; y++) {
    const ny = (y - top) / activeH;
    const row = Math.min(ROWS - 1, Math.floor(ny * ROWS));
    for (let x = left; x <= right; x++) {
      const nx = (x - left) / activeW;
      const col = Math.min(COLS - 1, Math.floor(nx * COLS));
      const i = (y * SW + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = (r + g + b) / 3;
      if (lum < 12) continue;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;
      // Weight perimeter & saturated pixels slightly stronger like youtube-ambilight
      const edgeWeight =
        nx < 0.16 || nx > 0.84 || ny < 0.2 || ny > 0.8 ? 1.45 : 0.9;
      const weight = (1 + sat / 180) * edgeWeight;

      const cell = buckets[row * COLS + col];
      cell.r += r * weight;
      cell.g += g * weight;
      cell.b += b * weight;
      cell.w += weight;

      totalR += r * weight;
      totalG += g * weight;
      totalB += b * weight;
      totalW += weight;
    }
  }

  const fbCenter: [number, number, number] = fallbackPalette?.center || [124, 92, 224];
  const avgOverall: [number, number, number] =
    totalW > 0
      ? boostTuple(totalR / totalW, totalG / totalW, totalB / totalW, fbCenter)
      : fbCenter;

  const grid: AmbilightGrid = buckets.map((cell) =>
    cell.w > 0.5
      ? boostTuple(cell.r / cell.w, cell.g / cell.w, cell.b / cell.w, avgOverall)
      : avgOverall
  );

  const avgCells = (indices: number[]): [number, number, number] => {
    let r = 0;
    let g = 0;
    let b = 0;
    for (const idx of indices) {
      r += grid[idx][0];
      g += grid[idx][1];
      b += grid[idx][2];
    }
    const n = indices.length || 1;
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  };

  const leftColor = avgCells([0, 5, 10]);
  const centerColor = avgCells([2, 7, 12]);
  const rightColor = avgCells([4, 9, 14]);
  const accentSource = boostTuple(centerColor[0], centerColor[1], centerColor[2], centerColor);

  return {
    grid,
    top,
    bottom,
    left,
    right,
    palette: {
      left: leftColor,
      center: centerColor,
      right: rightColor,
      accent: rgbToHex(accentSource[0], accentSource[1], accentSource[2])
    }
  };
}

let frameScratchCanvas: HTMLCanvasElement | null = null;
let frameScratchCtx: CanvasRenderingContext2D | null = null;

export function extractFrameGridFromImage(
  img: HTMLImageElement,
  sx = 0,
  sy = 0,
  sw = img.naturalWidth,
  sh = img.naturalHeight,
  fallbackPalette?: PaletteColors
): { grid: AmbilightGrid; palette: PaletteColors } | null {
  if (!img || !img.complete || img.naturalWidth === 0 || sw <= 0 || sh <= 0) return null;
  const SW = 45;
  const SH = 27;
  if (!frameScratchCanvas) {
    frameScratchCanvas = document.createElement('canvas');
    frameScratchCanvas.width = SW;
    frameScratchCanvas.height = SH;
    frameScratchCtx = frameScratchCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!frameScratchCtx) return null;

  try {
    frameScratchCtx.clearRect(0, 0, SW, SH);
    frameScratchCtx.drawImage(img, sx, sy, sw, sh, 0, 0, SW, SH);
    const data = frameScratchCtx.getImageData(0, 0, SW, SH).data;
    const { grid, palette } = extractSpatialGridFromPixels(data, SW, SH, fallbackPalette);
    return { grid, palette };
  } catch {
    return null;
  }
}

const MAX_THUMB_CACHE = 120;
const analyzedThumbCache = new Map<string, Promise<AnalyzedThumbnail | null>>();

export function analyzeThumbnailUrl(url: string): Promise<AnalyzedThumbnail | null> {
  if (!url) return Promise.resolve(null);
  const existing = analyzedThumbCache.get(url);
  if (existing) {
    analyzedThumbCache.delete(url);
    analyzedThumbCache.set(url, existing);
    return existing;
  }

  const pending = new Promise<AnalyzedThumbnail | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const nw = img.naturalWidth || 120;
      const nh = img.naturalHeight || 90;
      const SW = 120;
      const SH = Math.max(48, Math.round((nh / nw) * SW));
      const canvas = document.createElement('canvas');
      canvas.width = SW;
      canvas.height = SH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        analyzedThumbCache.delete(url);
        resolve(null);
        return;
      }

      let data: Uint8ClampedArray;
      try {
        ctx.drawImage(img, 0, 0, SW, SH);
        data = ctx.getImageData(0, 0, SW, SH).data;
      } catch {
        analyzedThumbCache.delete(url);
        resolve(null);
        return;
      }

      const { grid, palette, top, bottom, left, right } = extractSpatialGridFromPixels(data, SW, SH);
      const maxX = Math.max(left / SW, 1 - (right + 1) / SW);
      const maxY = Math.max(top / SH, 1 - (bottom + 1) / SH);
      let cropScale = 1;
      if (maxX > 0.02 || maxY > 0.02) {
        const sX = 1 / Math.max(0.45, 1 - 2 * maxX);
        const sY = 1 / Math.max(0.45, 1 - 2 * maxY);
        cropScale = Math.min(2.15, Math.max(1.06, Math.max(sX, sY) * 1.04));
      } else if (/hqdefault|sddefault/i.test(url)) {
        cropScale = 1.34;
      }

      resolve({ cropScale, palette, grid });
    };
    img.onerror = () => {
      analyzedThumbCache.delete(url);
      resolve(null);
    };
    img.src = url;
  });

  if (analyzedThumbCache.size >= MAX_THUMB_CACHE) {
    const oldestKey = analyzedThumbCache.keys().next().value;
    if (oldestKey) analyzedThumbCache.delete(oldestKey);
  }
  analyzedThumbCache.set(url, pending);
  return pending;
}
