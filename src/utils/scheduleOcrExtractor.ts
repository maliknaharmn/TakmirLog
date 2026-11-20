import { createWorker, PSM } from 'tesseract.js';
import {
  type ExtractedField,
  type ExtractedScheduleResult,
  PRINTED_SCHEDULE_DAYS,
} from '../shared/types.ts';

export interface OcrProgressUpdate {
  percent: number;
  stage: string;
  detail?: string;
}

type ColorClass =
  | 'purple'
  | 'yellow'
  | 'cyan'
  | 'dark_blue'
  | 'light_blue'
  | 'pink'
  | 'cream'
  | 'green'
  | 'white'
  | 'dark'
  | 'unknown';

interface RectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return [h, s, v];
}

function classifyPixelHsv(r: number, g: number, b: number): ColorClass {
  const [h, s, v] = rgbToHsv(r, g, b);
  if (v < 36) return 'dark';
  if (s < 10 && v > 91) return 'white';

  // Green (Piket)
  if (h >= 110 && h <= 168 && s >= 35 && v >= 45) return 'green';
  // Cyan (Dzuhur-Isya Muadzin)
  if (h >= 175 && h <= 203 && s >= 42 && v >= 52) return 'cyan';
  // Purple (Subuh K1)
  if (h >= 236 && h <= 295 && s >= 12 && v >= 55) return 'purple';
  // Yellow (Subuh K2)
  if (h >= 38 && h <= 68 && s >= 35 && v >= 68) return 'yellow';
  // Dark Blue (Imam Utama) vs Light Blue (Badal)
  if (h >= 198 && h <= 238) {
    if (s >= 28 && v >= 48) return 'dark_blue';
    if (s >= 5 && s < 28 && v >= 78) return 'light_blue';
  }
  // Pink (Hadits Subuh)
  if ((h >= 315 || h <= 18) && s >= 8 && s <= 48 && v >= 75) return 'pink';
  // Cream / Peach (MC / Poster / Streamer)
  if (h >= 18 && h <= 46 && s >= 6 && s <= 35 && v >= 82) return 'cream';

  return 'unknown';
}

function dominantColorInRect(
  data: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  rect: RectBox,
): { color: ColorClass; coverage: number } {
  const padX = Math.max(2, Math.round((rect.x2 - rect.x1) * 0.12));
  const padY = Math.max(2, Math.round((rect.y2 - rect.y1) * 0.14));
  const xStart = Math.max(0, rect.x1 + padX);
  const xEnd = Math.min(imgW - 1, rect.x2 - padX);
  const yStart = Math.max(0, rect.y1 + padY);
  const yEnd = Math.min(imgH - 1, rect.y2 - padY);

  const counts = new Map<ColorClass, number>();
  let total = 0;

  for (let y = yStart; y <= yEnd; y += 2) {
    for (let x = xStart; x <= xEnd; x += 2) {
      const idx = (y * imgW + x) * 4;
      const cls = classifyPixelHsv(data[idx], data[idx + 1], data[idx + 2]);
      if (cls === 'dark') continue;
      counts.set(cls, (counts.get(cls) || 0) + 1);
      total += 1;
    }
  }

  let best: ColorClass = 'unknown';
  let bestCount = 0;
  for (const [k, c] of counts.entries()) {
    if (c > bestCount) {
      best = k;
      bestCount = c;
    }
  }

  return {
    color: best,
    coverage: total > 0 ? bestCount / total : 0,
  };
}

function clusterPeaks(indices: number[], maxGap = 6): number[] {
  if (indices.length === 0) return [];
  const groups: number[][] = [[indices[0]]];
  for (let i = 1; i < indices.length; i++) {
    const prevGroup = groups[groups.length - 1];
    if (indices[i] - prevGroup[prevGroup.length - 1] <= maxGap) {
      prevGroup.push(indices[i]);
    } else {
      groups.push([indices[i]]);
    }
  }
  return groups.map((g) => Math.round(g.reduce((a, b) => a + b, 0) / g.length));
}

function detectHorizontalBands(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Array<{ y1: number; y2: number }> {
  const activeRows: boolean[] = new Array(height).fill(false);

  for (let y = 0; y < height; y++) {
    let nonWhite = 0;
    const step = 2;
    let sampled = 0;
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      if (r < 242 || g < 242 || b < 242) {
        nonWhite += 1;
      }
      sampled += 1;
    }
    if (sampled > 0 && nonWhite / sampled >= 0.35) {
      activeRows[y] = true;
    }
  }

  const bands: Array<{ y1: number; y2: number }> = [];
  let inBand = false;
  let start = 0;

  for (let y = 0; y < height; y++) {
    if (activeRows[y] && !inBand) {
      inBand = true;
      start = y;
    } else if (!activeRows[y] && inBand) {
      inBand = false;
      if (y - start >= Math.max(16, Math.round(height * 0.03))) {
        bands.push({ y1: start, y2: y - 1 });
      }
    }
  }
  if (inBand && height - start >= Math.max(16, Math.round(height * 0.03))) {
    bands.push({ y1: start, y2: height - 1 });
  }
  return bands;
}

function detectGridLinesInBand(
  data: Uint8ClampedArray,
  width: number,
  y1: number,
  y2: number,
): { hLines: number[]; vLines: number[]; xStart: number; xEnd: number } {
  // Find horizontal extent of dark/non-white content in this band
  let xStart = width;
  let xEnd = 0;
  for (let y = y1; y <= y2; y += 3) {
    for (let x = 0; x < width; x += 2) {
      const idx = (y * width + x) * 4;
      if (data[idx] < 238 || data[idx + 1] < 238 || data[idx + 2] < 238) {
        if (x < xStart) xStart = x;
        if (x > xEnd) xEnd = x;
      }
    }
  }
  if (xEnd <= xStart) {
    xStart = 0;
    xEnd = width - 1;
  }

  const bandW = xEnd - xStart + 1;
  const bandH = y2 - y1 + 1;

  // Horizontal dark lines spanning >= 45% of band width
  const rawHRows: number[] = [];
  for (let y = y1; y <= y2; y++) {
    let dark = 0;
    let total = 0;
    for (let x = xStart; x <= xEnd; x += 2) {
      const idx = (y * width + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      if (lum < 95) dark += 1;
      total += 1;
    }
    if (total > 0 && dark / total >= 0.45) {
      rawHRows.push(y);
    }
  }

  // Vertical dark lines spanning >= 45% of band height
  const rawVCols: number[] = [];
  for (let x = xStart; x <= xEnd; x++) {
    let dark = 0;
    let total = 0;
    for (let y = y1; y <= y2; y += 2) {
      const idx = (y * width + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      if (lum < 95) dark += 1;
      total += 1;
    }
    if (total > 0 && dark / total >= 0.48) {
      rawVCols.push(x);
    }
  }

  const hLines = clusterPeaks(rawHRows, Math.max(4, Math.round(bandH * 0.015)));
  const vLines = clusterPeaks(rawVCols, Math.max(4, Math.round(bandW * 0.01)));

  return { hLines, vLines, xStart, xEnd };
}

function findInnerDividerX(
  data: Uint8ClampedArray,
  width: number,
  x1: number,
  x2: number,
  y1: number,
  y2: number,
): number {
  const span = x2 - x1;
  const searchStart = x1 + Math.round(span * 0.35);
  const searchEnd = x1 + Math.round(span * 0.65);
  let bestX = Math.round((x1 + x2) / 2);
  let bestScore = 0;

  for (let x = searchStart; x <= searchEnd; x++) {
    let dark = 0;
    let count = 0;
    for (let y = y1 + 3; y <= y2 - 3; y += 2) {
      const idx = (y * width + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      if (lum < 100) dark += 1;
      count += 1;
    }
    const ratio = count > 0 ? dark / count : 0;
    if (ratio > bestScore) {
      bestScore = ratio;
      bestX = x;
    }
  }
  return bestScore >= 0.45 ? bestX : Math.round((x1 + x2) / 2);
}

function findInnerDividerY(
  data: Uint8ClampedArray,
  width: number,
  x1: number,
  x2: number,
  y1: number,
  y2: number,
): number {
  const span = y2 - y1;
  const searchStart = y1 + Math.round(span * 0.35);
  const searchEnd = y1 + Math.round(span * 0.65);
  let bestY = Math.round((y1 + y2) / 2);
  let bestScore = 0;

  for (let y = searchStart; y <= searchEnd; y++) {
    let dark = 0;
    let count = 0;
    for (let x = x1 + 3; x <= x2 - 3; x += 2) {
      const idx = (y * width + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      if (lum < 100) dark += 1;
      count += 1;
    }
    const ratio = count > 0 ? dark / count : 0;
    if (ratio > bestScore) {
      bestScore = ratio;
      bestY = y;
    }
  }
  return bestScore >= 0.4 ? bestY : Math.round((y1 + y2) / 2);
}

function renderCellForOcr(
  srcCanvas: HTMLCanvasElement,
  srcData: Uint8ClampedArray,
  rect: RectBox,
): HTMLCanvasElement {
  const insetX = Math.max(3, Math.round((rect.x2 - rect.x1) * 0.04));
  const insetY = Math.max(3, Math.round((rect.y2 - rect.y1) * 0.06));
  const sx = Math.max(0, rect.x1 + insetX);
  const sy = Math.max(0, rect.y1 + insetY);
  const sw = Math.max(8, rect.x2 - insetX - sx);
  const sh = Math.max(8, rect.y2 - insetY - sy);

  // Estimate background luminance using top-left/bottom-right margin samples
  const lums: number[] = [];
  for (let y = sy; y < sy + sh; y += 2) {
    for (let x = sx; x < sx + sw; x += 2) {
      const idx = (y * srcCanvas.width + x) * 4;
      lums.push(0.299 * srcData[idx] + 0.587 * srcData[idx + 1] + 0.114 * srcData[idx + 2]);
    }
  }
  lums.sort((a, b) => a - b);
  const bgLum = lums[Math.floor(lums.length * 0.72)] || 200;

  const scale = sw < 140 ? 3 : 2;
  const pad = 16;
  const outW = sw * scale + pad * 2;
  const outH = sh * scale + pad * 2;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return outCanvas;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, sx, sy, sw, sh, pad, pad, sw * scale, sh * scale);

  // Contrast-stretch colored background to pure white, dark text to black
  const imgData = ctx.getImageData(0, 0, outW, outH);
  const d = imgData.data;
  const textThreshold = Math.max(85, bgLum - 42);
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (lum < textThreshold) {
      const val = Math.max(0, Math.min(255, Math.round((lum / textThreshold) * 110)));
      d[i] = val;
      d[i + 1] = val;
      d[i + 2] = val;
    } else {
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return outCanvas;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }
  return dp[m][n];
}

function normalizeOcrName(
  rawText: string,
  confidenceScore: number,
  knownRoster: string[],
  expectedColor: ColorClass,
  detectedColor: ColorClass,
  edgeClipped: boolean,
): ExtractedField {
  const cleaned = rawText
    .replace(/[\r\n]+/g, ' ')
    .replace(/[|_~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === '.') {
    return {
      value: '',
      confidence: 'missing',
      note: edgeClipped
        ? 'Sel terpotong di tepi foto atau kosong.'
        : 'Sel kosong atau berisi "-".',
    };
  }

  // Keep composite names like AAW/Arga/Nabil as low-confidence for admin review
  if (cleaned.includes('/') && cleaned.split('/').length >= 2) {
    return {
      value: cleaned,
      confidence: 'low',
      note: 'Teks berisi beberapa nama/singkatan, perlu konfirmasi admin.',
    };
  }

  // Common OCR cleanup for known prefixes
  let candidate = cleaned
    .replace(/^Bpk[\s.\-_]*bpk$/i, 'Bpk-bpk')
    .replace(/^Bp[kl][\s.\-_]*bp[kl]$/i, 'Bpk-bpk')
    .replace(/^Khat[il1]b$/i, 'Khatib');

  const lowerCand = candidate.toLowerCase();
  let matchedExact = false;
  let bestDist = Infinity;
  let bestMatch = candidate;

  for (const name of knownRoster) {
    const lowerName = name.toLowerCase();
    if (lowerName === lowerCand) {
      bestMatch = name;
      matchedExact = true;
      bestDist = 0;
      break;
    }
    const maxAllowed = lowerName.length >= 6 ? 2 : lowerName.length >= 4 ? 1 : 0;
    if (maxAllowed > 0) {
      const dist = levenshtein(lowerCand, lowerName);
      if (dist <= maxAllowed && dist < bestDist) {
        bestDist = dist;
        bestMatch = name;
      }
    }
  }

  const colorMismatch =
    detectedColor !== 'unknown' &&
    detectedColor !== 'white' &&
    detectedColor !== expectedColor;

  let finalConf: ExtractedField['confidence'] = 'medium';
  const notes: string[] = [];

  if (edgeClipped) {
    finalConf = 'low';
    notes.push('Tepi kanan sel terpotong pada foto');
  } else if (confidenceScore < 55 && !matchedExact && bestDist > 1) {
    finalConf = 'low';
    notes.push(`Akurasi OCR rendah (${Math.round(confidenceScore)}%)`);
  } else if (matchedExact || bestDist === 1 || confidenceScore >= 72) {
    finalConf = colorMismatch ? 'medium' : 'high';
  }

  if (colorMismatch) {
    notes.push(`Warna sel terdeteksi ${detectedColor}, diharapkan ${expectedColor}`);
  }

  return {
    value: bestMatch,
    confidence: finalConf,
    note: notes.length > 0 ? notes.join(' · ') : undefined,
  };
}

function parseExtraMultiLineCell(
  rawText: string,
  confidenceScore: number,
  knownRoster: string[],
  edgeClipped: boolean,
): Array<{ label: string; field: ExtractedField }> {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const out: Array<{ label: string; field: ExtractedField }> = [];
  for (const line of lines) {
    // Match optional tag like "(s)", "(m)", "(j)", "(p)" at end or standalone "-"
    const tagMatch = line.match(/^(.*?)(?:\s*\(([smjp])\)|\s+-)?$/i);
    const body = (tagMatch?.[1] || line).trim();
    const label = (tagMatch?.[2] || '').toLowerCase();

    if (!body || body === '-' || body === '—') {
      continue;
    }

    const field = normalizeOcrName(
      body,
      confidenceScore,
      knownRoster,
      'cream',
      'cream',
      edgeClipped,
    );
    if (field.value) {
      out.push({ label, field });
    }
  }
  return out;
}

function loadImageToCanvas(dataUrl: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const targetMinW = 1400;
      const targetMaxW = 2200;
      let scale = 1;
      if (img.width < targetMinW) {
        scale = Math.min(2.2, targetMinW / img.width);
      } else if (img.width > targetMaxW) {
        scale = targetMaxW / img.width;
      }
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas 2D context tidak tersedia.'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas);
    };
    img.onerror = () => reject(new Error('Gagal memuat gambar foto jadwal.'));
    img.src = dataUrl;
  });
}

export async function extractScheduleWithCvOcr(
  imageDataUrl: string,
  knownRoster: string[],
  onProgress: (update: OcrProgressUpdate) => void,
): Promise<ExtractedScheduleResult> {
  onProgress({
    percent: 4,
    stage: 'Memuat gambar & menormalisasi resolusi...',
    detail: 'Menyiapkan kanvas piksel untuk deteksi garis tabel',
  });

  const canvas = await loadImageToCanvas(imageDataUrl);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Gagal membaca data piksel gambar.');
  }
  const { width, height } = canvas;
  const srcData = ctx.getImageData(0, 0, width, height).data;

  onProgress({
    percent: 10,
    stage: 'Mendeteksi blok tabel, garis batas kolom, dan peta warna HSV...',
    detail: 'Memisahkan tabel Sholat 5 Waktu, Tugas Tambahan, dan Piket',
  });

  const bands = detectHorizontalBands(srcData, width, height);
  if (bands.length === 0) {
    throw new Error('Struktur tabel jadwal tidak terdeteksi pada gambar.');
  }

  // Main prayer table is the tallest band
  const mainBand = bands.reduce((best, b) =>
    b.y2 - b.y1 > best.y2 - best.y1 ? b : best,
  );
  const mainGrid = detectGridLinesInBand(srcData, width, mainBand.y1, mainBand.y2);

  const warnings: string[] = [
    'Tanggal periode tidak tercetak di gambar; sesuaikan Label Periode & Rotasi K1/K2 sebelum menerapkan.',
  ];

  // Build 6 prayer-table horizontal rows (Header + 5 prayers)
  let rowBounds: Array<{ y1: number; y2: number }> = [];
  if (mainGrid.hLines.length >= 7) {
    // Pick the 7 main horizontal lines (outer top/bottom + 5 inner prayer separators)
    // Filter out sub-row lines (which don't span col0) by taking full-width lines
    const fullWidthHRows: number[] = [];
    const col0TestEnd =
      mainGrid.vLines.length >= 2
        ? mainGrid.vLines[1]
        : mainGrid.xStart + Math.round((mainGrid.xEnd - mainGrid.xStart) * 0.11);

    for (const y of mainGrid.hLines) {
      let darkInCol0 = 0;
      let totalCol0 = 0;
      for (let x = mainGrid.xStart + 4; x <= col0TestEnd - 4; x += 2) {
        const idx = (y * width + x) * 4;
        const lum = 0.299 * srcData[idx] + 0.587 * srcData[idx + 1] + 0.114 * srcData[idx + 2];
        if (lum < 105) darkInCol0 += 1;
        totalCol0 += 1;
      }
      if (totalCol0 > 0 && darkInCol0 / totalCol0 >= 0.5) {
        fullWidthHRows.push(y);
      }
    }

    if (fullWidthHRows.length >= 7) {
      const picked = [
        fullWidthHRows[0],
        ...fullWidthHRows.slice(1, 6),
        fullWidthHRows[fullWidthHRows.length - 1],
      ];
      for (let i = 0; i < 6; i++) {
        rowBounds.push({ y1: picked[i], y2: picked[i + 1] });
      }
    }
  }

  if (rowBounds.length !== 6) {
    // Fallback proportional slicing inside mainBand
    const totalH = mainBand.y2 - mainBand.y1;
    const headerH = Math.round(totalH * 0.115);
    const prayerH = (totalH - headerH) / 5;
    rowBounds = [{ y1: mainBand.y1, y2: mainBand.y1 + headerH }];
    for (let i = 0; i < 5; i++) {
      rowBounds.push({
        y1: Math.round(mainBand.y1 + headerH + i * prayerH),
        y2: Math.round(mainBand.y1 + headerH + (i + 1) * prayerH),
      });
    }
    warnings.push('Garis horizontal beberapa baris kurang tegas; digunakan pemetaan proporsional.');
  }

  // Build 8 vertical column bounds (Waktu + 7 days)
  let colBounds: Array<{ x1: number; x2: number; clipped: boolean }> = [];
  if (mainGrid.vLines.length >= 8) {
    const lines = [...mainGrid.vLines];
    if (lines.length === 8) {
      lines.push(mainGrid.xEnd);
    }
    const useLines = lines.slice(0, 9);
    for (let i = 0; i < 8; i++) {
      const clipped = i === 7 && useLines[i + 1] >= width - 4;
      colBounds.push({ x1: useLines[i], x2: useLines[i + 1], clipped });
    }
  } else {
    const totalW = mainGrid.xEnd - mainGrid.xStart;
    const labelW = Math.round(totalW * 0.1);
    const dayW = (totalW - labelW) / 7;
    colBounds = [{ x1: mainGrid.xStart, x2: mainGrid.xStart + labelW, clipped: false }];
    for (let i = 0; i < 7; i++) {
      const x1 = Math.round(mainGrid.xStart + labelW + i * dayW);
      const x2 = Math.round(mainGrid.xStart + labelW + (i + 1) * dayW);
      colBounds.push({ x1, x2, clipped: i === 6 && x2 >= width - 4 });
    }
    warnings.push('Sebagian garis vertikal kolom kurang tegas; digunakan estimasi lebar kolom.');
  }

  // Locate Middle Extra Table & Bottom Piket Band
  const lowerBands = bands
    .filter((b) => b.y1 > mainBand.y2 + 6)
    .sort((a, b) => a.y1 - b.y1);
  const extraBand = lowerBands.find((b) => b.y2 - b.y1 > height * 0.14);
  const piketBand = lowerBands.find(
    (b) => b !== extraBand && b.y2 - b.y1 >= height * 0.035 && b.y2 - b.y1 <= height * 0.11,
  );

  onProgress({
    percent: 16,
    stage: 'Memuat mesin OCR lokal (WebAssembly)...',
    detail: 'Menyiapkan worker pengenalan karakter per sel',
  });

  const worker = await createWorker('eng');
  const fullRoster = Array.from(new Set([...knownRoster, 'Bpk-bpk', 'Khatib']));

  type CellTask = {
    label: string;
    rect: RectBox;
    psm: PSM;
    onResult: (text: string, confidence: number) => void;
  };
  const tasks: CellTask[] = [];

  const daysOut = {} as ExtractedScheduleResult['days'];
  const emptyField = (): ExtractedField => ({
    value: '',
    confidence: 'missing',
    note: 'Belum terisi.',
  });

  for (const day of PRINTED_SCHEDULE_DAYS) {
    daysOut[day] = {
      Subuh: {
        muadzinK1: emptyField(),
        muadzinK2: emptyField(),
        imam: emptyField(),
        badal: emptyField(),
      },
      Dzuhur: { muadzin: emptyField(), imam: emptyField(), badal: emptyField() },
      Ashar: { muadzin: emptyField(), imam: emptyField(), badal: emptyField() },
      Maghrib: { muadzin: emptyField(), imam: emptyField(), badal: emptyField() },
      Isya: { muadzin: emptyField(), imam: emptyField(), badal: emptyField() },
      extraTasks: {
        haditsSubuh: emptyField(),
        mc: [],
        poster: [],
        streamer: [],
        piket: emptyField(),
      },
    };
  }

  // Queue 5-prayer cell tasks (days 0..6 map to colBounds 1..7)
  const regularPrayers = ['Dzuhur', 'Ashar', 'Maghrib', 'Isya'] as const;
  for (let dIdx = 0; dIdx < PRINTED_SCHEDULE_DAYS.length; dIdx++) {
    const day = PRINTED_SCHEDULE_DAYS[dIdx];
    const col = colBounds[dIdx + 1];

    // Row 1: Subuh (4 sub-cells: K1 Purple, K2 Yellow, Imam DarkBlue, Badal LightBlue)
    const subuhRow = rowBounds[1];
    const subMidX = findInnerDividerX(srcData, width, col.x1, col.x2, subuhRow.y1, subuhRow.y2);
    const subMidY = findInnerDividerY(srcData, width, col.x1, col.x2, subuhRow.y1, subuhRow.y2);

    const subCells: Array<{
      key: 'muadzinK1' | 'muadzinK2' | 'imam' | 'badal';
      rect: RectBox;
      expected: ColorClass;
      roleLabel: string;
    }> = [
      {
        key: 'muadzinK1',
        rect: { x1: col.x1, y1: subuhRow.y1, x2: subMidX, y2: subMidY },
        expected: 'purple',
        roleLabel: `${day} · Subuh K1 (Ungu)`,
      },
      {
        key: 'muadzinK2',
        rect: { x1: col.x1, y1: subMidY, x2: subMidX, y2: subuhRow.y2 },
        expected: 'yellow',
        roleLabel: `${day} · Subuh K2 (Kuning)`,
      },
      {
        key: 'imam',
        rect: { x1: subMidX, y1: subuhRow.y1, x2: col.x2, y2: subMidY },
        expected: 'dark_blue',
        roleLabel: `${day} · Subuh Imam (Biru Tua)`,
      },
      {
        key: 'badal',
        rect: { x1: subMidX, y1: subMidY, x2: col.x2, y2: subuhRow.y2 },
        expected: 'light_blue',
        roleLabel: `${day} · Subuh Badal (Biru Muda)`,
      },
    ];

    for (const sc of subCells) {
      const detColor = dominantColorInRect(srcData, width, height, sc.rect).color;
      tasks.push({
        label: sc.roleLabel,
        rect: sc.rect,
        psm: PSM.SINGLE_LINE,
        onResult: (text, conf) => {
          daysOut[day].Subuh[sc.key] = normalizeOcrName(
            text,
            conf,
            fullRoster,
            sc.expected,
            detColor,
            col.clipped,
          );
        },
      });
    }

    // Rows 2..5: Dzuhur, Ashar, Maghrib, Isya (3 sub-cells: Muadzin Cyan, Imam DarkBlue, Badal LightBlue)
    for (let pIdx = 0; pIdx < regularPrayers.length; pIdx++) {
      const prayer = regularPrayers[pIdx];
      const pRow = rowBounds[pIdx + 2];
      const pMidX = findInnerDividerX(srcData, width, col.x1, col.x2, pRow.y1, pRow.y2);
      const pMidY = findInnerDividerY(srcData, width, pMidX, col.x2, pRow.y1, pRow.y2);

      const muRect: RectBox = { x1: col.x1, y1: pRow.y1, x2: pMidX, y2: pRow.y2 };
      const imRect: RectBox = { x1: pMidX, y1: pRow.y1, x2: col.x2, y2: pMidY };
      const baRect: RectBox = { x1: pMidX, y1: pMidY, x2: col.x2, y2: pRow.y2 };

      const muColor = dominantColorInRect(srcData, width, height, muRect).color;
      const imColor = dominantColorInRect(srcData, width, height, imRect).color;
      const baColor = dominantColorInRect(srcData, width, height, baRect).color;

      tasks.push(
        {
          label: `${day} · ${prayer} Muadzin`,
          rect: muRect,
          psm: PSM.SINGLE_LINE,
          onResult: (text, conf) => {
            daysOut[day][prayer].muadzin = normalizeOcrName(
              text,
              conf,
              fullRoster,
              'cyan',
              muColor,
              col.clipped,
            );
          },
        },
        {
          label: `${day} · ${prayer} Imam`,
          rect: imRect,
          psm: PSM.SINGLE_LINE,
          onResult: (text, conf) => {
            daysOut[day][prayer].imam = normalizeOcrName(
              text,
              conf,
              fullRoster,
              'dark_blue',
              imColor,
              col.clipped,
            );
          },
        },
        {
          label: `${day} · ${prayer} Badal`,
          rect: baRect,
          psm: PSM.SINGLE_LINE,
          onResult: (text, conf) => {
            daysOut[day][prayer].badal = normalizeOcrName(
              text,
              conf,
              fullRoster,
              'light_blue',
              baColor,
              col.clipped,
            );
          },
        },
      );
    }
  }

  // Queue Extra Tasks table (Hadits Subuh, MC, Poster, Streamer)
  if (extraBand) {
    const extraGrid = detectGridLinesInBand(srcData, width, extraBand.y1, extraBand.y2);
    const eRows: Array<{ y1: number; y2: number }> = [];
    if (extraGrid.hLines.length >= 5) {
      const picked = [
        extraGrid.hLines[0],
        ...extraGrid.hLines.slice(1, 4),
        extraGrid.hLines[extraGrid.hLines.length - 1],
      ];
      for (let i = 0; i < 4; i++) {
        eRows.push({ y1: picked[i], y2: picked[i + 1] });
      }
    } else {
      const eH = (extraBand.y2 - extraBand.y1) / 4;
      for (let i = 0; i < 4; i++) {
        eRows.push({
          y1: Math.round(extraBand.y1 + i * eH),
          y2: Math.round(extraBand.y1 + (i + 1) * eH),
        });
      }
    }

    for (let dIdx = 0; dIdx < PRINTED_SCHEDULE_DAYS.length; dIdx++) {
      const day = PRINTED_SCHEDULE_DAYS[dIdx];
      const col = colBounds[dIdx + 1];
      const rightEdgeClipped = col.x2 >= width - 6 || col.clipped;

      if (rightEdgeClipped && day === 'Ahad') {
        warnings.push('Sebagian kolom tugas tambahan hari Ahad tampak terpotong di tepi kanan foto.');
      }

      // Hadits Subuh (Pink)
      const haditsRect: RectBox = {
        x1: col.x1,
        y1: eRows[0].y1,
        x2: Math.min(width - 1, col.x2),
        y2: eRows[0].y2,
      };
      const haditsColor = dominantColorInRect(srcData, width, height, haditsRect).color;
      tasks.push({
        label: `${day} · Hadits Subuh`,
        rect: haditsRect,
        psm: PSM.SINGLE_LINE,
        onResult: (text, conf) => {
          daysOut[day].extraTasks.haditsSubuh = normalizeOcrName(
            text,
            conf,
            fullRoster,
            'pink',
            haditsColor,
            rightEdgeClipped,
          );
        },
      });

      const extraKinds = ['mc', 'poster', 'streamer'] as const;
      for (let kIdx = 0; kIdx < extraKinds.length; kIdx++) {
        const kind = extraKinds[kIdx];
        const rowRect: RectBox = {
          x1: col.x1,
          y1: eRows[kIdx + 1].y1,
          x2: Math.min(width - 1, col.x2),
          y2: eRows[kIdx + 1].y2,
        };
        tasks.push({
          label: `${day} · ${kind.toUpperCase()}`,
          rect: rowRect,
          psm: PSM.SINGLE_BLOCK,
          onResult: (text, conf) => {
            daysOut[day].extraTasks[kind] = parseExtraMultiLineCell(
              text,
              conf,
              fullRoster,
              rightEdgeClipped,
            );
          },
        });
      }
    }
  }

  // Queue Piket row (Green)
  if (piketBand) {
    for (let dIdx = 0; dIdx < PRINTED_SCHEDULE_DAYS.length; dIdx++) {
      const day = PRINTED_SCHEDULE_DAYS[dIdx];
      const col = colBounds[dIdx + 1];
      const piketRect: RectBox = {
        x1: col.x1,
        y1: piketBand.y1,
        x2: Math.min(width - 1, col.x2),
        y2: piketBand.y2,
      };
      const piketColor = dominantColorInRect(srcData, width, height, piketRect).color;
      tasks.push({
        label: `${day} · Piket (Hijau)`,
        rect: piketRect,
        psm: PSM.SINGLE_LINE,
        onResult: (text, conf) => {
          const cleanedPiket = text
            .split('|')
            .map((part) =>
              normalizeOcrName(
                part,
                conf,
                fullRoster,
                'green',
                piketColor,
                col.clipped,
              ).value,
            )
            .filter(Boolean)
            .join(' | ');
          daysOut[day].extraTasks.piket = {
            value: cleanedPiket,
            confidence: cleanedPiket ? (conf >= 55 ? 'high' : 'low') : 'missing',
            note: cleanedPiket ? undefined : 'Piket tidak terdeteksi.',
          };
        },
      });
    }
  }

  try {
    let lastPsm: PSM | null = null;
    const totalTasks = tasks.length;

    for (let i = 0; i < totalTasks; i++) {
      const task = tasks[i];
      if (lastPsm !== task.psm) {
        await worker.setParameters({ tessedit_pageseg_mode: task.psm });
        lastPsm = task.psm;
      }

      const cellCanvas = renderCellForOcr(canvas, srcData, task.rect);
      const { data } = await worker.recognize(cellCanvas);
      task.onResult(data.text || '', data.confidence || 0);

      const pct = Math.min(97, 18 + Math.round(((i + 1) / totalTasks) * 79));
      onProgress({
        percent: pct,
        stage:
          'Sistem sedang membaca setiap baris warna, shift sholat, dan mendeteksi sel yang terpotong atau tidak jelas...',
        detail: `${task.label} (${i + 1}/${totalTasks})`,
      });
    }
  } finally {
    await worker.terminate();
  }

  onProgress({
    percent: 100,
    stage: 'Ekstraksi selesai! Menyiapkan tabel tinjauan...',
    detail: `${tasks.length} sel berhasil diproses tanpa API key`,
  });

  return {
    detectedPeriodLabel: 'Jadwal Mingguan Masjid',
    detectedDates: [],
    detectedRotationHint: 'unknown',
    warnings: Array.from(new Set(warnings)),
    days: daysOut,
  };
}
