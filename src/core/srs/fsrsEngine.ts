import {
  createEmptyCard,
  fsrs,
  Rating as FsrsRating,
  State,
  type Card,
  type CardInput,
  type Grade,
} from 'ts-fsrs';
import type { Flashcard, Rating } from '../types';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const MAX_INTERVAL_DAYS = 365;
export const SHORT_TERM_MAX_MS = 60 * MINUTE_MS;

const scheduler = fsrs({ enable_fuzz: false, enable_short_term: true });

const RATING_MAP: Record<Rating, Grade> = {
  again: FsrsRating.Again,
  hard: FsrsRating.Hard,
  good: FsrsRating.Good,
  easy: FsrsRating.Easy,
};

export function createInitialSrsData(now = new Date()): Record<string, unknown> {
  const card = createEmptyCard(now);
  return serializeFsrsCard(card);
}

function serializeFsrsCard(card: Card): Record<string, unknown> {
  return {
    due: card.due.getTime(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? card.last_review.getTime() : null,
  };
}

function toCardInput(srsData: Record<string, unknown>): CardInput {
  const dueVal = srsData.due;
  const lastVal = srsData.last_review;
  return {
    due: typeof dueVal === 'number' || typeof dueVal === 'string' ? dueVal : Date.now(),
    stability: Number(srsData.stability ?? 0),
    difficulty: Number(srsData.difficulty ?? 0),
    elapsed_days: Number(srsData.elapsed_days ?? 0),
    scheduled_days: Number(srsData.scheduled_days ?? 0),
    reps: Number(srsData.reps ?? 0),
    lapses: Number(srsData.lapses ?? 0),
    state: (srsData.state as CardInput['state']) ?? 0,
    last_review:
      typeof lastVal === 'number' || typeof lastVal === 'string' ? lastVal : undefined,
  };
}

/**
 * Computes the next incremental review interval (in days) so consecutive Easy/Good/Hard
 * ratings grow smoothly (Easy: 1d -> 3d -> 7d -> 14d -> 30d -> 60d -> x1.6 capped at 365d).
 */
export function computeNextReviewDays(
  rating: Exclude<Rating, 'again'>,
  prevState: number,
  prevScheduledDays: number
): number {
  const prev = Math.max(0, Math.round(prevScheduledDays));

  if (prevState !== State.Review || prev < 1) {
    // First graduation into Review always starts cleanly at 1 day
    return 1;
  }

  if (rating === 'easy') {
    if (prev < 2) return 3;
    if (prev < 5) return 7;
    if (prev < 10) return 14;
    if (prev < 21) return 30;
    if (prev < 45) return 60;
    return Math.min(MAX_INTERVAL_DAYS, Math.max(prev + 1, Math.round(prev * 1.6)));
  }

  if (rating === 'good') {
    if (prev < 2) return 2;
    if (prev < 4) return 4;
    return Math.min(MAX_INTERVAL_DAYS, Math.max(prev + 1, Math.round(prev * 1.8)));
  }

  // rating === 'hard'
  if (prev < 2) return 1;
  return Math.min(MAX_INTERVAL_DAYS, Math.max(prev + 1, Math.round(prev * 1.2)));
}

function scheduleCardInternal(
  srsData: Record<string, unknown>,
  rating: Rating,
  now: Date
): Card {
  const input = toCardInput(srsData);
  const prevState = Number(input.state ?? State.New);
  const prevScheduledDays = Number(input.scheduled_days ?? 0);
  const grade = RATING_MAP[rating];
  const base = scheduler.next(input, now, grade).card;

  if (rating === 'again') {
    // Always use an exact real-clock 1 minute timer for forgotten cards
    return {
      ...base,
      state: prevState === State.New ? State.Learning : State.Relearning,
      scheduled_days: 0,
      due: new Date(now.getTime() + MINUTE_MS),
      last_review: now,
    };
  }

  if (rating === 'hard' && prevState !== State.Review) {
    // Keep learning cards on a real 5 minute timer
    return {
      ...base,
      state: prevState === State.Relearning ? State.Relearning : State.Learning,
      scheduled_days: 0,
      due: new Date(now.getTime() + 5 * MINUTE_MS),
      last_review: now,
    };
  }

  if (rating === 'good' && prevState === State.New) {
    // First Good on a brand-new card enters Learning for 10 real minutes
    return {
      ...base,
      state: State.Learning,
      scheduled_days: 0,
      due: new Date(now.getTime() + 10 * MINUTE_MS),
      last_review: now,
    };
  }

  // Graduating to Review or advancing an existing Review card incrementally
  const nextDays = computeNextReviewDays(rating, prevState, prevScheduledDays);
  return {
    ...base,
    state: State.Review,
    scheduled_days: nextDays,
    stability: Math.max(base.stability, nextDays),
    due: new Date(now.getTime() + nextDays * DAY_MS),
    last_review: now,
  };
}

export function formatIntervalLabel(targetDue: Date, now: Date): string {
  const diffMs = Math.max(0, targetDue.getTime() - now.getTime());
  const secs = Math.round(diffMs / 1000);
  if (secs < 45) return `${Math.max(1, secs)} dtk`;
  const mins = Math.round(diffMs / MINUTE_MS);
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} jam`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} hr`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} bln`;
  const years = (days / 365).toFixed(1).replace(/\.0$/, '');
  return `${years} thn`;
}

export function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function previewRatingIntervals(
  card: Flashcard,
  now = new Date()
): Record<Rating, string> {
  return {
    again: formatIntervalLabel(scheduleCardInternal(card.srsData, 'again', now).due, now),
    hard: formatIntervalLabel(scheduleCardInternal(card.srsData, 'hard', now).due, now),
    good: formatIntervalLabel(scheduleCardInternal(card.srsData, 'good', now).due, now),
    easy: formatIntervalLabel(scheduleCardInternal(card.srsData, 'easy', now).due, now),
  };
}

export function applyCardRating(
  card: Flashcard,
  rating: Rating,
  now = new Date()
): Flashcard {
  const nextCard = scheduleCardInternal(card.srsData, rating, now);

  return {
    ...card,
    dueAt: nextCard.due.getTime(),
    srsData: serializeFsrsCard(nextCard),
  };
}

export type AnkiPhase = 'new' | 'learn' | 'review';

export function getCardPhase(card: Flashcard): AnkiPhase {
  const state = Number(card.srsData?.state ?? 0);
  if (state === 0) return 'new';
  if (state === 1 || state === 3) return 'learn';
  return 'review';
}

const PHASE_PRIORITY: Record<AnkiPhase, number> = {
  learn: 0,
  review: 1,
  new: 2,
};

/**
 * Returns cards whose real-clock dueAt has arrived, prioritized as:
 * Learn (expired timer first) -> Review (oldest due first) -> New (created order).
 */
export function getDueCards(cards: Flashcard[], nowMs = Date.now()): Flashcard[] {
  return cards
    .filter((c) => c.dueAt <= nowMs)
    .sort((a, b) => {
      const pa = PHASE_PRIORITY[getCardPhase(a)];
      const pb = PHASE_PRIORITY[getCardPhase(b)];
      if (pa !== pb) return pa - pb;
      if (a.dueAt !== b.dueAt) return a.dueAt - b.dueAt;
      return a.createdAt - b.createdAt;
    });
}

export function getNextDueTimestamp(cards: Flashcard[], nowMs = Date.now()): number | null {
  let soonest: number | null = null;
  for (const card of cards) {
    if (card.dueAt > nowMs && (soonest === null || card.dueAt < soonest)) {
      soonest = card.dueAt;
    }
  }
  return soonest;
}

export interface PhaseBreakdown {
  new: number;
  learn: number;
  review: number;
  total: number;
}

export interface AnkiPhaseStats {
  due: PhaseBreakdown;
  all: PhaseBreakdown;
}

export function getAnkiPhaseStats(cards: Flashcard[], nowMs = Date.now()): AnkiPhaseStats {
  const due: PhaseBreakdown = { new: 0, learn: 0, review: 0, total: 0 };
  const all: PhaseBreakdown = { new: 0, learn: 0, review: 0, total: 0 };

  for (const card of cards) {
    const phase = getCardPhase(card);
    all[phase] += 1;
    all.total += 1;
    if (card.dueAt <= nowMs) {
      due[phase] += 1;
      due.total += 1;
    }
  }

  return { due, all };
}
