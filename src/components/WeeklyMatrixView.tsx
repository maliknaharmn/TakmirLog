import React, { useMemo, useState } from 'react';
import { CalendarDays, Edit3, X } from 'lucide-react';
import {
  type DayName,
  type ImamSholatMode,
  PRAYER_ORDER,
  type PrayerName,
  type PrayerSlotLog,
  PRINTED_SCHEDULE_DAYS,
  type SlotStatus,
  type TakmirWorkspaceData,
  WEEKLY_CYCLE_DAYS,
} from '../shared/types.ts';
import {
  createDefaultSlotLog,
  formatDutyActualLabel,
  formatImamSholatActualLabel,
  getImamSholatVisualStatus,
  getScheduledNameForRole,
} from '../shared/evaluation.ts';
import { PersonSelect } from './PersonSelect.tsx';

interface WeeklyMatrixViewProps {
  workspace: TakmirWorkspaceData;
  onSaveSlot: (weekId: string, slot: PrayerSlotLog) => Promise<void>;
  onSwitchWeek: (weekId: string, rotation?: 'K1' | 'K2') => Promise<void>;
}

const CELL_STYLES: Record<SlotStatus, string> = {
  pending: 'bg-white text-slate-400',
  executed: 'bg-emerald-50 text-emerald-900 font-medium',
  partial: 'bg-amber-50 text-amber-900 font-medium',
  absen: 'bg-rose-50 text-rose-900 font-medium',
  izin_tuker: 'bg-cyan-50 text-cyan-900 font-medium',
};

const STATUS_SHORT: Record<SlotStatus, string> = {
  pending: '',
  executed: 'OK',
  partial: 'Parsial',
  absen: 'Absen',
  izin_tuker: 'Izin',
};

export const WeeklyMatrixView: React.FC<WeeklyMatrixViewProps> = ({
  workspace,
  onSaveSlot,
  onSwitchWeek,
}) => {
  const [subTab, setSubTab] = useState<'daily_log' | 'master_printed'>('daily_log');
  const [editingTarget, setEditingTarget] = useState<{
    day: DayName;
    prayer: PrayerName;
  } | null>(null);

  const weekList = useMemo(
    () =>
      Object.values(workspace.weeks).sort((a, b) =>
        b.startDateISO.localeCompare(a.startDateISO),
      ),
    [workspace.weeks],
  );

  const activeWeek = workspace.weeks[workspace.activeWeekId] || weekList[0];
  const rotation = activeWeek?.rotation || 'K1';

  const [draftEdit, setDraftEdit] = useState<PrayerSlotLog | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const openEditor = (day: DayName, prayer: PrayerName) => {
    setEditingTarget({ day, prayer });
    const key = `${day}::${prayer}`;
    const base =
      activeWeek?.slots[key] ||
      createDefaultSlotLog(
        workspace.masterSchedule,
        activeWeek?.startDateISO || workspace.activeWeekId,
        day,
        prayer,
        rotation,
      );
    setDraftEdit(structuredClone(base));
  };

  const handleSaveDrawer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftEdit || !activeWeek) return;
    setSavingEdit(true);
    try {
      await onSaveSlot(activeWeek.weekId, draftEdit);
      setEditingTarget(null);
      setDraftEdit(null);
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('daily_log')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'daily_log'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Matriks Log Harian (Aktual vs Terjadwal)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('master_printed')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'master_printed'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Jadwal Induk &amp; Tugas Tambahan
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-slate-400" />
            <select
              aria-label="Pilih Pekan"
              value={activeWeek?.weekId || ''}
              onChange={(e) => onSwitchWeek(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
            >
              {weekList.map((w) => (
                <option key={w.weekId} value={w.weekId}>
                  Pekan {w.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center bg-slate-100 p-1 rounded-lg">
            {(['K1', 'K2'] as const).map((rot) => (
              <button
                key={rot}
                type="button"
                onClick={() => activeWeek && onSwitchWeek(activeWeek.weekId, rot)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  rotation === rot
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Subuh {rot}
              </button>
            ))}
          </div>
        </div>
      </div>

      {subTab === 'daily_log' ? (
        <div className="space-y-3">
          {/* Legend */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 px-1">
            <span className="font-medium text-slate-800">Keterangan Status:</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs bg-emerald-100 border border-emerald-300" />
              Hijau: Terlaksana / Badal Sesuai Jadwal
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs bg-amber-100 border border-amber-300" />
              Kuning: Parsial (Adzan/Iqomah)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs bg-rose-100 border border-rose-300" />
              Pink: Absen tanpa kabar (−1)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs bg-cyan-100 border border-cyan-300" />
              Cyan: Izin / Tuker ada kabar (−1)
            </span>
            <span className="text-slate-400">· Klik baris sholat untuk mengedit</span>
          </div>

          {/* 2-Role Spreadsheet-style Matrix (Muadzin + Imam Sholat) */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full border-collapse text-xs min-w-[1160px]">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="px-3 py-2.5 text-left font-semibold border-r border-slate-700 w-24 sticky left-0 bg-slate-900 z-10">
                    Sholat
                  </th>
                  <th className="px-2.5 py-2.5 text-left font-semibold border-r border-slate-700 w-24">
                    Peran
                  </th>
                  {WEEKLY_CYCLE_DAYS.map((day) => (
                    <th
                      key={day}
                      colSpan={2}
                      className="px-2 py-2.5 text-center font-semibold border-r border-slate-700 last:border-r-0"
                    >
                      {day}
                    </th>
                  ))}
                </tr>
                <tr className="bg-slate-100 text-slate-600 border-b border-slate-200">
                  <th className="px-3 py-1.5 text-left font-medium border-r border-slate-200 sticky left-0 bg-slate-100 z-10">
                    Waktu
                  </th>
                  <th className="px-2.5 py-1.5 text-left font-medium border-r border-slate-200">
                    Slot
                  </th>
                  {WEEKLY_CYCLE_DAYS.map((day) => (
                    <React.Fragment key={day}>
                      <th className="px-2 py-1.5 text-center font-medium border-r border-slate-200 w-28">
                        Aktual
                      </th>
                      <th className="px-2 py-1.5 text-center font-medium border-r border-slate-200 last:border-r-0 w-28 bg-slate-50">
                        Terjadwal
                      </th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PRAYER_ORDER.map((prayer) => (
                  <React.Fragment key={prayer}>
                    {/* Row 1: Muadzin */}
                    <tr className="border-b border-slate-200">
                      <td
                        rowSpan={2}
                        className="px-3 py-2 font-semibold text-slate-900 bg-slate-50 border-r border-b-2 border-slate-300 align-middle sticky left-0 z-10"
                      >
                        <div>{prayer}</div>
                        {prayer === 'Subuh' && (
                          <span className="text-[10px] font-normal text-slate-500">
                            Shift {rotation}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-slate-700 font-medium border-r border-slate-200 bg-white">
                        Muadzin
                      </td>
                      {WEEKLY_CYCLE_DAYS.map((day) => {
                        const slot = activeWeek?.slots[`${day}::${prayer}`];
                        const entry = slot?.muadzin;
                        const actualLabel = entry ? formatDutyActualLabel(entry) : '—';
                        const scheduledLabel =
                          entry?.scheduledName ||
                          getScheduledNameForRole(
                            workspace.masterSchedule,
                            day,
                            prayer,
                            'muadzin',
                            rotation,
                          ) ||
                          '—';
                        const status: SlotStatus = entry?.status || 'pending';
                        const isIzin = status === 'izin_tuker';

                        return (
                          <React.Fragment key={`${day}-${prayer}-muadzin`}>
                            <td
                              onClick={() => openEditor(day, prayer)}
                              className={`px-2 py-1.5 border-r border-slate-200 cursor-pointer hover:brightness-95 transition ${CELL_STYLES[status]}`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="truncate max-w-[90px]">{actualLabel}</span>
                                {STATUS_SHORT[status] && (
                                  <span className="text-[10px] opacity-75 shrink-0">
                                    {STATUS_SHORT[status]}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td
                              onClick={() => openEditor(day, prayer)}
                              className={`px-2 py-1.5 border-r border-slate-200 last:border-r-0 cursor-pointer text-center ${
                                isIzin
                                  ? 'bg-cyan-100/80 text-cyan-900 font-medium'
                                  : 'bg-slate-50/70 text-slate-600'
                              }`}
                            >
                              <span className="truncate block max-w-[96px] mx-auto">
                                {scheduledLabel}
                              </span>
                            </td>
                          </React.Fragment>
                        );
                      })}
                    </tr>

                    {/* Row 2: Imam Sholat (Imam Utama / Badal) */}
                    <tr className="border-b-2 border-slate-300">
                      <td className="px-2.5 py-2 text-slate-700 font-medium border-r border-slate-200 bg-white">
                        Imam Sholat
                      </td>
                      {WEEKLY_CYCLE_DAYS.map((day) => {
                        const slot = activeWeek?.slots[`${day}::${prayer}`];
                        const iEntry = slot?.imamSholat;
                        const actualLabel = iEntry
                          ? formatImamSholatActualLabel(iEntry)
                          : '—';
                        const imamUtama =
                          iEntry?.scheduledImamUtama ||
                          getScheduledNameForRole(
                            workspace.masterSchedule,
                            day,
                            prayer,
                            'imam',
                            rotation,
                          );
                        const badal =
                          iEntry?.scheduledBadal ||
                          getScheduledNameForRole(
                            workspace.masterSchedule,
                            day,
                            prayer,
                            'badal',
                            rotation,
                          );
                        const status: SlotStatus = iEntry
                          ? getImamSholatVisualStatus(iEntry)
                          : 'pending';
                        const isIzin = status === 'izin_tuker';

                        return (
                          <React.Fragment key={`${day}-${prayer}-imam`}>
                            <td
                              onClick={() => openEditor(day, prayer)}
                              className={`px-2 py-1.5 border-r border-slate-200 cursor-pointer hover:brightness-95 transition ${CELL_STYLES[status]}`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="truncate max-w-[90px]">{actualLabel}</span>
                                {STATUS_SHORT[status] && (
                                  <span className="text-[10px] opacity-75 shrink-0">
                                    {STATUS_SHORT[status]}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td
                              onClick={() => openEditor(day, prayer)}
                              className={`px-2 py-1.5 border-r border-slate-200 last:border-r-0 cursor-pointer text-center ${
                                isIzin
                                  ? 'bg-cyan-100/80 text-cyan-900 font-medium'
                                  : 'bg-slate-50/70 text-slate-600'
                              }`}
                              title={`Imam Utama: ${imamUtama || '—'} | Badal: ${badal || '—'}`}
                            >
                              <div className="leading-tight">
                                <span className="block truncate max-w-[96px] mx-auto text-[11px] text-slate-500">
                                  {imamUtama || '—'}
                                </span>
                                <span className="block truncate max-w-[96px] mx-auto font-medium text-slate-800">
                                  Badal: {badal || '—'}
                                </span>
                              </div>
                            </td>
                          </React.Fragment>
                        );
                      })}
                    </tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Master Printed Schedule & Extra Tasks View */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
            <span>
              Periode aktif: <strong className="text-slate-900">{workspace.schedulePeriodLabel}</strong>
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-violet-200 border border-violet-300" />
                Adzan Subuh K1
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-amber-200 border border-amber-300" />
                Adzan Subuh K2
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-sky-200 border border-sky-300" />
                Adzan
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-blue-600" />
                Imam Utama
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-blue-100 border border-blue-200" />
                Badal (Takmir Muda)
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full border-collapse text-xs min-w-[980px]">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="px-3 py-2.5 text-left font-semibold w-24 border-r border-slate-700">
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
                    <td className="px-3 py-3 font-semibold text-slate-900 bg-slate-50 border-r border-slate-200">
                      {prayer}
                    </td>
                    {PRINTED_SCHEDULE_DAYS.map((day) => {
                      const d = workspace.masterSchedule[day];
                      if (!d) return <td key={day} />;
                      if (prayer === 'Subuh') {
                        return (
                          <td
                            key={day}
                            className="p-0 border-r border-slate-200 last:border-r-0 align-top"
                          >
                            <div className="grid grid-cols-2 grid-rows-2 text-center">
                              <div className="px-1.5 py-2 bg-violet-100 text-violet-950 font-medium border-b border-r border-slate-200">
                                {d.Subuh.muadzinK1 || '—'}
                              </div>
                              <div className="px-1.5 py-2 bg-blue-600 text-white font-medium border-b border-slate-200">
                                {d.Subuh.imam || '—'}
                              </div>
                              <div className="px-1.5 py-2 bg-amber-100 text-amber-950 font-medium border-r border-slate-200">
                                {d.Subuh.muadzinK2 || '—'}
                              </div>
                              <div className="px-1.5 py-2 bg-blue-50 text-blue-950 italic">
                                {d.Subuh.badal || '—'}
                              </div>
                            </div>
                          </td>
                        );
                      }

                      const slot = d[prayer];
                      return (
                        <td
                          key={day}
                          className="p-0 border-r border-slate-200 last:border-r-0 align-top"
                        >
                          <div className="grid grid-cols-2 grid-rows-2 text-center">
                            <div className="row-span-2 px-1.5 py-2 bg-sky-100 text-sky-950 font-medium border-r border-slate-200 flex items-center justify-center">
                              {slot.muadzin || '—'}
                            </div>
                            <div className="px-1.5 py-2 bg-blue-600 text-white font-medium border-b border-slate-200">
                              {slot.imam || '—'}
                            </div>
                            <div className="px-1.5 py-2 bg-blue-50 text-blue-950 italic">
                              {slot.badal || '—'}
                            </div>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}

                {/* Tugas Tambahan Rows */}
                <tr className="border-b border-slate-200 bg-rose-50/40">
                  <td className="px-3 py-2.5 font-semibold text-rose-950 border-r border-slate-200">
                    Hadits Subuh
                  </td>
                  {PRINTED_SCHEDULE_DAYS.map((day) => (
                    <td
                      key={day}
                      className="px-2 py-2.5 text-center font-medium text-slate-800 border-r border-slate-200 last:border-r-0"
                    >
                      {workspace.masterSchedule[day]?.extraTasks.haditsSubuh || '—'}
                    </td>
                  ))}
                </tr>

                <tr className="border-b border-slate-200 bg-amber-50/30">
                  <td className="px-3 py-2.5 font-semibold text-slate-900 border-r border-slate-200">
                    MC
                  </td>
                  {PRINTED_SCHEDULE_DAYS.map((day) => {
                    const items = workspace.masterSchedule[day]?.extraTasks.mc || [];
                    return (
                      <td
                        key={day}
                        className="px-2 py-2 text-center text-slate-800 border-r border-slate-200 last:border-r-0 space-y-0.5"
                      >
                        {items.length > 0
                          ? items.map((m, idx) => (
                              <div key={idx}>
                                {m.name}
                                {m.label ? ` (${m.label})` : ''}
                              </div>
                            ))
                          : '—'}
                      </td>
                    );
                  })}
                </tr>

                <tr className="border-b border-slate-200 bg-amber-50/30">
                  <td className="px-3 py-2.5 font-semibold text-slate-900 border-r border-slate-200">
                    Poster
                  </td>
                  {PRINTED_SCHEDULE_DAYS.map((day) => {
                    const items = workspace.masterSchedule[day]?.extraTasks.poster || [];
                    return (
                      <td
                        key={day}
                        className="px-2 py-2 text-center text-slate-800 border-r border-slate-200 last:border-r-0 space-y-0.5"
                      >
                        {items.length > 0
                          ? items.map((m, idx) => (
                              <div key={idx}>
                                {m.name}
                                {m.label ? ` (${m.label})` : ''}
                              </div>
                            ))
                          : '—'}
                      </td>
                    );
                  })}
                </tr>

                <tr className="border-b border-slate-200 bg-amber-50/30">
                  <td className="px-3 py-2.5 font-semibold text-slate-900 border-r border-slate-200">
                    Streamer
                  </td>
                  {PRINTED_SCHEDULE_DAYS.map((day) => {
                    const items = workspace.masterSchedule[day]?.extraTasks.streamer || [];
                    return (
                      <td
                        key={day}
                        className="px-2 py-2 text-center text-slate-800 border-r border-slate-200 last:border-r-0 space-y-0.5"
                      >
                        {items.length > 0
                          ? items.map((m, idx) => (
                              <div key={idx}>
                                {m.name}
                                {m.label ? ` (${m.label})` : ''}
                              </div>
                            ))
                          : '—'}
                      </td>
                    );
                  })}
                </tr>

                <tr className="bg-emerald-50/70">
                  <td className="px-3 py-2.5 font-semibold text-emerald-950 border-r border-slate-200">
                    Piket
                  </td>
                  {PRINTED_SCHEDULE_DAYS.map((day) => {
                    const items = workspace.masterSchedule[day]?.extraTasks.piket || [];
                    return (
                      <td
                        key={day}
                        className="px-2 py-2.5 text-center font-medium text-emerald-950 border-r border-slate-200 last:border-r-0"
                      >
                        {items.length > 0 ? items.join(' | ') : '—'}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2-Section Quick Edit Modal */}
      {editingTarget && draftEdit && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit3 className="h-4 w-4 text-teal-700" />
                <h3 className="text-base font-bold text-slate-900">
                  Edit Log {editingTarget.prayer} — {editingTarget.day}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingTarget(null);
                  setDraftEdit(null);
                }}
                aria-label="Tutup editor"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDrawer} className="p-6 overflow-y-auto space-y-4">
              {/* Section 1: Muadzin */}
              <div className="rounded-lg border border-slate-200 p-4 space-y-3 bg-slate-50/50">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">Muadzin</span>
                  <span className="text-slate-500">
                    Terjadwal: <strong>{draftEdit.muadzin.scheduledName || '—'}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      {draftEdit.muadzin.isSplit ? 'Adzan' : 'Pelaksana Aktual'}
                    </label>
                    <PersonSelect
                      value={
                        draftEdit.muadzin.isSplit
                          ? draftEdit.muadzin.actualAdzan
                          : draftEdit.muadzin.actualName
                      }
                      onChange={(val) =>
                        setDraftEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                muadzin: prev.muadzin.isSplit
                                  ? { ...prev.muadzin, actualAdzan: val }
                                  : { ...prev.muadzin, actualName: val },
                              }
                            : null,
                        )
                      }
                      takmirList={workspace.takmirList}
                      guestList={workspace.guestList}
                    />
                  </div>

                  {draftEdit.muadzin.isSplit ? (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Iqomah
                      </label>
                      <PersonSelect
                        value={draftEdit.muadzin.actualIqomah}
                        onChange={(val) =>
                          setDraftEdit((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  muadzin: { ...prev.muadzin, actualIqomah: val },
                                }
                              : null,
                          )
                        }
                        takmirList={workspace.takmirList}
                        guestList={workspace.guestList}
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Status Penugasan
                      </label>
                      <select
                        value={draftEdit.muadzin.status}
                        onChange={(e) =>
                          setDraftEdit((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  muadzin: {
                                    ...prev.muadzin,
                                    status: e.target.value as SlotStatus,
                                  },
                                }
                              : null,
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                      >
                        <option value="pending">Belum dicatat</option>
                        <option value="executed">Terlaksana (Hijau)</option>
                        <option value="partial">Parsial -0.5 (Kuning)</option>
                        <option value="absen">Absen -1 (Pink)</option>
                        <option value="izin_tuker">Izin/Tuker -1 (Cyan)</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setDraftEdit((prev) =>
                        prev
                          ? {
                              ...prev,
                              muadzin: {
                                ...prev.muadzin,
                                isSplit: !prev.muadzin.isSplit,
                                actualAdzan: !prev.muadzin.isSplit
                                  ? prev.muadzin.actualName
                                  : '',
                              },
                            }
                          : null,
                      )
                    }
                    className="text-teal-700 hover:underline font-medium"
                  >
                    {draftEdit.muadzin.isSplit
                      ? 'Gunakan 1 nama pelaksana'
                      : 'Bagi peran Adzan / Iqomah'}
                  </button>

                  {draftEdit.muadzin.isSplit && (
                    <select
                      value={draftEdit.muadzin.status}
                      onChange={(e) =>
                        setDraftEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                muadzin: {
                                  ...prev.muadzin,
                                  status: e.target.value as SlotStatus,
                                },
                              }
                            : null,
                        )
                      }
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                    >
                      <option value="partial">Parsial -0.5 (Kuning)</option>
                      <option value="executed">Terlaksana (Hijau)</option>
                      <option value="absen">Absen -1 (Pink)</option>
                      <option value="izin_tuker">Izin/Tuker -1 (Cyan)</option>
                    </select>
                  )}
                </div>
              </div>

              {/* Section 2: Imam Sholat */}
              <div className="rounded-lg border border-slate-200 p-4 space-y-3 bg-slate-50/50">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">Imam Sholat</span>
                  <span className="text-slate-500">
                    Utama: <strong>{draftEdit.imamSholat.scheduledImamUtama || '—'}</strong> · Badal:{' '}
                    <strong>{draftEdit.imamSholat.scheduledBadal || '—'}</strong>
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Realisasi Imam Sholat
                  </label>
                  <select
                    value={draftEdit.imamSholat.mode}
                    onChange={(e) => {
                      const nextMode = e.target.value as ImamSholatMode;
                      setDraftEdit((prev) => {
                        if (!prev) return null;
                        return {
                          ...prev,
                          imamSholat: {
                            ...prev.imamSholat,
                            mode: nextMode,
                            actualName:
                              nextMode === 'imam_utama'
                                ? prev.imamSholat.scheduledImamUtama
                                : nextMode === 'badal'
                                  ? prev.imamSholat.scheduledBadal
                                  : prev.imamSholat.actualName,
                            badalStatus:
                              nextMode === 'cover'
                                ? prev.imamSholat.badalStatus === 'absen' ||
                                  prev.imamSholat.badalStatus === 'izin_tuker'
                                  ? prev.imamSholat.badalStatus
                                  : 'absen'
                                : 'executed',
                          },
                        };
                      });
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    <option value="pending">Belum dicatat</option>
                    <option value="imam_utama">
                      Imam Utama ({draftEdit.imamSholat.scheduledImamUtama || '—'})
                    </option>
                    <option value="badal">
                      Badal Sesuai Jadwal ({draftEdit.imamSholat.scheduledBadal || '—'})
                    </option>
                    <option value="cover">Cover Orang Lain (+1)</option>
                  </select>
                </div>

                {draftEdit.imamSholat.mode === 'cover' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Pelaksana Pengganti (Cover)
                      </label>
                      <PersonSelect
                        value={draftEdit.imamSholat.actualName}
                        onChange={(val) =>
                          setDraftEdit((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  imamSholat: { ...prev.imamSholat, actualName: val },
                                }
                              : null,
                          )
                        }
                        takmirList={workspace.takmirList}
                        guestList={workspace.guestList}
                        allowKhatib={editingTarget.day === 'Jumat'}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Status Badal ({draftEdit.imamSholat.scheduledBadal || '—'})
                      </label>
                      <select
                        value={draftEdit.imamSholat.badalStatus}
                        onChange={(e) =>
                          setDraftEdit((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  imamSholat: {
                                    ...prev.imamSholat,
                                    badalStatus: e.target.value as SlotStatus,
                                  },
                                }
                              : null,
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                      >
                        <option value="absen">Absen -1 (Pink)</option>
                        <option value="izin_tuker">Izin/Tuker -1 (Cyan)</option>
                        <option value="executed">Tanpa Penalti (0)</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingTarget(null);
                    setDraftEdit(null);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
