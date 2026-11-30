import n5 from '../assets/shikken-jlpt-n5-en.csv?raw';
import n4 from '../assets/shikken-jlpt-n4-en.csv?raw';
import n3 from '../assets/shikken-jlpt-n3-en.csv?raw';
import n2 from '../assets/shikken-jlpt-n2-en.csv?raw';
import n1 from '../assets/shikken-jlpt-n1-en.csv?raw';
import { hiragana, wordId } from './japaneseText';
import type { Entry } from './types';
import type { VocabularySource } from './vocabularyOrder';
import { parsePracticeCsv } from './practiceBooks';

type ShikkenLevel = Exclude<VocabularySource, '标日'>;

function shikkenBook(level: ShikkenLevel, csv: string) {
  return {
    id: `shikken-${level.toLowerCase()}`,
    level,
    name: `${level} 核心词汇`,
    cards: parsePracticeCsv(csv),
  };
}

export const n2Book = shikkenBook('N2', n2);

export const shikkenBooks = [
  shikkenBook('N5', n5),
  shikkenBook('N4', n4),
  shikkenBook('N3', n3),
  n2Book,
  shikkenBook('N1', n1),
];

export const shikkenLevels = new Map(shikkenBooks.map(({ id, level }) => [id, level]));

const sourcesByWord = new Map<string, Map<string, ShikkenLevel[]>>();
for (const book of shikkenBooks) {
  for (const { word, reading } of book.cards) {
    if (!reading) continue;
    const id = wordId(word);
    const readings = sourcesByWord.get(id) ?? new Map<string, ShikkenLevel[]>();
    const kana = hiragana(reading);
    const sources = readings.get(kana) ?? [];
    sources.push(book.level);
    readings.set(kana, sources);
    sourcesByWord.set(id, readings);
  }
}

export function shikkenSources(id: string, entries: Entry[]): VocabularySource[] {
  const readings = sourcesByWord.get(id);
  if (!readings) return [];
  return entries.flatMap((entry) => readings.get(hiragana(entry.reading_hiragana)) ?? []);
}
