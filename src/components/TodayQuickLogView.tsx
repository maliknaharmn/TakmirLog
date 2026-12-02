import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  Clock,
  Split,
  UserCheck,
} from 'lucide-react';
import {
  type DayName,
  type DutyExecutionEntry,
  type ImamSholatExecutionEntry,
  type ImamSholatMode,
  PRAYER_ORDER,
  type PrayerName,
  type PrayerSlotLog,
  type SlotStatus,
  type TakmirWorkspaceData,
  WEEKLY_CYCLE_DAYS,
} from '../shared/types.ts';
import {
  createDefaultSlotLog,
  formatDutyActualLabel,
  formatScoreValue,
  getImamSholatVisualStatus,
  getScheduledNameForRole,
  resolveCurrentPrayerState,
  resolveMuadzinScoreImpacts,
  sanitizePersonName,
} from '../shared/evaluation.ts';
import { PersonSelect } from './PersonSelect.tsx';

interface TodayQuickLogViewProps {
  workspace: TakmirWorkspaceData;
  onSaveSlot: (weekId: string, slot: PrayerSlotLog) => Promise<void>;
  onSwitchWeek: (weekId: string, rotation?: 'K1' | 'K2') => Promise<void>;
  onOpenSettings: () => void;
}

const STATUS_META: Record<
  SlotStatus,
  { label: string; cellClass: string; textClass: string }
> = {
  pending: {
    label: 'Belum dicatat',
    cellClass: 'bg-slate-50 border-slate-200',
    textClass: 'text-slate-500',
  },
  executed: {
    label: 'Terlaksana',
    cellClass: 'bg-emerald-50 border-emerald-200',
    textClass: 'text-emerald-800',
  },
  partial: {
    label: 'Parsial (-0.5)',
    cellClass: 'bg-amber-50 border-amber-200',
    textClass: 'text-amber-800',
  },
  absen: {
    label: 'Absen (-1)',
    cellClass: 'bg-rose-50 border-rose-200',
    textClass: 'text-rose-800',
  },
  izin_tuker: {
    label: 'Izin/Tuker (-1)',
    cellClass: 'bg-cyan-50 border-cyan-200',
    textClass: 'text-cyan-800',
  },
};

function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatFullDateID(date: Date): string {
  const days = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  return `${days[date.getDay()]}, ${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

export const TodayQuickLogView: React.FC<TodayQuickLogViewProps> = ({
  workspace,
  onSaveSlot,
  onSwitchWeek,
  onOpenSettings,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [simulatedTime, setSimulatedTime] = useState<string>('');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const effectiveDate = useMemo(() => {
    if (!simulatedTime) return now;
    const [h, m] = simulatedTime.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return now;
    const d = new Date(now);
    d.setHours(h, m, 0, 0);
    return d;
  }, [now, simulatedTime]);

  const resolved = useMemo(
    () => resolveCurrentPrayerState(effectiveDate, workspace.prayerWindows),
    [effectiveDate, workspace.prayerWindows],
  );

  const activeWeek = workspace.weeks[workspace.activeWeekId];
  const [selectedDay, setSelectedDay] = useState<DayName>(resolved.day);
  const [selectedPrayer, setSelectedPrayer] = useState<PrayerName>(resolved.activePrayer);
  const [manualOverride, setManualOverride] = useState(false);

  useEffect(() => {
    if (!manualOverride) {
      setSelectedDay(resolved.day);
      setSelectedPrayer(resolved.activePrayer);
    }
  }, [resolved.day, resolved.activePrayer, manualOverride]);

  const currentSlotFromStore = useMemo(() => {
    const key = `${selectedDay}::${selectedPrayer}`;
    const existing = activeWeek?.slots[key];
    if (existing) return existing;
    return createDefaultSlotLog(
      workspace.masterSchedule,
      activeWeek?.startDateISO || workspace.activeWeekId,
      selectedDay,
      selectedPrayer,
      activeWeek?.rotation || 'K1',
    );
  }, [activeWeek, selectedDay, selectedPrayer, workspace.masterSchedule, workspace.activeWeekId]);

  const [draftSlot, setDraftSlot] = useState<PrayerSlotLog>(currentSlotFromStore);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');

  useEffect(() => {
    setDraftSlot(structuredClone(currentSlotFromStore));
    setSaveNotice('');
  }, [currentSlotFromStore]);

  const rotation = activeWeek?.rotation || 'K1';
  const daySchedule = workspace.masterSchedule[selectedDay];

  const coreSet = useMemo(
    () => new Set(workspace.takmirList.map((n) => n.toLowerCase())),
    [workspace.takmirList],
  );

  const updateMuadzin = (patch: Partial<DutyExecutionEntry>) => {
    setDraftSlot((prev) => {
      const nextEntry = { ...prev.muadzin, ...patch };
      const sched = sanitizePersonName(nextEntry.scheduledName);

      if (
        patch.actualName !== undefined ||
        patch.actualAdzan !== undefined ||
        patch.actualIqomah !== undefined
      ) {
        const adzan = sanitizePersonName(
          nextEntry.isSplit ? nextEntry.actualAdzan : nextEntry.actualName,
        );
        const iqomah = sanitizePersonName(
          nextEntry.isSplit ? nextEntry.actualIqomah : nextEntry.actualName,
        );

        if (!adzan && !iqomah) {
          nextEntry.status = 'pending';
        } else if (nextEntry.isSplit) {
          if (
            sched &&
            (adzan.toLowerCase() === sched.toLowerCase() ||
              iqomah.toLowerCase() === sched.toLowerCase())
          ) {
            if (
              adzan.toLowerCase() === sched.toLowerCase() &&
              iqomah.toLowerCase() === sched.toLowerCase()
            ) {
              nextEntry.status = 'executed';
            } else {
              nextEntry.status = 'partial';
            }
          } else if (sched) {
            if (
              nextEntry.status === 'pending' ||
              nextEntry.status === 'executed' ||
              nextEntry.status === 'partial'
            ) {
              nextEntry.status = 'absen';
            }
          } else {
            nextEntry.status = 'executed';
          }
        } else {
          if (!sched || adzan.toLowerCase() === sched.toLowerCase()) {
            nextEntry.status = 'executed';
          } else if (
            nextEntry.status === 'pending' ||
            nextEntry.status === 'executed' ||
            nextEntry.status === 'partial'
          ) {
            nextEntry.status = 'absen';
          }
        }
      }

      return { ...prev, muadzin: nextEntry };
    });
  };

  const updateImamSholat = (patch: Partial<ImamSholatExecutionEntry>) => {
    setDraftSlot((prev) => ({
      ...prev,
      imamSholat: { ...prev.imamSholat, ...patch },
    }));
  };

  const handleSelectImamMode = (mode: ImamSholatMode) => {
    const imamUtama =
      draftSlot.imamSholat.scheduledImamUtama ||
      getScheduledNameForRole(workspace.masterSchedule, selectedDay, selectedPrayer, 'imam', rotation);
    const badal =
      draftSlot.imamSholat.scheduledBadal ||
      getScheduledNameForRole(workspace.masterSchedule, selectedDay, selectedPrayer, 'badal', rotation);

    if (mode === 'imam_utama') {
      updateImamSholat({
        scheduledImamUtama: imamUtama,
        scheduledBadal: badal,
        mode: 'imam_utama',
        actualName: imamUtama,
        badalStatus: 'executed',
      });
    } else if (mode === 'badal') {
      updateImamSholat({
        scheduledImamUtama: imamUtama,
        scheduledBadal: badal,
        mode: 'badal',
        actualName: badal,
        badalStatus: 'executed',
      });
    } else if (mode === 'cover') {
      updateImamSholat({
        scheduledImamUtama: imamUtama,
        scheduledBadal: badal,
        mode: 'cover',
        actualName:
          draftSlot.imamSholat.mode === 'cover' ? draftSlot.imamSholat.actualName : '',
        badalStatus:
          draftSlot.imamSholat.badalStatus === 'absen' ||
          draftSlot.imamSholat.badalStatus === 'izin_tuker'
            ? draftSlot.imamSholat.badalStatus
            : 'absen',
      });
    }
  };

  const handleMarkMuadzinAsScheduled = () => {
    const sched = getScheduledNameForRole(
      workspace.masterSchedule,
      selectedDay,
      selectedPrayer,
      'muadzin',
      rotation,
    );
    updateMuadzin({
      scheduledName: sched,
      isSplit: false,
      actualName: sched,
      actualAdzan: '',
      actualIqomah: '',
      status: sched ? 'executed' : 'pending',
    });
  };

  const handleMarkAllAsScheduled = async () => {
    const muadzinSched = getScheduledNameForRole(
      workspace.masterSchedule,
      selectedDay,
      selectedPrayer,
      'muadzin',
      rotation,
    );
    const imamUtamaSched = getScheduledNameForRole(
      workspace.masterSchedule,
      selectedDay,
      selectedPrayer,
      'imam',
      rotation,
    );
    const badalSched = getScheduledNameForRole(
      workspace.masterSchedule,
      selectedDay,
      selectedPrayer,
      'badal',
      rotation,
    );

    const updated: PrayerSlotLog = {
      ...draftSlot,
      muadzin: {
        ...draftSlot.muadzin,
        scheduledName: muadzinSched,
        isSplit: false,
        actualName: muadzinSched,
        actualAdzan: '',
        actualIqomah: '',
        status: muadzinSched ? 'executed' : draftSlot.muadzin.status,
      },
      imamSholat: {
        scheduledImamUtama: imamUtamaSched,
        scheduledBadal: badalSched,
        mode: imamUtamaSched ? 'imam_utama' : 'badal',
        actualName: imamUtamaSched || badalSched,
        badalStatus: 'executed',
      },
    };
    setDraftSlot(updated);
    setSaving(true);
    try {
      await onSaveSlot(workspace.activeWeekId, updated);
      setSaveNotice(`Log ${selectedPrayer} (${selectedDay}) tersimpan sesuai jadwal.`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCurrentSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveNotice('');
    try {
      await onSaveSlot(workspace.activeWeekId, draftSlot);
      setSaveNotice(`Perubahan log ${selectedPrayer} (${selectedDay}) berhasil disimpan.`);
    } finally {
      setSaving(false);
    }
  };

  // Muadzin computed state
  const mEntry = draftSlot.muadzin;
  const muadzinScheduled =
    mEntry.scheduledName ||
    getScheduledNameForRole(workspace.masterSchedule, selectedDay, selectedPrayer, 'muadzin', rotation);
  const muadzinMeta = STATUS_META[mEntry.status];
  const muadzinActualDisplay = formatDutyActualLabel(mEntry);
  const muadzinMismatch =
    Boolean(muadzinScheduled) &&
    muadzinActualDisplay !== '—' &&
    muadzinActualDisplay.toLowerCase() !== muadzinScheduled.toLowerCase();
  const muadzinImpacts = useMemo(
    () => resolveMuadzinScoreImpacts(mEntry, workspace.takmirList, muadzinScheduled),
    [mEntry, workspace.takmirList, muadzinScheduled],
  );

  // Imam Sholat computed state
  const iEntry = draftSlot.imamSholat;
  const imamUtamaSched =
    iEntry.scheduledImamUtama ||
    getScheduledNameForRole(workspace.masterSchedule, selectedDay, selectedPrayer, 'imam', rotation);
  const badalSched =
    iEntry.scheduledBadal ||
    getScheduledNameForRole(workspace.masterSchedule, selectedDay, selectedPrayer, 'badal', rotation);
  const imamStatus = getImamSholatVisualStatus(iEntry);
  const imamMeta = STATUS_META[imamStatus];
  const badalIsCore = badalSched ? coreSet.has(badalSched.toLowerCase()) : false;
  const coverActual = sanitizePersonName(iEntry.actualName);
  const coverIsSameAsBadal =
    Boolean(coverActual) &&
    Boolean(badalSched) &&
    coverActual.toLowerCase() === badalSched.toLowerCase();
  const coverIsSameAsImamUtama =
    Boolean(coverActual) &&
    Boolean(imamUtamaSched) &&
    coverActual.toLowerCase() === imamUtamaSched.toLowerCase();
  const coverIsCore =
    Boolean(coverActual) &&
    coreSet.has(coverActual.toLowerCase()) &&
    !coverIsSameAsBadal;

  return (
    <div className="space-y-6">
      {/* Live Auto-Calendar & Active Prayer Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <Calendar className="h-3.5 w-3.5 text-teal-700" />
                {formatFullDateID(effectiveDate)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-700">
                <Clock className="h-3.5 w-3.5 text-teal-700" />
                {formatClock(effectiveDate)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {resolved.isWithinWindow
                  ? `Waktu ${resolved.activePrayer} sedang berlangsung`
                  : `Jeda antar waktu · Berikutnya ${resolved.nextPrayer} (${resolved.nextWindowStart})`}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Log Pelaksanaan: {selectedPrayer} — {selectedDay}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
              <label htmlFor="sim-time" className="text-xs text-slate-500 whitespace-nowrap">
                Uji Jam:
              </label>
              <input
                id="sim-time"
                type="time"
                value={simulatedTime}
                onChange={(e) => {
                  setSimulatedTime(e.target.value);
                  setManualOverride(false);
                }}
                className="bg-transparent font-mono text-xs tabular-nums text-slate-800 focus:outline-none"
              />
              {simulatedTime && (
                <button
                  type="button"
                  onClick={() => {
                    setSimulatedTime('');
                    setManualOverride(false);
                  }}
                  className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                >
                  Reset
                </button>
              )}
            </div>

            <div className="flex items-center bg-slate-100 p-1 rounded-lg">
              {(['K1', 'K2'] as const).map((rot) => (
                <button
                  key={rot}
                  type="button"
                  onClick={() => onSwitchWeek(workspace.activeWeekId, rot)}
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

            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Atur Jam &amp; Roster
            </button>
          </div>
        </div>

        {/* Day & Prayer Quick Switcher */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 md:pb-0">
            {WEEKLY_CYCLE_DAYS.map((day) => {
              const isToday = day === resolved.day;
              const isSelected = day === selectedDay;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => {
                    setManualOverride(true);
                    setSelectedDay(day);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : isToday
                        ? 'bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100'
                        : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {day}
                  {isToday ? ' (Hari Ini)' : ''}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto">
            {PRAYER_ORDER.map((prayer) => {
              const slot = activeWeek?.slots[`${selectedDay}::${prayer}`];
              const isCurrent = prayer === resolved.activePrayer && selectedDay === resolved.day;
              const isSelected = prayer === selectedPrayer;
              const loggedCount =
                (slot?.muadzin?.status && slot.muadzin.status !== 'pending' ? 1 : 0) +
                (slot?.imamSholat?.mode && slot.imamSholat.mode !== 'pending' ? 1 : 0);

              return (
                <button
                  key={prayer}
                  type="button"
                  onClick={() => {
                    setManualOverride(true);
                    setSelectedPrayer(prayer);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-teal-700 text-white'
                      : isCurrent
                        ? 'bg-teal-50 text-teal-800 border border-teal-200'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span>{prayer}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      isSelected ? 'text-teal-100' : 'text-slate-500'
                    }`}
                  >
                    {loggedCount}/2
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main 2-Card Execution Form: Muadzin + Imam Sholat */}
      <form onSubmit={handleSaveCurrentSlot} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-slate-600">
            Tanggal shift:{' '}
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {draftSlot.dateISO}
            </span>
            <span className="mx-2 text-slate-300">/</span>
            <span>Pekan {activeWeek?.label}</span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleMarkAllAsScheduled}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Check className="h-3.5 w-3.5" />
              Semua Sesuai Jadwal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {saving ? 'Menyimpan...' : 'Simpan Log Sholat'}
            </button>
          </div>
        </div>

        {saveNotice && (
          <div
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800"
          >
            {saveNotice}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Card 1: Muadzin */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Muadzin (Adzan)</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedPrayer === 'Subuh'
                      ? `Shift Subuh aktif: Pekan ${rotation} (${rotation === 'K1' ? 'Ungu' : 'Kuning'})`
                      : 'Petugas Adzan terjadwal (12 Takmir Muda)'}
                  </p>
                </div>
                <span
                  className={`text-xs font-medium px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${muadzinMeta.cellClass} ${muadzinMeta.textClass}`}
                >
                  {muadzinMeta.label}
                </span>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">
                    Muadzin Terjadwal
                  </span>
                  <span className="text-sm font-semibold text-slate-900">
                    {muadzinScheduled || 'Tidak dijadwalkan'}
                  </span>
                </div>
                {muadzinScheduled && (
                  <button
                    type="button"
                    onClick={handleMarkMuadzinAsScheduled}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    Sesuai Jadwal
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700">Pelaksana Aktual</span>
                <button
                  type="button"
                  onClick={() => {
                    const nextSplit = !mEntry.isSplit;
                    if (nextSplit) {
                      updateMuadzin({
                        isSplit: true,
                        actualAdzan: mEntry.actualName || muadzinScheduled,
                        actualIqomah: '',
                      });
                    } else {
                      updateMuadzin({
                        isSplit: false,
                        actualName: mEntry.actualAdzan || mEntry.actualIqomah || mEntry.actualName,
                        actualAdzan: '',
                        actualIqomah: '',
                      });
                    }
                  }}
                  className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded transition-colors ${
                    mEntry.isSplit
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <Split className="h-3.5 w-3.5" />
                  {mEntry.isSplit ? 'Mode Adzan / Iqomah' : 'Bagi Adzan / Iqomah'}
                </button>
              </div>

              {mEntry.isSplit ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="muadzin-adzan"
                      className="block text-[11px] font-medium text-slate-500 mb-1"
                    >
                      Adzan
                    </label>
                    <PersonSelect
                      id="muadzin-adzan"
                      value={mEntry.actualAdzan}
                      onChange={(val) => updateMuadzin({ actualAdzan: val })}
                      takmirList={workspace.takmirList}
                      guestList={workspace.guestList}
                      placeholder="— Adzan —"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="muadzin-iqomah"
                      className="block text-[11px] font-medium text-slate-500 mb-1"
                    >
                      Iqomah
                    </label>
                    <PersonSelect
                      id="muadzin-iqomah"
                      value={mEntry.actualIqomah}
                      onChange={(val) => updateMuadzin({ actualIqomah: val })}
                      takmirList={workspace.takmirList}
                      guestList={workspace.guestList}
                      placeholder="— Iqomah —"
                    />
                  </div>
                </div>
              ) : (
                <PersonSelect
                  id="muadzin-actual"
                  value={mEntry.actualName}
                  onChange={(val) => updateMuadzin({ actualName: val })}
                  takmirList={workspace.takmirList}
                  guestList={workspace.guestList}
                  placeholder="— Pilih Pelaksana Muadzin —"
                />
              )}

              {(muadzinMismatch || mEntry.isSplit || mEntry.status !== 'pending') && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-700">
                      Status Muadzin Terjadwal
                    </span>
                    {muadzinMismatch && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                        <AlertCircle className="h-3 w-3" />
                        Berbeda dari jadwal
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateMuadzin({ status: 'executed' })}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium border text-left transition-colors ${
                        mEntry.status === 'executed'
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Terlaksana
                    </button>
                    <button
                      type="button"
                      onClick={() => updateMuadzin({ status: 'partial' })}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium border text-left transition-colors ${
                        mEntry.status === 'partial'
                          ? 'bg-amber-50 border-amber-300 text-amber-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Parsial (Bagi · -0.5)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateMuadzin({ status: 'absen' })}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium border text-left transition-colors ${
                        mEntry.status === 'absen'
                          ? 'bg-rose-50 border-rose-300 text-rose-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Absen (Tanpa Kabar)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateMuadzin({ status: 'izin_tuker' })}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium border text-left transition-colors ${
                        mEntry.status === 'izin_tuker'
                          ? 'bg-cyan-50 border-cyan-300 text-cyan-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Izin / Tuker (Kabar)
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 space-y-0.5">
              {mEntry.status === 'absen' ||
              mEntry.status === 'izin_tuker' ||
              mEntry.status === 'partial' ? (
                <>
                  {muadzinImpacts.map((impact, idx) => {
                    const toneClass =
                      impact.kind === 'absen'
                        ? 'text-rose-700'
                        : impact.kind === 'izin_tuker'
                          ? 'text-cyan-700'
                          : impact.kind === 'partial_adzan' || impact.kind === 'partial_iqomah'
                            ? 'text-amber-700'
                            : 'text-blue-700';
                    return (
                      <p key={`${impact.name}-${impact.kind}-${idx}`} className={toneClass}>
                        • {impact.name}:{' '}
                        <span className="font-mono font-semibold">
                          {formatScoreValue(impact.delta, true)}
                        </span>{' '}
                        ({impact.label})
                      </p>
                    );
                  })}
                  {muadzinImpacts.length === 0 && (
                    <p>Tercatat tanpa perubahan skor 12 Takmir Muda.</p>
                  )}
                </>
              ) : mEntry.status === 'executed' ? (
                <p className="text-emerald-700">• Terlaksana penuh sesuai penugasan.</p>
              ) : (
                <p>Pilih pelaksana untuk mencatat tugas Muadzin.</p>
              )}
            </div>
          </div>

          {/* Card 2: Imam Sholat (Imam Utama / Badal / Cover) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Imam Sholat</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Imam Utama tidak dinilai · Badal (Takmir Muda) bertugas jika Imam Utama berhalangan
                  </p>
                </div>
                <span
                  className={`text-xs font-medium px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${imamMeta.cellClass} ${imamMeta.textClass}`}
                >
                  {imamMeta.label}
                </span>
              </div>

              {/* Scheduled Pair */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
                  <span className="block text-[11px] font-medium text-slate-500">
                    Imam Utama (Non-Skor)
                  </span>
                  <span className="text-sm font-semibold text-slate-900">
                    {imamUtamaSched || 'Tidak dijadwalkan'}
                  </span>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
                  <span className="block text-[11px] font-medium text-slate-500">
                    Badal Terjadwal (Takmir Muda)
                  </span>
                  <span className="text-sm font-semibold text-slate-900">
                    {badalSched || 'Tidak dijadwalkan'}
                  </span>
                </div>
              </div>

              {/* 3 Clear Realization Options */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-700">
                  Realisasi Imam Sholat
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={!imamUtamaSched}
                    onClick={() => handleSelectImamMode('imam_utama')}
                    className={`rounded-lg border px-3 py-2.5 text-left transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                      iEntry.mode === 'imam_utama'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-[11px] text-slate-500">Imam Utama</span>
                    <span className="block text-xs font-semibold truncate">
                      {imamUtamaSched || '—'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!badalSched}
                    onClick={() => handleSelectImamMode('badal')}
                    className={`rounded-lg border px-3 py-2.5 text-left transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                      iEntry.mode === 'badal'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-[11px] text-slate-500">Badal Terjadwal</span>
                    <span className="block text-xs font-semibold truncate">
                      {badalSched || '—'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectImamMode('cover')}
                    className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      iEntry.mode === 'cover'
                        ? 'bg-blue-50 border-blue-300 text-blue-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-[11px] text-slate-500">Pengganti Lain</span>
                    <span className="block text-xs font-semibold">Cover (+1)</span>
                  </button>
                </div>
              </div>

              {/* Cover Details when mode === 'cover' */}
              {iEntry.mode === 'cover' && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div>
                    <label
                      htmlFor="imam-cover-select"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Siapa yang memimpin sholat (Cover)?
                    </label>
                    <PersonSelect
                      id="imam-cover-select"
                      value={iEntry.actualName}
                      onChange={(val) => updateImamSholat({ actualName: val })}
                      takmirList={workspace.takmirList}
                      guestList={workspace.guestList}
                      allowKhatib={selectedDay === 'Jumat'}
                      placeholder="— Pilih Imam Pengganti —"
                    />
                    {coverIsSameAsBadal && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                        <span>
                          {badalSched} adalah Badal terjadwal (bukan Cover +1).
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSelectImamMode('badal')}
                          className="font-semibold underline shrink-0"
                        >
                          Ubah ke Mode Badal
                        </button>
                      </div>
                    )}
                    {coverIsSameAsImamUtama && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                        <span>
                          {imamUtamaSched} adalah Imam Utama terjadwal.
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSelectImamMode('imam_utama')}
                          className="font-semibold underline shrink-0"
                        >
                          Ubah ke Imam Utama
                        </button>
                      </div>
                    )}
                  </div>

                  {badalSched && (
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-slate-700">
                        Status Badal Terjadwal ({badalSched})
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateImamSholat({ badalStatus: 'absen' })}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-medium border text-left transition-colors ${
                            iEntry.badalStatus === 'absen'
                              ? 'bg-rose-50 border-rose-300 text-rose-900'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Absen (-1)
                        </button>
                        <button
                          type="button"
                          onClick={() => updateImamSholat({ badalStatus: 'izin_tuker' })}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-medium border text-left transition-colors ${
                            iEntry.badalStatus === 'izin_tuker'
                              ? 'bg-cyan-50 border-cyan-300 text-cyan-900'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Izin/Tuker (-1)
                        </button>
                        <button
                          type="button"
                          onClick={() => updateImamSholat({ badalStatus: 'executed' })}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-medium border text-left transition-colors ${
                            iEntry.badalStatus === 'executed'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Tanpa Penalti
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Live Impact Summary */}
            <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 space-y-0.5">
              {iEntry.mode === 'imam_utama' && (
                <p className="text-emerald-700">
                  • Imam Utama ({imamUtamaSched}) hadir · Tidak ada poin +/- untuk Takmir Muda.
                </p>
              )}
              {iEntry.mode === 'badal' && (
                <p className="text-emerald-700">
                  • {badalSched} bertugas sebagai Badal terjadwal · Sesuai jadwal (0 poin, bukan Cover +1).
                </p>
              )}
              {iEntry.mode === 'cover' && (
                <>
                  {badalIsCore &&
                    (iEntry.badalStatus === 'absen' || iEntry.badalStatus === 'izin_tuker') && (
                      <p
                        className={
                          iEntry.badalStatus === 'absen' ? 'text-rose-700' : 'text-cyan-700'
                        }
                      >
                        • {badalSched} (Badal): <span className="font-mono font-semibold">-1</span> (
                        {iEntry.badalStatus === 'absen' ? 'Absen' : 'Izin/Tuker'})
                      </p>
                    )}
                  {coverIsCore && (
                    <p className="text-blue-700">
                      • {coverActual}: <span className="font-mono font-semibold">+1</span> (Cover Imam)
                    </p>
                  )}
                  {!coverActual && <p>Pilih nama pelaksana pengganti dari dropdown di atas.</p>}
                  {coverActual && !coverIsCore && !coverIsSameAsBadal && (
                    <p>Pengganti non-Takmir Muda ({coverActual}) tidak menambah poin Cover.</p>
                  )}
                </>
              )}
              {iEntry.mode === 'pending' && (
                <p>Pilih apakah Imam Utama hadir, Badal bertugas, atau ada Cover orang lain.</p>
              )}
            </div>
          </div>
        </div>
      </form>

      {/* Extra Tasks Strip for Selected Day */}
      {daySchedule && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-baseline justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Tugas Tambahan Hari {selectedDay}
            </h3>
            <span className="text-xs text-slate-500">Mengikuti jadwal cetak aktif</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[11px] text-slate-500 mb-1">Hadits Subuh</span>
              <span className="font-semibold text-slate-900">
                {daySchedule.extraTasks.haditsSubuh || '—'}
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[11px] text-slate-500 mb-1">MC</span>
              <span className="font-semibold text-slate-900">
                {daySchedule.extraTasks.mc.length > 0
                  ? daySchedule.extraTasks.mc
                      .map((m) => (m.label ? `${m.name} (${m.label})` : m.name))
                      .join(', ')
                  : '—'}
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[11px] text-slate-500 mb-1">Poster</span>
              <span className="font-semibold text-slate-900">
                {daySchedule.extraTasks.poster.length > 0
                  ? daySchedule.extraTasks.poster
                      .map((m) => (m.label ? `${m.name} (${m.label})` : m.name))
                      .join(', ')
                  : '—'}
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[11px] text-slate-500 mb-1">Streamer</span>
              <span className="font-semibold text-slate-900">
                {daySchedule.extraTasks.streamer.length > 0
                  ? daySchedule.extraTasks.streamer
                      .map((m) => (m.label ? `${m.name} (${m.label})` : m.name))
                      .join(', ')
                  : '—'}
              </span>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
              <span className="block text-[11px] text-emerald-700 mb-1">Piket</span>
              <span className="font-semibold text-emerald-950">
                {daySchedule.extraTasks.piket.length > 0
                  ? daySchedule.extraTasks.piket.join(' | ')
                  : '—'}
              </span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
