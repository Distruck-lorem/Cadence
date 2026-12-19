import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import {
  STREAK_DAILY_TARGET,
  computeStreakSummary,
  getMonthCalendarCells,
} from '../../core/srs/streakEngine';
import type { DailyStreakLog } from '../../core/types';
import { DotMatrixCounter } from './DotMatrixPrimitives';

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const WEEKDAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

interface StreakCalendarCardProps {
  logs: DailyStreakLog[];
  accountName: string;
}

export const StreakCalendarCard: React.FC<StreakCalendarCardProps> = ({
  logs,
  accountName,
}) => {
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

  const summary = useMemo(() => computeStreakSummary(logs), [logs]);
  const cells = useMemo(
    () => getMonthCalendarCells(viewYear, viewMonth, logs),
    [viewYear, viewMonth, logs]
  );

  const selectedCell = useMemo(() => {
    const key = selectedDateKey ?? summary.todayKey;
    return cells.find((c) => c.dateKey === key) ?? null;
  }, [cells, selectedDateKey, summary.todayKey]);

  const stepMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  const todayPct = Math.min(
    100,
    Math.round((summary.todayEasyCount / STREAK_DAILY_TARGET) * 100)
  );

  return (
    <section className="rounded-[22px] border border-white/[0.07] bg-[#141417] p-5">
      {/* Top Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border ${
              summary.todayCompleted
                ? 'border-[#34D399]/50 bg-[#34D399]/15 text-[#34D399]'
                : summary.currentStreak > 0
                  ? 'border-[#F59E0B]/45 bg-[#F59E0B]/15 text-[#F59E0B]'
                  : 'border-white/[0.08] bg-[#1D1D22] text-[#5A5A66]'
            }`}
          >
            <Flame className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#F8F8FA] sm:text-base">
                Streak Calendar
              </h2>
              <span className="rounded-full border border-white/[0.08] bg-[#1D1D22] px-2 py-0.5 text-[10px] font-medium text-[#9A9AA6]">
                {accountName}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#9A9AA6]">
              {summary.todayCompleted ? (
                <span className="font-medium text-[#34D399]">
                  Target hari ini tercapai! ({summary.todayEasyCount} kata Easy)
                </span>
              ) : (
                <span>
                  Hafal{' '}
                  <span className="font-semibold text-[#F8F8FA]">
                    {Math.max(0, STREAK_DAILY_TARGET - summary.todayEasyCount)} kata Easy
                  </span>{' '}
                  lagi hari ini untuk mengaktifkan streak
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Streak Stats + Today 10-word Meter */}
        <div className="flex items-center gap-4 self-start rounded-2xl border border-white/[0.06] bg-[#1D1D22]/80 px-4 py-2.5 sm:self-auto">
          <div>
            <div className="font-dotmatrix text-[10px] uppercase text-[#5A5A66]">STREAK</div>
            <div className="flex items-baseline gap-1">
              <DotMatrixCounter
                value={summary.currentStreak}
                chromatic={summary.currentStreak > 0}
                animated={false}
                className="text-xl font-bold text-[#F8F8FA]"
              />
              <span className="text-[11px] text-[#9A9AA6]">hari</span>
            </div>
          </div>

          <div className="h-7 w-px bg-white/[0.08]" />

          <div>
            <div className="font-dotmatrix text-[10px] uppercase text-[#5A5A66]">REKOR</div>
            <div className="font-dotmatrix text-sm font-bold text-[#34D399]">
              {summary.longestStreak} hari
            </div>
          </div>

          <div className="h-7 w-px bg-white/[0.08]" />

          <div className="min-w-[82px]">
            <div className="flex items-center justify-between font-dotmatrix text-[10px]">
              <span className="text-[#5A5A66]">EASY</span>
              <span className={summary.todayCompleted ? 'text-[#34D399]' : 'text-[#F59E0B]'}>
                {summary.todayEasyCount}/{STREAK_DAILY_TARGET}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#141417]">
              <div
                style={{ width: `${todayPct}%` }}
                className={`h-full rounded-full transition-all duration-300 ${
                  summary.todayCompleted ? 'bg-[#34D399]' : 'bg-[#F59E0B]'
                }`}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Month Switcher + Calendar Grid */}
      <div className="mt-4 rounded-2xl border border-white/[0.06] bg-[#08080A]/70 p-3.5 sm:p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold text-[#F8F8FA] sm:text-sm">
            {MONTH_NAMES_ID[viewMonth]} {viewYear}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              aria-label="Bulan sebelumnya"
              className="oled-pill inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const today = new Date();
                setViewYear(today.getFullYear());
                setViewMonth(today.getMonth());
                setSelectedDateKey(summary.todayKey);
              }}
              className="oled-pill rounded-full border border-white/[0.08] bg-[#1D1D22] px-2.5 py-1 font-dotmatrix text-[10px] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
            >
              HARI INI
            </button>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              aria-label="Bulan berikutnya"
              className="oled-pill inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Weekday Headers */}
        <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center font-dotmatrix text-[10px] text-[#5A5A66]">
          {WEEKDAYS_ID.map((wd) => (
            <div key={wd} className="py-1">
              {wd}
            </div>
          ))}
        </div>

        {/* Days Grid */}
        <div className="grid grid-cols-7 gap-1.5">
          {cells.map((cell) => {
            if (!cell.dateKey || cell.day === null) {
              return <div key={cell.key} className="h-9 sm:h-10" />;
            }

            const isSelected = selectedCell?.dateKey === cell.dateKey;
            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => setSelectedDateKey(cell.dateKey)}
                title={
                  cell.isActive
                    ? `${cell.dateKey}: ${cell.easyCount} kata Easy (Streak Aktif)`
                    : cell.isPartial
                      ? `${cell.dateKey}: ${cell.easyCount}/${STREAK_DAILY_TARGET} kata Easy`
                      : cell.dateKey
                }
                className={`relative flex h-9 flex-col items-center justify-center rounded-xl border text-xs font-medium transition sm:h-10 ${
                  cell.isActive
                    ? 'border-[#34D399]/55 bg-[#34D399]/20 font-bold text-[#34D399]'
                    : cell.isPartial
                      ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
                      : cell.isFuture
                        ? 'border-white/[0.03] bg-[#141417]/40 text-[#5A5A66]/60'
                        : 'border-white/[0.06] bg-[#1D1D22]/60 text-[#9A9AA6] hover:border-white/[0.14]'
                } ${cell.isToday ? 'ring-1 ring-[#22D3EE]/75' : ''} ${
                  isSelected ? 'ring-2 ring-white/45' : ''
                }`}
              >
                <span className="leading-none">{cell.day}</span>
                {cell.isActive ? (
                  <span className="mt-0.5 h-1 w-1 rounded-full bg-[#34D399]" />
                ) : cell.isPartial ? (
                  <span className="mt-0.5 font-dotmatrix text-[8px] leading-none text-[#F59E0B]">
                    {cell.easyCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Selected Date Detail Footer */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[11px] text-[#9A9AA6]">
          <div className="flex flex-wrap items-center gap-2">
            {selectedCell ? (
              <>
                <span className="font-dotmatrix text-[#F8F8FA]">{selectedCell.dateKey}</span>
                {selectedCell.isActive ? (
                  <span className="font-medium text-[#34D399]">
                    Streak aktif · {selectedCell.easyCount} kata Easy
                  </span>
                ) : selectedCell.isPartial ? (
                  <span className="text-[#F59E0B]">
                    {selectedCell.easyCount}/{STREAK_DAILY_TARGET} kata Easy (butuh{' '}
                    {STREAK_DAILY_TARGET - selectedCell.easyCount} lagi)
                  </span>
                ) : (
                  <span className="text-[#5A5A66]">Belum ada streak (0/{STREAK_DAILY_TARGET} Easy)</span>
                )}
              </>
            ) : (
              <span>Klik tanggal untuk lihat progres harian.</span>
            )}
          </div>

          <div className="flex items-center gap-3 text-[10px]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-[#34D399]/70" />
              <span>≥{STREAK_DAILY_TARGET} Easy (Aktif)</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-[#F59E0B]/60" />
              <span>1–9 Easy</span>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
