import React, { useState } from 'react';
import { Check, Flame, Plus, Trash2, User, UserCheck } from 'lucide-react';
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

interface AccountModalProps {
  accounts: UserAccount[];
  activeAccount: UserAccount;
  streakLogs: DailyStreakLog[];
  songsCount: number;
  decksCount: number;
  cardsCount: number;
  onAccountChanged: () => Promise<void>;
  onClose: () => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  accounts,
  activeAccount,
  streakLogs,
  songsCount,
  decksCount,
  cardsCount,
  onAccountChanged,
  onClose,
}) => {
  const [editName, setEditName] = useState(activeAccount.name);
  const [editAvatar, setEditAvatar] = useState(activeAccount.avatar);
  const [editAccent, setEditAccent] = useState(activeAccount.accentColor || '#22D3EE');
  const [savingProfile, setSavingProfile] = useState(false);

  const [newName, setNewName] = useState('');
  const [newAvatar, setNewAvatar] = useState('🌸');
  const [creating, setCreating] = useState(false);
  const [accountStreaks, setAccountStreaks] = useState<Record<string, number>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const activeSummary = computeStreakSummary(streakLogs);

  React.useEffect(() => {
    setEditName(activeAccount.name);
    setEditAvatar(activeAccount.avatar);
    setEditAccent(activeAccount.accentColor || '#22D3EE');
  }, [activeAccount]);

  React.useEffect(() => {
    let cancelled = false;
    void Promise.all(
      accounts.map(async (acc) => {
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

  const handleSwitchAccount = async (accountId: string) => {
    if (accountId === activeAccount.id) return;
    setErrorMsg(null);
    setActiveAccountId(accountId);
    await onAccountChanged();
    onClose();
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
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

  const handleDeleteAccount = async (accountId: string) => {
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
      title="Akun & Profil Lokal"
      subtitle="Data lagu, deck, dan streak terpisah per akun di perangkat ini"
      icon={<User className="h-4 w-4" />}
      onClose={onClose}
    >
      <div className="space-y-5 overflow-y-auto p-5">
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

        {/* Edit Active Profile */}
        <form
          onSubmit={handleSaveProfile}
          className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#1D1D22]/60 p-4"
        >
          <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
            PROFIL AKTIF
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

        {/* Switch Account List */}
        <div className="space-y-2.5">
          <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
            DAFTAR AKUN ({accounts.length})
          </div>

          <div className="space-y-2">
            {accounts.map((acc) => {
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
                    onClick={() => void handleSwitchAccount(acc.id)}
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

                  {accounts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteAccount(acc.id)}
                      title="Hapus akun ini"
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
          onSubmit={handleCreateAccount}
          className="space-y-2.5 rounded-2xl border border-dashed border-white/[0.1] bg-[#08080A]/60 p-4"
        >
          <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
            TAMBAH AKUN BARU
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
              placeholder="Nama akun baru (mis. Belajar JP)..."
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

        {errorMsg && (
          <div className="rounded-2xl border border-[#FF455E]/35 bg-[#FF455E]/10 px-3.5 py-2.5 text-xs text-[#F8F8FA]">
            {errorMsg}
          </div>
        )}
      </div>
    </OledModalShell>
  );
};
