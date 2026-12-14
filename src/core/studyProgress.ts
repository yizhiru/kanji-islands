import { useEffect, useState } from 'react';
import { wordId } from './japaneseText';
import { legacyNotebookProgressKey, parseLegacyNotebookRound } from './notebookProgress';
import { practiceTransaction, requestResult } from './practiceStorage';
import { quizLabels, type QuizType } from './quizBook';
import {
  studyDate,
  schedule,
  recordActivity,
  type Rating,
  type Review,
  type DailyActivity,
} from './review';
import { shikkenLevels } from './shikken';
export { studyDate } from './review';

export const DEFAULT_DAILY_GOAL = 20;
const prefix = 'kanji-islands.study-progress.';
const modePrefix = 'kanji-islands.study-mode.';
const groupPrefix = 'kanji-islands.practice-group.';
const changeEvent = 'kanji-islands-study-progress';
const empty: StudyProgress = {
  goal: DEFAULT_DAILY_GOAL,
  learned: [],
  date: '',
  today: [],
  answered: [],
  cards: [],
  reviewed: [],
  quiz: {},
  mode: 'cards',
  legacyOrder: [],
};

export interface QuizAttempt {
  type: QuizType;
  signature: number;
  correct: number;
  incorrect: number;
  last: 'correct' | 'incorrect';
  date: string;
  time: number;
}

export interface StudyProgress {
  reviews?: Record<string, Review>;
  activity?: Record<string, DailyActivity>;
  goal: number;
  learned: string[];
  date: string;
  today: string[];
  answered: string[];
  cards: string[];
  reviewed: string[];
  quiz: Record<string, QuizAttempt>;
  mode: PracticeMode;
  legacyGroup?: number;
  legacyOrder: string[];
}

export type PracticeMode = 'cards' | 'quiz';

export function isQuizAttempt(attempt: QuizAttempt) {
  return (
    attempt &&
    Object.hasOwn(quizLabels, attempt.type) &&
    Number.isSafeInteger(attempt.signature) &&
    Number.isSafeInteger(attempt.correct) &&
    Number.isSafeInteger(attempt.incorrect) &&
    Number.isFinite(attempt.time) &&
    typeof attempt.date === 'string' &&
    (attempt.last === 'correct' || attempt.last === 'incorrect')
  );
}

function parseLegacyProgress(raw: string): StudyProgress | null {
  try {
    const saved: Partial<StudyProgress> | null = JSON.parse(raw);
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      const strings = (value: unknown) =>
        Array.isArray(value)
          ? value.filter((item): item is string => typeof item === 'string')
          : [];
      return {
        ...empty,
        goal:
          typeof saved.goal === 'number' && Number.isSafeInteger(saved.goal) && saved.goal >= 1
            ? saved.goal
            : DEFAULT_DAILY_GOAL,
        learned: strings(saved.learned),
        date: typeof saved.date === 'string' ? saved.date : '',
        today: strings(saved.today),
        answered: strings(saved.answered),
        cards: strings(saved.cards),
        reviewed: strings(saved.reviewed),
        quiz: Object.fromEntries(
          Object.entries(saved.quiz ?? {}).filter(([, attempt]) => isQuizAttempt(attempt)),
        ),
      };
    }
  } catch {
    // Keep unreadable legacy data in localStorage.
  }
  return null;
}

function legacyEntries() {
  const records = new Map<
    string,
    { progress?: StudyProgress; mode?: PracticeMode; group?: number }
  >();
  const copied = new Map<string, string>();
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key) continue;
    const kind = [prefix, modePrefix, groupPrefix].find((value) => key.startsWith(value));
    if (!kind) continue;
    const bookId = key.slice(kind.length);
    const raw = localStorage.getItem(key);
    if (!bookId || raw === null) continue;
    const record = records.get(bookId) ?? {};
    if (kind === prefix) {
      const progress = parseLegacyProgress(raw);
      if (!progress) continue;
      record.progress = progress;
    } else if (kind === modePrefix) {
      if (raw !== 'cards' && raw !== 'quiz') continue;
      record.mode = raw;
    } else {
      const group = Number(raw);
      if (!Number.isSafeInteger(group) || group < 0) continue;
      record.group = group;
    }
    records.set(bookId, record);
    copied.set(key, raw);
  }

  const notebookRaw = localStorage.getItem(legacyNotebookProgressKey);
  const notebook = parseLegacyNotebookRound(notebookRaw);
  if (notebook && notebookRaw !== null) {
    const record = records.get('notebook') ?? {};
    const completed = notebook.order.slice(0, notebook.position);
    record.progress = {
      ...(record.progress ?? { ...empty, learned: completed, cards: completed }),
      legacyOrder: notebook.order.slice(notebook.position),
    };
    records.set('notebook', record);
    copied.set(legacyNotebookProgressKey, notebookRaw);
  }
  return { records, copied };
}

let migration: Promise<void> | undefined;

export async function migrateStudyProgress() {
  if (migration) return migration;
  let legacy: ReturnType<typeof legacyEntries>;
  try {
    legacy = legacyEntries();
  } catch {
    // IndexedDB can still be used if this session cannot access localStorage.
    return;
  }
  if (!legacy.records.size) return;

  migration = practiceTransaction('studyProgress', 'readwrite', async (tx) => {
    const store = tx.objectStore('studyProgress');
    for (const [bookId, { progress, mode, group }] of legacy.records) {
      const current = await requestResult<StudyProgress | undefined>(store.get(bookId));
      if (!current) {
        await requestResult(
          store.add({
            ...empty,
            ...progress,
            bookId,
            mode: mode ?? empty.mode,
            legacyGroup: group,
          }),
        );
      } else if (current.legacyGroup === undefined && group !== undefined) {
        await requestResult(store.put({ ...current, bookId, legacyGroup: group }));
      }
    }
  })
    .then(() => {
      try {
        for (const [key, raw] of legacy.copied) {
          if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
        }
      } catch {
        // The committed copy is authoritative if cleanup is interrupted.
      }
    })
    .finally(() => {
      migration = undefined;
    });
  return migration;
}

export function orderedNotebookCards<T extends { word: string }>(
  cards: readonly T[],
  remaining: readonly string[],
) {
  const order = new Map(remaining.map((id, index) => [id, index]));
  const rank = (card: T) => order.get(wordId(card.word)) ?? Number.MAX_SAFE_INTEGER;
  return cards.toSorted((first, second) => rank(first) - rank(second));
}

function datedProgress(value: StudyProgress, date: string): StudyProgress {
  return value.date === date ? value : { ...value, date, today: [], answered: [], reviewed: [] };
}

function recordWords(current: StudyProgress, keys: readonly string[]) {
  const learned = new Set(current.learned);
  const next = keys.filter((key) => !learned.has(key));
  return {
    learned: Array.from(new Set([...learned, ...next])),
    today: Array.from(new Set([...current.today, ...next])),
  };
}

let channel: BroadcastChannel | undefined;

function progressChannel() {
  if (!channel && typeof BroadcastChannel === 'function') {
    channel = new BroadcastChannel(changeEvent);
    channel.onmessage = ({ data }: MessageEvent<string>) => {
      window.dispatchEvent(new CustomEvent(changeEvent, { detail: data }));
    };
  }
  return channel;
}

export function useStudyProgress(bookId: string, onNotify: (message: string) => void) {
  const [loaded, setLoaded] = useState<{ bookId: string; value?: StudyProgress }>();
  const [date, setDate] = useState(studyDate);
  useEffect(() => {
    let generation = 0;
    async function refresh() {
      const current = ++generation;
      try {
        await migrateStudyProgress();
        const value = await practiceTransaction('studyProgress', 'readonly', (tx) =>
          requestResult<StudyProgress | undefined>(tx.objectStore('studyProgress').get(bookId)),
        );
        if (current === generation) setLoaded({ bookId, value: value ?? empty });
      } catch {
        if (current === generation) setLoaded({ bookId });
      }
    }
    function changed(event: Event) {
      if ((event as CustomEvent<string>).detail === bookId) void refresh();
    }
    progressChannel();
    window.addEventListener(changeEvent, changed);
    void refresh();
    return () => {
      generation += 1;
      window.removeEventListener(changeEvent, changed);
    };
  }, [bookId]);

  useEffect(() => {
    const refresh = () => setDate(studyDate());
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  async function update(change: (current: StudyProgress) => StudyProgress) {
    try {
      const saved = await practiceTransaction(
        ['studyProgress', 'books'],
        'readwrite',
        async (tx) => {
          const store = tx.objectStore('studyProgress');
          if (bookId !== 'notebook' && bookId !== 'biaori' && !shikkenLevels.has(bookId)) {
            if (!(await requestResult(tx.objectStore('books').getKey(bookId)))) return undefined;
          }
          const current = await requestResult<StudyProgress | undefined>(store.get(bookId));
          const next = change(datedProgress(current ?? empty, studyDate()));
          await requestResult(store.put({ ...next, bookId }));
          return next;
        },
      );
      if (saved) {
        setLoaded((current) => (current?.bookId === bookId ? { bookId, value: saved } : current));
        window.dispatchEvent(new CustomEvent(changeEvent, { detail: bookId }));
        progressChannel()?.postMessage(bookId);
        return true;
      }
    } catch {
      // Keep the current card or question available for another attempt.
    }
    onNotify('无法保存学习进度，请检查本机存储后重试。');
    return false;
  }

  const snapshot = loaded?.bookId === bookId ? loaded : undefined;
  const saved = datedProgress(snapshot?.value ?? empty, date);
  return {
    ...saved,
    reviews: saved.reviews ?? {},
    activity: saved.activity ?? {},
    ready: Boolean(snapshot?.value),
    loadFailed: Boolean(snapshot && !snapshot.value),
    learned: new Set(saved.learned),
    today: new Set(saved.today),
    answered: new Set(saved.answered),
    cards: new Set(saved.cards),
    reviewed: new Set(saved.reviewed),
    setGoal(goal: number) {
      if (Number.isSafeInteger(goal) && goal >= 1)
        return update((current) => ({ ...current, goal }));
    },
    setMode(mode: PracticeMode) {
      return update((current) => ({ ...current, mode }));
    },
    recordCard(key: string, rating: Rating = 'good') {
      return update((current) => {
        const words = recordWords(current, [key]);
        const added = words.learned.length - current.learned.length;
        return {
          ...current,
          ...words,
          cards: Array.from(new Set([...current.cards, key])),
          reviews: {
            ...current.reviews,
            [key]: schedule(current.date, rating, current.reviews?.[key]),
          },
          activity: recordActivity(current.activity, current.date, added, { review: added === 0 }),
        };
      });
    },
    recordQuiz(
      entry: {
        id: string;
        signature: number;
        type: QuizType;
        keys: readonly string[];
        review?: boolean;
      },
      result: QuizAttempt['last'],
    ) {
      return update((current) => {
        const prior = current.quiz[entry.id];
        const previous = prior?.signature === entry.signature ? prior : undefined;
        const words = entry.review ? current : recordWords(current, entry.keys);
        const reviews = { ...current.reviews };
        for (const key of entry.keys) {
          if (!reviews[key])
            reviews[key] = schedule(current.date, result === 'incorrect' ? 'hard' : 'good');
        }
        return {
          ...current,
          learned: words.learned,
          today: words.today,
          reviews,
          activity: recordActivity(
            current.activity,
            current.date,
            words.learned.length - current.learned.length,
            { type: entry.type, correct: result === 'correct' },
          ),
          answered: Array.from(new Set([...current.answered, entry.id])),
          reviewed: entry.review
            ? Array.from(new Set([...current.reviewed, entry.id]))
            : current.reviewed,
          quiz: {
            ...current.quiz,
            [entry.id]: {
              type: entry.type,
              signature: entry.signature,
              correct: (previous?.correct ?? 0) + Number(result === 'correct'),
              incorrect: (previous?.incorrect ?? 0) + Number(result === 'incorrect'),
              last: result,
              date: current.date,
              time: Date.now(),
            },
          },
        };
      });
    },
  };
}

export function prioritizeStudyKeys<T>(
  available: readonly T[],
  getKey: (item: T) => string,
  learned: ReadonlySet<string>,
  today: ReadonlySet<string>,
  goal: number,
) {
  const done = available.filter((item) => today.has(getKey(item)));
  const next = available
    .filter((item) => !learned.has(getKey(item)) && !today.has(getKey(item)))
    .slice(0, Math.max(0, goal - today.size));
  return { done, next };
}
