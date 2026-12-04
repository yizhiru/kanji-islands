import { accents } from '../assets/jitendex-pitch.json';
import { wordReadingKey } from './japaneseText';

const index: Record<string, readonly number[] | undefined> = accents;

export function pitchAccents(word: string, reading: string) {
  return index[wordReadingKey(word, reading)] ?? [];
}
