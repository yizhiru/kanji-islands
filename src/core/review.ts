import type { QuizType } from './quizBook';

export const ratings = { again: '忘记了', hard: '有点难', good: '记得', easy: '很简单' } as const;
export type Rating = keyof typeof ratings;
export type Review = { due: string; interval: number; rating: Rating; rated: string };
export type DailyActivity = {
  cards: number;
  newWords: number;
  reviews: number;
  quiz: Partial<Record<QuizType, { correct: number; incorrect: number }>>;
};

export function studyDate(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-');
}

// Calendar arithmetic avoids treating daylight saving changes as extra study days.
export function dayNumber(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86400000;
}

export function addDays(date: string, offset: number) {
  const result = new Date((dayNumber(date) + offset) * 86400000);
  return [result.getUTCFullYear(), result.getUTCMonth() + 1, result.getUTCDate()].join('-');
}

export function schedule(date: string, rating: Rating, previous?: Review): Review {
  // Repeating a card on the same day cannot compound its interval.
  const base = previous?.interval ?? 0;
  const sameDay = date === previous?.rated && base > 0;
  let interval = 0;
  if (rating === 'hard') interval = Math.max(1, Math.floor(base / 2));
  if (rating === 'good') interval = sameDay ? base : base ? base * 2 : 3;
  if (rating === 'easy') interval = sameDay ? Math.max(7, base) : Math.max(7, base * 3);
  if (sameDay && previous?.rating === rating) interval = base;
  interval = Math.min(interval, 365);
  return { due: addDays(date, interval), interval, rating, rated: date };
}

export function dueCards<T extends { key: string }>(
  items: readonly T[],
  reviews: Record<string, Review>,
  date: string,
) {
  const now = dayNumber(date);
  return items
    .filter(({ key }) => reviews[key] && dayNumber(reviews[key].due) <= now)
    .sort((a, b) => dayNumber(reviews[a.key].due) - dayNumber(reviews[b.key].due));
}

export function recordActivity(
  history: Record<string, DailyActivity> = {},
  date: string,
  newWords: number,
  action: { review: boolean } | { type: QuizType; correct: boolean },
) {
  const day: DailyActivity = {
    ...(history[date] ?? { cards: 0, newWords: 0, reviews: 0, quiz: {} }),
  };
  day.newWords += newWords;
  if ('type' in action) {
    const counts = day.quiz[action.type] ?? { correct: 0, incorrect: 0 };
    day.quiz = {
      ...day.quiz,
      [action.type]: {
        correct: counts.correct + Number(action.correct),
        incorrect: counts.incorrect + Number(!action.correct),
      },
    };
  } else {
    day.cards++;
    if (action.review) day.reviews++;
  }
  return { ...history, [date]: day };
}
