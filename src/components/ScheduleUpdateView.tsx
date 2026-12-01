import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  FileJson,
  Loader2,
  RotateCcw,
  Trash2,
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
import {
  buildGenAiSchedulePrompt,
  buildSampleScheduleJson,
  extractedToMasterSchedule,
  formatTagListForTextarea,
  parseAndNormalizeScheduleJson,
  parseTextareaToTagList,
} from '../utils/scheduleJsonImport.ts';

interface ScheduleUpdateViewProps {
  workspace: TakmirWorkspaceData;
  onApplySchedule: (payload: {
    masterSchedule: MasterScheduleByDay;
    periodLabel: string;
    rotation: MuadzinRotation;
    weekId: string;
  }) => Promise<void>;
  onAppliedSuccess: () => void;
}

export const ScheduleUpdateView: React.FC<ScheduleUpdateViewProps> = ({
  workspace,
  onApplySchedule,
  onAppliedSuccess,
}) => {
  const [jsonInput, setJsonInput] = useState('');
  const [sourceLabel, setSourceLabel] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [parseError, setParseError] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copyFallbackNote, setCopyFallbackNote] = useState('');
  const [promptExpanded, setPromptExpanded] = useState(false);

  const [extracted, setExtracted] = useState<ExtractedScheduleResult | null>(null);
  const [targetRotation, setTargetRotation] = useState<MuadzinRotation>(
    workspace.weeks[workspace.activeWeekId]?.rotation || 'K1',
  );
  const [periodLabel, setPeriodLabel] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');

  const genAiPrompt = useMemo(
    () => buildGenAiSchedulePrompt(workspace.takmirList, workspace.guestList),
    [workspace.takmirList, workspace.guestList],
  );

  const loadJsonPayload = (rawText: string, label: string) => {
    setParseError('');
    setApplyError('');
    try {
      const normalized = parseAndNormalizeScheduleJson(rawText);
      setExtracted(normalized);
      setPeriodLabel(normalized.detectedPeriodLabel || 'Jadwal Mingguan Masjid');
      if (
        normalized.detectedRotationHint === 'K1' ||
        normalized.detectedRotationHint === 'K2'
      ) {
        setTargetRotation(normalized.detectedRotationHint);
      }
      setSourceLabel(label);
    } catch (err: unknown) {
      setExtracted(null);
      setParseError(
        err instanceof Error ? err.message : 'Gagal membaca format JSON jadwal.',
      );
    }
  };

  const handleCopyPrompt = async () => {
    setCopyFallbackNote('');
    try {
      await navigator.clipboard.writeText(genAiPrompt);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2200);
    } catch {
      setPromptExpanded(true);
      setCopyFallbackNote(
        'Akses clipboard otomatis diblokir browser. Buka pratinjau prompt di bawah lalu salin manual (Ctrl+C / Cmd+C).',
      );
    }
  };

  const handleDownloadSample = () => {
    const sampleContent = buildSampleScheduleJson(workspace);
    const blob = new Blob([sampleContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'contoh-jadwal-takmir.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleFileImport = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setJsonInput(content);
      loadJsonPayload(content, `File: ${file.name}`);
    };
    reader.onerror = () => {
      setParseError('Gagal membaca berkas JSON dari perangkat.');
    };
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFileImport(file);
    }
  };

  const handlePasteFromClipboard = async () => {
    setParseError('');
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setParseError('Clipboard kosong. Salin JSON dari Gen AI terlebih dahulu.');
        return;
      }
      setJsonInput(text);
      loadJsonPayload(text, 'Tempel dari Clipboard');
    } catch {
      setParseError(
        'Browser tidak mengizinkan baca clipboard otomatis. Silakan tempel langsung (Ctrl+V / Cmd+V) ke kotak editor JSON.',
      );
    }
  };

  const handleClearInput = () => {
    setJsonInput('');
    setSourceLabel('');
    setParseError('');
    setApplyError('');
    setExtracted(null);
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

  const updateExtraTagged = (
    day: DayName,
    key: 'mc' | 'poster' | 'streamer',
    rawLines: string,
  ) => {
    setExtracted((prev) => {
      if (!prev) return prev;
      const copy = structuredClone(prev);
      copy.days[day].extraTasks[key] = parseTextareaToTagList(rawLines);
      return copy;
    });
  };

  const reviewStats = useMemo(() => {
    if (!extracted) return { unclearCount: 0, diffCount: 0 };
    let unclearCount = 0;
    let diffCount = 0;
    const candidateMaster = extractedToMasterSchedule(extracted);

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
      if (cur.extraTasks.haditsSubuh !== cand.extraTasks.haditsSubuh) diffCount += 1;
      if (cur.extraTasks.piket.join(' | ') !== cand.extraTasks.piket.join(' | ')) diffCount += 1;
      if (JSON.stringify(cur.extraTasks.mc) !== JSON.stringify(cand.extraTasks.mc)) diffCount += 1;
      if (JSON.stringify(cur.extraTasks.poster) !== JSON.stringify(cand.extraTasks.poster)) {
        diffCount += 1;
      }
      if (JSON.stringify(cur.extraTasks.streamer) !== JSON.stringify(cand.extraTasks.streamer)) {
        diffCount += 1;
      }
    }

    return { unclearCount, diffCount };
  }, [extracted, workspace.masterSchedule]);

  const handleApply = async () => {
    if (!extracted) return;
    setApplying(true);
    setApplyError('');
    try {
      const nextMaster = extractedToMasterSchedule(extracted);
      await onApplySchedule({
        masterSchedule: nextMaster,
        periodLabel: periodLabel.trim() || extracted.detectedPeriodLabel,
        rotation: targetRotation,
        weekId: workspace.activeWeekId,
      });
      onAppliedSuccess();
    } catch (err: unknown) {
      setApplyError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan jadwal baru ke server.',
      );
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Step 1: Gen AI Prompt & Visual Rules */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-lg font-bold text-slate-900">
              01. Salin Panduan &amp; Prompt untuk Gen AI
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Gunakan Gen AI pilihan Anda (ChatGPT, Gemini, atau Claude) untuk membaca foto tabel jadwal cetak menjadi JSON, lalu unggah atau tempel hasilnya di Langkah 2.
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 pt-1">
              <span className="font-mono tabular-nums">
                {workspace.takmirList.length} Takmir Muda
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {workspace.guestList.length} Imam / Tamu aktif otomatis disematkan
              </span>
              <span aria-hidden="true">·</span>
              <span>Mendukung format JSON ringkas maupun lengkap</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-slate-600" />
              Unduh Contoh JSON
            </button>
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedPrompt ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Prompt Tersalin
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Salin Prompt Gen AI
                </>
              )}
            </button>
          </div>
        </div>

        {/* Clean visual rules summary without nested bordered card sandwiches */}
        <div className="border-t border-slate-200 pt-4 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-slate-600">
          <div className="space-y-1">
            <div className="font-semibold text-slate-900">1. Waktu Subuh</div>
            <p>Kiri Atas (Ungu): Muadzin K1</p>
            <p>Kiri Bawah (Kuning): Muadzin K2</p>
            <p>Kanan Atas (Biru Tua): Imam Utama</p>
            <p>Kanan Bawah (Biru Muda): Badal</p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-900">2. Dzuhur – Isya</div>
            <p>Kiri (Biru Muda): Muadzin</p>
            <p>Kanan Atas (Biru Tua): Imam Utama</p>
            <p>Kanan Bawah (Biru Muda): Badal</p>
            <p>Jumat Dzuhur: isi Khatib / Bpk-bpk</p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-900">3. Tugas Tambahan &amp; Alur</div>
            <p>Merah Muda: Hadits Subuh · Hijau: Piket</p>
            <p>Krem: MC, Poster, Streamer (opsional tag s/m/j/p)</p>
            <p>Lampirkan foto + prompt di Gen AI, lalu salin JSON hasil</p>
          </div>
        </div>

        {copyFallbackNote && (
          <div
            role="status"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
          >
            {copyFallbackNote}
          </div>
        )}

        <div className="border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={() => setPromptExpanded((v) => !v)}
            className="text-xs font-medium text-teal-800 hover:text-teal-900 underline underline-offset-4 whitespace-nowrap"
          >
            {promptExpanded
              ? 'Sembunyikan pratinjau teks prompt'
              : 'Lihat pratinjau teks prompt lengkap'}
          </button>

          {promptExpanded && (
            <textarea
              readOnly
              value={genAiPrompt}
              rows={12}
              aria-label="Pratinjau prompt siap salin untuk Gen AI"
              onFocus={(e) => e.currentTarget.select()}
              className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 p-3.5 font-mono text-[11px] leading-relaxed text-slate-800 focus:border-teal-700 focus:outline-none"
            />
          )}
        </div>
      </section>

      {/* Step 2: Upload JSON File OR Copy-Paste JSON Text */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              02. Unggah File JSON atau Tempel Teks JSON
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pilih berkas <code className="font-mono">.json</code> atau tempel langsung respons JSON dari Gen AI (blok kode markdown otomatis dibersihkan).
            </p>
          </div>
          {sourceLabel && (
            <span className="text-xs font-medium text-teal-800 whitespace-nowrap shrink-0">
              Sumber dimuat: {sourceLabel}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`lg:col-span-5 border border-dashed rounded-xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
              dragActive
                ? 'border-teal-700 bg-teal-50/50'
                : 'border-slate-300 bg-slate-50/60 hover:border-teal-600 hover:bg-teal-50/30'
            }`}
          >
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                handleFileImport(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Upload className="h-7 w-7 text-teal-700 mb-2.5" />
            <span className="text-sm font-semibold text-slate-900">
              Pilih atau seret file jadwal JSON
            </span>
            <span className="text-xs text-slate-500 mt-1">
              Hanya format <code className="font-mono">.json</code> · Otomatis membuka pratinjau tabel
            </span>
          </label>

          <div className="lg:col-span-7 flex flex-col gap-3">
            <textarea
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              rows={8}
              aria-label="Editor copy-paste JSON jadwal"
              placeholder='Tempel (Ctrl+V) hasil JSON dari ChatGPT / Gemini / Claude di sini...'
              className="w-full flex-1 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:bg-white focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-slate-600" />
                  Tempel dari Clipboard
                </button>
                {(jsonInput || extracted) && (
                  <button
                    type="button"
                    onClick={handleClearInput}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Bersihkan
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => loadJsonPayload(jsonInput, 'Copy-Paste Editor JSON')}
                disabled={!jsonInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <FileJson className="h-3.5 w-3.5" />
                Muat &amp; Tinjau JSON
              </button>
            </div>
          </div>
        </div>

        {parseError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
          >
            {parseError}
          </div>
        )}
      </section>

      {/* Step 3: Editable Preview & Confirmation */}
      {extracted && (
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  03. Pratinjau &amp; Konfirmasi Jadwal Baru
                </h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span>
                    Perbedaan dengan jadwal aktif:{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {reviewStats.diffCount} sel
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      reviewStats.unclearCount > 0
                        ? 'text-amber-700 font-medium'
                        : 'text-emerald-700'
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
                      <span className="tabular-nums">
                        Tanggal: {extracted.detectedDates.join(', ')}
                      </span>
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
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />

                <select
                  aria-label="Rotasi Subuh aktif"
                  value={targetRotation}
                  onChange={(e) => setTargetRotation(e.target.value as MuadzinRotation)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
                >
                  <option value="K1">Aktifkan Subuh K1</option>
                  <option value="K2">Aktifkan Subuh K2</option>
                </select>

                <button
                  type="button"
                  onClick={() => setExtracted(null)}
                  disabled={applying}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Batal
                </button>

                <button
                  type="button"
                  onClick={handleApply}
                  disabled={applying}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {applying ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  {applying ? 'Menerapkan...' : 'Terapkan Perubahan Jadwal'}
                </button>
              </div>
            </div>

            {extracted.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                  Catatan Pemeriksaan dari JSON:
                </div>
                <ul className="list-disc pl-5 text-xs text-amber-800 space-y-0.5">
                  {extracted.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {applyError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
              >
                {applyError}
              </div>
            )}
          </div>

          {/* Full 7-day Editable Grid */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full border-collapse text-xs min-w-[880px]">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="px-3 py-2.5 text-left font-semibold border-r border-slate-700 w-28">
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

                {/* Extra Tasks: Hadits Subuh */}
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
                          className={`w-full rounded px-1.5 py-1 text-[11px] border focus:outline-none focus:border-teal-700 ${
                            isWarn
                              ? 'bg-amber-50 border-amber-300'
                              : 'bg-white border-slate-200'
                          }`}
                        />
                      </td>
                    );
                  })}
                </tr>

                {/* Extra Tasks: MC, Poster, Streamer */}
                {(
                  [
                    { key: 'mc', label: 'MC' },
                    { key: 'poster', label: 'Poster' },
                    { key: 'streamer', label: 'Streamer' },
                  ] as const
                ).map((task) => (
                  <tr key={task.key} className="border-b border-slate-200">
                    <td className="px-3 py-2 font-semibold text-slate-900 bg-slate-50 border-r border-slate-200 align-top">
                      <div>{task.label}</div>
                      <span className="block text-[10px] font-normal text-slate-400">
                        1 nama / baris
                      </span>
                    </td>
                    {PRINTED_SCHEDULE_DAYS.map((day) => {
                      const items = extracted.days[day].extraTasks[task.key];
                      const hasWarn = items.some((i) => i.field.confidence === 'low');
                      return (
                        <td
                          key={day}
                          className="p-2 border-r border-slate-200 last:border-r-0 align-top"
                        >
                          <textarea
                            rows={2}
                            value={formatTagListForTextarea(items)}
                            onChange={(e) =>
                              updateExtraTagged(day, task.key, e.target.value)
                            }
                            placeholder="Nama (s)"
                            className={`w-full rounded px-1.5 py-1 text-[11px] border focus:outline-none focus:border-teal-700 ${
                              hasWarn
                                ? 'bg-amber-50 border-amber-300'
                                : 'bg-white border-slate-200'
                            }`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}

                {/* Extra Tasks: Piket */}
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
                          className={`w-full rounded px-1.5 py-1 text-[11px] border focus:outline-none focus:border-teal-700 ${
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
        </section>
      )}
    </div>
  );
};
