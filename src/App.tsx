import { useCallback, useEffect, useState } from 'react';
import {
  type MasterScheduleByDay,
  type MuadzinRotation,
  type PrayerSlotLog,
  type PrayerWindow,
  type TakmirWorkspaceData,
} from './shared/types.ts';
import { PinGateView } from './components/PinGateView.tsx';
import { TodayQuickLogView } from './components/TodayQuickLogView.tsx';
import { WeeklyMatrixView } from './components/WeeklyMatrixView.tsx';
import { EvaluationView } from './components/EvaluationView.tsx';
import { SchedulePhotoImportView } from './components/SchedulePhotoImportView.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { apiFetch, clearStoredDeviceToken } from './shared/authClient.ts';

type ActiveTab = 'today' | 'matrix' | 'evaluation' | 'import';

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [workspace, setWorkspace] = useState<TakmirWorkspaceData | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');
  const [settingsOpen, setSettingsOpen] = useState(false);

  const fetchWorkspace = useCallback(async (weekId?: string) => {
    setLoadingWorkspace(true);
    setLoadError('');
    try {
      const qs = weekId ? `?weekId=${encodeURIComponent(weekId)}` : '';
      const res = await apiFetch(`/api/workspace${qs}`);
      if (res.status === 401) {
        clearStoredDeviceToken();
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(
          errPayload.error || 'Gagal memuat data jadwal dari server.',
        );
      }
      const data = (await res.json()) as TakmirWorkspaceData;
      setWorkspace(data);
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Terjadi kesalahan saat memuat data.',
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch('/api/auth/session');
        const data = await res.json();
        if (!active) return;
        const isAuth = Boolean(data?.authenticated);
        setAuthenticated(isAuth);
        if (isAuth) {
          await fetchWorkspace();
        }
      } catch {
        if (active) setAuthenticated(false);
      } finally {
        if (active) setAuthChecked(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchWorkspace]);

  const handlePinVerified = async () => {
    setAuthenticated(true);
    await fetchWorkspace();
  };

  const handleSaveSlot = async (weekId: string, slot: PrayerSlotLog) => {
    const res = await apiFetch('/api/logs/slot', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekId, slot }),
    });
    if (res.status === 401) {
      clearStoredDeviceToken();
      setAuthenticated(false);
      return;
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Gagal menyimpan log.');
    }
    const updated = (await res.json()) as TakmirWorkspaceData;
    setWorkspace(updated);
  };

  const handleSwitchWeek = async (weekId: string, rotation?: MuadzinRotation) => {
    const res = await apiFetch('/api/weeks/select', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekId, rotation }),
    });
    if (res.status === 401) {
      clearStoredDeviceToken();
      setAuthenticated(false);
      return;
    }
    if (!res.ok) return;
    const updated = (await res.json()) as TakmirWorkspaceData;
    setWorkspace(updated);
  };

  const handleSaveSettings = async (payload: {
    prayerWindows: PrayerWindow[];
    guestList: string[];
    takmirList: string[];
  }) => {
    const res = await apiFetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      clearStoredDeviceToken();
      setAuthenticated(false);
      return;
    }
    if (!res.ok) return;
    const updated = (await res.json()) as TakmirWorkspaceData;
    setWorkspace(updated);
  };

  const handleApplySchedule = async (payload: {
    masterSchedule: MasterScheduleByDay;
    periodLabel: string;
    rotation: MuadzinRotation;
    weekId: string;
  }) => {
    const res = await apiFetch('/api/schedule/apply', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      clearStoredDeviceToken();
      setAuthenticated(false);
      return;
    }
    if (!res.ok) return;
    const updated = (await res.json()) as TakmirWorkspaceData;
    setWorkspace(updated);
  };

  const handleLockDevice = async () => {
    await apiFetch('/api/auth/logout', {
      method: 'POST',
    });
    clearStoredDeviceToken();
    setSettingsOpen(false);
    setWorkspace(null);
    setAuthenticated(false);
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Memeriksa akses perangkat...</div>
      </div>
    );
  }

  if (!authenticated) {
    return <PinGateView onVerified={handlePinVerified} />;
  }

  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'today', label: 'Log Hari Ini' },
    { id: 'matrix', label: 'Matriks Pekanan' },
    { id: 'evaluation', label: 'Evaluasi Takmir' },
    { id: 'import', label: 'Scan Jadwal AI' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded"
          >
            TakmirLog
          </button>

          {/* Zone 2: 4 Single-Line Navigation Links */}
          <nav
            aria-label="Navigasi Utama"
            className="hidden md:flex items-center gap-6 h-full"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative h-full inline-flex items-center text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus:outline-none ${
                    active
                      ? 'text-teal-800'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-teal-700" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('today')}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              Catat Sholat
            </button>
          </div>
        </div>

        {/* Mobile Navigation Strip */}
        <nav
          aria-label="Navigasi Seluler"
          className="md:hidden border-t border-slate-100 px-4 flex items-center gap-4 overflow-x-auto h-11"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`text-xs font-medium whitespace-nowrap shrink-0 py-1.5 border-b-2 ${
                  active
                    ? 'border-teal-700 text-teal-800'
                    : 'border-transparent text-slate-600'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {loadingWorkspace && !workspace ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-4">
            <div className="h-5 w-48 bg-slate-100 rounded animate-pulse" />
            <div className="h-24 w-full bg-slate-100 rounded animate-pulse" />
          </div>
        ) : loadError ? (
          <div className="bg-white border border-rose-200 rounded-xl p-6 space-y-3">
            <p className="text-sm font-medium text-rose-800">{loadError}</p>
            <button
              type="button"
              onClick={() => fetchWorkspace()}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Muat Ulang
            </button>
          </div>
        ) : workspace ? (
          <>
            {activeTab === 'today' && (
              <TodayQuickLogView
                workspace={workspace}
                onSaveSlot={handleSaveSlot}
                onSwitchWeek={handleSwitchWeek}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            )}
            {activeTab === 'matrix' && (
              <WeeklyMatrixView
                workspace={workspace}
                onSaveSlot={handleSaveSlot}
                onSwitchWeek={handleSwitchWeek}
              />
            )}
            {activeTab === 'evaluation' && (
              <EvaluationView
                workspace={workspace}
                onSwitchWeek={(weekId) => handleSwitchWeek(weekId)}
              />
            )}
            {activeTab === 'import' && (
              <SchedulePhotoImportView
                workspace={workspace}
                onApplySchedule={handleApplySchedule}
                onAppliedSuccess={() => setActiveTab('matrix')}
              />
            )}
          </>
        ) : null}
      </main>

      {settingsOpen && workspace && (
        <SettingsModal
          workspace={workspace}
          onClose={() => setSettingsOpen(false)}
          onSaveSettings={handleSaveSettings}
          onLockDevice={handleLockDevice}
        />
      )}
    </div>
  );
}
