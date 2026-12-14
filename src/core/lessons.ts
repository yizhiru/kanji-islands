import { wordReadingKey } from './japaneseText';
import type { PracticeCard } from './practiceBooks';
import type { Filter, Level, Word } from './types';
import { entriesFor, type Vocabulary } from './vocabulary';

export const volumes = { 初级: 24, 中级: 16, 高级: 12 } as const;
export function validLessons(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 104 &&
    value.every(
      (id) =>
        typeof id === 'string' &&
        /^(初级|中级|高级)第[1-9]\d?课$/.test(id) &&
        Number(id.slice(3, -1)) <= volumes[id.slice(0, 2) as Level] * 2,
    )
  );
}
export function lessonsOf(word: Word) {
  return [
    ...new Set(
      (word.lessonSources ?? []).flatMap((source) =>
        source.lessons.map((ref) => source.level + '第' + ref.lesson + '课'),
      ),
    ),
  ];
}
export function lessonKey(card: PracticeCard) {
  return card.lesson + '|' + wordReadingKey(card.word, card.reading ?? '');
}
export type LessonGroup = { id: string; volume: string; number: number; cards: PracticeCard[] };
export function textbookLessons(vocab: Vocabulary) {
  const groups = new Map<string, LessonGroup>();
  for (const [level, half] of Object.entries(volumes)) {
    for (let number = 1; number <= half * 2; number++) {
      const id = level + '第' + number + '课';
      groups.set(id, { id, volume: level + (number <= half ? '上册' : '下册'), number, cards: [] });
    }
  }
  for (const word of vocab.inScope({ scope: 'textbook' })) {
    for (const id of lessonsOf(word)) {
      const target = groups.get(id);
      if (!target) continue;
      const filter: Filter = { scope: 'textbook', lessons: [id] };
      const forms = vocab.exactTextbookMatches(word.text, filter);
      if (forms.length && !forms.includes(word)) continue;
      const readings = new Set(
        entriesFor(word, filter)
          .map((entry) => entry.reading_hiragana)
          .filter(Boolean),
      );
      if (!readings.size && !word.entries.length && !/^[ぁ-ゖァ-ヶー]+$/u.test(word.text)) continue;
      if (!readings.size) target.cards.push({ word: word.text, lesson: id });
      for (const reading of readings) target.cards.push({ word: word.text, reading, lesson: id });
    }
  }
  return [...groups.values()].filter((group) => group.cards.length);
}

export function mixLessons(groups: LessonGroup[]) {
  const cards: PracticeCard[] = [];
  const longest = Math.max(0, ...groups.map((group) => group.cards.length));
  for (let i = 0; i < longest; i++) {
    for (const group of groups) if (group.cards[i]) cards.push(group.cards[i]);
  }
  return cards;
}
