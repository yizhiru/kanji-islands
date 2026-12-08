import { useEffect, useState } from 'react';
import type { Entry } from './types';
import { hiragana, normalize, wordReadingKey } from './japaneseText';

export interface WordRelation {
  word: string;
  reading?: string;
  target?: string;
  rel: 'syn' | 'ant';
  context?: string;
}

export interface WordRelationCard {
  title: string;
  revision?: number;
  items: WordRelation[];
}

type RelationShard = Partial<Record<string, WordRelationCard>>;
const shards = new Map<number, Promise<RelationShard>>();

function shardFor(word: string) {
  // Matches the bucket assignment in scripts/prepare-wiktionary-relations.py.
  const shard = [...normalize(word)].reduce((sum, char) => sum + char.codePointAt(0)!, 0) % 64;
  let pending = shards.get(shard);
  if (!pending) {
    pending = fetch(`${import.meta.env.BASE_URL}word-relations/${shard}.json`)
      .then(async (response) => {
        if (!response.ok) throw new Error('无法载入近反义词。');
        const data = await response.json();
        if (data?.source !== 'jawiktionary' || !data.entries)
          throw new Error('近反义词数据来源不匹配。');
        return data.entries as RelationShard;
      })
      .catch(() => {
        shards.delete(shard);
        return {};
      });
    shards.set(shard, pending);
  }
  return pending;
}

export async function wordRelationFor(word: string, reading: string) {
  if (!reading) return undefined;
  return (await shardFor(word))[wordReadingKey(word, reading)];
}

async function loadWordRelations(entries: Entry[]) {
  const pairs = new Map<string, Entry>();
  for (const entry of entries)
    if (!entry.inflection && entry.reading_hiragana)
      pairs.set(wordReadingKey(entry.word, entry.reading_hiragana), entry);
  const records = await Promise.all(
    [...pairs.values()].map(async (entry) => {
      const card = await wordRelationFor(entry.word, entry.reading_hiragana);
      return card?.items.length ? { ...card, reading: hiragana(entry.reading_hiragana) } : null;
    }),
  );
  return records.filter((card) => card !== null);
}

export function useWordRelations(entries: Entry[], enabled: boolean) {
  const [result, setResult] = useState<{
    entries: Entry[];
    relations: Awaited<ReturnType<typeof loadWordRelations>>;
  }>();
  useEffect(() => {
    if (!enabled || !entries.length) return;
    let current = true;
    void loadWordRelations(entries).then((relations) => {
      if (current) setResult({ entries, relations });
    });
    return () => {
      current = false;
    };
  }, [entries, enabled]);
  return enabled && result?.entries === entries ? result.relations : undefined;
}
