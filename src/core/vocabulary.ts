import { normalize, hiragana, wordId, kanjiOf } from './japaneseText';
import { shikkenSources } from './shikken';
import { DEFAULT_VOCABULARY_ORDER, type VocabularyOrder } from './vocabularyOrder';
export { normalize, hiragana, wordId, kanjiOf } from './japaneseText';
import type {
  Dataset,
  Entry,
  Filter,
  PackedDataset,
  LessonSource,
  TextbookLink,
  Word,
} from './types';

export function decodeDataset(data: Dataset | PackedDataset): Dataset {
  if (data.version !== 2) return data as Dataset;
  if (data.entries.length !== data.metadata.entryCount) throw new Error('词库条目数量不正确。');
  const noSources: Entry['sources'] = [];
  Object.freeze(noSources);
  return {
    version: 1,
    metadata: data.metadata,
    textbookIndex: data.textbookIndex,
    textbookLinks: data.textbookLinks,
    entries: data.entries.map(({ sense_ids, ...entry }) => {
      const senses = sense_ids.map((id) => data.senses[id]);
      if (!senses.length || senses.some((s) => !s)) throw new Error('词库义项索引不正确。');
      return {
        ...entry,
        senses,
        meanings_zh: senses.length === 1 ? senses[0].zh : [...new Set(senses.flatMap((s) => s.zh))],
        meanings_en: senses.length === 1 ? senses[0].en : [...new Set(senses.flatMap((s) => s.en))],
        sources: entry.sources ?? noSources,
        references: '',
      };
    }),
  };
}

const collator = new Intl.Collator('ja');
const textbookLevels = ['初级', '中级', '高级'] as const;

function scopeKey(filter: Filter) {
  return filter.lessons?.join(',') ?? filter.scope;
}
export function sourceMatches(source: LessonSource, filter: Filter): boolean {
  if (filter.lessons)
    return source.lessons.some((ref) =>
      filter.lessons!.includes(source.level + '第' + ref.lesson + '课'),
    );
  if (filter.scope === 'beginner' && source.level !== '初级') return false;
  if (filter.scope === 'intermediate' && source.level !== '中级') return false;
  return true;
}

export const entriesFor = (word: Word, filter: Filter) =>
  filter.scope === 'all'
    ? word.entries
    : word.entries.filter((e) =>
        [...e.sources, ...(e.linkedLessonSources ?? [])].some((s) => sourceMatches(s, filter)),
      );

function wordMatches(word: Word, filter: Filter) {
  return filter.scope === 'all' || !!word.lessonSources?.some((s) => sourceMatches(s, filter));
}

function studyRank(word: Word, entries: Entry[], filter: Filter, order: VocabularyOrder) {
  const shikken = shikkenSources(word.id, entries);
  if (!shikken.length && !word.lessonSources) return order.length * textbookLevels.length;
  const textbook = word.lessonSources?.filter((source) => sourceMatches(source, filter)) ?? [];
  for (const [index, source] of order.entries()) {
    if (source === '标日' && textbook.length)
      return (
        index * textbookLevels.length +
        textbookLevels.findIndex((level) => textbook.some((item) => item.level === level))
      );
    if (shikken.includes(source)) return index * textbookLevels.length;
  }
  return order.length * textbookLevels.length;
}

export function referencesFor(entries: Entry[], filter?: Filter): string {
  return formatReferences(
    entries.flatMap((e) => [...e.sources, ...(e.linkedLessonSources ?? [])]),
    filter,
  );
}

export function wordReferences(word: Word, filter?: Filter): string {
  return formatReferences(word.lessonSources ?? [], filter);
}

export function formatReferences(sources: LessonSource[], filter?: Filter): string {
  return textbookLevels
    .map((level) => {
      const refs = new Map<string, { lesson: number; symbol: string }>();
      for (const source of sources) {
        if (source.level !== level || (filter && !sourceMatches(source, filter))) continue;
        for (const ref of source.lessons) {
          if (filter?.lessons && !filter.lessons.includes(level + '第' + ref.lesson + '课'))
            continue;
          refs.set(`${ref.lesson}${ref.symbol}`, ref);
        }
      }
      return refs.size
        ? level +
            [...refs.values()]
              .sort((a, b) => a.lesson - b.lesson || a.symbol.localeCompare(b.symbol))
              .map((r) => r.lesson + r.symbol)
              .join('、')
        : '';
    })
    .filter(Boolean)
    .join('；');
}

export function matchingReadings(entries: Entry[], kana: string) {
  return entries.filter(
    (entry) =>
      hiragana(entry.reading_hiragana).toLowerCase() === kana ||
      entry.searchReadings?.some((alias) => hiragana(alias).toLowerCase() === kana),
  );
}

function searchText(word: Word, entries: Entry[]) {
  let text = word.text;
  for (const entry of entries) {
    text += '|' + entry.reading_hiragana;
    if (entry.searchReadings) text += '|' + entry.searchReadings.join('|');
    text += '|' + entry.meanings_zh.join('|') + '|' + entry.meanings_en.join('|');
  }
  return hiragana(text).toLowerCase();
}

type SearchHit = { word: Word; rank: number; study: number; priority: number };

function compareHits(a: SearchHit, b: SearchHit) {
  return (
    a.rank - b.rank ||
    a.study - b.study ||
    b.priority - a.priority ||
    collator.compare(a.word.text, b.word.text)
  );
}

export class Vocabulary {
  readonly words = new Map<string, Word>();
  private byKanji = new Map<string, Word[]>();
  private searchable = new Map<string, string[]>();
  private recent = new Map<string, Word[]>();
  private textbookMatches = new Map<string, { word: Word; entry: Entry; link: TextbookLink }[]>();
  private searchReadingMatches = new Map<string, { word: Word; entry: Entry }[]>();
  private scopes = new Map<string, Word[]>();
  private relations = new Map<string, Word[]>();
  private relationOrder = '';
  private randomPools = new Map<string, Word[]>();

  constructor(readonly data: Dataset) {
    if (
      data.version !== 1 ||
      !Array.isArray(data.entries) ||
      data.entries.length !== data.metadata.entryCount
    ) {
      throw new Error('词库格式或条目数量不正确，请重新执行 npm run data:build。');
    }
    const ensureWord = (text: string, entry?: Entry): Word => {
      const id = wordId(text);
      const existing = this.words.get(id);
      if (existing) {
        if (entry) existing.entries.push(entry);
        return existing;
      }
      const word: Word = { id, text, kanji: kanjiOf(text), entries: entry ? [entry] : [] };
      this.words.set(id, word);
      return word;
    };
    const linkedEntryIds = new Set((data.textbookLinks ?? []).map((link) => link.entryId));
    const linkedEntries = new Map<string, { word: Word; entry: Entry }>();
    for (const entry of data.entries) {
      const indexed = linkedEntryIds.has(entry.id) ? { ...entry, linkedLessonSources: [] } : entry;
      const word = ensureWord(entry.word, indexed);
      for (const reading of indexed.searchReadings ?? []) {
        const key = hiragana(reading).toLowerCase();
        const matches = this.searchReadingMatches.get(key) ?? [];
        matches.push({ word, entry: indexed });
        this.searchReadingMatches.set(key, matches);
      }
      if (indexed !== entry) linkedEntries.set(entry.id, { word, entry: indexed });
      if (!data.textbookIndex && entry.sources.length)
        (word.lessonSources ??= []).push(...entry.sources);
    }
    for (const row of data.textbookIndex ?? []) {
      for (const text of row.words) (ensureWord(text).lessonSources ??= []).push(row);
    }
    for (const link of data.textbookLinks ?? []) {
      const target = linkedEntries.get(link.entryId);
      if (!target) throw new Error('教材词形的词典条目索引不正确。');
      (target.word.textbookLinks ??= []).push(link);
      (target.word.lessonSources ??= []).push(...link.sources);
      if (link.reading) target.entry.linkedLessonSources!.push(...link.sources);
      for (const key of new Set(
        [hiragana(link.word).toLowerCase(), hiragana(link.reading).toLowerCase()].filter(Boolean),
      )) {
        const matches = this.textbookMatches.get(key) ?? [];
        matches.push({ ...target, link });
        this.textbookMatches.set(key, matches);
      }
    }
    // Only alias/lesson lookups bypass the ordinary full-text scan. Include their
    // homophones without building a second map for every reading in the dictionary.
    for (const key of this.textbookMatches.keys()) {
      if (!this.searchReadingMatches.has(key)) this.searchReadingMatches.set(key, []);
    }
    const all = Array.from(this.words.values());
    this.scopes.set('all', all);
    const searchable: string[] = [];
    this.searchable.set('all', searchable);
    for (const word of all) {
      for (const entry of word.entries) {
        const reading = hiragana(entry.reading_hiragana).toLowerCase();
        this.searchReadingMatches.get(reading)?.push({ word, entry });
      }
      for (const kanji of word.kanji) {
        const group = this.byKanji.get(kanji);
        if (group) group.push(word);
        else this.byKanji.set(kanji, [word]);
      }
      searchable.push(searchText(word, word.entries));
    }
  }

  exactTextbookMatches(query: string, filter: Filter): Word[] {
    const links = (this.textbookMatches.get(hiragana(query).toLowerCase()) ?? []).filter(
      ({ link }) => link.sources.some((source) => sourceMatches(source, filter)),
    );
    if (!links.length) return [];
    const matches = new Map(links.map(({ word }) => [word.id, word]));
    const original = this.words.get(wordId(query));
    if (
      original &&
      entriesFor(original, filter).some(
        (entry) =>
          !links.some(
            (match) =>
              match.entry.jmdict_id === entry.jmdict_id &&
              match.link.reading === entry.reading_hiragana,
          ),
      )
    )
      matches.set(original.id, original);
    return [...matches.values()];
  }

  exactLookupMatches(query: string, filter: Filter): Word[] {
    const q = hiragana(query).toLowerCase();
    const textbook = this.exactTextbookMatches(query, filter);
    const readings = this.searchReadingMatches.get(q);
    if (!readings) return textbook;
    const matches = new Map(textbook.map((word) => [word.id, word]));
    const linked = (this.textbookMatches.get(q) ?? []).filter(({ link }) =>
      link.sources.some((source) => sourceMatches(source, filter)),
    );
    for (const { word, entry } of readings) {
      if (!entriesFor(word, filter).includes(entry)) continue;
      // A textbook spelling and its dictionary form can share the same sense.
      // Keep the mapped headword, but never suppress an unrelated homophone.
      if (
        linked.some(
          ({ entry: target, link }) =>
            target.jmdict_id === entry.jmdict_id && link.reading === entry.reading_hiragana,
        )
      )
        continue;
      matches.set(word.id, word);
    }
    if (!textbook.length && matches.size) {
      const original = this.words.get(wordId(query));
      if (original && entriesFor(original, filter).length) matches.set(original.id, original);
    }
    return [...matches.values()];
  }

  get(id: string): Word {
    return (
      this.words.get(id) ?? {
        id,
        text: id.slice('word:'.length),
        kanji: kanjiOf(id.slice('word:'.length)),
        entries: [],
      }
    );
  }

  inScope(filter: Filter): Word[] {
    const key = scopeKey(filter);
    if (!this.scopes.has(key))
      this.scopes.set(
        key,
        (filter.lessons ? this.inScope({ scope: 'textbook' }) : [...this.words.values()]).filter(
          (word) => wordMatches(word, filter),
        ),
      );
    return this.scopes.get(key)!;
  }

  related(
    kanji: string,
    filter: Filter,
    exclude?: string,
    preferred?: ReadonlySet<string>,
    order: VocabularyOrder = DEFAULT_VOCABULARY_ORDER,
  ): Word[] {
    const rankKey = order.join(',');
    if (rankKey !== this.relationOrder) {
      this.relations.clear();
      this.relationOrder = rankKey;
    }
    const key = `${kanji}:${scopeKey(filter)}`;
    if (!this.relations.has(key))
      this.relations.set(
        key,
        (this.byKanji.get(kanji) ?? [])
          .filter((word) => wordMatches(word, filter))
          .filter((word) => {
            const matches = this.exactTextbookMatches(word.text, filter);
            return (
              matches.length !== 1 || matches[0].id === word.id || !matches[0].kanji.includes(kanji)
            );
          })
          .map((word) => {
            const entries = entriesFor(word, filter);
            return {
              word,
              studyRank: studyRank(word, entries, filter, order),
              priority: entries.length ? Math.max(...entries.map((e) => e.priority ?? 0)) : 0,
            };
          })
          .sort(
            (a, b) =>
              a.studyRank - b.studyRank ||
              b.priority - a.priority ||
              a.word.kanji.length - b.word.kanji.length ||
              a.word.text.length - b.word.text.length ||
              collator.compare(a.word.text, b.word.text),
          )
          .map(({ word }) => word),
      );
    const words = this.relations.get(key)!.filter((w) => w.id !== exclude);
    return preferred
      ? words.sort((a, b) => Number(preferred.has(b.id)) - Number(preferred.has(a.id)))
      : words;
  }

  search(
    query: string,
    filter: Filter,
    limit = 8,
    order: VocabularyOrder = DEFAULT_VOCABULARY_ORDER,
  ): Word[] {
    const q = hiragana(query).toLowerCase();
    if (!q || limit < 1) return [];
    const normalized = normalize(query);
    const cacheKey = JSON.stringify([normalized, scopeKey(filter), limit, order]);
    const cached = this.recent.get(cacheKey);
    if (cached) return cached.slice();
    const exact = this.exactLookupMatches(query, filter);
    const words = exact.length ? exact : this.inScope(filter);
    let index = this.searchable.get(scopeKey(filter));
    if (!exact.length && !index) {
      index = words.map((word) => searchText(word, entriesFor(word, filter)));
      this.searchable.set(scopeKey(filter), index);
    }
    const best: SearchHit[] = [];
    const prefix = 'word:' + normalized;
    const canBeReading = /[ぁ-ゖー]/u.test(q);
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      if (!exact.length && !index![i].includes(q)) continue;
      const entries = entriesFor(word, filter);

      const matching = exact.length || canBeReading ? matchingReadings(entries, q) : [];
      const rank =
        word.id === prefix
          ? 0
          : exact.length || matching.length
            ? 1
            : word.id.startsWith(prefix)
              ? 2
              : 3;
      const last = best.length === limit ? best[limit - 1] : undefined;
      if (last && rank > last.rank) continue;
      const ranked = rank === 1 && matching.length ? matching : entries;
      const study = studyRank(word, ranked, filter, order);
      if (last && rank === last.rank && study > last.study) continue;
      const priority = ranked.length ? Math.max(...ranked.map((e) => e.priority ?? 0)) : 0;
      const hit = { word, rank, study, priority };
      if (last && compareHits(hit, last) >= 0) continue;
      // Keep only the visible page, even for a one-letter query matching most glosses.
      let position = best.length;
      while (position && compareHits(hit, best[position - 1]) < 0) position--;
      best.splice(position, 0, hit);
      if (best.length > limit) best.pop();
    }
    const result = best.map(({ word }) => word);
    if (this.recent.size >= 32) this.recent.delete(this.recent.keys().next().value!);
    this.recent.set(cacheKey, result);
    return result.slice();
  }

  random(filter: Filter, random = Math.random): Word | undefined {
    const key = scopeKey(filter);
    if (!this.randomPools.has(key)) {
      const active = this.inScope(filter);
      const counts = new Map<string, number>();
      for (const word of active)
        for (const kanji of word.kanji) counts.set(kanji, (counts.get(kanji) ?? 0) + 1);
      this.randomPools.set(
        key,
        active.filter((w) => w.kanji.some((k) => counts.get(k)! > 1)),
      );
    }
    const pool = this.randomPools.get(key)!;
    return pool[Math.floor(Math.min(0.999999, Math.max(0, random())) * pool.length)];
  }
}
