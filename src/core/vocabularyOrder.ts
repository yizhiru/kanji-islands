export const DEFAULT_VOCABULARY_ORDER = ['N5', 'N4', 'N3', 'N2', 'N1', '标日'] as const;
export type VocabularySource = (typeof DEFAULT_VOCABULARY_ORDER)[number];
export type VocabularyOrder = readonly VocabularySource[];
export type RelatedSort = 'default' | 'custom' | 'notebook';

export function loadVocabularyOrder(value: unknown): VocabularyOrder {
  return Array.isArray(value) &&
    value.length === DEFAULT_VOCABULARY_ORDER.length &&
    DEFAULT_VOCABULARY_ORDER.every((source) => value.includes(source))
    ? value
    : DEFAULT_VOCABULARY_ORDER;
}
