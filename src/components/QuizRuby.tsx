import { Fragment } from 'react';
import { hiragana, wordId } from '../core/japaneseText';
import type { Vocabulary } from '../core/vocabulary';

const segmenter =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
const containsKanji = /[\p{Unified_Ideograph}々]/u;
const kanaReading = /^[\p{Script=Hiragana}ー]+$/u;
const particles = new Set([
  'は',
  'が',
  'を',
  'に',
  'へ',
  'で',
  'と',
  'の',
  'も',
  'や',
  'から',
  'まで',
  'より',
]);

export function quizRuby(text: string, vocab: Vocabulary, word: string, reading: string) {
  if (!segmenter || !containsKanji.test(text)) return text;
  const target = wordId(word);
  const segments = Array.from(segmenter.segment(text));
  return segments.map(({ segment, index, isWordLike }, position) => {
    if (!isWordLike || !containsKanji.test(segment)) return segment;
    const following = segments[position + 1]?.segment ?? '';
    // The segmenter may split 食べました into 食 and べ. An isolated reading for 食 would be wrong.
    if ([...segment].length === 1 && kanaReading.test(following) && !particles.has(following))
      return segment;
    const id = wordId(segment);
    const entries = vocab.words.get(id)?.entries ?? [];
    const readings = new Set(
      entries.map((entry) => hiragana(entry.reading_hiragana)).filter(Boolean),
    );
    const explicit = id === target && reading ? hiragana(reading) : undefined;
    const kana = explicit ?? (readings.size === 1 ? readings.values().next().value : undefined);
    if (!kana || !kanaReading.test(kana)) return segment;

    // Keep okurigana outside the ruby when it aligns with the dictionary reading.
    const start = segment.match(/^[\p{Script=Hiragana}\p{Script=Katakana}ー]+/u)?.[0] ?? '';
    const end = segment.match(/[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u)?.[0] ?? '';
    const prefix = kana.startsWith(hiragana(start)) ? start.length : 0;
    const suffix = kana.endsWith(hiragana(end)) ? end.length : 0;
    const trimmed = kana.slice(prefix, kana.length - suffix);
    const base = trimmed ? segment.slice(prefix, segment.length - suffix) : segment;
    return (
      <Fragment key={index}>
        {trimmed && segment.slice(0, prefix)}
        <ruby>
          {base}
          <rt aria-hidden="true">{trimmed || kana}</rt>
        </ruby>
        {trimmed && suffix > 0 && segment.slice(-suffix)}
      </Fragment>
    );
  });
}
