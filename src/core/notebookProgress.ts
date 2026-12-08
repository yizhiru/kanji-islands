export const legacyNotebookProgressKey = 'kanji-islands.notebook-progress.v1';

interface NotebookRound {
  id: string;
  order: string[];
  position: number;
}

export function parseLegacyNotebookRound(raw: string | null): NotebookRound | null {
  try {
    const round = JSON.parse(raw ?? 'null');
    if (
      typeof round?.id === 'string' &&
      Array.isArray(round.order) &&
      round.order.every((id: unknown) => typeof id === 'string' && id.startsWith('word:')) &&
      Number.isInteger(round.position) &&
      round.position >= 0 &&
      round.position <= round.order.length
    )
      return round;
  } catch {
    // An unreadable record can be replaced by a new round.
  }
  return null;
}
