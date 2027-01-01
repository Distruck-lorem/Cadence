import React, { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  User,
  UserCheck,
  UserPlus,
  Youtube,
} from 'lucide-react';
import {
  mapAuthErrorMessage,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
  type CloudUser,
} from '../../core/cloud/neonClient';
import {
  connectYouTubeWithOAuth,
  fetchMyYouTubePlaylists,
  fetchYouTubePlaylistTracks,
  getSavedGoogleClientId,
  readLastYouTubeSyncAt,
  readYouTubeOAuthSession,
  saveGoogleClientId,
  saveYouTubeOAuthSession,
  type YouTubeLibrarySyncProgress,
  type YouTubeOAuthSession,
  type YouTubeTrackCandidate,
  type YouTubeUserPlaylist,
} from '../../core/cloud/youtubeAuth';
import {
  getNativePlatformInfo,
  isAndroidNative,
  isTauriRuntime,
  openExternalUrlNative,
  openNativeYouTubeLogin,
} from '../../core/platform/tauriBridge';
import { STREAK_DAILY_TARGET, computeStreakSummary } from '../../core/srs/streakEngine';
import {
  createAccount,
  deleteAccountAndData,
  listStreakLogs,
  setActiveAccountId,
  updateAccountProfile,
} from '../../core/storage/db';
import type { DailyStreakLog, UserAccount } from '../../core/types';
import { OledModalShell } from './DotMatrixPrimitives';

const AVATAR_OPTIONS = ['🎧', '🌸', '⚡', '🌙', '🎵', '🐉', '✨', '🔥'];
const ACCENT_OPTIONS = ['#22D3EE', '#34D399', '#F59E0B', '#A78BFA', '#FF455E'];

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

interface AccountModalProps {
  isNeonConfigured: boolean;
  cloudUser: CloudUser | null;
  syncStatus: CloudSyncStatus;
  lastSyncedAt: number | null;
  syncError: string | null;
  localGuestItemCount: number;
  accounts: UserAccount[];
  activeAccount: UserAccount;
  streakLogs: DailyStreakLog[];
  songsCount: number;
  decksCount: number;
  cardsCount: number;
  onCloudAuthenticated: (user: CloudUser) => Promise<void>;
  onCloudSignOut: () => Promise<void>;
  onManualSync: () => Promise<void>;
  onMigrateLocalToCloud: () => Promise<void>;
  onAccountChanged: () => Promise<void>;
  ytSyncProgress?: YouTubeLibrarySyncProgress | null;
  onSyncAllYouTubeLibrary?: (
    session: YouTubeOAuthSession
  ) => Promise<{ totalSongs: number; newSongs: number; playlistCount: number }>;
  onImportYouTubeTracks?: (playlistTitle: string, tracks: YouTubeTrackCandidate[]) => Promise<number>;
  onClose: () => void;
}

function formatSyncTime(ts: number | null): string {
  if (!ts) return 'Belum disinkronkan';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 15) return 'Tersinkron baru saja';
  if (diffSec < 60) return `Tersinkron ${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Tersinkron ${diffMin} mnt lalu`;
  return `Tersinkron ${new Date(ts).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  isNeonConfigured,
  cloudUser,
  syncStatus,
  lastSyncedAt,
  syncError,
  localGuestItemCount,
  accounts,
  activeAccount,
  streakLogs,
  songsCount,
  decksCount,
  cardsCount,
  onCloudAuthenticated,
  onCloudSignOut,
  onManualSync,
  onMigrateLocalToCloud,
  onAccountChanged,
  ytSyncProgress,
  onSyncAllYouTubeLibrary,
  onImportYouTubeTracks,
  onClose,
}) => {
  const isTauri = isTauriRuntime();
  const [isNativeMobile, setIsNativeMobile] = useState<boolean>(() => isAndroidNative());
  const [sectionTab, setSectionTab] = useState<'cloud' | 'local'>('cloud');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [ytSession, setYtSession] = useState<YouTubeOAuthSession | null>(() =>
    readYouTubeOAuthSession()
  );
  const [ytClientId, setYtClientId] = useState(() => getSavedGoogleClientId());
  const [showYtClientSetup, setShowYtClientSetup] = useState(false);
  const [ytConnecting, setYtConnecting] = useState(false);
  const [ytPlaylists, setYtPlaylists] = useState<YouTubeUserPlaylist[]>([]);
  const [ytLoadingPlaylists, setYtLoadingPlaylists] = useState(false);
  const [ytImportingId, setYtImportingId] = useState<string | null>(null);
  const [ytLastSyncedAt, setYtLastSyncedAt] = useState<number | null>(() => readLastYouTubeSyncAt());

  const [editName, setEditName] = useState(activeAccount.name);
  const [editAvatar, setEditAvatar] = useState(activeAccount.avatar);
  const [editAccent, setEditAccent] = useState(activeAccount.accentColor || '#22D3EE');
  const [savingProfile, setSavingProfile] = useState(false);

  const [newName, setNewName] = useState('');
  const [newAvatar, setNewAvatar] = useState('🌸');
  const [creating, setCreating] = useState(false);
  const [accountStreaks, setAccountStreaks] = useState<Record<string, number>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const activeSummary = computeStreakSummary(streakLogs);
  const localOnlyAccounts = accounts.filter((a) => !a.isCloud);

  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    void getNativePlatformInfo().then((info) => {
      if (!cancelled && info) {
        setIsNativeMobile(Boolean(info.isMobile));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isTauri]);

  useEffect(() => {
    setEditName(activeAccount.name);
    setEditAvatar(activeAccount.avatar);
    setEditAccent(activeAccount.accentColor || '#22D3EE');
  }, [activeAccount]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      localOnlyAccounts.map(async (acc) => {
        const logs = await listStreakLogs(acc.id);
        return [acc.id, computeStreakSummary(logs).currentStreak] as const;
      })
    ).then((entries) => {
      if (!cancelled) {
        setAccountStreaks(Object.fromEntries(entries));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [accounts, streakLogs]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(mapAuthErrorMessage(err));
      setGoogleLoading(false);
    }
  };

  const handleNativeYouTubeWindow = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const result = await openNativeYouTubeLogin();
    if (result === 'desktop_window') {
      setInfoMsg(
        'Jendela login YouTube dibuka. Masuk dengan akun Google/YouTube kamu agar pemutar memakai sesi YouTube milikmu.'
      );
    } else if (result === 'android_external') {
      setInfoMsg(
        'YouTube Music dibuka di aplikasi/browser HP. Salin link lagu atau playlist lalu tempel di halaman Home Cadence.'
      );
    } else {
      setErrorMsg('Tidak dapat membuka YouTube Music secara otomatis di perangkat ini.');
    }
  };

  const handleOpenWebForYouTubeOAuth = () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const opened = openExternalUrlNative('https://cadence-two-blond.vercel.app/?yt_sync=1');
    if (opened) {
      setInfoMsg(
        'Cadence Web dibuka di browser Chrome untuk login YouTube & otomatis mengambil semua Lagu Disukai + Playlist kamu. Setelah selesai, data langsung tersinkron ke APK lewat Akun Cloud.'
      );
    } else {
      setErrorMsg(
        'Gagal membuka browser eksternal. Buka https://cadence-two-blond.vercel.app/?yt_sync=1 secara manual di Chrome.'
      );
    }
  };

  const handleTriggerFullYouTubeSync = async (session: YouTubeOAuthSession) => {
    if (!onSyncAllYouTubeLibrary) return;
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const summary = await onSyncAllYouTubeLibrary(session);
      setYtLastSyncedAt(readLastYouTubeSyncAt());
      setInfoMsg(
        summary.totalSongs > 0
          ? `Berhasil mengambil ${summary.totalSongs} lagu (${summary.newSongs} baru) dari ${summary.playlistCount} playlist YouTube Music!`
          : 'Terhubung ke YouTube, namun tidak ada lagu yang ditemukan di playlist/Lagu Disukai.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyinkronkan lagu YouTube.');
    }
  };

  const loadYouTubePlaylists = async (token: string) => {
    setYtLoadingPlaylists(true);
    try {
      const lists = await fetchMyYouTubePlaylists(token);
      setYtPlaylists(lists);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengambil daftar playlist YouTube.');
    } finally {
      setYtLoadingPlaylists(false);
    }
  };

  useEffect(() => {
    if (ytSession?.accessToken && ytPlaylists.length === 0) {
      void loadYouTubePlaylists(ytSession.accessToken);
    }
  }, [ytSession?.accessToken]);

  const handleConnectYouTubeApi = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const cleanId = ytClientId.trim();
    if (!cleanId) {
      setShowYtClientSetup(true);
      return;
    }
    saveGoogleClientId(cleanId);
    setYtConnecting(true);
    try {
      const sess = await connectYouTubeWithOAuth(cleanId);
      setYtSession(sess);
      setShowYtClientSetup(false);
      if (onSyncAllYouTubeLibrary) {
        setInfoMsg(
          `Terhubung ke YouTube${sess.channel?.title ? ` (${sess.channel.title})` : ''}. Otomatis mengambil semua Lagu Disukai & Playlist...`
        );
        await handleTriggerFullYouTubeSync(sess);
        void loadYouTubePlaylists(sess.accessToken);
      } else {
        setInfoMsg(
          `Berhasil terhubung ke YouTube${sess.channel?.title ? ` (${sess.channel.title})` : ''}!`
        );
        await loadYouTubePlaylists(sess.accessToken);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghubungkan akun YouTube.');
    } finally {
      setYtConnecting(false);
    }
  };

  const handleDisconnectYouTubeApi = () => {
    saveYouTubeOAuthSession(null);
    setYtSession(null);
    setYtPlaylists([]);
    setInfoMsg('Koneksi YouTube API dilepas.');
  };

  const handleImportSingleYouTubePlaylist = async (pl: YouTubeUserPlaylist) => {
    if (!ytSession?.accessToken || !onImportYouTubeTracks) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setYtImportingId(pl.id);
    try {
      const tracks = await fetchYouTubePlaylistTracks(ytSession.accessToken, pl.id, 50);
      if (tracks.length === 0) {
        setErrorMsg(`Playlist "${pl.title}" kosong atau tidak dapat dibaca.`);
        return;
      }
      const importedCount = await onImportYouTubeTracks(pl.title, tracks);
      setInfoMsg(`Berhasil mengimpor ${importedCount} lagu dari "${pl.title}" ke Musik & Playlist!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengimpor playlist YouTube.');
    } finally {
      setYtImportingId(null);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const email = authEmail.trim();
    if (!email || !authPassword) {
      setErrorMsg('Email dan password wajib diisi.');
      return;
    }
    if (authMode === 'signup' && authPassword.length < 8) {
      setErrorMsg('Password minimal 8 karakter.');
      return;
    }

    setAuthLoading(true);
    try {
      const session =
        authMode === 'signup'
          ? await signUpWithEmail({
              name: authName.trim() || email.split('@')[0] || 'Pengguna Cadence',
              email,
              password: authPassword,
            })
          : await signInWithEmail({ email, password: authPassword });

      setAuthPassword('');
      await onCloudAuthenticated(session.user);
      setInfoMsg(
        authMode === 'signup'
          ? 'Akun cloud berhasil dibuat dan sedang disinkronkan.'
          : 'Berhasil masuk. Data cloud sedang disinkronkan.'
      );
    } catch (err) {
      setErrorMsg(mapAuthErrorMessage(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await onCloudSignOut();
      setInfoMsg('Berhasil keluar. Sekarang kembali ke profil lokal.');
    } finally {
      setSigningOut(false);
    }
  };

  const handleMigrate = async () => {
    setMigrating(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await onMigrateLocalToCloud();
      setInfoMsg('Data lokal berhasil dipindahkan dan disinkronkan ke akun cloud.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memindahkan data lokal.');
    } finally {
      setMigrating(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) return;
    setSavingProfile(true);
    setErrorMsg(null);
    try {
      await updateAccountProfile(activeAccount.id, {
        name: editName.trim(),
        avatar: editAvatar,
        accentColor: editAccent,
      });
      await onAccountChanged();
      setSavedFeedback(true);
      window.setTimeout(() => setSavedFeedback(false), 1800);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSwitchLocalAccount = async (accountId: string) => {
    if (accountId === activeAccount.id) return;
    setErrorMsg(null);
    setActiveAccountId(accountId);
    await onAccountChanged();
    onClose();
  };

  const handleCreateLocalAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setErrorMsg(null);
    try {
      const created = await createAccount(newName.trim(), newAvatar, '#22D3EE');
      setActiveAccountId(created.id);
      setNewName('');
      await onAccountChanged();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat akun baru.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteLocalAccount = async (accountId: string) => {
    setErrorMsg(null);
    try {
      await deleteAccountAndData(accountId);
      await onAccountChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus akun.');
    }
  };

  return (
    <OledModalShell
      title={cloudUser ? 'Akun Cloud & Sinkronisasi' : 'Akun & Autentikasi'}
      subtitle={
        cloudUser
          ? cloudUser.email
          : 'Masuk untuk sinkronisasi lagu, deck, dan streak antar perangkat'
      }
      icon={cloudUser ? <Cloud className="h-4 w-4 text-[#34D399]" /> : <User className="h-4 w-4" />}
      onClose={onClose}
    >
      <div className="space-y-4 overflow-y-auto p-5">
        {/* Logged-in Cloud Account Panel */}
        {cloudUser ? (
          <>
            <div className="space-y-3 rounded-2xl border border-[#34D399]/30 bg-[#1D1D22]/85 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    style={{ borderColor: activeAccount.accentColor || '#22D3EE' }}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 bg-[#141417] text-lg"
                  >
                    {activeAccount.avatar}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[#F8F8FA]">
                        {activeAccount.name}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-2 py-0.5 text-[10px] font-medium text-[#34D399]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" />
                        Cloud
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-[#9A9AA6]">{cloudUser.email}</div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                  className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#141417] px-3.5 py-1.5 text-xs font-medium text-[#9A9AA6] hover:border-[#FF455E]/40 hover:text-[#FF455E] disabled:opacity-45"
                >
                  {signingOut ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <LogOut className="h-3.5 w-3.5" />
                  )}
                  <span>Keluar</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                <div className="flex items-center gap-1.5 text-[11px] text-[#9A9AA6]">
                  {syncStatus === 'syncing' ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
                      <span className="text-[#22D3EE]">Menyinkronkan data...</span>
                    </>
                  ) : syncStatus === 'error' ? (
                    <>
                      <CloudOff className="h-3.5 w-3.5 text-[#F59E0B]" />
                      <span className="text-[#F59E0B]">{syncError || 'Gagal sinkronisasi'}</span>
                    </>
                  ) : (
                    <>
                      <Cloud className="h-3.5 w-3.5 text-[#34D399]" />
                      <span>{formatSyncTime(lastSyncedAt)}</span>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  disabled={syncStatus === 'syncing'}
                  onClick={() => void onManualSync()}
                  className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-3 py-1 text-[11px] font-semibold text-[#22D3EE] hover:bg-[#22D3EE]/20 disabled:opacity-45"
                >
                  <RefreshCw className={`h-3 w-3 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                  <span>Sinkronkan</span>
                </button>
              </div>
            </div>

            {localGuestItemCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[#F8F8FA]">
                    Ada {localGuestItemCount} data lokal di perangkat ini
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#9A9AA6]">
                    Pindahkan lagu, deck, kartu, dan streak lokal ke akun cloud ini agar bisa
                    dibuka dari HP.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={migrating}
                  onClick={() => void handleMigrate()}
                  className="oled-pill inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#F59E0B]/50 bg-[#141417] px-3.5 py-2 text-xs font-semibold text-[#F59E0B] hover:bg-[#2B2B31] disabled:opacity-45"
                >
                  {migrating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>Pindahkan</span>
                </button>
              </div>
            )}

            {/* Active Account Stats Strip */}
            <div className="grid grid-cols-4 gap-2 rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3 text-center">
              <div>
                <div className="font-dotmatrix text-sm font-bold text-[#F8F8FA]">{songsCount}</div>
                <div className="text-[10px] text-[#9A9AA6]">Lagu</div>
              </div>
              <div>
                <div className="font-dotmatrix text-sm font-bold text-[#22D3EE]">{decksCount}</div>
                <div className="text-[10px] text-[#9A9AA6]">Deck</div>
              </div>
              <div>
                <div className="font-dotmatrix text-sm font-bold text-[#F8F8FA]">{cardsCount}</div>
                <div className="text-[10px] text-[#9A9AA6]">Kartu</div>
              </div>
              <div>
                <div className="font-dotmatrix text-sm font-bold text-[#34D399]">
                  {activeSummary.currentStreak}h
                </div>
                <div className="text-[10px] text-[#9A9AA6]">
                  Easy {activeSummary.todayEasyCount}/{STREAK_DAILY_TARGET}
                </div>
              </div>
            </div>

            {/* Edit Cloud Profile */}
            <form
              onSubmit={handleSaveProfile}
              className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#1D1D22]/60 p-4"
            >
              <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
                PROFIL CLOUD
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {AVATAR_OPTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setEditAvatar(emoji)}
                    className={`flex h-9 w-9 items-center justify-center rounded-xl border text-base transition ${
                      editAvatar === emoji
                        ? 'border-[#22D3EE] bg-[#2B2B31]'
                        : 'border-white/[0.06] bg-[#141417] hover:border-white/[0.18]'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[#9A9AA6]">Aksen:</span>
                {ACCENT_OPTIONS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setEditAccent(hex)}
                    aria-label={`Warna ${hex}`}
                    style={{ backgroundColor: hex }}
                    className={`h-5 w-5 rounded-full border-2 transition ${
                      editAccent === hex ? 'scale-110 border-white' : 'border-transparent opacity-70'
                    }`}
                  />
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Nama tampilan..."
                  maxLength={32}
                  className="w-full rounded-full border border-white/[0.08] bg-[#141417] px-4 py-2 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE]/60 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingProfile || !editName.trim()}
                  className="oled-pill inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#2B2B31] px-4 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842] disabled:opacity-40"
                >
                  {savedFeedback ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : null}
                  <span>{savedFeedback ? 'Tersimpan' : 'Simpan'}</span>
                </button>
              </div>
            </form>
          </>
        ) : (
          <>
            {/* Segmented Mode Switcher: Cloud Auth vs Local Profiles */}
            <div className="grid grid-cols-2 gap-1 rounded-full border border-white/[0.06] bg-[#1D1D22] p-1">
              <button
                type="button"
                onClick={() => {
                  setSectionTab('cloud');
                  setErrorMsg(null);
                }}
                className={`oled-pill inline-flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold ${
                  sectionTab === 'cloud'
                    ? 'bg-[#2B2B31] text-[#F8F8FA]'
                    : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
                }`}
              >
                <Cloud className="h-3.5 w-3.5 text-[#22D3EE]" />
                <span>Akun Cloud</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSectionTab('local');
                  setErrorMsg(null);
                }}
                className={`oled-pill inline-flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold ${
                  sectionTab === 'local'
                    ? 'bg-[#2B2B31] text-[#F8F8FA]'
                    : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
                }`}
              >
                <User className="h-3.5 w-3.5 text-[#9A9AA6]" />
                <span>Profil Lokal</span>
              </button>
            </div>

            {sectionTab === 'cloud' ? (
              isNeonConfigured ? (
                <div className="space-y-3">
                  {/* 1-Click Google / YouTube Social Login via Neon BetterAuth */}
                  <button
                    type="button"
                    disabled={googleLoading || authLoading}
                    onClick={() => void handleGoogleSignIn()}
                    className="oled-pill flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl border border-white/[0.14] bg-white px-4 py-3 text-xs font-bold text-[#101014] shadow-sm transition hover:bg-white/90 disabled:opacity-50"
                  >
                    {googleLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#FF0033]" />
                    ) : (
                      <Youtube className="h-4 w-4 text-[#FF0033]" />
                    )}
                    <span>Masuk dengan Akun Google / YouTube</span>
                  </button>

                  <div className="flex items-center gap-2.5 text-[10px] uppercase tracking-wider text-[#5A5A66]">
                    <span className="h-px flex-1 bg-white/[0.08]" />
                    <span>atau email</span>
                    <span className="h-px flex-1 bg-white/[0.08]" />
                  </div>

                  <form
                    onSubmit={handleAuthSubmit}
                    className="space-y-3.5 rounded-2xl border border-white/[0.07] bg-[#1D1D22]/60 p-4"
                  >
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex rounded-full border border-white/[0.06] bg-[#141417] p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signin');
                          setErrorMsg(null);
                        }}
                        className={`rounded-full px-3.5 py-1.5 font-medium transition ${
                          authMode === 'signin'
                            ? 'bg-[#2B2B31] text-[#F8F8FA]'
                            : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
                        }`}
                      >
                        Masuk
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signup');
                          setErrorMsg(null);
                        }}
                        className={`rounded-full px-3.5 py-1.5 font-medium transition ${
                          authMode === 'signup'
                            ? 'bg-[#2B2B31] text-[#F8F8FA]'
                            : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
                        }`}
                      >
                        Daftar Baru
                      </button>
                    </div>
                    <span className="text-[10px] text-[#34D399]">Gratis · Sync HP</span>
                  </div>

                  {authMode === 'signup' && (
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#9A9AA6]">
                        Nama Tampilan
                      </label>
                      <input
                        type="text"
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                        placeholder="mis. Fakhry"
                        maxLength={40}
                        autoComplete="name"
                        className="w-full rounded-full border border-white/[0.08] bg-[#141417] px-4 py-2.5 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE]/60 focus:outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#9A9AA6]">
                      Email
                    </label>
                    <input
                      type="email"
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      placeholder="nama@email.com"
                      required
                      autoComplete="email"
                      className="w-full rounded-full border border-white/[0.08] bg-[#141417] px-4 py-2.5 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE]/60 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#9A9AA6]">
                      Password {authMode === 'signup' ? '(min. 8 karakter)' : ''}
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder={
                          authMode === 'signup' ? 'Minimal 8 karakter' : 'Masukkan password'
                        }
                        required
                        minLength={authMode === 'signup' ? 8 : undefined}
                        autoComplete={
                          authMode === 'signup' ? 'new-password' : 'current-password'
                        }
                        className="w-full rounded-full border border-white/[0.08] bg-[#141417] py-2.5 pl-4 pr-10 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE]/60 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5A5A66] hover:text-[#F8F8FA]"
                      >
                        {showPassword ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="oled-pill inline-flex w-full items-center justify-center gap-2 rounded-full border border-[#22D3EE]/40 bg-[#2B2B31] px-5 py-2.5 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/65 hover:bg-[#383842] disabled:opacity-45"
                  >
                    {authLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#22D3EE]" />
                    ) : authMode === 'signup' ? (
                      <UserPlus className="h-4 w-4 text-[#22D3EE]" />
                    ) : (
                      <LogIn className="h-4 w-4 text-[#22D3EE]" />
                    )}
                    <span>
                      {authMode === 'signup'
                        ? 'Daftar & Aktifkan Sinkronisasi'
                        : 'Masuk ke Akun Cloud'}
                    </span>
                  </button>

                  <p className="text-center text-[11px] leading-relaxed text-[#9A9AA6]">
                    Lagu, deck, kartu FSRS, playlist, dan streak kamu tersimpan aman di{' '}
                    <span className="text-[#F8F8FA]">Neon Postgres</span> dan otomatis sinkron
                    saat login di HP.
                  </p>
                </form>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-4 text-xs text-[#F59E0B]">
                  Konfigurasi cloud (`VITE_NEON_AUTH_URL` / `VITE_NEON_DATA_API_URL`) belum diisi.
                  Gunakan tab Profil Lokal sementara waktu.
                </div>
              )
            ) : (
              <>
                {/* Active Account Stats Strip */}
                <div className="grid grid-cols-4 gap-2 rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3 text-center">
                  <div>
                    <div className="font-dotmatrix text-sm font-bold text-[#F8F8FA]">
                      {songsCount}
                    </div>
                    <div className="text-[10px] text-[#9A9AA6]">Lagu</div>
                  </div>
                  <div>
                    <div className="font-dotmatrix text-sm font-bold text-[#22D3EE]">
                      {decksCount}
                    </div>
                    <div className="text-[10px] text-[#9A9AA6]">Deck</div>
                  </div>
                  <div>
                    <div className="font-dotmatrix text-sm font-bold text-[#F8F8FA]">
                      {cardsCount}
                    </div>
                    <div className="text-[10px] text-[#9A9AA6]">Kartu</div>
                  </div>
                  <div>
                    <div className="font-dotmatrix text-sm font-bold text-[#34D399]">
                      {activeSummary.currentStreak}h
                    </div>
                    <div className="text-[10px] text-[#9A9AA6]">
                      Easy {activeSummary.todayEasyCount}/{STREAK_DAILY_TARGET}
                    </div>
                  </div>
                </div>

                {/* Edit Active Local Profile */}
                <form
                  onSubmit={handleSaveProfile}
                  className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#1D1D22]/60 p-4"
                >
                  <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
                    PROFIL LOKAL AKTIF
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {AVATAR_OPTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setEditAvatar(emoji)}
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border text-base transition ${
                          editAvatar === emoji
                            ? 'border-[#22D3EE] bg-[#2B2B31]'
                            : 'border-white/[0.06] bg-[#141417] hover:border-white/[0.18]'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[#9A9AA6]">Aksen:</span>
                    {ACCENT_OPTIONS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setEditAccent(hex)}
                        aria-label={`Warna ${hex}`}
                        style={{ backgroundColor: hex }}
                        className={`h-5 w-5 rounded-full border-2 transition ${
                          editAccent === hex
                            ? 'scale-110 border-white'
                            : 'border-transparent opacity-70'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Nama akun..."
                      maxLength={32}
                      className="w-full rounded-full border border-white/[0.08] bg-[#141417] px-4 py-2 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE]/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={savingProfile || !editName.trim()}
                      className="oled-pill inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#2B2B31] px-4 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842] disabled:opacity-40"
                    >
                      {savedFeedback ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : null}
                      <span>{savedFeedback ? 'Tersimpan' : 'Simpan'}</span>
                    </button>
                  </div>
                </form>

                {/* Switch Local Profile List */}
                <div className="space-y-2.5">
                  <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
                    DAFTAR PROFIL LOKAL ({localOnlyAccounts.length})
                  </div>

                  <div className="space-y-2">
                    {localOnlyAccounts.map((acc) => {
                      const isCurrent = acc.id === activeAccount.id;
                      const streakCount =
                        acc.id === activeAccount.id
                          ? activeSummary.currentStreak
                          : accountStreaks[acc.id] ?? 0;

                      return (
                        <div
                          key={acc.id}
                          className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 ${
                            isCurrent
                              ? 'border-[#22D3EE]/45 bg-[#1D1D22]'
                              : 'border-white/[0.06] bg-[#1D1D22]/55 hover:border-white/[0.14]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => void handleSwitchLocalAccount(acc.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <span
                              style={{ borderColor: acc.accentColor || '#22D3EE' }}
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 bg-[#141417] text-base"
                            >
                              {acc.avatar}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-sm font-semibold text-[#F8F8FA]">
                                  {acc.name}
                                </span>
                                {isCurrent && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[#34D399]/15 px-2 py-0.5 text-[10px] font-medium text-[#34D399]">
                                    <UserCheck className="h-3 w-3" />
                                    Aktif
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#9A9AA6]">
                                <Flame
                                  className={`h-3 w-3 ${
                                    streakCount > 0 ? 'text-[#F59E0B]' : 'text-[#5A5A66]'
                                  }`}
                                />
                                <span>Streak {streakCount} hari</span>
                              </div>
                            </div>
                          </button>

                          {localOnlyAccounts.length > 1 && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteLocalAccount(acc.id)}
                              title="Hapus akun lokal ini"
                              className="oled-pill rounded-xl p-2 text-[#5A5A66] hover:bg-[#141417] hover:text-[#FF455E]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Create New Local Profile */}
                <form
                  onSubmit={handleCreateLocalAccount}
                  className="space-y-2.5 rounded-2xl border border-dashed border-white/[0.1] bg-[#08080A]/60 p-4"
                >
                  <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
                    TAMBAH PROFIL LOKAL
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={newAvatar}
                      onChange={(e) => setNewAvatar(e.target.value)}
                      aria-label="Avatar akun baru"
                      className="rounded-full border border-white/[0.08] bg-[#141417] px-2.5 py-2 text-sm focus:border-[#22D3EE]/60 focus:outline-none"
                    >
                      {AVATAR_OPTIONS.map((emoji) => (
                        <option key={emoji} value={emoji}>
                          {emoji}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Nama profil lokal..."
                      maxLength={32}
                      className="w-full rounded-full border border-white/[0.08] bg-[#141417] px-4 py-2 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE]/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={creating || !newName.trim()}
                      className="oled-pill inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#2B2B31] px-4 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842] disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Buat</span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </>
        )}

        {/* YouTube Player Session & Playlist Importer Section */}
        <div className="space-y-3 rounded-2xl border border-[#FF455E]/25 bg-[#1D1D22]/75 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Youtube className="h-4 w-4 text-[#FF455E]" />
              <div>
                <div className="text-xs font-semibold text-[#F8F8FA]">
                  Integrasi Akun YouTube
                </div>
                <div className="text-[11px] text-[#9A9AA6]">
                  {isNativeMobile
                    ? 'Login YouTube via Chrome untuk langsung ambil semua Lagu Disukai & Playlist ke Akun Cloud'
                    : 'Login akun YouTube untuk langsung ambil semua Lagu Disukai & Playlist otomatis'}
                </div>
              </div>
            </div>
            {ytSession?.channel && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#34D399]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" />
                {ytSession.channel.title}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {isTauri && (
              <button
                type="button"
                onClick={() => void handleNativeYouTubeWindow()}
                className="oled-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FF455E]/40 bg-[#FF455E]/15 px-3.5 py-2 text-xs font-semibold text-[#F8F8FA] hover:bg-[#FF455E]/25"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#FF455E]" />
                <span>{isNativeMobile ? 'Buka YouTube Music' : 'Login Sesi YouTube Music'}</span>
              </button>
            )}

            {isNativeMobile ? (
              <button
                type="button"
                onClick={handleOpenWebForYouTubeOAuth}
                className="oled-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#22D3EE]/45 bg-[#22D3EE]/15 px-3.5 py-2 text-xs font-semibold text-[#F8F8FA] hover:bg-[#22D3EE]/25"
              >
                <Youtube className="h-3.5 w-3.5 text-[#FF455E]" />
                <span>Sync Semua Lagu YouTube</span>
              </button>
            ) : ytSession ? (
              <>
                <button
                  type="button"
                  disabled={Boolean(ytSyncProgress) || ytLoadingPlaylists}
                  onClick={() => void handleTriggerFullYouTubeSync(ytSession)}
                  className="oled-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#22D3EE]/45 bg-[#22D3EE]/15 px-3.5 py-2 text-xs font-semibold text-[#F8F8FA] hover:bg-[#22D3EE]/25 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 text-[#22D3EE] ${ytSyncProgress ? 'animate-spin' : ''}`} />
                  <span>{ytSyncProgress ? 'Mengambil Semua Lagu...' : 'Sync Semua Lagu YouTube'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectYouTubeApi}
                  className="oled-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#141417] px-3 py-2 text-xs font-medium text-[#9A9AA6] hover:text-[#FF455E]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Putuskan</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={ytConnecting || Boolean(ytSyncProgress)}
                onClick={() => void handleConnectYouTubeApi()}
                className="oled-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#22D3EE]/45 bg-[#22D3EE]/15 px-3.5 py-2 text-xs font-semibold text-[#F8F8FA] hover:bg-[#22D3EE]/25 disabled:opacity-50"
              >
                {ytConnecting || ytSyncProgress ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
                ) : (
                  <Youtube className="h-3.5 w-3.5 text-[#FF455E]" />
                )}
                <span>Login YouTube &amp; Ambil Semua Lagu</span>
              </button>
            )}
          </div>

          {ytSyncProgress && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#22D3EE]/30 bg-[#141417] px-3 py-2 text-[11px] text-[#E4E4EA]">
              <span className="inline-flex min-w-0 items-center gap-2 truncate">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#22D3EE]" />
                <span className="truncate">
                  {ytSyncProgress.playlistTotal > 0
                    ? `Playlist ${ytSyncProgress.playlistIndex}/${ytSyncProgress.playlistTotal}: ${ytSyncProgress.currentPlaylistTitle}`
                    : ytSyncProgress.currentPlaylistTitle || 'Memuat pustaka YouTube...'}
                </span>
              </span>
              <span className="shrink-0 font-dotmatrix text-[10px] font-bold text-[#22D3EE]">
                {ytSyncProgress.totalTracksFound} LAGU
              </span>
            </div>
          )}

          {!ytSyncProgress && ytLastSyncedAt && (
            <div className="text-[10px] text-[#9A9AA6]">
              Terakhir sinkron YouTube: {formatSyncTime(ytLastSyncedAt)}
            </div>
          )}

          {showYtClientSetup && !ytSession && (
            <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#141417] p-3 text-[11px] text-[#9A9AA6]">
              <div>
                Untuk membaca playlist pribadi via YouTube Data API v3, masukkan Google OAuth
                Client ID (gratis dari Google Cloud Console):
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={ytClientId}
                  onChange={(e) => setYtClientId(e.target.value)}
                  placeholder="xxxx.apps.googleusercontent.com"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0B0E] px-3 py-1.5 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE]/55 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!ytClientId.trim() || ytConnecting}
                  onClick={() => void handleConnectYouTubeApi()}
                  className="shrink-0 cursor-pointer rounded-lg bg-[#22D3EE] px-3 py-1.5 text-xs font-bold text-[#08080A] disabled:opacity-40"
                >
                  Hubungkan
                </button>
              </div>
            </div>
          )}

          {ytSession && ytPlaylists.length > 0 && (
            <div className="max-h-48 space-y-1.5 overflow-y-auto pt-1">
              {ytPlaylists.map((pl) => (
                <div
                  key={pl.id}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.06] bg-[#141417] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-[#F8F8FA]">{pl.title}</div>
                    <div className="text-[10px] text-[#9A9AA6]">
                      {pl.id === 'LL' ? 'Otomatis dari akun YouTube' : `${pl.itemCount} video`}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={ytImportingId === pl.id}
                    onClick={() => void handleImportSingleYouTubePlaylist(pl)}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/12 px-2.5 py-1 text-[11px] font-semibold text-[#22D3EE] hover:bg-[#22D3EE]/20 disabled:opacity-45"
                  >
                    {ytImportingId === pl.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Download className="h-3 w-3" />
                    )}
                    <span>Impor</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {infoMsg && (
          <div className="rounded-2xl border border-[#34D399]/35 bg-[#34D399]/10 px-3.5 py-2.5 text-xs text-[#34D399]">
            {infoMsg}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-[#FF455E]/35 bg-[#FF455E]/10 px-3.5 py-2.5 text-xs text-[#F8F8FA]">
            {errorMsg}
          </div>
        )}
      </div>
    </OledModalShell>
  );
};
