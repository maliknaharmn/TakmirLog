import React, { useState } from 'react';
import { Lock, Plus, Trash2, X } from 'lucide-react';
import { type PrayerWindow, type TakmirWorkspaceData } from '../shared/types.ts';
import { sanitizePersonName } from '../shared/evaluation.ts';

interface SettingsModalProps {
  workspace: TakmirWorkspaceData;
  onClose: () => void;
  onSaveSettings: (payload: {
    prayerWindows: PrayerWindow[];
    guestList: string[];
    takmirList: string[];
  }) => Promise<void>;
  onLockDevice: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  workspace,
  onClose,
  onSaveSettings,
  onLockDevice,
}) => {
  const [windows, setWindows] = useState<PrayerWindow[]>(() =>
    workspace.prayerWindows.map((w) => ({ ...w })),
  );
  const [guestList, setGuestList] = useState<string[]>([...workspace.guestList]);
  const [newGuest, setNewGuest] = useState('');
  const [guestError, setGuestError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleWindowChange = (
    idx: number,
    field: 'start' | 'end',
    value: string,
  ) => {
    setWindows((prev) =>
      prev.map((w, i) => (i === idx ? { ...w, [field]: value } : w)),
    );
  };

  const handleAddGuest = () => {
    const trimmed = newGuest.trim();
    if (!trimmed) return;
    const clean = sanitizePersonName(trimmed);
    if (!clean) {
      setGuestError('Nama tersebut tidak diperbolehkan dalam daftar petugas.');
      return;
    }
    if (
      guestList.some((g) => g.toLowerCase() === clean.toLowerCase()) ||
      workspace.takmirList.some((t) => t.toLowerCase() === clean.toLowerCase())
    ) {
      setGuestError('Nama petugas sudah tersedia di daftar.');
      return;
    }
    setGuestList((prev) => [...prev, clean]);
    setNewGuest('');
    setGuestError('');
  };

  const handleRemoveGuest = (name: string) => {
    setGuestList((prev) => prev.filter((n) => n !== name));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings({
        prayerWindows: windows,
        guestList,
        takmirList: workspace.takmirList,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="settings-modal-title" className="text-lg font-bold text-slate-900">
              Pengaturan Rentang Waktu &amp; Roster
            </h2>
            <p className="text-xs text-slate-500">
              Sesuaikan deteksi waktu sholat otomatis dan daftar Imam/Tamu dropdown
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-6">
          <section>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              Rentang Waktu Sholat Otomatis
            </h3>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {windows.map((w, idx) => (
                <div
                  key={w.prayer}
                  className="grid grid-cols-3 items-center gap-3 px-4 py-2.5 text-sm"
                >
                  <span className="font-medium text-slate-800">{w.prayer}</span>
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-slate-500" htmlFor={`start-${w.prayer}`}>
                      Mulai
                    </label>
                    <input
                      id={`start-${w.prayer}`}
                      type="time"
                      value={w.start}
                      onChange={(e) => handleWindowChange(idx, 'start', e.target.value)}
                      className="rounded border border-slate-200 px-2 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-slate-500" htmlFor={`end-${w.prayer}`}>
                      Selesai
                    </label>
                    <input
                      id={`end-${w.prayer}`}
                      type="time"
                      value={w.end}
                      onChange={(e) => handleWindowChange(idx, 'end', e.target.value)}
                      className="rounded border border-slate-200 px-2 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section>
            <div className="flex items-baseline justify-between mb-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Daftar Imam &amp; Petugas Tamu (Non-Evaluasi)
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">
                {guestList.length} nama tersedia
              </span>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Nama di bawah ini muncul di dropdown log ibadah tanpa memengaruhi papan skor 12 Takmir Muda.
            </p>

            <div className="flex gap-2 mb-3">
              <input
                type="text"
                value={newGuest}
                onChange={(e) => {
                  setNewGuest(e.target.value);
                  if (guestError) setGuestError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddGuest();
                  }
                }}
                placeholder="Tambah nama Imam / tamu baru..."
                className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddGuest}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                Tambah
              </button>
            </div>
            {guestError && (
              <p className="text-xs text-rose-600 mb-2">{guestError}</p>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-44 overflow-y-auto border border-slate-200 rounded-lg p-3 bg-slate-50/50">
              {guestList.map((name) => (
                <div
                  key={name}
                  className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-md px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <span className="truncate">{name}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveGuest(name)}
                    aria-label={`Hapus ${name}`}
                    className="text-slate-400 hover:text-rose-600 shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onLockDevice}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 whitespace-nowrap shrink-0"
            >
              <Lock className="h-3.5 w-3.5" />
              Kunci Perangkat Ini (Hapus Cookie)
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </button>
            </div>
          </section>
        </form>
      </div>
    </div>
  );
};
