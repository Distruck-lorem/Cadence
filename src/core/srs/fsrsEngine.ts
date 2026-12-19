import {
  createEmptyCard,
  fsrs,
  Rating as FsrsRating,
  type Card,
  type CardInput,
  type Grade,
} from 'ts-fsrs';
import type { Flashcard, Rating } from '../types';

const scheduler = fsrs({ enable_fuzz: true, enable_short_term: true });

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

export function formatIntervalLabel(targetDue: Date, now: Date): string {
  const diffMs = Math.max(0, targetDue.getTime() - now.getTime());
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return '<1m';
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}j`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}h`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}bln`;
  const years = (days / 365).toFixed(1).replace(/\.0$/, '');
  return `${years}thn`;
}

export function previewRatingIntervals(
  card: Flashcard,
  now = new Date()
): Record<Rating, string> {
  const input = toCardInput(card.srsData);
  const preview = scheduler.repeat(input, now);

  return {
    again: formatIntervalLabel(preview[FsrsRating.Again].card.due, now),
    hard: formatIntervalLabel(preview[FsrsRating.Hard].card.due, now),
    good: formatIntervalLabel(preview[FsrsRating.Good].card.due, now),
    easy: formatIntervalLabel(preview[FsrsRating.Easy].card.due, now),
  };
}

export function applyCardRating(
  card: Flashcard,
  rating: Rating,
  now = new Date()
): Flashcard {
  const input = toCardInput(card.srsData);
  const grade = RATING_MAP[rating];
  const result = scheduler.next(input, now, grade);

  return {
    ...card,
    dueAt: result.card.due.getTime(),
    srsData: serializeFsrsCard(result.card),
  };
}

export function getDueCards(cards: Flashcard[], nowMs = Date.now()): Flashcard[] {
  return cards
    .filter((c) => c.dueAt <= nowMs)
    .sort((a, b) => a.dueAt - b.dueAt);
}

export type AnkiPhase = 'new' | 'learn' | 'review';

export function getCardPhase(card: Flashcard): AnkiPhase {
  const state = Number(card.srsData?.state ?? 0);
  if (state === 0) return 'new';
  if (state === 1 || state === 3) return 'learn';
  return 'review';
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
