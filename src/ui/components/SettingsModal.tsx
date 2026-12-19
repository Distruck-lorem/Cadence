import React, { useRef, useState } from 'react';
import { Download, Settings, Upload } from 'lucide-react';
import { exportBackup, importBackup } from '../../core/storage/db';
import type { AppSettings, BackupPayload } from '../../core/types';
import {
  OledModalShell,
  OledToggle,
  PixelCheckBadge,
} from './DotMatrixPrimitives';

interface SettingsModalProps {
  settings: AppSettings;
  dictReady: boolean;
  jaDictReady?: boolean;
  onUpdateSettings: (partial: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  onDataImported: () => Promise<void>;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  dictReady,
  jaDictReady = false,
  onUpdateSettings,
  onDataImported,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleExport = async () => {
    setErrorMsg(null);
    const payload = await exportBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cadence-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(
      `Backup diunduh (${payload.songs.length} lagu, ${payload.decks.length} deck, ${payload.cards.length} kartu).`
    );
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      const summary = await importBackup(parsed);
      await onDataImported();
      setStatusMsg(
        `Berhasil impor: ${summary.songsCount} lagu, ${summary.decksCount} deck, ${summary.cardsCount} kartu.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membaca file backup JSON.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <OledModalShell
      title="Pengaturan & Backup"
      subtitle="Preferensi studio dan data lokal"
      icon={<Settings className="h-4 w-4" />}
      variant="aurora"
      onClose={onClose}
      maxWidthClass="sm:max-w-md"
    >
      <div className="space-y-5 overflow-y-auto p-5">
        {/* Section 1: Studio Toggles */}
        <div className="space-y-2">
          <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
            TAMPILAN &amp; STUDIO
          </div>
          <OledToggle
            checked={settings.showPinyin}
            onChange={(val) => void onUpdateSettings({ showPinyin: val })}
            label="Tampilkan Pinyin / Romaji"
            description="Munculkan Pinyin (Mandarin) atau Romaji (Jepang) di atas tiap kata"
          />
          <OledToggle
            checked={settings.showTranslation}
            onChange={(val) => void onUpdateSettings({ showTranslation: val })}
            label="Arti Baris"
            description="Terjemahan kalimat utuh di bawah tiap baris"
          />
          <OledToggle
            checked={settings.enableSweep}
            onChange={(val) => void onUpdateSettings({ enableSweep: val })}
            label="Sweep Per-Huruf"
            description="Sorotan berjalan halus pada lirik tersinkronisasi"
          />
          <OledToggle
            checked={settings.autoPauseOnClick}
            onChange={(val) => void onUpdateSettings({ autoPauseOnClick: val })}
            label="Auto-Pause"
            description="Jeda lagu otomatis ketika melihat detail kata"
          />
        </div>

        {/* Section 2: Status Kamus */}
        <div className="space-y-2">
          <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
            STATUS KAMUS LOKAL
          </div>
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3.5">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    dictReady
                      ? 'bg-[#34D399] shadow-[0_0_8px_#34D399]'
                      : 'animate-pulse bg-[#FFA524]'
                  }`}
                />
                <span
                  className={`font-dotmatrix text-xs font-bold ${
                    dictReady ? 'text-[#34D399]' : 'text-[#FFA524]'
                  }`}
                >
                  {dictReady ? 'READY · CACHED' : 'LOADING...'}
                </span>
              </div>
              <div className="mt-1 text-xs text-[#9A9AA6]">
                Mandarin: CC-CEDICT + Make Me a Hanzi · Jepang: JMdict + KANJIDIC ({jaDictReady ? 'cached' : 'on-demand'})
              </div>
            </div>
            <PixelCheckBadge variant={dictReady ? 'emerald' : 'amber'} size="sm" />
          </div>
        </div>

        {/* Section 3: Backup & Restore */}
        <div className="space-y-2.5 border-t border-white/[0.07] pt-4">
          <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
            DATA &amp; BACKUP (JSON)
          </div>
          <p className="text-xs leading-relaxed text-[#9A9AA6]">
            Simpan semua lagu, playlist, deck, dan progres flashcard ke file `.json` untuk pindah
            perangkat.
          </p>
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleExport}
              className="oled-pill inline-flex items-center justify-center gap-2 rounded-full border border-white/[0.1] bg-[#2B2B31] px-4 py-2.5 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842]"
            >
              <Download className="h-3.5 w-3.5 text-[#22D3EE]" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="oled-pill inline-flex items-center justify-center gap-2 rounded-full border border-white/[0.08] bg-[#1D1D22] px-4 py-2.5 text-xs font-semibold text-[#F8F8FA] hover:border-[#34D399]/45 hover:bg-[#2B2B31]"
            >
              <Upload className="h-3.5 w-3.5 text-[#34D399]" />
              <span>Import JSON</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>

          {statusMsg && (
            <div className="animate-stagger-in flex items-center gap-2.5 rounded-2xl border border-[#34D399]/35 bg-[#34D399]/10 px-3.5 py-2.5 text-xs text-[#34D399]">
              <PixelCheckBadge variant="emerald" size="sm" />
              <span>{statusMsg}</span>
            </div>
          )}
          {errorMsg && (
            <div className="rounded-2xl border border-[#FF455E]/35 bg-[#FF455E]/10 px-3.5 py-2.5 text-xs text-[#F8F8FA]">
              {errorMsg}
            </div>
          )}
        </div>
      </div>
    </OledModalShell>
  );
};
