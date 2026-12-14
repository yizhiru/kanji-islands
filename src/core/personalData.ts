import { useCallback, useEffect, useState } from 'react';
import { isNetwork } from './explorationHistory';
import { validLessons } from './lessons';
import type { Network, Filter } from './types';

export type SavedNetwork = { name: string; network: Network; filter: Filter };
export type WordLabels = Record<string, { group: string; tags: string[] }>;
export type Appearance = { theme: 'light' | 'dark' | 'system'; size: number };
export const initialAppearance: Appearance = { theme: 'light', size: 100 };
export const speechRates = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5];
export const storageKeys = {
  maps: 'kanji-islands.maps.v1',
  labels: 'kanji-islands.labels.v1',
  history: 'kanji-islands.search-history.v1',
  appearance: 'kanji-islands.appearance.v1',
  rate: 'kanji-islands.rate.v1',
};
type PersonalData = {
  maps: SavedNetwork[];
  labels: WordLabels;
  history: string[];
  appearance: Appearance;
  rate: number;
};
const validWord = (id: string) => typeof id === 'string' && id.startsWith('word:') && id.length > 5;
const validLabel = (name: string) => typeof name === 'string' && name.length <= 32;
export const validators: { [K in keyof PersonalData]: (value: PersonalData[K]) => boolean } = {
  maps: (rows) =>
    Array.isArray(rows) &&
    rows.every(
      (row) =>
        row &&
        typeof row.name === 'string' &&
        !!row.name.trim() &&
        row.name.length <= 64 &&
        isNetwork(row.network) &&
        ['all', 'textbook', 'beginner', 'intermediate'].includes(row.filter?.scope) &&
        (row.filter.lessons === undefined ||
          (row.filter.scope === 'textbook' && validLessons(row.filter.lessons))),
    ) &&
    new Set(rows.map((r) => r.name)).size === rows.length,
  labels: (rows) =>
    !!rows &&
    typeof rows === 'object' &&
    !Array.isArray(rows) &&
    Object.entries(rows).every(
      ([key, value]) =>
        validWord(key) &&
        value &&
        validLabel(value.group) &&
        Array.isArray(value.tags) &&
        value.tags.every(validLabel),
    ),
  history: (rows) => Array.isArray(rows) && rows.length <= 30 && rows.every(validWord),
  appearance: (value) =>
    !!value &&
    ['light', 'dark', 'system'].includes(value.theme) &&
    [90, 100, 110, 120].includes(value.size),
  rate: (value) => speechRates.includes(value),
};
export function usePersonalData<K extends keyof PersonalData>(
  kind: K,
  defaults: PersonalData[K],
  notify: (s: string) => void,
) {
  const key = storageKeys[kind];
  function read() {
    const raw = localStorage.getItem(key);
    if (!raw) return defaults;
    const value = JSON.parse(raw);
    if (!validators[kind](value)) throw new Error('格式错误');
    return value as PersonalData[K];
  }
  const [value, setValue] = useState<PersonalData[K]>(() => {
    try {
      return read();
    } catch {
      return defaults;
    }
  });
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      try {
        setValue(read());
      } catch {
        notify('本地记录读取失败。');
      }
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [key, notify]);
  const write = useCallback(
    (change: (current: PersonalData[K]) => PersonalData[K]) => {
      try {
        const next = change(read());
        if (!validators[kind](next)) throw new Error('格式错误');
        localStorage.setItem(key, JSON.stringify(next));
        setValue(next);
        return true;
      } catch {
        notify('无法保存修改，请检查本地存储空间或恢复备份。');
        return false;
      }
    },
    [key, notify],
  );
  return [value, write] as const;
}
