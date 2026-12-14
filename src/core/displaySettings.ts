import { MAX_WORDS } from './network';
import {
  DEFAULT_VOCABULARY_ORDER,
  loadVocabularyOrder,
  type RelatedSort,
  type VocabularyOrder,
} from './vocabularyOrder';

export interface BuiltinMeanings {
  zh: boolean;
  en: boolean;
}

export interface DisplaySettings {
  autoCollapse: boolean;
  visibleKanjiCount: number;
  showReading: boolean;
  showPartOfSpeech: boolean;
  builtinMeanings: BuiltinMeanings;
  relatedSort: RelatedSort;
  vocabularyOrder: VocabularyOrder;
}

export const displayKey = 'kanji-islands.display-settings.v1';
const defaults: DisplaySettings = {
  autoCollapse: true,
  visibleKanjiCount: 2,
  showReading: true,
  showPartOfSpeech: false,
  builtinMeanings: { zh: true, en: true },
  relatedSort: 'default',
  vocabularyOrder: DEFAULT_VOCABULARY_ORDER,
};

export function loadDisplaySettings(): DisplaySettings {
  try {
    const saved = JSON.parse(localStorage.getItem(displayKey) ?? 'null');
    return {
      autoCollapse:
        typeof saved?.autoCollapse === 'boolean' ? saved.autoCollapse : defaults.autoCollapse,
      visibleKanjiCount:
        Number.isInteger(saved?.visibleKanjiCount) &&
        saved.visibleKanjiCount >= 1 &&
        saved.visibleKanjiCount <= MAX_WORDS
          ? saved.visibleKanjiCount
          : defaults.visibleKanjiCount,
      relatedSort:
        saved?.relatedSort === 'custom' || saved?.relatedSort === 'notebook'
          ? saved.relatedSort
          : defaults.relatedSort,
      vocabularyOrder: loadVocabularyOrder(saved?.vocabularyOrder),
      showPartOfSpeech: saved?.showPartOfSpeech === true,
      showReading:
        typeof saved?.showReading === 'boolean' ? saved.showReading : defaults.showReading,
      builtinMeanings: {
        zh:
          typeof saved?.builtinMeanings?.zh === 'boolean'
            ? saved.builtinMeanings.zh
            : defaults.builtinMeanings.zh,
        en:
          typeof saved?.builtinMeanings?.en === 'boolean'
            ? saved.builtinMeanings.en
            : defaults.builtinMeanings.en,
      },
    };
  } catch {
    return { ...defaults };
  }
}

export function saveDisplaySettings(settings: DisplaySettings) {
  try {
    localStorage.setItem(displayKey, JSON.stringify(settings));
  } catch {
    // Display controls remain usable for this session when storage is unavailable.
  }
}
