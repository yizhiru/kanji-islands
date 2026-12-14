export const normalize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, '');
export const hiragana = (value: string) =>
  normalize(value).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
export const wordReadingKey = (word: string, reading: string) =>
  `${normalize(word)}\t${hiragana(reading)}`;
export const kanjiOf = (value: string) => {
  const characters = value.normalize('NFKC').match(/\p{Unified_Ideograph}/gu) ?? [];
  return characters.length < 2 ? characters : [...new Set(characters)];
};
export const wordId = (text: string) => `word:${normalize(text)}`;
