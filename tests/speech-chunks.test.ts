import { expect, it } from 'vitest';
import { speechChunks } from '../src/core/speechChunks';

it('keeps words and short examples intact and starts a long passage at a sentence boundary', () => {
  expect(speechChunks('へいきん')).toEqual(['へいきん']);
  expect(speechChunks('「はい！」と答えた。')).toEqual(['「はい！」と答えた。']);
  const first = '「明日は晴れるかな？」';
  const second = '天気予報によると、明日の朝から夕方まで晴れるそうです。';
  expect(speechChunks(first + '\n' + second)).toEqual([first, second]);
});

it('uses a clause break for long sentences and preserves unpunctuated text past the IPC limit', () => {
  const clause = '仕事が終わったら駅に向かい、';
  const rest = '駅前で友達と待ち合わせてから二人で一緒に映画を見に行きます。';
  expect(speechChunks(clause + rest)).toEqual([clause, rest]);
  const quoted = '「' + 'あ'.repeat(39) + '！」';
  expect(speechChunks(quoted + '次の文です。')).toEqual([quoted, '次の文です。']);
  const text = 'あ' + '𠮷'.repeat(400);
  const chunks = speechChunks(text);
  expect(chunks.join('')).toBe(text);
  expect(
    chunks.every(
      (chunk) => chunk.length > 0 && chunk.length <= 65 && !/^[\uDC00-\uDFFF]/.test(chunk),
    ),
  ).toBe(true);
});
