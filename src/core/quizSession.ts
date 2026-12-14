import { hiragana, normalize } from './japaneseText';
import { shuffled, type PracticeCard } from './practiceBooks';
import {
  mergeAudioQuestions,
  quizCategoryOf,
  type QuizCategory,
  type QuizQuestion,
  type QuizType,
} from './quizBook';
import type { QuizAttempt } from './studyProgress';
import { wordRelationFor } from './wordRelations';

export type StudyCard = { key: string; card: PracticeCard };
export interface QuizEntry {
  id: string;
  signature: number;
  studied: readonly string[];
  word: string;
  reading: string;
  question: QuizQuestion;
  pairReadings?: readonly (string | undefined)[];
  review?: boolean;
}

function questionSignature(question: QuizQuestion) {
  const { explanation: _explanation, ...task } = question;
  let hash = 2166136261;
  const serialized = JSON.stringify(task);
  for (let i = 0; i < serialized.length; i++)
    hash = Math.imul(hash ^ serialized.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export function buildQuestions(cards: readonly StudyCard[], only?: ReadonlySet<string>) {
  const byWord = new Map<string, StudyCard[]>();
  for (const item of cards) {
    const word = normalize(item.card.word);
    const existing = byWord.get(word);
    if (existing) existing.push(item);
    else byWord.set(word, [item]);
  }
  return cards.flatMap(({ key, card }) => {
    if (only && !only.has(key)) return [];
    const reading = card.reading ?? '';
    const entries = card.questions ?? [];
    return mergeAudioQuestions(entries, card.meaning).flatMap((question, index): QuizEntry[] => {
      const base = {
        id: JSON.stringify([key, index]),
        signature: questionSignature(question),
        word: card.word,
        reading,
      };
      if (question.type !== 'matching') return [{ ...base, question, studied: [key] }];
      const studied: string[] = [];
      const pairReadings: (string | undefined)[] = [];
      const spelling = normalize(card.word);
      const pairs = question.pairs.filter(({ word }) => {
        const pairWord = normalize(word);
        const matches = byWord.get(pairWord);
        const match =
          pairWord === spelling ? { key, card } : matches?.length === 1 ? matches[0] : undefined;
        if (!match) return false;
        studied.push(match.key);
        pairReadings.push(match.card.reading);
        return true;
      });
      if (pairs.length < 4) return [];
      return [{ ...base, question: { ...question, pairs }, studied, pairReadings }];
    });
  });
}

export function priorWrongQuestions(
  cards: readonly StudyCard[],
  today: readonly StudyCard[],
  learned: ReadonlySet<string>,
  attempts: Readonly<Record<string, QuizAttempt>>,
  date: string,
) {
  const attempted = Object.entries(attempts).filter(
    ([, item]) => item.last === 'incorrect' && item.date !== date,
  );
  if (!attempted.length) return [];
  const daily = new Set(today.map(({ key }) => key));
  const old = cards.filter(({ key }) => learned.has(key) && !daily.has(key));
  const byId = new Map(attempted);
  const keys = new Set(old.map(({ key }) => key));
  const included = new Set<string>();
  for (const [id] of attempted) {
    try {
      const [key] = JSON.parse(id);
      if (keys.has(key)) included.add(key);
    } catch {
      // Older or invalid identifiers cannot refer to a current question.
    }
  }
  return buildQuestions(old, included)
    .filter(({ id, signature }) => byId.get(id)?.signature === signature)
    .sort((a, b) => byId.get(a.id)!.time - byId.get(b.id)!.time)
    .map((entry) => ({ ...entry, review: true }));
}

type RelationGraph = ReadonlyMap<string, ReadonlySet<string>>;

export async function questionRelations(
  cards: readonly StudyCard[],
  entries: readonly QuizEntry[],
): Promise<RelationGraph> {
  const bySpelling = new Map<string, StudyCard[]>();
  const links = new Map<string, Set<string>>();
  for (const item of cards) {
    const spelling = normalize(item.card.word);
    const same = bySpelling.get(spelling) ?? [];
    same.push(item);
    bySpelling.set(spelling, same);
    links.set(item.key, new Set());
  }
  function connect(from: string, to: string) {
    if (from === to) return;
    links.get(from)?.add(to);
    links.get(to)?.add(from);
  }
  function linkWord(from: string, word: string, reading?: string) {
    const candidates = bySpelling.get(normalize(word)) ?? [];
    const matches = reading
      ? candidates.filter(({ card }) => hiragana(card.reading ?? '') === hiragana(reading))
      : candidates;
    if (matches.length === 1) connect(from, matches[0].key);
  }

  for (const { key, card } of cards) {
    if (!card.reading) continue;
    for (const sibling of bySpelling.get(normalize(card.word)) ?? [])
      if (sibling.card.reading && hiragana(sibling.card.reading) !== hiragana(card.reading))
        connect(key, sibling.key);
  }

  for (const { question, studied } of entries) {
    const [key] = studied;
    if (question.type === 'relation' || question.type === 'verb-pair') {
      const anchor = /「([^」]+)」/u.exec(question.prompt)?.[1];
      if (anchor) linkWord(key, anchor);
    } else if (question.type === 'nuance') {
      for (const choice of question.choices) if (choice !== question.answer) linkWord(key, choice);
    }
  }
  await Promise.all(
    cards.map(async ({ key, card }) => {
      const record = await wordRelationFor(card.word, card.reading ?? '');
      for (const relation of record?.items ?? [])
        linkWord(key, relation.target ?? relation.word, relation.reading);
    }),
  );
  return links;
}

function interleave<T>(groups: readonly T[][]) {
  const remaining = shuffled(groups).map((items) => ({ items, used: 0 }));
  const result: T[] = [];
  while (remaining.length) {
    const next = remaining.reduce((best, group) =>
      group.used / group.items.length < best.used / best.items.length ? group : best,
    );
    result.push(next.items[next.used++]);
    if (next.used === next.items.length) remaining.splice(remaining.indexOf(next), 1);
  }
  return result;
}

function related(entry: QuizEntry, neighbor: QuizEntry, links: RelationGraph) {
  return entry.studied.some((key) => neighbor.studied.some((other) => links.get(key)?.has(other)));
}

export function practiceDeck(
  entries: readonly QuizEntry[],
  links: RelationGraph,
  pending: ReadonlySet<string>,
  cardWarmup: ReadonlySet<string> = new Set(),
) {
  const fresh = entries.filter((entry) => !entry.review);
  const reviews = entries.filter((entry) => entry.review);
  const modes = new Map<QuizCategory, Map<QuizType, QuizEntry[]>>();
  for (const entry of shuffled(fresh)) {
    const mode = quizCategoryOf(entry.question);
    const types = modes.get(mode) ?? new Map<QuizType, QuizEntry[]>();
    const items = types.get(entry.question.type) ?? [];
    items.push(entry);
    types.set(entry.question.type, items);
    modes.set(mode, types);
  }
  const slots = interleave(Array.from(modes.values(), (types) => interleave([...types.values()])));
  const uncovered = new Set(pending);
  const warmup = new Set(cardWarmup);
  let warmupLeft = 2;
  const deck: QuizEntry[] = [];
  for (const [index, slot] of slots.entries()) {
    const options = modes.get(quizCategoryOf(slot.question))!.get(slot.question.type)!;
    const last = deck.at(-1);
    const earlier = deck.at(-2);
    const warmingUp = index < 4 && warmupLeft > 0 && uncovered.size > 0;
    const score = (candidate: QuizEntry) =>
      6 * Number(warmingUp && candidate.studied.some((key) => warmup.has(key))) +
      4 * Number(candidate.studied.some((key) => uncovered.has(key))) +
      2 * Number((last && related(candidate, last, links)) || false) +
      Number((earlier && related(candidate, earlier, links)) || false) -
      Number((last && candidate.studied.some((key) => last.studied.includes(key))) || false);
    const selected = options.reduce((best, entry) => (score(entry) > score(best) ? entry : best));
    options.splice(options.indexOf(selected), 1);
    deck.push(selected);
    if (warmingUp && selected.studied.some((key) => warmup.has(key))) warmupLeft--;
    for (const key of selected.studied) {
      uncovered.delete(key);
      warmup.delete(key);
    }

    // Keep the first mix broad, then return to related mistakes near their daily questions.
    if (index >= 3 && reviews.length) {
      const nearby = reviews.findIndex((entry) => related(entry, selected, links));
      if (nearby >= 0 || (index - 3) % 4 === 0)
        deck.push(reviews.splice(Math.max(nearby, 0), 1)[0]);
    }
  }
  return [...deck, ...reviews];
}
