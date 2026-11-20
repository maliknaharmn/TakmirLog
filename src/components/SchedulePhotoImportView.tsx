import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileImage,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  type DayName,
  type ExtractedField,
  type ExtractedScheduleResult,
  type MasterScheduleByDay,
  type MuadzinRotation,
  PRAYER_ORDER,
  PRINTED_SCHEDULE_DAYS,
  type TakmirWorkspaceData,
} from '../shared/types.ts';
import { sanitizePersonName } from '../shared/evaluation.ts';
import { apiFetch } from '../shared/authClient.ts';

interface SchedulePhotoImportViewProps {
  workspace: TakmirWorkspaceData;
  onApplySchedule: (payload: {
    masterSchedule: MasterScheduleByDay;
    periodLabel: string;
    rotation: MuadzinRotation;
    weekId: string;
  }) => Promise<void>;
  onAppliedSuccess: () => void;
}

const SAMPLE_SCHEDULE_URL = '/assets/aistudio/PHOTO-2026-11-10-21-57-08_e6f633fb.jpg';

function toMasterSchedule(extracted: ExtractedScheduleResult): MasterScheduleByDay {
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

export const SchedulePhotoImportView: React.FC<SchedulePhotoImportViewProps> = ({
  workspace,
  onApplySchedule,
  onAppliedSuccess,
}) => {
  const [previewSrc, setPreviewSrc] = useState<string>('');
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [extracted, setExtracted] = useState<ExtractedScheduleResult | null>(null);
  const [targetRotation, setTargetRotation] = useState<MuadzinRotation>(
    workspace.weeks[workspace.activeWeekId]?.rotation || 'K1',
  );
  const [periodLabel, setPeriodLabel] = useState('');
  const [applying, setApplying] = useState(false);

  const compressImageIfNeeded = (
    rawDataUrl: string,
    fallbackMime: string,
  ): Promise<{ dataUrl: string; mime: string }> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        // Skip re-encoding if already reasonably sized
        if (scale === 1 && rawDataUrl.length < 1_200_000) {
          resolve({ dataUrl: rawDataUrl, mime: fallbackMime });
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: rawDataUrl, mime: fallbackMime });
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        resolve({ dataUrl: compressed, mime: 'image/jpeg' });
      };
      img.onerror = () => resolve({ dataUrl: rawDataUrl, mime: fallbackMime });
      img.src = rawDataUrl;
    });
  };

  const runExtraction = async (base64DataUrl: string, mime: string) => {
    setExtracting(true);
    setExtractError('');
    try {
      const prepared = await compressImageIfNeeded(base64DataUrl, mime);
      const res = await apiFetch('/api/schedule/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: prepared.dataUrl,
          mimeType: prepared.mime,
        }),
      });
      const rawText = await res.text();
      let data: Record<string, unknown> | null = null;
      try {
        data = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        data = null;
      }

      if (!res.ok) {
        if (res.status === 413) {
          setExtractError('Ukuran foto terlalu besar untuk server (413). Coba foto dengan resolusi lebih kecil.');
        } else if (res.status === 504) {
          setExtractError('Waktu proses AI habis di server (504). Silakan coba ulang scan foto.');
        } else if (res.status === 401) {
          setExtractError('Sesi perangkat belum terverifikasi (401). Muat ulang halaman dan masukkan PIN TAKM1R.');
        } else {
          const msg =
            (data && typeof data.error === 'string' && data.error) ||
            rawText.slice(0, 180) ||
            `Gagal mengekstrak foto jadwal (HTTP ${res.status}).`;
          setExtractError(msg);
        }
        return;
      }

      if (!data) {
        setExtractError('Respon server tidak valid saat membaca foto jadwal.');
        return;
      }

      const result = data as unknown as ExtractedScheduleResult;
      setExtracted(result);
      setPeriodLabel(result.detectedPeriodLabel || 'Jadwal Terbaru');
      if (result.detectedRotationHint === 'K1' || result.detectedRotationHint === 'K2') {
        setTargetRotation(result.detectedRotationHint);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      setExtractError(
        msg
          ? `Gagal menghubungi layanan AI: ${msg}`
          : 'Terjadi kesalahan jaringan saat menghubungi layanan AI.',
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setPreviewSrc(dataUrl);
      setMimeType(file.type || 'image/jpeg');
      setExtracted(null);
      runExtraction(dataUrl, file.type || 'image/jpeg');
    };
    reader.readAsDataURL(file);
  };

  const handleLoadSample = async () => {
    setExtracting(true);
    setExtractError('');
    try {
      const resp = await fetch(SAMPLE_SCHEDULE_URL);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        setPreviewSrc(dataUrl);
        setMimeType(blob.type || 'image/jpeg');
        setExtracted(null);
        runExtraction(dataUrl, blob.type || 'image/jpeg');
      };
      reader.readAsDataURL(blob);
    } catch {
      setExtracting(false);
      setExtractError('Gagal memuat foto contoh jadwal.');
    }
  };

  const updateFieldValue = (
    day: DayName,
    prayer: (typeof PRAYER_ORDER)[number],
    key: 'muadzin' | 'muadzinK1' | 'muadzinK2' | 'imam' | 'badal',
    nextValue: string,
  ) => {
    setExtracted((prev) => {
      if (!prev) return prev;
      const copy = structuredClone(prev);
      const clean = sanitizePersonName(nextValue);
      const target = copy.days[day][prayer] as unknown as Record<string, ExtractedField>;
      if (target[key]) {
        target[key] = {
          value: clean,
          confidence: clean ? 'high' : 'missing',
          note: clean ? 'Diperiksa admin' : 'Dikosongkan admin',
        };
      }
      return copy;
    });
  };

  const updateExtraSimple = (
    day: DayName,
    key: 'haditsSubuh' | 'piket',
    nextValue: string,
  ) => {
    setExtracted((prev) => {
      if (!prev) return prev;
      const copy = structuredClone(prev);
      copy.days[day].extraTasks[key] = {
        value: nextValue,
        confidence: nextValue.trim() ? 'high' : 'missing',
      };
      return copy;
    });
  };

  const reviewStats = useMemo(() => {
    if (!extracted) return { unclearCount: 0, diffCount: 0 };
    let unclearCount = 0;
    let diffCount = 0;
    const candidateMaster = toMasterSchedule(extracted);

    for (const day of PRINTED_SCHEDULE_DAYS) {
      const d = extracted.days[day];
      const cur = workspace.masterSchedule[day];
      const cand = candidateMaster[day];

      const checkField = (f: ExtractedField) => {
        if (f.confidence === 'low' || f.confidence === 'missing') {
          unclearCount += 1;
        }
      };

      checkField(d.Subuh.muadzinK1);
      checkField(d.Subuh.muadzinK2);
      checkField(d.Subuh.imam);
      checkField(d.Subuh.badal);
      if (cur.Subuh.muadzinK1 !== cand.Subuh.muadzinK1) diffCount += 1;
      if (cur.Subuh.muadzinK2 !== cand.Subuh.muadzinK2) diffCount += 1;
      if (cur.Subuh.imam !== cand.Subuh.imam) diffCount += 1;
      if (cur.Subuh.badal !== cand.Subuh.badal) diffCount += 1;

      for (const p of ['Dzuhur', 'Ashar', 'Maghrib', 'Isya'] as const) {
        checkField(d[p].muadzin);
        checkField(d[p].imam);
        checkField(d[p].badal);
        if (cur[p].muadzin !== cand[p].muadzin) diffCount += 1;
        if (cur[p].imam !== cand[p].imam) diffCount += 1;
        if (cur[p].badal !== cand[p].badal) diffCount += 1;
      }

      checkField(d.extraTasks.haditsSubuh);
      checkField(d.extraTasks.piket);
    }

    return { unclearCount, diffCount };
  }, [extracted, workspace.masterSchedule]);

  const handleApply = async () => {
    if (!extracted) return;
    setApplying(true);
    try {
      const nextMaster = toMasterSchedule(extracted);
      await onApplySchedule({
        masterSchedule: nextMaster,
        periodLabel: periodLabel.trim() || extracted.detectedPeriodLabel,
        rotation: targetRotation,
        weekId: workspace.activeWeekId,
      });
      onAppliedSuccess();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Upload & Reading Guide Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Update Jadwal dari Foto Cetak (Ekstraksi AI)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Unggah foto tabel jadwal cetak. AI membaca warna &amp; posisi kolom secara otomatis, lalu menampilkan layar tinjauan sebelum menimpa jadwal aktif.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLoadSample}
            disabled={extracting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <FileImage className="h-4 w-4 text-teal-700" />
            Uji dengan Foto Jadwal Contoh
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <label className="lg:col-span-5 border border-dashed border-slate-300 hover:border-teal-600 rounded-xl p-6 flex flex-col items-center justify-center text-center cursor-pointer bg-slate-50/60 hover:bg-teal-50/30 transition-colors">
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
            />
            <Upload className="h-7 w-7 text-teal-700 mb-2.5" />
            <span className="text-sm font-semibold text-slate-900">
              Pilih atau seret foto jadwal cetak
            </span>
            <span className="text-xs text-slate-500 mt-1">
              Format JPG, PNG, atau WEBP · Otomatis menandai sel buram atau terpotong
            </span>
          </label>

          <div className="lg:col-span-7 border border-slate-200 rounded-xl p-4 bg-slate-50/40 text-xs space-y-2.5">
            <div className="font-semibold text-slate-900">
              Panduan Pembacaan Visual yang Dikenali AI:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-600">
              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1">
                <div className="font-semibold text-slate-900">Waktu Subuh</div>
                <p>• Kiri Atas (Ungu): Muadzin K1</p>
                <p>• Kiri Bawah (Kuning): Muadzin K2</p>
                <p>• Kanan Atas (Biru Tua): Imam Utama</p>
                <p>• Kanan Bawah (Biru Muda): Badal</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1">
                <div className="font-semibold text-slate-900">Dzuhur – Isya &amp; Tugas</div>
                <p>• Kiri (Biru Muda): Muadzin</p>
                <p>• Kanan Atas (Biru Tua): Imam Utama</p>
                <p>• Kanan Bawah (Biru Muda): Badal</p>
                <p>• Bawah: Hadits Subuh, MC, Poster, Streamer, Piket</p>
              </div>
            </div>
          </div>
        </div>

        {extracting && (
          <div className="mt-5 rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 flex items-center gap-3 text-xs text-teal-900">
            <Loader2 className="h-4 w-4 animate-spin text-teal-700 shrink-0" />
            <span>
              AI sedang membaca setiap baris warna, shift sholat, dan mendeteksi sel yang terpotong atau tidak jelas...
            </span>
          </div>
        )}

        {extractError && (
          <div
            role="alert"
            className="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
          >
            {extractError}
          </div>
        )}
      </section>

      {/* Review & Reconciliation Split View */}
      {extracted && (
        <section className="space-y-4">
          {/* Summary & Warnings */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-teal-700 font-semibold">
                  <Sparkles className="h-4 w-4" />
                  Hasil Ekstraksi Siap Ditinjau
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                  <span>
                    Perbedaan dengan jadwal aktif:{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {reviewStats.diffCount} sel
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      reviewStats.unclearCount > 0 ? 'text-amber-700 font-medium' : 'text-emerald-700'
                    }
                  >
                    Sel perlu tinjauan / kosong:{' '}
                    <strong className="font-mono tabular-nums">
                      {reviewStats.unclearCount} sel
                    </strong>
                  </span>
                  {extracted.detectedDates.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Tanggal terdeteksi: {extracted.detectedDates.join(', ')}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  placeholder="Label periode jadwal..."
                  aria-label="Label periode jadwal"
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />

                <select
                  aria-label="Rotasi Subuh aktif"
                  value={targetRotation}
                  onChange={(e) => setTargetRotation(e.target.value as MuadzinRotation)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                >
                  <option value="K1">Aktifkan Subuh K1</option>
                  <option value="K2">Aktifkan Subuh K2</option>
                </select>

                <button
                  type="button"
                  onClick={handleApply}
                  disabled={applying}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {applying ? 'Menerapkan...' : 'Terapkan Perubahan Jadwal'}
                </button>
              </div>
            </div>

            {extracted.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                  Catatan Ketidakjelasan / Bagian Hilang dari Foto:
                </div>
                <ul className="list-disc pl-5 text-xs text-amber-800 space-y-0.5">
                  {extracted.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Photo + Editable Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {previewSrc && (
              <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                <span className="block text-xs font-semibold text-slate-700">
                  Referensi Foto Asli
                </span>
                <img
                  src={previewSrc}
                  alt="Pratinjau foto jadwal cetak"
                  referrerPolicy="no-referrer"
                  className="w-full rounded-lg border border-slate-200 object-contain max-h-[540px] bg-slate-50"
                />
              </div>
            )}

            <div
              className={`${
                previewSrc ? 'xl:col-span-8' : 'xl:col-span-12'
              } bg-white border border-slate-200 rounded-xl overflow-x-auto`}
            >
              <table className="w-full border-collapse text-xs min-w-[820px]">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="px-3 py-2.5 text-left font-semibold border-r border-slate-700 w-24">
                      Waktu
                    </th>
                    {PRINTED_SCHEDULE_DAYS.map((day) => (
                      <th
                        key={day}
                        className="px-2 py-2.5 text-center font-semibold border-r border-slate-700 last:border-r-0"
                      >
                        {day}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PRAYER_ORDER.map((prayer) => (
                    <tr key={prayer} className="border-b border-slate-200">
                      <td className="px-3 py-2 font-semibold text-slate-900 bg-slate-50 border-r border-slate-200 align-top">
                        {prayer}
                      </td>
                      {PRINTED_SCHEDULE_DAYS.map((day) => {
                        const d = extracted.days[day];
                        const renderInput = (
                          field: ExtractedField,
                          key: 'muadzin' | 'muadzinK1' | 'muadzinK2' | 'imam' | 'badal',
                          label: string,
                        ) => {
                          const isWarning =
                            field.confidence === 'low' || field.confidence === 'missing';
                          return (
                            <div key={key} className="space-y-0.5">
                              <span className="block text-[10px] text-slate-400">
                                {label}
                              </span>
                              <input
                                type="text"
                                value={field.value}
                                title={field.note || label}
                                onChange={(e) =>
                                  updateFieldValue(day, prayer, key, e.target.value)
                                }
                                placeholder="Kosong"
                                className={`w-full rounded px-1.5 py-1 text-[11px] border focus:outline-none focus:border-teal-700 ${
                                  isWarning
                                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                                    : 'bg-white border-slate-200 text-slate-900'
                                }`}
                              />
                            </div>
                          );
                        };

                        if (prayer === 'Subuh') {
                          return (
                            <td
                              key={day}
                              className="p-2 border-r border-slate-200 last:border-r-0 align-top space-y-1.5"
                            >
                              {renderInput(d.Subuh.muadzinK1, 'muadzinK1', 'K1 (Ungu)')}
                              {renderInput(d.Subuh.muadzinK2, 'muadzinK2', 'K2 (Kuning)')}
                              {renderInput(d.Subuh.imam, 'imam', 'Imam')}
                              {renderInput(d.Subuh.badal, 'badal', 'Badal')}
                            </td>
                          );
                        }

                        const pData = d[prayer];
                        return (
                          <td
                            key={day}
                            className="p-2 border-r border-slate-200 last:border-r-0 align-top space-y-1.5"
                          >
                            {renderInput(pData.muadzin, 'muadzin', 'Muadzin')}
                            {renderInput(pData.imam, 'imam', 'Imam')}
                            {renderInput(pData.badal, 'badal', 'Badal')}
                          </td>
                        );
                      })}
                    </tr>
                  ))}

                  {/* Extra Simple Editable Rows */}
                  <tr className="border-b border-slate-200">
                    <td className="px-3 py-2 font-semibold text-slate-900 bg-slate-50 border-r border-slate-200">
                      Hadits Subuh
                    </td>
                    {PRINTED_SCHEDULE_DAYS.map((day) => {
                      const f = extracted.days[day].extraTasks.haditsSubuh;
                      const isWarn = f.confidence === 'low' || f.confidence === 'missing';
                      return (
                        <td
                          key={day}
                          className="p-2 border-r border-slate-200 last:border-r-0"
                        >
                          <input
                            type="text"
                            value={f.value}
                            onChange={(e) =>
                              updateExtraSimple(day, 'haditsSubuh', e.target.value)
                            }
                            placeholder="Kosong"
                            className={`w-full rounded px-1.5 py-1 text-[11px] border ${
                              isWarn
                                ? 'bg-amber-50 border-amber-300'
                                : 'bg-white border-slate-200'
                            }`}
                          />
                        </td>
                      );
                    })}
                  </tr>

                  <tr>
                    <td className="px-3 py-2 font-semibold text-slate-900 bg-slate-50 border-r border-slate-200">
                      Piket
                    </td>
                    {PRINTED_SCHEDULE_DAYS.map((day) => {
                      const f = extracted.days[day].extraTasks.piket;
                      const isWarn = f.confidence === 'low' || f.confidence === 'missing';
                      return (
                        <td
                          key={day}
                          className="p-2 border-r border-slate-200 last:border-r-0"
                        >
                          <input
                            type="text"
                            value={f.value}
                            onChange={(e) =>
                              updateExtraSimple(day, 'piket', e.target.value)
                            }
                            placeholder="Nama | Nama"
                            className={`w-full rounded px-1.5 py-1 text-[11px] border ${
                              isWarn
                                ? 'bg-amber-50 border-amber-300'
                                : 'bg-white border-slate-200'
                            }`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
