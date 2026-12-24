import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellRing, Download, Loader2, Send, Settings, Upload } from 'lucide-react';
import type { CloudUser } from '../../core/cloud/neonClient';
import {
  DEFAULT_PUSH_PREFS,
  disableWebPush,
  enableWebPush,
  getWebPushSupport,
  loadCurrentPushPrefs,
  sendTestPushNotification,
  updateWebPushPrefs,
  type PushPrefs,
} from '../../core/push/pushClient';
import { exportBackup, importBackup } from '../../core/storage/db';
import type { AppSettings, BackupPayload } from '../../core/types';
import {
  OledModalShell,
  OledToggle,
  PixelCheckBadge,
} from './DotMatrixPrimitives';

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => h);

interface SettingsModalProps {
  settings: AppSettings;
  dictReady: boolean;
  jaDictReady?: boolean;
  cloudUser?: CloudUser | null;
  onOpenAccount?: () => void;
  onUpdateSettings: (partial: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  onDataImported: () => Promise<void>;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  dictReady,
  jaDictReady = false,
  cloudUser = null,
  onOpenAccount,
  onUpdateSettings,
  onDataImported,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pushPrefs, setPushPrefs] = useState<PushPrefs>(DEFAULT_PUSH_PREFS);
  const [pushLoading, setPushLoading] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);
  const pushSupport = getWebPushSupport();

  useEffect(() => {
    if (!cloudUser) {
      setPushPrefs(DEFAULT_PUSH_PREFS);
      return;
    }
    let cancelled = false;
    setPushLoading(true);
    void loadCurrentPushPrefs(cloudUser)
      .then((loaded) => {
        if (!cancelled) setPushPrefs(loaded);
      })
      .catch(() => {
        // Keep defaults
      })
      .finally(() => {
        if (!cancelled) setPushLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cloudUser]);

  const handleTogglePush = async (nextEnabled: boolean) => {
    if (!cloudUser) return;
    setPushBusy(true);
    setPushMsg(null);
    setPushError(null);
    try {
      if (nextEnabled) {
        const saved = await enableWebPush(cloudUser, pushPrefs);
        setPushPrefs(saved);
        setPushMsg('Notifikasi push aktif di perangkat ini.');
      } else {
        await disableWebPush(cloudUser);
        setPushPrefs((curr) => ({ ...curr, enabled: false, endpoint: null }));
        setPushMsg('Notifikasi push dimatikan.');
      }
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Gagal mengubah status notifikasi.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleChangePushPrefs = async (patch: Partial<PushPrefs>) => {
    if (!cloudUser) return;
    const next = { ...pushPrefs, ...patch };
    setPushPrefs(next);
    if (!next.enabled || !next.endpoint) return;
    setPushError(null);
    setPushMsg(null);
    try {
      await updateWebPushPrefs(cloudUser, next);
      setPushMsg('Jadwal pengingat diperbarui.');
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Gagal menyimpan jadwal.');
    }
  };

  const handleTestPush = async () => {
    setPushBusy(true);
    setPushMsg(null);
    setPushError(null);
    try {
      await sendTestPushNotification(pushPrefs.endpoint);
      setPushMsg('Notifikasi uji terkirim! Cek notification bar perangkatmu.');
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Gagal mengirim notifikasi uji.');
    } finally {
      setPushBusy(false);
    }
  };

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

        {/* Section 2: Web Push Notifications */}
        <div className="space-y-2.5 border-t border-white/[0.07] pt-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
              {pushPrefs.enabled ? (
                <BellRing className="h-3.5 w-3.5 text-[#34D399]" />
              ) : (
                <Bell className="h-3.5 w-3.5 text-[#9A9AA6]" />
              )}
              <span>NOTIFIKASI &amp; PENGINGAT (WEB PUSH)</span>
            </div>
            {pushPrefs.enabled && (
              <span className="rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-2 py-0.5 font-dotmatrix text-[9px] text-[#34D399]">
                AKTIF
              </span>
            )}
          </div>

          {!cloudUser ? (
            <div className="rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3.5 text-xs text-[#9A9AA6]">
              <p>
                Masuk ke <span className="font-semibold text-[#F8F8FA]">Akun Cloud</span> agar
                pengingat review harian &amp; streak bisa dikirim walau aplikasi ditutup.
              </p>
              {onOpenAccount && (
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="oled-pill mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#2B2B31] px-3.5 py-1.5 text-[11px] font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45"
                >
                  Buka Akun Cloud
                </button>
              )}
            </div>
          ) : !pushSupport.supported ? (
            <div className="rounded-2xl border border-[#F59E0B]/25 bg-[#F59E0B]/10 p-3.5 text-xs text-[#F8F8FA]">
              {pushSupport.reason || 'Web Push tidak tersedia di browser ini.'}
            </div>
          ) : (
            <div className="space-y-2.5 rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#F8F8FA]">
                    Aktifkan Notifikasi Push
                  </div>
                  <div className="text-[11px] text-[#9A9AA6]">
                    Zona waktu: <span className="text-[#F8F8FA]">{pushPrefs.timezone}</span>
                  </div>
                </div>
                {pushLoading || pushBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#22D3EE]" />
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleTogglePush(!pushPrefs.enabled)}
                    className={`oled-pill rounded-full border px-3.5 py-1.5 text-[11px] font-semibold ${
                      pushPrefs.enabled
                        ? 'border-[#FF455E]/40 bg-[#FF455E]/10 text-[#FF455E] hover:bg-[#FF455E]/20'
                        : 'border-[#34D399]/40 bg-[#34D399]/15 text-[#34D399] hover:bg-[#34D399]/25'
                    }`}
                  >
                    {pushPrefs.enabled ? 'Matikan' : 'Aktifkan'}
                  </button>
                )}
              </div>

              {pushPrefs.enabled && (
                <div className="space-y-2 border-t border-white/[0.06] pt-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-[#F8F8FA]">
                      <input
                        type="checkbox"
                        checked={pushPrefs.morningEnabled}
                        onChange={(e) =>
                          void handleChangePushPrefs({ morningEnabled: e.target.checked })
                        }
                        className="h-3.5 w-3.5 accent-[#22D3EE]"
                      />
                      <span>Review Harian</span>
                    </label>
                    <select
                      value={pushPrefs.morningHour}
                      disabled={!pushPrefs.morningEnabled}
                      onChange={(e) =>
                        void handleChangePushPrefs({ morningHour: Number(e.target.value) })
                      }
                      aria-label="Jam pengingat review harian"
                      className="rounded-full border border-white/[0.08] bg-[#141417] px-2.5 py-1 font-dotmatrix text-[11px] text-[#F8F8FA] disabled:opacity-40"
                    >
                      {HOUR_OPTIONS.map((h) => (
                        <option key={h} value={h}>
                          {h.toString().padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-[#F8F8FA]">
                      <input
                        type="checkbox"
                        checked={pushPrefs.eveningEnabled}
                        onChange={(e) =>
                          void handleChangePushPrefs({ eveningEnabled: e.target.checked })
                        }
                        className="h-3.5 w-3.5 accent-[#F59E0B]"
                      />
                      <span>Pengingat Streak (&lt;10 Easy)</span>
                    </label>
                    <select
                      value={pushPrefs.eveningHour}
                      disabled={!pushPrefs.eveningEnabled}
                      onChange={(e) =>
                        void handleChangePushPrefs({ eveningHour: Number(e.target.value) })
                      }
                      aria-label="Jam pengingat streak harian"
                      className="rounded-full border border-white/[0.08] bg-[#141417] px-2.5 py-1 font-dotmatrix text-[11px] text-[#F8F8FA] disabled:opacity-40"
                    >
                      {HOUR_OPTIONS.map((h) => (
                        <option key={h} value={h}>
                          {h.toString().padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleTestPush()}
                    className="oled-pill mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-white/[0.1] bg-[#2B2B31] px-3.5 py-2 text-[11px] font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 disabled:opacity-40"
                  >
                    <Send className="h-3 w-3 text-[#22D3EE]" />
                    <span>Kirim Test Notifikasi</span>
                  </button>
                </div>
              )}

              {pushMsg && <p className="text-[11px] text-[#34D399]">{pushMsg}</p>}
              {pushError && <p className="text-[11px] text-[#FF455E]">{pushError}</p>}
            </div>
          )}
        </div>

        {/* Section 3: Status Kamus */}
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
