import { validLessons } from './lessons';
import { MAX_WORDS, startNetwork } from './network';
import type { Filter, Network } from './types';
import { wordId } from './vocabulary';

interface Timeline {
  present: Network;
  past: Network[];
  future: Network[];
}

export interface ExplorationHistory {
  filter: Filter;
  timeline: Timeline;
}

export const explorationKey = 'kanji-islands.exploration.v1';
export const HISTORY_LIMIT = 60;

export function isNetwork(value: unknown): value is Network {
  const network = value as Partial<Network> | null;
  if (!network || !Array.isArray(network.words) || !Array.isArray(network.expansions)) return false;
  const words = new Set(network.words);
  if (network.pins !== undefined) {
    if (!network.pins || typeof network.pins !== 'object' || Array.isArray(network.pins))
      return false;
    const ids = new Set([...words, ...network.expansions.map((e) => 'kanji:' + e?.kanji)]);
    if (
      !Object.entries(network.pins).every(
        ([key, point]) =>
          ids.has(key) &&
          point &&
          [point.x, point.y].every((n) => Number.isFinite(n) && Math.abs(n) <= 100000),
      )
    )
      return false;
  }
  return (
    words.size === network.words.length &&
    words.size <= MAX_WORDS &&
    network.words.every(
      (id) => typeof id === 'string' && id.startsWith('word:') && id.length > 5,
    ) &&
    typeof network.root === 'string' &&
    words.has(network.root) &&
    typeof network.selected === 'string' &&
    words.has(network.selected) &&
    network.expansions.length <= MAX_WORDS &&
    network.expansions.every(
      (branch) =>
        branch &&
        typeof branch.kanji === 'string' &&
        /^\p{Unified_Ideograph}$/u.test(branch.kanji) &&
        words.has(branch.parent) &&
        Number.isSafeInteger(branch.limit) &&
        branch.limit >= 0,
    )
  );
}

export function loadExploration(): ExplorationHistory {
  try {
    const saved = JSON.parse(
      localStorage.getItem(explorationKey) ?? 'null',
    ) as ExplorationHistory | null;
    if (
      saved?.filter &&
      ['all', 'textbook', 'beginner', 'intermediate'].includes(saved.filter.scope) &&
      saved.timeline &&
      isNetwork(saved.timeline.present)
    ) {
      const steps = (value: unknown) =>
        Array.isArray(value) ? value.slice(0, HISTORY_LIMIT).filter(isNetwork) : [];
      return {
        filter: {
          scope: saved.filter.scope,
          lessons:
            saved.filter.scope === 'textbook' && validLessons(saved.filter.lessons)
              ? saved.filter.lessons
              : undefined,
        },
        timeline: {
          present: saved.timeline.present,
          past: steps(saved.timeline.past),
          future: steps(saved.timeline.future),
        },
      };
    }
  } catch {
    // Unavailable or damaged storage is equivalent to a fresh start.
  }
  return {
    filter: { scope: 'all' },
    timeline: { present: startNetwork(wordId('発表')), past: [], future: [] },
  };
}

export function saveExploration(history: ExplorationHistory) {
  try {
    localStorage.setItem(explorationKey, JSON.stringify(history));
  } catch {
    // The current session remains usable if local storage is unavailable.
  }
}
