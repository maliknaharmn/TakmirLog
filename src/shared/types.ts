export type DayName = 'Jumat' | 'Sabtu' | 'Ahad' | 'Senin' | 'Selasa' | 'Rabu' | 'Kamis';

export type PrayerName = 'Subuh' | 'Dzuhur' | 'Ashar' | 'Maghrib' | 'Isya';

export type DutyRoleKey = 'muadzin' | 'imam' | 'badal';

export type SlotStatus = 'pending' | 'executed' | 'partial' | 'absen' | 'izin_tuker';

export type ImamSholatMode = 'pending' | 'imam_utama' | 'badal' | 'cover';

export type MuadzinRotation = 'K1' | 'K2';

export const WEEKLY_CYCLE_DAYS: DayName[] = [
  'Jumat',
  'Sabtu',
  'Ahad',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
];

export const PRINTED_SCHEDULE_DAYS: DayName[] = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
  'Ahad',
];

export const PRAYER_ORDER: PrayerName[] = [
  'Subuh',
  'Dzuhur',
  'Ashar',
  'Maghrib',
  'Isya',
];

export const CORE_TAKMIR_DEFAULT: string[] = [
  'Amrul',
  'Fadel',
  'Nabiel',
  'Nafhan',
  'Nurdin',
  'Malik',
  'Mujahid',
  'Raihan',
  'Septian',
  'Wildan',
  'Yusuf',
  'Zufar',
];

export const GUEST_IMAMS_DEFAULT: string[] = [
  'Bpk-bpk',
  'Khatib',
  'Pak Fuad',
  'Pak Zaid',
  'Mas Imam',
  'Pak Hafid',
  'Cahyo',
  'Miqdad',
  'Nazar',
  'Arga',
  'Abdur',
  'Arya',
  'Hasim',
  'Haniv',
  'AAW',
];

export const BANNED_NAMES: string[] = [];

export interface PrayerWindow {
  prayer: PrayerName;
  start: string; // HH:mm
  end: string; // HH:mm
}

export interface SubuhSchedule {
  muadzinK1: string;
  muadzinK2: string;
  imam: string;
  badal: string;
}

export interface RegularPrayerSchedule {
  muadzin: string;
  imam: string;
  badal: string;
}

export interface TaggedAssignment {
  label: string;
  name: string;
}

export interface ExtraTasksSchedule {
  haditsSubuh: string;
  mc: TaggedAssignment[];
  poster: TaggedAssignment[];
  streamer: TaggedAssignment[];
  piket: string[];
}

export interface DayMasterSchedule {
  Subuh: SubuhSchedule;
  Dzuhur: RegularPrayerSchedule;
  Ashar: RegularPrayerSchedule;
  Maghrib: RegularPrayerSchedule;
  Isya: RegularPrayerSchedule;
  extraTasks: ExtraTasksSchedule;
}

export type MasterScheduleByDay = Record<DayName, DayMasterSchedule>;

export interface DutyExecutionEntry {
  scheduledName: string;
  actualName: string;
  isSplit: boolean;
  actualAdzan: string;
  actualIqomah: string;
  status: SlotStatus;
  note?: string;
}

export interface ImamSholatExecutionEntry {
  scheduledImamUtama: string;
  scheduledBadal: string;
  mode: ImamSholatMode;
  actualName: string;
  badalStatus: SlotStatus; // applies when mode === 'cover'
  note?: string;
}

export interface PrayerSlotLog {
  day: DayName;
  dateISO: string;
  prayer: PrayerName;
  muadzin: DutyExecutionEntry;
  imamSholat: ImamSholatExecutionEntry;
  updatedAt?: string;
}

export interface WeekLogRecord {
  weekId: string; // e.g., "2026-11-20" (Friday start date of the week)
  label: string; // e.g., "20 Nov – 26 Nov 2026"
  startDateISO: string;
  rotation: MuadzinRotation;
  slots: Record<string, PrayerSlotLog>; // key: `${day}::${prayer}`
}

export interface TakmirWorkspaceData {
  schemaVersion?: number;
  takmirList: string[];
  guestList: string[];
  prayerWindows: PrayerWindow[];
  activeWeekId: string;
  masterSchedule: MasterScheduleByDay;
  scheduleLastUpdatedAt: string;
  schedulePeriodLabel: string;
  weeks: Record<string, WeekLogRecord>;
}

export interface TakmirScoreRow {
  name: string;
  absen: number;
  izinTuker: number;
  partialPenalty: number;
  cover: number;
  hasilAkhir: number;
  executed: number;
  partialAdzan: number;
  partialIqomah: number;
  coverAdzan: number;
  coverIqomah: number;
  events: TakmirEvaluationEvent[];
}

export interface TakmirEvaluationEvent {
  id: string;
  day: DayName;
  dateISO: string;
  prayer: PrayerName;
  role: 'muadzin' | 'imam_sholat';
  kind: 'absen' | 'izin_tuker' | 'cover' | 'partial_adzan' | 'partial_iqomah' | 'executed';
  delta: number;
  description: string;
}

export interface WeeklyEvaluationSummary {
  rows: TakmirScoreRow[];
  partialAdzanList: { name: string; count: number }[];
  partialIqomahList: { name: string; count: number }[];
  coverAdzanList: { name: string; count: number }[];
  coverIqomahList: { name: string; count: number }[];
  totalLoggedShifts: number;
  totalExecuted: number;
  totalAbsen: number;
  totalIzinTuker: number;
  totalPartial: number;
  totalPartialPenalty: number;
  totalCover: number;
}

export type ExtractionConfidence = 'high' | 'medium' | 'low' | 'missing';

export interface ExtractedField {
  value: string;
  confidence: ExtractionConfidence;
  note?: string;
}

export interface ExtractedSubuhDay {
  muadzinK1: ExtractedField;
  muadzinK2: ExtractedField;
  imam: ExtractedField;
  badal: ExtractedField;
}

export interface ExtractedRegularPrayerDay {
  muadzin: ExtractedField;
  imam: ExtractedField;
  badal: ExtractedField;
}

export interface ExtractedExtraDay {
  haditsSubuh: ExtractedField;
  mc: { label: string; field: ExtractedField }[];
  poster: { label: string; field: ExtractedField }[];
  streamer: { label: string; field: ExtractedField }[];
  piket: ExtractedField;
}

export interface ExtractedScheduleResult {
  detectedPeriodLabel: string;
  detectedDates: string[];
  detectedRotationHint: MuadzinRotation | 'unknown';
  warnings: string[];
  days: Record<
    DayName,
    {
      Subuh: ExtractedSubuhDay;
      Dzuhur: ExtractedRegularPrayerDay;
      Ashar: ExtractedRegularPrayerDay;
      Maghrib: ExtractedRegularPrayerDay;
      Isya: ExtractedRegularPrayerDay;
      extraTasks: ExtractedExtraDay;
    }
  >;
}
