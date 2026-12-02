import {
  BANNED_NAMES,
  type DayName,
  type DutyExecutionEntry,
  type DutyRoleKey,
  type ImamSholatExecutionEntry,
  type MasterScheduleByDay,
  type MuadzinRotation,
  PRAYER_ORDER,
  type PrayerName,
  type PrayerSlotLog,
  type PrayerWindow,
  type SlotStatus,
  type TakmirScoreRow,
  WEEKLY_CYCLE_DAYS,
  type WeekLogRecord,
  type WeeklyEvaluationSummary,
} from './types.ts';

export function sanitizePersonName(raw: string | undefined | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '—') return '';
  if (BANNED_NAMES.includes(trimmed.toLowerCase())) return '';
  return trimmed;
}

export function getScheduledNameForRole(
  master: MasterScheduleByDay,
  day: DayName,
  prayer: PrayerName,
  role: DutyRoleKey,
  rotation: MuadzinRotation,
): string {
  const daySched = master[day];
  if (!daySched) return '';
  if (prayer === 'Subuh') {
    if (role === 'muadzin') {
      return rotation === 'K1' ? daySched.Subuh.muadzinK1 : daySched.Subuh.muadzinK2;
    }
    if (role === 'imam') return daySched.Subuh.imam;
    return daySched.Subuh.badal;
  }
  const slot = daySched[prayer];
  return slot[role];
}

export function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function getIndonesianDayName(date: Date): DayName {
  const map: DayName[] = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  return map[date.getDay()] ?? 'Jumat';
}

export function formatLocalDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getFridayWeekStartISO(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const jsDay = d.getDay();
  const offsetToFriday = (jsDay - 5 + 7) % 7;
  d.setDate(d.getDate() - offsetToFriday);
  return formatLocalDateISO(d);
}

export function getDateForDayInWeek(weekStartISO: string, day: DayName): string {
  const [y, m, d] = weekStartISO.split('-').map(Number);
  const base = new Date(y, (m || 1) - 1, d || 1);
  const idx = WEEKLY_CYCLE_DAYS.indexOf(day);
  if (idx >= 0) {
    base.setDate(base.getDate() + idx);
  }
  return formatLocalDateISO(base);
}

export function resolveCurrentPrayerState(
  date: Date,
  windows: PrayerWindow[],
): {
  day: DayName;
  activePrayer: PrayerName;
  isWithinWindow: boolean;
  nextPrayer: PrayerName;
  nextWindowStart: string;
} {
  const day = getIndonesianDayName(date);
  const nowMinutes = date.getHours() * 60 + date.getMinutes();

  for (const w of windows) {
    const start = parseTimeToMinutes(w.start);
    const end = parseTimeToMinutes(w.end);
    if (start <= end) {
      if (nowMinutes >= start && nowMinutes < end) {
        return {
          day,
          activePrayer: w.prayer,
          isWithinWindow: true,
          nextPrayer: w.prayer,
          nextWindowStart: w.start,
        };
      }
    } else {
      if (nowMinutes >= start || nowMinutes < end) {
        return {
          day,
          activePrayer: w.prayer,
          isWithinWindow: true,
          nextPrayer: w.prayer,
          nextWindowStart: w.start,
        };
      }
    }
  }

  const ordered = [...windows].sort(
    (a, b) => parseTimeToMinutes(a.start) - parseTimeToMinutes(b.start),
  );
  let mostRecent: PrayerName = 'Subuh';
  let upcoming: PrayerWindow = ordered[0] ?? { prayer: 'Dzuhur', start: '11:30', end: '14:45' };

  for (const w of ordered) {
    const start = parseTimeToMinutes(w.start);
    if (nowMinutes >= start) {
      mostRecent = w.prayer;
    } else {
      upcoming = w;
      break;
    }
  }

  return {
    day,
    activePrayer: mostRecent,
    isWithinWindow: false,
    nextPrayer: upcoming.prayer,
    nextWindowStart: upcoming.start,
  };
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

export function createDefaultSlotLog(
  master: MasterScheduleByDay,
  weekStartISO: string,
  day: DayName,
  prayer: PrayerName,
  rotation: MuadzinRotation,
): PrayerSlotLog {
  const muadzinSched = getScheduledNameForRole(master, day, prayer, 'muadzin', rotation);
  const imamUtamaSched = getScheduledNameForRole(master, day, prayer, 'imam', rotation);
  const badalSched = getScheduledNameForRole(master, day, prayer, 'badal', rotation);

  return {
    day,
    dateISO: getDateForDayInWeek(weekStartISO, day),
    prayer,
    muadzin: {
      scheduledName: muadzinSched,
      actualName: '',
      isSplit: false,
      actualAdzan: '',
      actualIqomah: '',
      status: 'pending',
    },
    imamSholat: {
      scheduledImamUtama: imamUtamaSched,
      scheduledBadal: badalSched,
      mode: 'pending',
      actualName: '',
      badalStatus: 'pending',
    },
  };
}

export function formatDutyActualLabel(entry: DutyExecutionEntry): string {
  if (entry.isSplit) {
    const a = sanitizePersonName(entry.actualAdzan) || '—';
    const i = sanitizePersonName(entry.actualIqomah) || '—';
    if (a === '—' && i === '—') return '—';
    return `${a}/${i}`;
  }
  return sanitizePersonName(entry.actualName) || '—';
}

export function formatImamSholatActualLabel(entry: ImamSholatExecutionEntry): string {
  if (entry.mode === 'pending') return '—';
  if (entry.mode === 'imam_utama') {
    return sanitizePersonName(entry.scheduledImamUtama) || 'Imam Utama';
  }
  if (entry.mode === 'badal') {
    const b = sanitizePersonName(entry.scheduledBadal);
    return b ? `${b} (Badal)` : 'Badal';
  }
  return sanitizePersonName(entry.actualName) || '—';
}

export function getImamSholatVisualStatus(entry: ImamSholatExecutionEntry): SlotStatus {
  if (entry.mode === 'pending') return 'pending';
  if (entry.mode === 'imam_utama' || entry.mode === 'badal') return 'executed';
  return entry.badalStatus === 'pending' ? 'executed' : entry.badalStatus;
}

export function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

export function formatScoreValue(value: number, showPlus = false): string {
  const rounded = roundHalf(value);
  const absStr = Number.isInteger(rounded) ? String(Math.abs(rounded)) : Math.abs(rounded).toFixed(1);
  if (rounded > 0) return showPlus ? `+${absStr}` : absStr;
  if (rounded < 0) return `-${absStr}`;
  return '0';
}

export interface MuadzinScoreImpact {
  name: string;
  kind:
    | 'executed'
    | 'absen'
    | 'izin_tuker'
    | 'partial_adzan'
    | 'partial_iqomah'
    | 'cover_full'
    | 'cover_adzan'
    | 'cover_iqomah';
  delta: number;
  label: string;
}

export function resolveMuadzinScoreImpacts(
  mEntry: DutyExecutionEntry,
  takmirList: string[],
  scheduledFallback?: string,
): MuadzinScoreImpact[] {
  if (!mEntry || mEntry.status === 'pending') return [];

  const coreByLower = new Map<string, string>();
  for (const name of takmirList) {
    const clean = name.trim();
    if (clean) coreByLower.set(normalizeToken(clean), clean);
  }

  const scheduledCore = coreByLower.get(
    normalizeToken(mEntry.scheduledName || scheduledFallback || ''),
  );
  const adzanName = mEntry.isSplit ? mEntry.actualAdzan : mEntry.actualName;
  const iqomahName = mEntry.isSplit ? mEntry.actualIqomah : mEntry.actualName;
  const adzanCore = coreByLower.get(normalizeToken(adzanName || ''));
  const iqomahCore = coreByLower.get(normalizeToken(iqomahName || ''));

  const impacts: MuadzinScoreImpact[] = [];

  if (mEntry.status === 'executed') {
    if (scheduledCore) {
      impacts.push({
        name: scheduledCore,
        kind: 'executed',
        delta: 0,
        label: 'Terlaksana',
      });
    }
    return impacts;
  }

  const pushSplitCovers = () => {
    const hasAdzanCover = Boolean(adzanCore && adzanCore !== scheduledCore);
    const hasIqomahCover = Boolean(iqomahCore && iqomahCore !== scheduledCore);

    if (hasAdzanCover && hasIqomahCover && adzanCore === iqomahCore) {
      impacts.push({
        name: adzanCore!,
        kind: 'cover_full',
        delta: 1,
        label: 'Cover',
      });
      return;
    }

    if (hasAdzanCover) {
      impacts.push({
        name: adzanCore!,
        kind: 'cover_adzan',
        delta: 0.5,
        label: 'Cover Adzan',
      });
    }
    if (hasIqomahCover) {
      impacts.push({
        name: iqomahCore!,
        kind: 'cover_iqomah',
        delta: 0.5,
        label: 'Cover Iqomah',
      });
    }
  };

  if (mEntry.status === 'partial') {
    if (mEntry.isSplit) {
      if (scheduledCore && adzanCore === scheduledCore && iqomahCore !== scheduledCore) {
        impacts.push({
          name: scheduledCore,
          kind: 'partial_adzan',
          delta: -0.5,
          label: 'Parsial — hanya Adzan',
        });
        if (iqomahCore) {
          impacts.push({
            name: iqomahCore,
            kind: 'cover_iqomah',
            delta: 0.5,
            label: 'Cover Iqomah',
          });
        }
      } else if (scheduledCore && iqomahCore === scheduledCore && adzanCore !== scheduledCore) {
        impacts.push({
          name: scheduledCore,
          kind: 'partial_iqomah',
          delta: -0.5,
          label: 'Parsial — hanya Iqomah',
        });
        if (adzanCore) {
          impacts.push({
            name: adzanCore,
            kind: 'cover_adzan',
            delta: 0.5,
            label: 'Cover Adzan',
          });
        }
      } else {
        if (scheduledCore) {
          impacts.push({
            name: scheduledCore,
            kind: 'partial_adzan',
            delta: -0.5,
            label: 'Parsial',
          });
        }
        pushSplitCovers();
      }
    } else {
      if (scheduledCore) {
        impacts.push({
          name: scheduledCore,
          kind: 'partial_adzan',
          delta: -0.5,
          label: 'Parsial',
        });
      }
      if (adzanCore && adzanCore !== scheduledCore) {
        impacts.push({
          name: adzanCore,
          kind: 'cover_adzan',
          delta: 0.5,
          label: 'Cover Parsial',
        });
      }
    }
    return impacts;
  }

  if (mEntry.status === 'absen' || mEntry.status === 'izin_tuker') {
    if (scheduledCore) {
      impacts.push({
        name: scheduledCore,
        kind: mEntry.status,
        delta: -1,
        label: mEntry.status === 'absen' ? 'Absen' : 'Izin/Tuker',
      });
    }

    if (mEntry.isSplit) {
      pushSplitCovers();
    } else if (adzanCore && adzanCore !== scheduledCore) {
      impacts.push({
        name: adzanCore,
        kind: 'cover_full',
        delta: 1,
        label: 'Cover',
      });
    }
  }

  return impacts;
}

export function computeWeeklyEvaluation(
  week: WeekLogRecord | undefined,
  takmirList: string[],
): WeeklyEvaluationSummary {
  const map = new Map<string, TakmirScoreRow>();
  const coreByLower = new Map<string, string>();

  for (const name of takmirList) {
    const clean = name.trim();
    if (!clean) continue;
    coreByLower.set(normalizeToken(clean), clean);
    map.set(clean, {
      name: clean,
      absen: 0,
      izinTuker: 0,
      partialPenalty: 0,
      cover: 0,
      hasilAkhir: 0,
      executed: 0,
      partialAdzan: 0,
      partialIqomah: 0,
      coverAdzan: 0,
      coverIqomah: 0,
      events: [],
    });
  }

  let totalLoggedShifts = 0;
  let totalExecuted = 0;
  let totalAbsen = 0;
  let totalIzinTuker = 0;
  let totalPartial = 0;
  let totalPartialPenalty = 0;
  let totalCover = 0;

  if (week) {
    for (const day of WEEKLY_CYCLE_DAYS) {
      for (const prayer of PRAYER_ORDER) {
        const slot = week.slots[`${day}::${prayer}`];
        if (!slot) continue;

        let slotHasActivity = false;

        // 1. Evaluate Muadzin (full shift = 1 pt; Adzan = 0.5 pt, Iqomah = 0.5 pt)
        const mEntry = slot.muadzin;
        if (mEntry && mEntry.status !== 'pending') {
          slotHasActivity = true;
          const scheduledCore = coreByLower.get(normalizeToken(mEntry.scheduledName || ''));
          const impacts = resolveMuadzinScoreImpacts(mEntry, takmirList);

          if (mEntry.status === 'executed') {
            totalExecuted += 1;
          }

          for (const impact of impacts) {
            const row = map.get(impact.name);
            if (!row) continue;

            if (impact.kind === 'executed') {
              row.executed += 1;
              row.events.push({
                id: `${day}-${prayer}-muadzin-exec`,
                day,
                dateISO: slot.dateISO,
                prayer,
                role: 'muadzin',
                kind: 'executed',
                delta: 0,
                description: `Menjalankan tugas Muadzin ${prayer} (${day})`,
              });
            } else if (impact.kind === 'partial_adzan') {
              row.partialAdzan += 1;
              row.partialPenalty = roundHalf(row.partialPenalty + 0.5);
              totalPartial += 1;
              totalPartialPenalty = roundHalf(totalPartialPenalty + 0.5);
              row.events.push({
                id: `${day}-${prayer}-muadzin-pa`,
                day,
                dateISO: slot.dateISO,
                prayer,
                role: 'muadzin',
                kind: 'partial_adzan',
                delta: -0.5,
                description: `Tugas parsial Adzan ${prayer} (${day})`,
              });
            } else if (impact.kind === 'partial_iqomah') {
              row.partialIqomah += 1;
              row.partialPenalty = roundHalf(row.partialPenalty + 0.5);
              totalPartial += 1;
              totalPartialPenalty = roundHalf(totalPartialPenalty + 0.5);
              row.events.push({
                id: `${day}-${prayer}-muadzin-pi`,
                day,
                dateISO: slot.dateISO,
                prayer,
                role: 'muadzin',
                kind: 'partial_iqomah',
                delta: -0.5,
                description: `Tugas parsial Iqomah ${prayer} (${day})`,
              });
            } else if (impact.kind === 'absen' || impact.kind === 'izin_tuker') {
              const isAbsen = impact.kind === 'absen';
              if (isAbsen) {
                row.absen += 1;
                totalAbsen += 1;
              } else {
                row.izinTuker += 1;
                totalIzinTuker += 1;
              }
              row.events.push({
                id: `${day}-${prayer}-muadzin-${impact.kind}`,
                day,
                dateISO: slot.dateISO,
                prayer,
                role: 'muadzin',
                kind: impact.kind,
                delta: -1,
                description: `${isAbsen ? 'Absen (tanpa kabar)' : 'Izin/Tuker (ada kabar)'} Muadzin ${prayer} (${day})`,
              });
            } else if (impact.kind === 'cover_full') {
              row.cover = roundHalf(row.cover + 1);
              row.coverAdzan += 1;
              totalCover = roundHalf(totalCover + 1);
              row.events.push({
                id: `${day}-${prayer}-muadzin-cov`,
                day,
                dateISO: slot.dateISO,
                prayer,
                role: 'muadzin',
                kind: 'cover',
                delta: 1,
                description: `Cover Muadzin ${prayer} (${day})${scheduledCore ? ` menggantikan ${scheduledCore}` : ''}`,
              });
            } else if (impact.kind === 'cover_adzan') {
              row.cover = roundHalf(row.cover + 0.5);
              row.coverAdzan += 1;
              totalCover = roundHalf(totalCover + 0.5);
              row.events.push({
                id: `${day}-${prayer}-muadzin-cov-a`,
                day,
                dateISO: slot.dateISO,
                prayer,
                role: 'muadzin',
                kind: 'cover',
                delta: 0.5,
                description: `Cover Adzan ${prayer} (${day})${scheduledCore ? ` menggantikan ${scheduledCore}` : ''}`,
              });
            } else if (impact.kind === 'cover_iqomah') {
              row.cover = roundHalf(row.cover + 0.5);
              row.coverIqomah += 1;
              totalCover = roundHalf(totalCover + 0.5);
              row.events.push({
                id: `${day}-${prayer}-muadzin-cov-i`,
                day,
                dateISO: slot.dateISO,
                prayer,
                role: 'muadzin',
                kind: 'cover',
                delta: 0.5,
                description: `Cover Iqomah ${prayer} (${day})${scheduledCore ? ` menggantikan ${scheduledCore}` : ''}`,
              });
            }
          }
        }

        // 2. Evaluate Imam Sholat (Imam Utama is NOT evaluated; Badal IS evaluated as Takmir Muda)
        const iEntry = slot.imamSholat;
        if (iEntry && iEntry.mode !== 'pending') {
          slotHasActivity = true;
          const badalCore = coreByLower.get(normalizeToken(iEntry.scheduledBadal || ''));

          if (iEntry.mode === 'imam_utama') {
            totalExecuted += 1;
            // Imam Utama attended; neither Imam Utama nor Badal gets +/- points
          } else if (iEntry.mode === 'badal') {
            totalExecuted += 1;
            // Badal stepped in for absent Imam Utama — this IS their scheduled duty (0 cover, 0 penalty)
            if (badalCore) {
              const bRow = map.get(badalCore)!;
              bRow.executed += 1;
              bRow.events.push({
                id: `${day}-${prayer}-imam-badal`,
                day,
                dateISO: slot.dateISO,
                prayer,
                role: 'imam_sholat',
                kind: 'executed',
                delta: 0,
                description: `Menjalankan tugas Badal Imam ${prayer} (${day}) sesuai jadwal`,
              });
            }
          } else if (iEntry.mode === 'cover') {
            // Someone else covered instead of Imam Utama & scheduled Badal
            const actualCore = coreByLower.get(normalizeToken(iEntry.actualName || ''));

            if (badalCore) {
              if (iEntry.badalStatus === 'absen') {
                const bRow = map.get(badalCore)!;
                bRow.absen += 1;
                totalAbsen += 1;
                bRow.events.push({
                  id: `${day}-${prayer}-imam-absen`,
                  day,
                  dateISO: slot.dateISO,
                  prayer,
                  role: 'imam_sholat',
                  kind: 'absen',
                  delta: -1,
                  description: `Absen (tanpa kabar) Badal Imam ${prayer} (${day})`,
                });
              } else if (iEntry.badalStatus === 'izin_tuker') {
                const bRow = map.get(badalCore)!;
                bRow.izinTuker += 1;
                totalIzinTuker += 1;
                bRow.events.push({
                  id: `${day}-${prayer}-imam-izin`,
                  day,
                  dateISO: slot.dateISO,
                  prayer,
                  role: 'imam_sholat',
                  kind: 'izin_tuker',
                  delta: -1,
                  description: `Izin/Tuker (ada kabar) Badal Imam ${prayer} (${day})`,
                });
              } else if (iEntry.badalStatus === 'executed') {
                totalExecuted += 1;
              }
            }

            // Substitute Takmir Muda gets +1 Cover ONLY if they are not the scheduled Badal
            if (actualCore && actualCore !== badalCore) {
              const cRow = map.get(actualCore)!;
              cRow.cover = roundHalf(cRow.cover + 1);
              cRow.coverIqomah += 1;
              totalCover = roundHalf(totalCover + 1);
              cRow.events.push({
                id: `${day}-${prayer}-imam-cov`,
                day,
                dateISO: slot.dateISO,
                prayer,
                role: 'imam_sholat',
                kind: 'cover',
                delta: 1,
                description: `Cover Imam Sholat ${prayer} (${day})${badalCore ? ` menggantikan Badal ${badalCore}` : ''}`,
              });
            }
          }
        }

        if (slotHasActivity) {
          totalLoggedShifts += 1;
        }
      }
    }
  }

  const rows = Array.from(map.values()).map((r) => ({
    ...r,
    cover: roundHalf(r.cover),
    partialPenalty: roundHalf(r.partialPenalty),
    hasilAkhir: roundHalf(r.cover - (r.absen + r.izinTuker + r.partialPenalty)),
  }));

  return {
    rows,
    partialAdzanList: rows
      .filter((r) => r.partialAdzan > 0)
      .map((r) => ({ name: r.name, count: r.partialAdzan })),
    partialIqomahList: rows
      .filter((r) => r.partialIqomah > 0)
      .map((r) => ({ name: r.name, count: r.partialIqomah })),
    coverAdzanList: rows
      .filter((r) => r.coverAdzan > 0)
      .map((r) => ({ name: r.name, count: r.coverAdzan })),
    coverIqomahList: rows
      .filter((r) => r.coverIqomah > 0)
      .map((r) => ({ name: r.name, count: r.coverIqomah })),
    totalLoggedShifts,
    totalExecuted,
    totalAbsen,
    totalIzinTuker,
    totalPartial,
    totalPartialPenalty: roundHalf(totalPartialPenalty),
    totalCover: roundHalf(totalCover),
  };
}
