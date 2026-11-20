import fs from 'fs';
import path from 'path';
import {
  CORE_TAKMIR_DEFAULT,
  type DayMasterSchedule,
  type DayName,
  GUEST_IMAMS_DEFAULT,
  type ImamSholatExecutionEntry,
  type MasterScheduleByDay,
  type MuadzinRotation,
  PRAYER_ORDER,
  type PrayerName,
  type PrayerSlotLog,
  type PrayerWindow,
  type TakmirWorkspaceData,
  WEEKLY_CYCLE_DAYS,
  type WeekLogRecord,
} from '../src/shared/types.ts';
import {
  createDefaultSlotLog,
  getDateForDayInWeek,
  getFridayWeekStartISO,
  sanitizePersonName,
} from '../src/shared/evaluation.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'takmir-db.json');
const CURRENT_SCHEMA_VERSION = 3;

export const DEFAULT_PRAYER_WINDOWS: PrayerWindow[] = [
  { prayer: 'Subuh', start: '03:30', end: '06:00' },
  { prayer: 'Dzuhur', start: '11:30', end: '14:45' },
  { prayer: 'Ashar', start: '14:45', end: '17:30' },
  { prayer: 'Maghrib', start: '17:30', end: '19:00' },
  { prayer: 'Isya', start: '19:00', end: '03:30' },
];

export const INITIAL_MASTER_SCHEDULE: MasterScheduleByDay = {
  Senin: {
    Subuh: { muadzinK1: 'Mujahid', muadzinK2: 'Nurdin', imam: 'Arga', badal: 'Fadel' },
    Dzuhur: { muadzin: 'Yusuf', imam: 'Bpk-bpk', badal: 'Nafhan' },
    Ashar: { muadzin: 'Mujahid', imam: 'Bpk-bpk', badal: 'Yusuf' },
    Maghrib: { muadzin: 'Nurdin', imam: 'Cahyo', badal: 'Nabiel' },
    Isya: { muadzin: 'Raihan', imam: 'Nazar', badal: 'Nurdin' },
    extraTasks: {
      haditsSubuh: 'Yusuf',
      mc: [
        { label: 's', name: 'Yusuf' },
        { label: 'm', name: 'Amrul' },
      ],
      poster: [
        { label: 's', name: 'Nafhan' },
        { label: 'm', name: 'Raihan' },
      ],
      streamer: [
        { label: 's', name: 'Nabiel' },
        { label: 'm', name: 'Wildan' },
      ],
      piket: ['Fadel', 'Raihan'],
    },
  },
  Selasa: {
    Subuh: { muadzinK1: 'Septian', muadzinK2: 'Raihan', imam: 'Pak Hafid', badal: 'Nabiel' },
    Dzuhur: { muadzin: 'Septian', imam: 'Bpk-bpk', badal: 'Nafhan' },
    Ashar: { muadzin: 'Nafhan', imam: 'Bpk-bpk', badal: 'Mujahid' },
    Maghrib: { muadzin: 'Malik', imam: 'Abdur', badal: 'Raihan' },
    Isya: { muadzin: 'Cahyo', imam: 'Hasim', badal: 'Septian' },
    extraTasks: {
      haditsSubuh: 'Nurdin',
      mc: [{ label: '', name: 'Nafhan' }],
      poster: [{ label: '', name: 'Nabiel' }],
      streamer: [{ label: 'm', name: 'Nafhan' }],
      piket: ['Mujahid'],
    },
  },
  Rabu: {
    Subuh: { muadzinK1: 'Yusuf', muadzinK2: 'Wildan', imam: 'Arya', badal: 'Raihan' },
    Dzuhur: { muadzin: 'Yusuf', imam: 'Bpk-bpk', badal: 'Nafhan' },
    Ashar: { muadzin: 'Septian', imam: 'Bpk-bpk', badal: 'Nafhan' },
    Maghrib: { muadzin: 'Nurdin', imam: 'Arya', badal: 'Raihan' },
    Isya: { muadzin: 'Raihan', imam: 'Abdur', badal: 'Wildan' },
    extraTasks: {
      haditsSubuh: 'Wildan',
      mc: [{ label: '', name: 'Fadel' }],
      poster: [{ label: '', name: 'Nafhan' }],
      streamer: [{ label: 'm', name: 'AAW/Arga/Nabil' }],
      piket: ['Nurdin', 'Nafhan'],
    },
  },
  Kamis: {
    Subuh: { muadzinK1: 'Fadel', muadzinK2: 'Amrul', imam: 'Nazar', badal: 'Septian' },
    Dzuhur: { muadzin: 'Mujahid', imam: 'Bpk-bpk', badal: 'Septian' },
    Ashar: { muadzin: 'Mujahid', imam: 'Bpk-bpk', badal: 'Zufar' },
    Maghrib: { muadzin: 'Fadel', imam: 'Miqdad', badal: 'Nurdin' },
    Isya: { muadzin: 'Malik', imam: 'Nazar', badal: 'Mujahid' },
    extraTasks: {
      haditsSubuh: 'Fadel',
      mc: [{ label: '', name: 'Nurdin' }],
      poster: [{ label: '', name: 'Wildan' }],
      streamer: [{ label: 's', name: 'Nabiel' }],
      piket: ['Septian', 'Amrul'],
    },
  },
  Jumat: {
    Subuh: { muadzinK1: 'Malik', muadzinK2: 'Wildan', imam: 'Nazar', badal: 'Mujahid' },
    Dzuhur: { muadzin: 'Cahyo', imam: 'Khatib', badal: 'Nazar' },
    Ashar: { muadzin: 'Zufar', imam: 'Bpk-bpk', badal: 'Amrul' },
    Maghrib: { muadzin: 'Amrul', imam: 'Miqdad', badal: 'Septian' },
    Isya: { muadzin: 'Malik', imam: 'Pak Hafid', badal: 'Wildan' },
    extraTasks: {
      haditsSubuh: 'Amrul',
      mc: [
        { label: 'j', name: 'Septian' },
        { label: 'm', name: 'Zufar' },
      ],
      poster: [
        { label: 'j', name: 'Nurdin' },
        { label: 'm', name: 'Wildan' },
      ],
      streamer: [
        { label: 's', name: 'Wildan' },
        { label: 'm', name: 'Zufar' },
      ],
      piket: ['Wildan', 'Yusuf'],
    },
  },
  Sabtu: {
    Subuh: { muadzinK1: 'Nafhan', muadzinK2: 'Zufar', imam: 'Nazar', badal: 'Wildan' },
    Dzuhur: { muadzin: 'Malik', imam: 'Bpk-bpk', badal: 'Fadel' },
    Ashar: { muadzin: 'Amrul', imam: 'Bpk-bpk', badal: 'Nurdin' },
    Maghrib: { muadzin: 'Zufar', imam: 'Nazar', badal: 'Wildan' },
    Isya: { muadzin: 'Wildan', imam: 'Arga', badal: 'Raihan' },
    extraTasks: {
      haditsSubuh: 'Nafhan',
      mc: [{ label: '', name: 'Wildan' }],
      poster: [{ label: 'm', name: 'Nurdin' }],
      streamer: [{ label: 'm', name: 'Nafhan' }],
      piket: ['Zufar'],
    },
  },
  Ahad: {
    Subuh: { muadzinK1: 'Amrul', muadzinK2: 'Fadel', imam: 'Pak Zaid', badal: 'Nafhan' },
    Dzuhur: { muadzin: 'Yusuf', imam: 'Bpk-bpk', badal: 'Zufar' },
    Ashar: { muadzin: 'Malik', imam: 'Bpk-bpk', badal: 'Fadel' },
    Maghrib: { muadzin: 'Fadel', imam: 'Pak Zaid', badal: 'Zufar' },
    Isya: { muadzin: 'Yusuf', imam: 'Arga', badal: 'Amrul' },
    extraTasks: {
      haditsSubuh: '',
      mc: [
        { label: 'p', name: 'Septian' },
        { label: 's', name: 'Septian' },
      ],
      poster: [{ label: 'p', name: 'Raihan' }],
      streamer: [
        { label: 'p', name: 'Zufar' },
        { label: 's', name: 'Yusuf' },
      ],
      piket: ['Malik'],
    },
  },
};

export function buildEmptyWeekRecord(
  master: MasterScheduleByDay,
  weekStartISO: string,
  label: string,
  rotation: MuadzinRotation,
): WeekLogRecord {
  const slots: Record<string, PrayerSlotLog> = {};
  for (const day of WEEKLY_CYCLE_DAYS) {
    for (const prayer of PRAYER_ORDER) {
      slots[`${day}::${prayer}`] = createDefaultSlotLog(
        master,
        weekStartISO,
        day,
        prayer,
        rotation,
      );
    }
  }
  return {
    weekId: weekStartISO,
    label,
    startDateISO: weekStartISO,
    rotation,
    slots,
  };
}

function formatWeekLabel(startISO: string): string {
  const [y, m, d] = startISO.split('-').map(Number);
  const start = new Date(y, (m || 1) - 1, d || 1);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ];
  return `${start.getDate()} ${months[start.getMonth()]} – ${end.getDate()} ${months[end.getMonth()]} ${end.getFullYear()}`;
}

function buildSampleNov13Week(master: MasterScheduleByDay): WeekLogRecord {
  const week = buildEmptyWeekRecord(
    master,
    '2026-11-13',
    '13 Nov – 19 Nov 2026',
    'K2',
  );

  const setMuadzin = (
    day: DayName,
    prayer: PrayerName,
    patch: Partial<PrayerSlotLog['muadzin']>,
  ) => {
    const slot = week.slots[`${day}::${prayer}`];
    if (!slot) return;
    slot.muadzin = { ...slot.muadzin, ...patch };
  };

  const setImamSholat = (
    day: DayName,
    prayer: PrayerName,
    patch: Partial<ImamSholatExecutionEntry>,
  ) => {
    const slot = week.slots[`${day}::${prayer}`];
    if (!slot) return;
    slot.imamSholat = { ...slot.imamSholat, ...patch };
  };

  // Jumat
  setMuadzin('Jumat', 'Subuh', {
    scheduledName: 'Wildan',
    isSplit: true,
    actualAdzan: 'Wildan',
    actualIqomah: 'Fadel',
    status: 'partial',
  });
  setImamSholat('Jumat', 'Subuh', {
    scheduledImamUtama: 'Nazar',
    scheduledBadal: 'Mujahid',
    mode: 'cover',
    actualName: 'Wildan',
    badalStatus: 'absen',
  });
  setMuadzin('Jumat', 'Ashar', {
    scheduledName: 'Zufar',
    actualName: 'Zufar',
    status: 'executed',
  });
  setImamSholat('Jumat', 'Ashar', {
    mode: 'imam_utama',
    actualName: 'Bpk-bpk',
    badalStatus: 'executed',
  });
  setMuadzin('Jumat', 'Maghrib', {
    scheduledName: 'Amrul',
    isSplit: true,
    actualAdzan: 'Pak Fuad',
    actualIqomah: 'Amrul',
    status: 'partial',
  });
  setImamSholat('Jumat', 'Maghrib', {
    scheduledBadal: 'Septian',
    mode: 'cover',
    actualName: 'Zufar',
    badalStatus: 'absen',
  });
  setMuadzin('Jumat', 'Isya', {
    scheduledName: 'Malik',
    actualName: 'Malik',
    status: 'executed',
  });
  setImamSholat('Jumat', 'Isya', {
    mode: 'badal',
    actualName: 'Wildan',
    badalStatus: 'executed',
  });

  // Sabtu
  setMuadzin('Sabtu', 'Subuh', {
    scheduledName: 'Nafhan',
    isSplit: true,
    actualAdzan: 'Nafhan',
    actualIqomah: 'Zufar',
    status: 'executed',
  });
  setImamSholat('Sabtu', 'Subuh', {
    mode: 'badal',
    actualName: 'Wildan',
    badalStatus: 'executed',
  });
  setMuadzin('Sabtu', 'Dzuhur', {
    scheduledName: 'Wildan',
    isSplit: true,
    actualAdzan: 'Nafhan',
    actualIqomah: 'Mujahid',
    status: 'absen',
  });
  setImamSholat('Sabtu', 'Dzuhur', {
    scheduledBadal: 'Fadel',
    mode: 'cover',
    actualName: 'Nafhan',
    badalStatus: 'izin_tuker',
  });
  setMuadzin('Sabtu', 'Ashar', {
    scheduledName: 'Amrul',
    isSplit: true,
    actualAdzan: 'Pak Fuad',
    actualIqomah: 'Nafhan',
    status: 'absen',
  });
  setImamSholat('Sabtu', 'Ashar', {
    mode: 'badal',
    actualName: 'Nurdin',
    badalStatus: 'executed',
  });
  setMuadzin('Sabtu', 'Maghrib', {
    scheduledName: 'Zufar',
    actualName: 'Zufar',
    status: 'executed',
  });
  setMuadzin('Sabtu', 'Isya', {
    scheduledName: 'Wildan',
    actualName: 'Wildan',
    status: 'executed',
  });

  // Ahad
  setMuadzin('Ahad', 'Subuh', {
    scheduledName: 'Amrul',
    isSplit: true,
    actualAdzan: 'Mujahid',
    actualIqomah: 'Nafhan',
    status: 'absen',
  });
  setMuadzin('Ahad', 'Dzuhur', {
    scheduledName: 'Yusuf',
    isSplit: true,
    actualAdzan: 'Pak Fuad',
    actualIqomah: 'Yusuf',
    status: 'executed',
  });
  setMuadzin('Ahad', 'Ashar', {
    scheduledName: 'Malik',
    isSplit: true,
    actualAdzan: 'Malik',
    actualIqomah: 'Pak Fuad',
    status: 'partial',
  });
  setMuadzin('Ahad', 'Isya', {
    scheduledName: 'Yusuf',
    actualName: 'Yusuf',
    status: 'executed',
  });
  setImamSholat('Ahad', 'Isya', {
    mode: 'badal',
    actualName: 'Amrul',
    badalStatus: 'executed',
  });

  // Senin
  setMuadzin('Senin', 'Subuh', {
    scheduledName: 'Mujahid',
    isSplit: true,
    actualAdzan: 'Nurdin',
    actualIqomah: 'Mujahid',
    status: 'partial',
  });
  setImamSholat('Senin', 'Subuh', {
    scheduledBadal: 'Yusuf',
    mode: 'cover',
    actualName: 'Mujahid',
    badalStatus: 'absen',
  });
  setMuadzin('Senin', 'Dzuhur', {
    scheduledName: 'Yusuf',
    isSplit: true,
    actualAdzan: 'Pak Fuad',
    actualIqomah: 'Yusuf',
    status: 'partial',
  });
  setImamSholat('Senin', 'Ashar', {
    scheduledBadal: 'Fadel',
    mode: 'cover',
    actualName: 'Yusuf',
    badalStatus: 'izin_tuker',
  });
  setImamSholat('Senin', 'Maghrib', {
    scheduledBadal: 'Fadel',
    mode: 'cover',
    actualName: 'Nurdin',
    badalStatus: 'izin_tuker',
  });
  setMuadzin('Senin', 'Isya', {
    scheduledName: 'Raihan',
    isSplit: true,
    actualAdzan: 'Septian',
    actualIqomah: 'Raihan',
    status: 'partial',
  });

  // Selasa
  setMuadzin('Selasa', 'Dzuhur', {
    scheduledName: 'Septian',
    isSplit: true,
    actualAdzan: 'Pak Fuad',
    actualIqomah: 'Septian',
    status: 'izin_tuker',
  });
  setImamSholat('Selasa', 'Dzuhur', {
    scheduledBadal: 'Nafhan',
    mode: 'cover',
    actualName: 'Mujahid',
    badalStatus: 'izin_tuker',
  });
  setMuadzin('Selasa', 'Ashar', {
    scheduledName: 'Nafhan',
    isSplit: true,
    actualAdzan: 'Nabiel',
    actualIqomah: 'Mujahid',
    status: 'izin_tuker',
  });
  setMuadzin('Selasa', 'Maghrib', {
    scheduledName: 'Malik',
    isSplit: true,
    actualAdzan: 'Malik',
    actualIqomah: 'Wildan',
    status: 'partial',
  });
  setMuadzin('Selasa', 'Isya', {
    scheduledName: 'Cahyo',
    isSplit: true,
    actualAdzan: 'Yusuf',
    actualIqomah: 'Pak Fuad',
    status: 'partial',
  });

  // Rabu
  setMuadzin('Rabu', 'Ashar', {
    scheduledName: 'Septian',
    actualName: 'Zufar',
    status: 'izin_tuker',
  });
  setImamSholat('Rabu', 'Isya', {
    scheduledBadal: 'Wildan',
    mode: 'cover',
    actualName: 'Amrul',
    badalStatus: 'absen',
  });

  // Kamis
  setMuadzin('Kamis', 'Subuh', {
    scheduledName: 'Amrul',
    isSplit: true,
    actualAdzan: 'Haniv',
    actualIqomah: 'Septian',
    status: 'absen',
  });
  setMuadzin('Kamis', 'Dzuhur', {
    scheduledName: 'Mujahid',
    isSplit: true,
    actualAdzan: 'Pak Fuad',
    actualIqomah: 'Mujahid',
    status: 'partial',
  });
  setImamSholat('Kamis', 'Dzuhur', {
    scheduledBadal: 'Septian',
    mode: 'cover',
    actualName: 'Amrul',
    badalStatus: 'absen',
  });
  setMuadzin('Kamis', 'Maghrib', {
    scheduledName: 'Fadel',
    isSplit: true,
    actualAdzan: 'Fadel',
    actualIqomah: 'Mujahid',
    status: 'partial',
  });

  return week;
}

function createInitialWorkspace(): TakmirWorkspaceData {
  const now = new Date();
  const currentWeekId = getFridayWeekStartISO(now);
  const nov13Week = buildSampleNov13Week(INITIAL_MASTER_SCHEDULE);
  const activeWeek = buildEmptyWeekRecord(
    INITIAL_MASTER_SCHEDULE,
    currentWeekId,
    formatWeekLabel(currentWeekId),
    'K1',
  );

  const weeks: Record<string, WeekLogRecord> = {
    [nov13Week.weekId]: nov13Week,
    [activeWeek.weekId]: activeWeek,
  };

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    takmirList: [...CORE_TAKMIR_DEFAULT],
    guestList: [...GUEST_IMAMS_DEFAULT],
    prayerWindows: [...DEFAULT_PRAYER_WINDOWS],
    activeWeekId: currentWeekId,
    masterSchedule: structuredClone(INITIAL_MASTER_SCHEDULE),
    scheduleLastUpdatedAt: new Date().toISOString(),
    schedulePeriodLabel: 'Jadwal Induk Masjid (Aktif)',
    weeks,
  };
}

function migrateWorkspaceIfNeeded(data: TakmirWorkspaceData): boolean {
  let changed = false;
  const prevVersion = data.schemaVersion || 1;
  if (prevVersion < CURRENT_SCHEMA_VERSION) {
    data.schemaVersion = CURRENT_SCHEMA_VERSION;
    changed = true;
  }

  if (prevVersion < 3) {
    if (!data.guestList.some((g) => g.toLowerCase() === 'khatib')) {
      data.guestList.splice(1, 0, 'Khatib');
      changed = true;
    }
    if (data.masterSchedule?.Jumat?.Dzuhur && !data.masterSchedule.Jumat.Dzuhur.imam) {
      data.masterSchedule.Jumat.Dzuhur.imam = 'Khatib';
      changed = true;
    }
    for (const week of Object.values(data.weeks || {})) {
      const friDzuhur = week.slots?.['Jumat::Dzuhur'];
      if (friDzuhur?.imamSholat && !friDzuhur.imamSholat.scheduledImamUtama) {
        friDzuhur.imamSholat.scheduledImamUtama = 'Khatib';
        changed = true;
      }
    }
  }

  for (const week of Object.values(data.weeks || {})) {
    for (const key of Object.keys(week.slots || {})) {
      const rawSlot = week.slots[key] as unknown as Record<string, any>;
      if (!rawSlot.imamSholat) {
        const oldImam = rawSlot.imam || {};
        const oldBadal = rawSlot.badal || {};
        const scheduledImamUtama = sanitizePersonName(oldImam.scheduledName);
        const scheduledBadal = sanitizePersonName(oldBadal.scheduledName);

        let mode: ImamSholatExecutionEntry['mode'] = 'pending';
        let actualName = '';
        let badalStatus: ImamSholatExecutionEntry['badalStatus'] = 'pending';

        if (oldImam.status && oldImam.status !== 'pending') {
          const act = sanitizePersonName(oldImam.actualName);
          if (scheduledImamUtama && act.toLowerCase() === scheduledImamUtama.toLowerCase()) {
            mode = 'imam_utama';
            actualName = scheduledImamUtama;
            badalStatus = 'executed';
          } else if (scheduledBadal && act.toLowerCase() === scheduledBadal.toLowerCase()) {
            mode = 'badal';
            actualName = scheduledBadal;
            badalStatus = 'executed';
          } else if (act) {
            mode = 'cover';
            actualName = act;
            badalStatus = oldBadal.status && oldBadal.status !== 'pending' ? oldBadal.status : 'absen';
          }
        } else if (oldBadal.status && oldBadal.status !== 'pending') {
          const act = sanitizePersonName(oldBadal.actualName);
          if (scheduledBadal && act.toLowerCase() === scheduledBadal.toLowerCase()) {
            mode = 'badal';
            actualName = scheduledBadal;
            badalStatus = 'executed';
          } else if (act) {
            mode = 'cover';
            actualName = act;
            badalStatus = oldBadal.status;
          }
        }

        rawSlot.imamSholat = {
          scheduledImamUtama,
          scheduledBadal,
          mode,
          actualName,
          badalStatus,
        };
        delete rawSlot.imam;
        delete rawSlot.badal;
        changed = true;
      }
    }
  }
  return changed;
}

export function sanitizeWorkspaceNames(data: TakmirWorkspaceData): TakmirWorkspaceData {
  data.guestList = data.guestList
    .map((n) => sanitizePersonName(n))
    .filter((n) => Boolean(n));
  data.takmirList = data.takmirList
    .map((n) => sanitizePersonName(n))
    .filter((n) => Boolean(n));

  for (const day of WEEKLY_CYCLE_DAYS) {
    const d = data.masterSchedule[day];
    if (!d) continue;
    d.Subuh.muadzinK1 = sanitizePersonName(d.Subuh.muadzinK1);
    d.Subuh.muadzinK2 = sanitizePersonName(d.Subuh.muadzinK2);
    d.Subuh.imam = sanitizePersonName(d.Subuh.imam);
    d.Subuh.badal = sanitizePersonName(d.Subuh.badal);
    for (const p of ['Dzuhur', 'Ashar', 'Maghrib', 'Isya'] as const) {
      d[p].muadzin = sanitizePersonName(d[p].muadzin);
      d[p].imam = sanitizePersonName(d[p].imam);
      d[p].badal = sanitizePersonName(d[p].badal);
    }
  }
  return data;
}

export function ensureWeekRecord(
  data: TakmirWorkspaceData,
  weekId: string,
): WeekLogRecord {
  if (!data.weeks[weekId]) {
    data.weeks[weekId] = buildEmptyWeekRecord(
      data.masterSchedule,
      weekId,
      formatWeekLabel(weekId),
      'K1',
    );
  }
  return data.weeks[weekId];
}

export function syncWeekScheduledSnapshots(
  data: TakmirWorkspaceData,
  weekId: string,
): void {
  const week = ensureWeekRecord(data, weekId);
  for (const day of WEEKLY_CYCLE_DAYS) {
    const daySched: DayMasterSchedule | undefined = data.masterSchedule[day];
    if (!daySched) continue;
    for (const prayer of PRAYER_ORDER) {
      const key = `${day}::${prayer}`;
      const existing =
        week.slots[key] ??
        createDefaultSlotLog(data.masterSchedule, week.startDateISO, day, prayer, week.rotation);
      existing.dateISO = getDateForDayInWeek(week.startDateISO, day);
      if (prayer === 'Subuh') {
        existing.muadzin.scheduledName =
          week.rotation === 'K1' ? daySched.Subuh.muadzinK1 : daySched.Subuh.muadzinK2;
        existing.imamSholat.scheduledImamUtama = daySched.Subuh.imam;
        existing.imamSholat.scheduledBadal = daySched.Subuh.badal;
      } else {
        existing.muadzin.scheduledName = daySched[prayer].muadzin;
        existing.imamSholat.scheduledImamUtama = daySched[prayer].imam;
        existing.imamSholat.scheduledBadal = daySched[prayer].badal;
      }
      week.slots[key] = existing;
    }
  }
}

export function readWorkspaceStore(): TakmirWorkspaceData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
      const initial = sanitizeWorkspaceNames(createInitialWorkspace());
      writeWorkspaceStore(initial);
      return initial;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as TakmirWorkspaceData;
    const migrated = migrateWorkspaceIfNeeded(parsed);
    const currentWeekId = getFridayWeekStartISO(new Date());
    ensureWeekRecord(parsed, currentWeekId);
    const clean = sanitizeWorkspaceNames(parsed);
    if (migrated) {
      writeWorkspaceStore(clean);
    }
    return clean;
  } catch {
    const fallback = sanitizeWorkspaceNames(createInitialWorkspace());
    writeWorkspaceStore(fallback);
    return fallback;
  }
}

export function writeWorkspaceStore(data: TakmirWorkspaceData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  data.schemaVersion = CURRENT_SCHEMA_VERSION;
  const clean = sanitizeWorkspaceNames(data);
  const tmpPath = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(clean, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_FILE);
}
