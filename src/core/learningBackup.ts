import { storageKeys, validators } from './personalData';
import { validLessons } from './lessons';
import { addDays, ratings } from './review';
import { parseQuestion, quizLabels } from './quizBook';
import { displayKey, type DisplaySettings } from './displaySettings';
import {
  explorationKey,
  HISTORY_LIMIT,
  isNetwork,
  type ExplorationHistory,
} from './explorationHistory';
import { MAX_WORDS } from './network';
import { notebookKey } from './notebook';
import type { PracticeBook } from './practiceBooks';
import { practiceTransaction, requestResult } from './practiceStorage';
import { shikkenLevels } from './shikken';
import { isQuizAttempt, migrateStudyProgress, type StudyProgress } from './studyProgress';
import { loadVocabularyOrder } from './vocabularyOrder';

const format = 'kanji-islands-learning';
const stores = ['books', 'removedCards', 'studyProgress'] as const;
const preferences = [
  'kanji-islands.speech-engine',
  'kanji-islands.voicevox-voice',
  'kanji-islands.prefer-voicevox',
  'kanji-islands.quiz-ruby',
] as const;
const extra = Object.keys(storageKeys) as (keyof typeof storageKeys)[];
const preferenceKeys = [...preferences, ...Object.values(storageKeys)];
const keys = [notebookKey, explorationKey, displayKey, ...preferenceKeys];

export interface LearningBackup {
  format: typeof format;
  version: 1;
  createdAt: string;
  notebook: string[];
  exploration: ExplorationHistory;
  display: DisplaySettings;
  preferences: Record<string, string | null>;
  books: PracticeBook[];
  removedCards: { bookId: string; key: string }[];
  studyProgress: (StudyProgress & { bookId: string })[];
}

const invalidBackup = '学习备份数据不完整或格式错误，请重新导出。';
function valid(condition: unknown): asserts condition {
  if (!condition) throw new Error(invalidBackup);
}

function nonempty(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0;
}

function validate(data: LearningBackup) {
  valid(nonempty(data.createdAt) && Number.isFinite(Date.parse(data.createdAt)));
  valid(
    Array.isArray(data.notebook) &&
      data.notebook.every(
        (id) => typeof id === 'string' && id.startsWith('word:') && id.length > 5,
      ),
  );
  const { timeline, filter } = data.exploration;
  valid(
    ['all', 'textbook', 'beginner', 'intermediate'].includes(filter.scope) &&
      (!filter.lessons || (filter.scope === 'textbook' && validLessons(filter.lessons))) &&
      isNetwork(timeline.present),
  );
  for (const steps of [timeline.past, timeline.future]) {
    valid(Array.isArray(steps) && steps.length <= HISTORY_LIMIT && steps.every(isNetwork));
  }
  const d = data.display;
  valid(
    [
      d.autoCollapse,
      d.showReading,
      d.showPartOfSpeech,
      d.builtinMeanings.zh,
      d.builtinMeanings.en,
    ].every((v) => typeof v === 'boolean'),
  );
  valid(
    Number.isInteger(d.visibleKanjiCount) &&
      d.visibleKanjiCount >= 1 &&
      d.visibleKanjiCount <= MAX_WORDS &&
      ['default', 'custom', 'notebook'].includes(d.relatedSort) &&
      loadVocabularyOrder(d.vocabularyOrder) === d.vocabularyOrder,
  );
  for (const key of preferences) {
    const value = data.preferences[key];
    valid(value === null || typeof value === 'string');
  }
  for (const kind of extra) {
    const raw = data.preferences[storageKeys[kind]];
    if (raw != null) valid(typeof raw === 'string' && validators[kind](JSON.parse(raw)));
  }
  valid(
    Array.isArray(data.books) &&
      Array.isArray(data.removedCards) &&
      Array.isArray(data.studyProgress),
  );
  const ids = new Set(['notebook', 'biaori', ...shikkenLevels.keys()]);
  for (const book of data.books) {
    valid(nonempty(book.id) && !ids.has(book.id) && nonempty(book.name));
    ids.add(book.id);
    valid(Array.isArray(book.cards) && book.cards.length);
    valid(book.source === undefined || nonempty(book.source));
    for (const card of book.cards) {
      valid(
        nonempty(card.word) &&
          [card.reading, card.meaning, card.meaning_en].every(
            (v) => v === undefined || typeof v === 'string',
          ),
      );
      if (book.source) {
        // Older saved questions can lack the card gloss required for new imports.
        valid(nonempty(card.reading) && Array.isArray(card.questions) && card.questions.length);
        card.questions = card.questions.map(parseQuestion);
      } else valid(card.questions === undefined);
    }
  }
  const removed = new Set<string>();
  for (const row of data.removedCards) {
    const key = JSON.stringify([row.bookId, row.key]);
    valid(ids.has(row.bookId) && nonempty(row.key) && !removed.has(key));
    removed.add(key);
  }
  const count = (v: number) => Number.isSafeInteger(v) && v >= 0;
  const date = (v: string) =>
    typeof v === 'string' && /^\d{4}-\d{1,2}-\d{1,2}$/.test(v) && addDays(v, 0) === v;
  const seen = new Set<string>();
  for (const row of data.studyProgress) {
    valid(ids.has(row.bookId) && !seen.has(row.bookId));
    seen.add(row.bookId);
    for (const value of [row.reviews, row.activity])
      valid(value === undefined || (value && typeof value === 'object' && !Array.isArray(value)));
    for (const [key, review] of Object.entries(row.reviews ?? {})) {
      valid(
        nonempty(key) &&
          date(review.rated) &&
          count(review.interval) &&
          review.interval <= 365 &&
          Object.hasOwn(ratings, review.rating) &&
          (review.rating === 'again') === (review.interval === 0) &&
          review.due === addDays(review.rated, review.interval),
      );
    }
    for (const [key, day] of Object.entries(row.activity ?? {})) {
      valid(
        date(key) &&
          count(day.newWords) &&
          count(day.cards) &&
          count(day.reviews) &&
          day.reviews <= day.cards &&
          day.quiz &&
          typeof day.quiz === 'object' &&
          !Array.isArray(day.quiz),
      );
      for (const [type, result] of Object.entries(day.quiz))
        valid(Object.hasOwn(quizLabels, type) && count(result.correct) && count(result.incorrect));
    }
    valid(
      Number.isSafeInteger(row.goal) &&
        row.goal >= 1 &&
        typeof row.date === 'string' &&
        (row.mode === 'cards' || row.mode === 'quiz') &&
        (row.legacyGroup === undefined ||
          (Number.isSafeInteger(row.legacyGroup) && row.legacyGroup >= 0)),
    );
    for (const list of [
      row.learned,
      row.today,
      row.cards,
      row.answered,
      row.reviewed,
      row.legacyOrder,
    ])
      valid(Array.isArray(list) && list.every(nonempty));
    valid(
      row.quiz &&
        typeof row.quiz === 'object' &&
        !Array.isArray(row.quiz) &&
        Object.values(row.quiz).every(isQuizAttempt),
    );
  }
  return data;
}

export function parseLearningBackup(text: string): LearningBackup {
  try {
    const data = JSON.parse(text.replace(/^\uFEFF/u, ''));
    if (data?.format !== format) throw new Error('请选择从「设置」导出的学习备份文件。');
    if (data.version !== 1) throw new Error('此学习备份版本不受支持，请升级应用后重试。');
    return validate(data);
  } catch (error) {
    if (error instanceof TypeError || error instanceof SyntaxError) throw new Error(invalidBackup);
    throw error;
  }
}

export async function exportLearningBackup() {
  await migrateStudyProgress();
  return navigator.locks.request(notebookKey, async () => {
    const [books, removedCards, studyProgress] = await practiceTransaction(
      [...stores],
      'readonly',
      (tx) => Promise.all(stores.map((name) => requestResult(tx.objectStore(name).getAll()))),
    );
    return validate({
      format,
      version: 1,
      createdAt: new Date().toISOString(),
      notebook: JSON.parse(localStorage.getItem(notebookKey) ?? '[]'),
      exploration: JSON.parse(localStorage.getItem(explorationKey) ?? 'null'),
      display: JSON.parse(localStorage.getItem(displayKey) ?? 'null'),
      preferences: Object.fromEntries(
        preferenceKeys.map((key) => [key, localStorage.getItem(key)]),
      ),
      books,
      removedCards,
      studyProgress,
    });
  });
}

// Write smaller values first to free quota. Leave unchanged keys alone, including
// when rolling back a partial write after a storage or transaction error.
function replaceLocal(values: Map<string, string | null>) {
  const changes = Array.from(values, ([key, value]) => ({
    key,
    value,
    previous: localStorage.getItem(key),
  })).filter((row) => row.value !== row.previous);
  const growth = (row: (typeof changes)[number]) =>
    (row.value?.length ?? 0) - (row.previous?.length ?? 0);
  for (const { key, value } of changes.sort((a, b) => growth(a) - growth(b))) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
}

export async function restoreLearningBackup(data: LearningBackup) {
  await migrateStudyProgress();
  await navigator.locks.request(notebookKey, async () => {
    const previous = new Map(keys.map((key) => [key, localStorage.getItem(key)]));
    const next = new Map<string, string | null>([
      [notebookKey, JSON.stringify(data.notebook)],
      [displayKey, JSON.stringify(data.display)],
      [explorationKey, JSON.stringify(data.exploration)],
    ]);
    for (const key of preferenceKeys) next.set(key, data.preferences[key] ?? null);
    let localChanged = false;
    try {
      await practiceTransaction([...stores], 'readwrite', async (tx) => {
        const requests = [];
        for (const name of stores) {
          const store = tx.objectStore(name);
          requests.push(requestResult(store.clear()));
          for (const row of data[name]) requests.push(requestResult(store.add(row)));
        }
        await Promise.all(requests);
        // A synchronous localStorage error must abort the still-active IDB transaction.
        localChanged = true;
        replaceLocal(next);
      });
    } catch (error) {
      if (localChanged) replaceLocal(previous);
      throw error;
    }
  });
}
