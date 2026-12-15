// Keep short utterances intact. Give the first clip a smaller synthesis budget,
// then favor longer phrases while playback covers the next synthesis.
export function speechChunks(text: string): string[] {
  const chunks: string[] = [];
  let words: Intl.Segmenter | undefined;
  let remaining = text.trim();
  while (remaining.length > 32) {
    const limit = chunks.length ? 64 : 40;
    const prefix = remaining.slice(0, limit);
    const sentence = /[。！？!?\n]+[」』）”"]*/u.exec(prefix);
    let end = sentence ? sentence.index + sentence[0].length : 0;
    if (!end) {
      if (remaining.length <= limit) break;
      for (const match of prefix.matchAll(/[、，,；;\s]/gu)) end = match.index + 1;
      if (end < limit / 3) {
        // Avoid cutting a word or a surrogate pair in unpunctuated passages.
        words ??= new Intl.Segmenter('ja', { granularity: 'word' });
        const boundary = words.segment(remaining.slice(0, limit + 24)).containing(limit)?.index;
        end = boundary && boundary >= limit / 2 ? boundary : limit;
        if (/[\uDC00-\uDFFF]/.test(remaining[end])) end++;
      }
    }
    // A closing quote or full stop just beyond the limit belongs to this clip.
    const trailing = /^[。！？!?、，,；;」』）”"]+/u.exec(remaining.slice(end, end + 8));
    if (trailing) end += trailing[0].length;
    const chunk = remaining.slice(0, end).trim();
    if (chunk) chunks.push(chunk);
    remaining = remaining.slice(end).trimStart();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}
