import { hiragana, normalize } from './japaneseText';
import type { PracticeBook, PracticeCard } from './practiceBooks';
import { parseQuizBook } from './quizBook';
import { buildQuestions, type StudyCard } from './quizSession';

export type QuizBook = ReturnType<typeof parseQuizBook>;

export const bundledQuizzes = new Map([
  ['shikken-n5', 'shikken-n5-quiz.json'],
  ['shikken-n4', 'shikken-n4-quiz.json'],
  ['shikken-n3', 'shikken-n3-quiz.json'],
  ['shikken-n2', 'shikken-n2-quiz.json'],
  ['shikken-n1', 'shikken-n1-quiz.json'],
]);
const bundledBooks = new Map<string, Promise<QuizBook>>();

export function loadBundledQuiz(file: string) {
  let pending = bundledBooks.get(file);
  if (!pending) {
    pending = fetch(`${import.meta.env.BASE_URL}${file}`)
      .then(async (response) => {
        if (!response.ok) throw new Error('无法读取内置题库。');
        return parseQuizBook(await response.text());
      })
      .catch((error: unknown) => {
        bundledBooks.delete(file);
        throw error;
      });
    bundledBooks.set(file, pending);
  }
  return pending;
}

type QuestionSource = Pick<PracticeBook, 'cards' | 'source'>;
type SourcedCard = { card: PracticeCard; source?: string };

export function quizCoverage(available: readonly StudyCard[], sources: readonly QuestionSource[]) {
  const index = new Map<string, Map<string, SourcedCard>>();
  for (const { cards, source } of sources) {
    for (const card of cards) {
      if (!card.questions?.length || !card.reading) continue;
      const word = normalize(card.word);
      const reading = hiragana(card.reading);
      const readings = index.get(word) ?? new Map<string, SourcedCard>();
      if (!readings.has(reading)) readings.set(reading, { card, source });
      index.set(word, readings);
    }
  }

  const sourceByKey = new Map<string, string>();
  const cards = available.map((item) => {
    const { key, card } = item;
    if (card.questions?.length) return item;
    const readings = index.get(normalize(card.word));
    const matched = card.reading
      ? readings?.get(hiragana(card.reading))
      : readings?.size === 1
        ? readings.values().next().value
        : undefined;
    if (!matched) return item;
    if (matched.source) sourceByKey.set(key, matched.source);
    return {
      key,
      card: { ...card, reading: matched.card.reading, questions: matched.card.questions },
    };
  });

  const covered = new Set(buildQuestions(cards).flatMap(({ studied }) => studied));
  const usedSources = new Set<string>();
  for (const { key } of cards) {
    const source = sourceByKey.get(key);
    if (source && covered.has(key)) usedSources.add(source);
  }
  return {
    cardsByKey: new Map(cards.map((item) => [item.key, item])),
    covered: covered.size,
    total: available.length,
    sources: [...usedSources],
  };
}

export type QuizCoverage = ReturnType<typeof quizCoverage>;
