import { hiragana } from '../japaneseText';
import type { DictionaryTerm } from './types';

export function meikyoExampleSpeech(
  example: string,
  heading: string,
  term: Pick<DictionaryTerm, 'text' | 'reading'>,
) {
  // The dot in た・べる marks the cut before the ending, even when it has multiple kana.
  const headingReading = heading.split(/[［⟨（(]/u, 1)[0].trim();
  const ending = /・([ぁ-ゖァ-ヺ]+)$/u.exec(headingReading)?.[1];
  // Meikyo omits the dot for some short ichidan verbs, such as 射る and 経る.
  const endingKana = hiragana(ending ?? (/⟨[自他]?[上下]一⟩/u.test(heading) ? 'る' : ''));
  const spelling =
    endingKana && [term.text, term.reading].find((form) => hiragana(form).endsWith(endingKana));
  const stem = spelling ? spelling.slice(0, -endingKana.length) : undefined;

  return example.replace(
    /(\p{Nd}\s*[~～〜]\s*(?=\p{Nd}))|[~～〜](・(?=[ぁ-ゖァ-ヺ]))?/gu,
    (marker: string, range: string | undefined, dot: string | undefined) => {
      if (range) return marker;
      if (dot && stem !== undefined) return stem;
      return term.text + (dot ?? '');
    },
  );
}
