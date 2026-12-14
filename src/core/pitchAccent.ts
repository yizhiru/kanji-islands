import { accents } from '../assets/jitendex-pitch.json';
import { wordReadingKey } from './japaneseText';

const index: Record<string, readonly number[] | undefined> = accents;

export function pitchAccents(word: string, reading: string) {
  return index[wordReadingKey(word, reading)] ?? [];
}

// The final dot represents a following particle, distinguishing heiban from odaka.
export function pitchSteps(reading: string, accent: number) {
  const morae: string[] = [];
  for (const kana of reading.normalize('NFKC')) {
    if (morae.length && /[ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ]/u.test(kana))
      morae[morae.length - 1] += kana;
    else morae.push(kana);
  }
  if (!morae.length || accent < 0 || accent > morae.length) return [];
  return [...morae, '助词'].map((kana, i) => ({
    kana,
    high: accent === 1 ? i === 0 : i > 0 && (accent === 0 || i < accent),
  }));
}
