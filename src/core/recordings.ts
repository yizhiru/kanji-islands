import { wordReadingKey } from './japaneseText';

export type WordRecordings = ReadonlyMap<string, string>;

export function recordingFor(recordings: WordRecordings, word: string, reading: string) {
  return recordings.get(wordReadingKey(word, reading));
}

export async function loadRecordings(signal: AbortSignal): Promise<WordRecordings> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}recordings/index.json`, { signal });
    if (response.ok) {
      const { clips } = await response.json();
      return new Map(
        Object.entries(clips).filter(
          (entry): entry is [string, string] =>
            typeof entry[1] === 'string' && /^[a-f0-9]{32}$/.test(entry[1]),
        ),
      );
    }
  } catch {
    // A missing recording index should leave the word and sentence synthesis available.
  }
  return new Map();
}
