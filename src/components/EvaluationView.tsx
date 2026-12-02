import React, { useMemo, useState } from 'react';
import { ArrowUpDown, CalendarDays, ChevronRight, X } from 'lucide-react';
import { type TakmirScoreRow, type TakmirWorkspaceData } from '../shared/types.ts';
import { computeWeeklyEvaluation, formatScoreValue } from '../shared/evaluation.ts';

interface EvaluationViewProps {
  workspace: TakmirWorkspaceData;
  onSwitchWeek: (weekId: string) => Promise<void>;
}

type SortMode = 'default' | 'score_desc' | 'score_asc';

export const EvaluationView: React.FC<EvaluationViewProps> = ({
  workspace,
  onSwitchWeek,
}) => {
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [selectedTakmir, setSelectedTakmir] = useState<TakmirScoreRow | null>(null);

  const weekList = useMemo(
    () =>
      Object.values(workspace.weeks).sort((a, b) =>
        b.startDateISO.localeCompare(a.startDateISO),
      ),
    [workspace.weeks],
  );

  const activeWeek = workspace.weeks[workspace.activeWeekId] || weekList[0];

  const summary = useMemo(
    () => computeWeeklyEvaluation(activeWeek, workspace.takmirList),
    [activeWeek, workspace.takmirList],
  );

  const sortedRows = useMemo(() => {
    const copy = [...summary.rows];
    if (sortMode === 'score_desc') {
      copy.sort((a, b) => b.hasilAkhir - a.hasilAkhir || b.cover - a.cover);
    } else if (sortMode === 'score_asc') {
      copy.sort((a, b) => a.hasilAkhir - b.hasilAkhir || b.absen - a.absen);
    }
    return copy;
  }, [summary.rows, sortMode]);

  const maxPartialRows = Math.max(
    summary.partialAdzanList.length,
    summary.partialIqomahList.length,
    4,
  );
  const maxCoverRows = Math.max(
    summary.coverAdzanList.length,
    summary.coverIqomahList.length,
    4,
  );

  return (
    <div className="space-y-6">
      {/* Header & Week Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Dashboard Evaluasi Pekanan (12 Takmir Muda)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Formula: Hasil Akhir = Cover (+1 penuh / +0.5 Adzan atau Iqomah) − (Absen (−1) + Izin/Tuker (−1) + Parsial (−0.5)) · Imam Utama &amp; tamu non-takmir muda tidak masuk skor
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-slate-400" />
            <select
              aria-label="Pilih Pekan Evaluasi"
              value={activeWeek?.weekId || ''}
              onChange={(e) => {
                setSelectedTakmir(null);
                onSwitchWeek(e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
            >
              {weekList.map((w) => (
                <option key={w.weekId} value={w.weekId}>
                  Pekan {w.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
            <select
              aria-label="Urutkan Evaluasi"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
            >
              <option value="default">Urutan Roster</option>
              <option value="score_desc">Skor Tertinggi (+)</option>
              <option value="score_asc">Skor Terendah (−)</option>
            </select>
          </div>
        </div>
      </div>

      {/* 4-Column Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4 sm:p-5">
          <span className="block text-xs text-slate-500">Shift Tercatat</span>
          <span className="mt-1 block text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary.totalLoggedShifts}
            <span className="text-sm font-normal text-slate-400"> / 35</span>
          </span>
        </div>
        <div className="p-4 sm:p-5">
          <span className="block text-xs text-slate-500">Tugas Terlaksana</span>
          <span className="mt-1 block text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {summary.totalExecuted}
          </span>
        </div>
        <div className="p-4 sm:p-5">
          <span className="block text-xs text-slate-500">Pengurangan Skor</span>
          <span className="mt-1 block text-2xl font-bold font-mono tabular-nums text-rose-700">
            {formatScoreValue(
              summary.totalAbsen + summary.totalIzinTuker + summary.totalPartialPenalty,
            )}
            <span className="ml-2 text-xs font-sans font-normal text-slate-500">
              ({summary.totalAbsen} Absen · {summary.totalIzinTuker} Izin · {summary.totalPartial}{' '}
              Parsial)
            </span>
          </span>
        </div>
        <div className="p-4 sm:p-5">
          <span className="block text-xs text-slate-500">Total Cover (+1 / +0.5)</span>
          <span className="mt-1 block text-2xl font-bold font-mono tabular-nums text-blue-700">
            {summary.totalCover > 0 ? `+${formatScoreValue(summary.totalCover)}` : '0'}
          </span>
        </div>
      </div>

      {/* Main Evaluation Grid: Table2 Left + Adzan/Iqomah & Cover Mini-Tables Right */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Table2 */}
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Rekap Skor Pekanan Takmir Muda
            </h3>
            <span className="text-xs text-slate-500">
              Klik baris untuk detail shift
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-slate-900 text-white text-xs">
                  <th className="px-4 py-2.5 text-left font-semibold">Takmir</th>
                  <th className="px-3 py-2.5 text-center font-semibold bg-rose-900/60">
                    Absen
                  </th>
                  <th className="px-3 py-2.5 text-center font-semibold bg-cyan-900/60">
                    Izin/Tuker
                  </th>
                  <th className="px-3 py-2.5 text-center font-semibold bg-amber-900/60">
                    Parsial
                  </th>
                  <th className="px-3 py-2.5 text-center font-semibold bg-blue-900/60">
                    Cover
                  </th>
                  <th className="px-4 py-2.5 text-right font-semibold">
                    Hasil Akhir
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {sortedRows.map((row) => {
                  const isSelected = selectedTakmir?.name === row.name;
                  return (
                    <tr
                      key={row.name}
                      onClick={() => setSelectedTakmir(row)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-medium text-slate-900 flex items-center justify-between gap-2">
                        <span>{row.name}</span>
                        <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono tabular-nums bg-rose-50/70 text-rose-900">
                        {row.absen > 0 ? formatScoreValue(row.absen) : ''}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono tabular-nums bg-cyan-50/70 text-cyan-900">
                        {row.izinTuker > 0 ? formatScoreValue(row.izinTuker) : ''}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono tabular-nums bg-amber-50/70 text-amber-900">
                        {row.partialPenalty > 0 ? formatScoreValue(row.partialPenalty) : ''}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono tabular-nums bg-blue-50/70 text-blue-900">
                        {row.cover > 0 ? formatScoreValue(row.cover) : ''}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                        <span
                          className={
                            row.hasilAkhir > 0
                              ? 'text-emerald-700'
                              : row.hasilAkhir < 0
                                ? 'text-rose-700'
                                : 'text-slate-600'
                          }
                        >
                          {formatScoreValue(row.hasilAkhir, true)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Mini-Tables (Adzan/Iqomah Partial + Cover Adzan/Iqomah) */}
        <div className="xl:col-span-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Yellow Partial Adzan / Iqomah Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200">
              <h3 className="text-xs font-bold text-slate-900">
                Rincian Parsial (Hanya Adzan / Iqomah · -0.5)
              </h3>
            </div>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-amber-300 text-slate-950 font-semibold">
                  <th colSpan={2} className="px-3 py-2 text-center border-r border-amber-400">
                    Adzan
                  </th>
                  <th colSpan={2} className="px-3 py-2 text-center">
                    Iqomah
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {Array.from({ length: maxPartialRows }).map((_, idx) => {
                  const left = summary.partialAdzanList[idx];
                  const right = summary.partialIqomahList[idx];
                  return (
                    <tr key={idx} className="h-8">
                      <td className="px-3 py-1.5 text-slate-800 border-r border-slate-100">
                        {left?.name || ''}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700 border-r border-slate-200 w-10">
                        {left ? left.count : ''}
                      </td>
                      <td className="px-3 py-1.5 text-slate-800 border-r border-slate-100">
                        {right?.name || ''}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700 w-10">
                        {right ? right.count : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Blue Cover Adzan / Iqomah Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200">
              <h3 className="text-xs font-bold text-slate-900">
                Rincian Cover Pengganti (+1 / +0.5)
              </h3>
            </div>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-blue-600 text-white font-semibold">
                  <th colSpan={4} className="px-3 py-1.5 text-center border-b border-blue-500">
                    Cover
                  </th>
                </tr>
                <tr className="bg-blue-500 text-white font-medium">
                  <th colSpan={2} className="px-3 py-1.5 text-center border-r border-blue-400">
                    Adzan
                  </th>
                  <th colSpan={2} className="px-3 py-1.5 text-center">
                    Iqomah
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {Array.from({ length: maxCoverRows }).map((_, idx) => {
                  const left = summary.coverAdzanList[idx];
                  const right = summary.coverIqomahList[idx];
                  return (
                    <tr key={idx} className="h-8">
                      <td className="px-3 py-1.5 text-slate-800 border-r border-slate-100">
                        {left?.name || ''}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700 border-r border-slate-200 w-10">
                        {left ? left.count : ''}
                      </td>
                      <td className="px-3 py-1.5 text-slate-800 border-r border-slate-100">
                        {right?.name || ''}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700 w-10">
                        {right ? right.count : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Selected Takmir Event Detail Drawer / Panel */}
      {selectedTakmir && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Rincian Shift: {selectedTakmir.name}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Absen: {formatScoreValue(selectedTakmir.absen)} · Izin/Tuker:{' '}
                {formatScoreValue(selectedTakmir.izinTuker)} · Parsial:{' '}
                {formatScoreValue(selectedTakmir.partialPenalty)} · Cover:{' '}
                {formatScoreValue(selectedTakmir.cover)} · Hasil Akhir:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatScoreValue(selectedTakmir.hasilAkhir, true)}
                </strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedTakmir(null)}
              aria-label="Tutup rincian"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {selectedTakmir.events.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              Belum ada catatan log untuk {selectedTakmir.name} pada pekan ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 mt-2">
              {selectedTakmir.events.map((ev) => (
                <div
                  key={ev.id}
                  className="py-2.5 flex items-center justify-between gap-4 text-xs"
                >
                  <div>
                    <span className="font-medium text-slate-900">{ev.description}</span>
                    <span className="ml-2 font-mono tabular-nums text-slate-400">
                      {ev.dateISO}
                    </span>
                  </div>
                  <span
                    className={`font-mono tabular-nums font-semibold shrink-0 ${
                      ev.delta > 0
                        ? 'text-blue-700'
                        : ev.delta < 0
                          ? ev.kind === 'absen'
                            ? 'text-rose-700'
                            : ev.kind === 'partial_adzan' || ev.kind === 'partial_iqomah'
                              ? 'text-amber-700'
                              : 'text-cyan-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {formatScoreValue(ev.delta, true)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
