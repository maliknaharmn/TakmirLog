import {
  type DayName,
  type ExtractedField,
  type ExtractedScheduleResult,
  type MasterScheduleByDay,
  PRINTED_SCHEDULE_DAYS,
  type TakmirWorkspaceData,
} from '../shared/types.ts';
import { sanitizePersonName } from '../shared/evaluation.ts';

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fencedMatch) {
    return fencedMatch[1].trim();
  }
  return trimmed;
}

function parseJsonFlexible(rawText: string): unknown {
  const cleaned = stripMarkdownFences(rawText);
  if (!cleaned) {
    throw new Error('Teks JSON masih kosong.');
  }

  try {
    return JSON.parse(cleaned);
  } catch (primaryErr) {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const sliced = cleaned.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(sliced);
      } catch {
        // Fall through to report primary JSON syntax error
      }
    }
    const detail = primaryErr instanceof Error ? primaryErr.message : 'Sintaks JSON tidak valid.';
    throw new Error(`Format JSON tidak valid (${detail}).`);
  }
}

function sanitizeField(
  raw: unknown,
  uncertainNote?: string,
): ExtractedField {
  const isObj = raw !== null && typeof raw === 'object' && !Array.isArray(raw);
  const obj = isObj ? (raw as Record<string, unknown>) : null;
  const rawVal = String(obj ? obj.value ?? obj.name ?? '' : raw ?? '').trim();
  const isBlank =
    !rawVal ||
    rawVal === '-' ||
    rawVal === '—' ||
    rawVal.toLowerCase() === 'missing' ||
    rawVal.toLowerCase() === 'kosong';

  if (isBlank) {
    return {
      value: '',
      confidence: 'missing',
      note:
        (obj && typeof obj.note === 'string' ? obj.note : undefined) ||
        uncertainNote ||
        'Kosong atau tidak terisi pada jadwal.',
    };
  }

  const rawConf = obj && typeof obj.confidence === 'string' ? obj.confidence : undefined;
  const validConf =
    rawConf === 'high' || rawConf === 'medium' || rawConf === 'low' || rawConf === 'missing'
      ? rawConf
      : undefined;

  const hasAmbiguity =
    Boolean(uncertainNote) ||
    rawVal.includes('?') ||
    rawVal.split('/').length >= 3;

  return {
    value: rawVal,
    confidence: validConf || (hasAmbiguity ? 'low' : 'high'),
    note:
      (obj && typeof obj.note === 'string' ? obj.note : undefined) ||
      uncertainNote,
  };
}

function normalizeTagList(
  rawList: unknown,
): { label: string; field: ExtractedField }[] {
  if (!rawList) return [];

  if (typeof rawList === 'string') {
    return rawList
      .split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((entry) => parseTagTextLine(entry));
  }

  if (!Array.isArray(rawList)) return [];

  const out: { label: string; field: ExtractedField }[] = [];
  for (const item of rawList) {
    if (typeof item === 'string') {
      const parsed = parseTagTextLine(item);
      if (parsed.field.value) out.push(parsed);
      continue;
    }
    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const label = String(obj.label ?? '').trim().toLowerCase();
      const field = sanitizeField(obj.field ?? obj.value ?? obj.name ?? '');
      if (field.value) {
        out.push({ label, field });
      }
    }
  }
  return out;
}

export function parseTagTextLine(line: string): { label: string; field: ExtractedField } {
  const cleaned = line.trim();
  const tagMatch = cleaned.match(/^(.*?)\s*\(([a-zA-Z]{1,3})\)$/);
  const label = tagMatch ? tagMatch[2].toLowerCase() : '';
  const body = (tagMatch ? tagMatch[1] : cleaned).trim();
  return {
    label,
    field: sanitizeField(body),
  };
}

export function formatTagListForTextarea(
  items: { label: string; field: ExtractedField }[],
): string {
  return items
    .map((item) => {
      const val = item.field.value.trim();
      if (!val) return '';
      return item.label.trim() ? `${val} (${item.label.trim()})` : val;
    })
    .filter(Boolean)
    .join('\n');
}

export function parseTextareaToTagList(
  text: string,
): { label: string; field: ExtractedField }[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => parseTagTextLine(line))
    .filter((item) => Boolean(item.field.value));
}

function normalizePiketField(rawPiket: unknown, uncertainNote?: string): ExtractedField {
  if (Array.isArray(rawPiket)) {
    const joined = rawPiket
      .map((p) => sanitizePersonName(String(p ?? '')))
      .filter(Boolean)
      .join(' | ');
    return sanitizeField(joined, uncertainNote);
  }
  return sanitizeField(rawPiket, uncertainNote);
}

function findDayEntry(
  daysInput: Record<string, unknown>,
  day: DayName,
): { entry: Record<string, unknown> | null; matched: boolean } {
  const candidates =
    day === 'Jumat'
      ? ['Jumat', "Jum'at", 'jumat', "jum'at"]
      : day === 'Ahad'
        ? ['Ahad', 'Minggu', 'ahad', 'minggu']
        : [day, day.toLowerCase()];

  for (const key of candidates) {
    const candidate = daysInput[key];
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      return { entry: candidate as Record<string, unknown>, matched: true };
    }
  }
  return { entry: null, matched: false };
}

export function parseAndNormalizeScheduleJson(rawText: string): ExtractedScheduleResult {
  const parsed = parseJsonFlexible(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Root JSON harus berupa objek jadwal ({ ... }).');
  }

  const root = parsed as Record<string, unknown>;

  // Support both wrapped `{ days: { Senin: ... } }` and direct `{ Senin: ... }`
  const rawDaysCandidate =
    root.days && typeof root.days === 'object' && !Array.isArray(root.days)
      ? (root.days as Record<string, unknown>)
      : root;

  const uncertainMap = new Map<string, string>();
  if (Array.isArray(root.uncertainCells)) {
    for (const item of root.uncertainCells as Array<Record<string, unknown>>) {
      const d = String(item?.day || '').trim().toLowerCase();
      const s = String(item?.slot || '').trim().toLowerCase();
      if (d && s) {
        uncertainMap.set(`${d}::${s}`, String(item?.reason || 'Perlu verifikasi admin.'));
      }
    }
  }

  const getUncertain = (day: DayName, slotKey: string) =>
    uncertainMap.get(`${day.toLowerCase()}::${slotKey.toLowerCase()}`);

  const normalizedDays = {} as ExtractedScheduleResult['days'];
  let matchedDayCount = 0;
  const missingDays: DayName[] = [];

  for (const day of PRINTED_SCHEDULE_DAYS) {
    const { entry, matched } = findDayEntry(rawDaysCandidate, day);
    if (matched) {
      matchedDayCount += 1;
    } else {
      missingDays.push(day);
    }

    const d = entry || {};
    const subuh = (d.Subuh || d.subuh || {}) as Record<string, unknown>;
    const dzuhur = (d.Dzuhur || d.dzuhur || {}) as Record<string, unknown>;
    const ashar = (d.Ashar || d.ashar || {}) as Record<string, unknown>;
    const maghrib = (d.Maghrib || d.maghrib || {}) as Record<string, unknown>;
    const isya = (d.Isya || d.isya || {}) as Record<string, unknown>;
    const extra = (d.extraTasks || d.extra || {}) as Record<string, unknown>;

    normalizedDays[day] = {
      Subuh: {
        muadzinK1: sanitizeField(subuh.muadzinK1, getUncertain(day, 'Subuh.muadzinK1')),
        muadzinK2: sanitizeField(subuh.muadzinK2, getUncertain(day, 'Subuh.muadzinK2')),
        imam: sanitizeField(subuh.imam, getUncertain(day, 'Subuh.imam')),
        badal: sanitizeField(subuh.badal, getUncertain(day, 'Subuh.badal')),
      },
      Dzuhur: {
        muadzin: sanitizeField(dzuhur.muadzin, getUncertain(day, 'Dzuhur.muadzin')),
        imam: sanitizeField(dzuhur.imam, getUncertain(day, 'Dzuhur.imam')),
        badal: sanitizeField(dzuhur.badal, getUncertain(day, 'Dzuhur.badal')),
      },
      Ashar: {
        muadzin: sanitizeField(ashar.muadzin, getUncertain(day, 'Ashar.muadzin')),
        imam: sanitizeField(ashar.imam, getUncertain(day, 'Ashar.imam')),
        badal: sanitizeField(ashar.badal, getUncertain(day, 'Ashar.badal')),
      },
      Maghrib: {
        muadzin: sanitizeField(maghrib.muadzin, getUncertain(day, 'Maghrib.muadzin')),
        imam: sanitizeField(maghrib.imam, getUncertain(day, 'Maghrib.imam')),
        badal: sanitizeField(maghrib.badal, getUncertain(day, 'Maghrib.badal')),
      },
      Isya: {
        muadzin: sanitizeField(isya.muadzin, getUncertain(day, 'Isya.muadzin')),
        imam: sanitizeField(isya.imam, getUncertain(day, 'Isya.imam')),
        badal: sanitizeField(isya.badal, getUncertain(day, 'Isya.badal')),
      },
      extraTasks: {
        haditsSubuh: sanitizeField(extra.haditsSubuh, getUncertain(day, 'extraTasks.haditsSubuh')),
        mc: normalizeTagList(extra.mc),
        poster: normalizeTagList(extra.poster),
        streamer: normalizeTagList(extra.streamer),
        piket: normalizePiketField(extra.piket, getUncertain(day, 'extraTasks.piket')),
      },
    };
  }

  if (matchedDayCount === 0) {
    throw new Error(
      'Struktur hari (Senin sampai Ahad) tidak ditemukan. Pastikan JSON memiliki kunci "days" atau nama hari.',
    );
  }

  const warnings: string[] = Array.isArray(root.warnings)
    ? root.warnings.map((w) => String(w).trim()).filter(Boolean)
    : [];

  if (missingDays.length > 0) {
    warnings.push(
      `Hari berikut tidak ditemukan di JSON dan ditandai kosong: ${missingDays.join(', ')}.`,
    );
  }

  const rotationHint =
    root.detectedRotationHint === 'K1' || root.detectedRotationHint === 'K2'
      ? root.detectedRotationHint
      : 'unknown';

  const rawPeriod = String(root.detectedPeriodLabel || '').trim();
  const periodLabel =
    !rawPeriod || rawPeriod.toLowerCase() === 'missing' || rawPeriod.toLowerCase() === 'none'
      ? 'Jadwal Mingguan Masjid'
      : rawPeriod;

  return {
    detectedPeriodLabel: periodLabel,
    detectedDates: Array.isArray(root.detectedDates)
      ? root.detectedDates.map((d) => String(d).trim()).filter(Boolean)
      : [],
    detectedRotationHint: rotationHint,
    warnings: Array.from(new Set(warnings)),
    days: normalizedDays,
  };
}

export function buildGenAiSchedulePrompt(
  takmirList: string[],
  guestList: string[],
): string {
  const takmirText = takmirList.length > 0 ? takmirList.join(', ') : '-';
  const guestText = guestList.length > 0 ? guestList.join(', ') : '-';

  return `Baca foto tabel jadwal imam, muadzin, dan tugas Takmir Masjid Pogung Raya yang saya lampirkan, lalu ubah menjadi JSON valid sesuai aturan berikut:

1. PEMETAAN HARI (7 KOLOM)
   - Gunakan kunci tepat: "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Ahad".
   - Jika tertulis "Jum'at" petakan ke "Jumat". Jika tertulis "Minggu" petakan ke "Ahad".

2. ATURAN WARNA & POSISI SEL SHOLAT 5 WAKTU
   - WAKTU SUBUH:
     * Kiri atas (warna ungu) -> muadzinK1
     * Kiri bawah (warna kuning) -> muadzinK2
     * Kanan atas (warna biru tua) -> imam
     * Kanan bawah (warna biru muda) -> badal
   - WAKTU DZUHUR, ASHAR, MAGHRIB, ISYA:
     * Kiri (warna biru muda/cyan) -> muadzin
     * Kanan atas (warna biru tua) -> imam
     * Kanan bawah (warna biru muda) -> badal
   - ATURAN KHUSUS JUMAT & LABEL TETAP:
     * Pada Jumat Dzuhur, jika tertulis khatib/imam jumat gunakan "Khatib" (atau nama yang tercetak).
     * Jika tertulis "Bpk-bpk" tulis tepat "Bpk-bpk".

3. ATURAN TUGAS TAMBAHAN (BAGIAN BAWAH)
   - haditsSubuh (baris merah muda/pink): string nama petugas.
   - mc, poster, streamer (baris krem): array objek [{"label":"s"|"m"|"j"|"p"|"", "name":"Nama"}] (isi "label" sesuai huruf tag kecil di sebelah nama jika ada, atau "" jika tanpa tag).
   - piket (baris paling bawah warna hijau): array nama ["Nama1", "Nama2"] atau string "Nama1 | Nama2".

4. DAFTAR NAMA RESMI AKTIF (GUNAKAN EJAAN INI JIKA COCOK)
   - 12 Takmir Muda: ${takmirText}
   - Imam / Tamu / Label Khusus: ${guestText}

5. PENANGANAN DATA KOSONG / BURAM / TERPOTONG
   - Jika sel berisi "-" atau kosong, isi "" (string kosong).
   - Untuk sel yang buram, terpotong di tepi foto, atau berisi singkatan meragukan, Anda boleh:
     * mengisi objek {"value": "Tebakan", "confidence": "low", "note": "alasan"}, ATAU
     * mengisi string biasa lalu mencatatnya di array "warnings" / "uncertainCells".
   - Jika tanggal/periode cetak tidak terlihat di foto, isi "detectedDates": [] dan beri catatan di "warnings".

6. FORMAT OUTPUT JSON (KEMBALIKAN HANYA BLOK JSON VALID TANPA TEKS TAMBAHAN)
{
  "detectedPeriodLabel": "Jadwal Mingguan Masjid",
  "detectedDates": [],
  "detectedRotationHint": "unknown",
  "warnings": [],
  "days": {
    "Senin": {
      "Subuh": { "muadzinK1": "", "muadzinK2": "", "imam": "", "badal": "" },
      "Dzuhur": { "muadzin": "", "imam": "", "badal": "" },
      "Ashar": { "muadzin": "", "imam": "", "badal": "" },
      "Maghrib": { "muadzin": "", "imam": "", "badal": "" },
      "Isya": { "muadzin": "", "imam": "", "badal": "" },
      "extraTasks": {
        "haditsSubuh": "",
        "mc": [{ "label": "s", "name": "" }],
        "poster": [{ "label": "", "name": "" }],
        "streamer": [{ "label": "m", "name": "" }],
        "piket": ["Nama1", "Nama2"]
      }
    },
    "Selasa": { "...struktur sama..." },
    "Rabu": { "...struktur sama..." },
    "Kamis": { "...struktur sama..." },
    "Jumat": { "...struktur sama..." },
    "Sabtu": { "...struktur sama..." },
    "Ahad": { "...struktur sama..." }
  }
}`;
}

export function buildSampleScheduleJson(workspace: TakmirWorkspaceData): string {
  const days = {} as Record<DayName, unknown>;
  for (const day of PRINTED_SCHEDULE_DAYS) {
    const src = workspace.masterSchedule[day];
    days[day] = {
      Subuh: { ...src.Subuh },
      Dzuhur: { ...src.Dzuhur },
      Ashar: { ...src.Ashar },
      Maghrib: { ...src.Maghrib },
      Isya: { ...src.Isya },
      extraTasks: {
        haditsSubuh: src.extraTasks.haditsSubuh,
        mc: src.extraTasks.mc.map((item) => ({ label: item.label, name: item.name })),
        poster: src.extraTasks.poster.map((item) => ({ label: item.label, name: item.name })),
        streamer: src.extraTasks.streamer.map((item) => ({
          label: item.label,
          name: item.name,
        })),
        piket: [...src.extraTasks.piket],
      },
    };
  }

  return JSON.stringify(
    {
      detectedPeriodLabel: workspace.schedulePeriodLabel || 'Jadwal Mingguan Masjid',
      detectedDates: [],
      detectedRotationHint: workspace.weeks[workspace.activeWeekId]?.rotation || 'K1',
      warnings: [],
      days,
    },
    null,
    2,
  );
}

export function extractedToMasterSchedule(
  extracted: ExtractedScheduleResult,
): MasterScheduleByDay {
  const out = {} as MasterScheduleByDay;
  for (const day of PRINTED_SCHEDULE_DAYS) {
    const d = extracted.days[day];
    out[day] = {
      Subuh: {
        muadzinK1: sanitizePersonName(d.Subuh.muadzinK1.value),
        muadzinK2: sanitizePersonName(d.Subuh.muadzinK2.value),
        imam: sanitizePersonName(d.Subuh.imam.value),
        badal: sanitizePersonName(d.Subuh.badal.value),
      },
      Dzuhur: {
        muadzin: sanitizePersonName(d.Dzuhur.muadzin.value),
        imam: sanitizePersonName(d.Dzuhur.imam.value),
        badal: sanitizePersonName(d.Dzuhur.badal.value),
      },
      Ashar: {
        muadzin: sanitizePersonName(d.Ashar.muadzin.value),
        imam: sanitizePersonName(d.Ashar.imam.value),
        badal: sanitizePersonName(d.Ashar.badal.value),
      },
      Maghrib: {
        muadzin: sanitizePersonName(d.Maghrib.muadzin.value),
        imam: sanitizePersonName(d.Maghrib.imam.value),
        badal: sanitizePersonName(d.Maghrib.badal.value),
      },
      Isya: {
        muadzin: sanitizePersonName(d.Isya.muadzin.value),
        imam: sanitizePersonName(d.Isya.imam.value),
        badal: sanitizePersonName(d.Isya.badal.value),
      },
      extraTasks: {
        haditsSubuh: sanitizePersonName(d.extraTasks.haditsSubuh.value),
        mc: d.extraTasks.mc
          .map((item) => ({
            label: item.label.trim(),
            name: sanitizePersonName(item.field.value),
          }))
          .filter((item) => Boolean(item.name)),
        poster: d.extraTasks.poster
          .map((item) => ({
            label: item.label.trim(),
            name: sanitizePersonName(item.field.value),
          }))
          .filter((item) => Boolean(item.name)),
        streamer: d.extraTasks.streamer
          .map((item) => ({
            label: item.label.trim(),
            name: sanitizePersonName(item.field.value),
          }))
          .filter((item) => Boolean(item.name)),
        piket: d.extraTasks.piket.value
          .split('|')
          .map((s) => sanitizePersonName(s))
          .filter(Boolean),
      },
    };
  }
  return out;
}
