import { expect, test } from 'vitest';
import { pitchAccents } from '../src/core/pitchAccent';

test('matches Jitendex annotations by both spelling and reading', () => {
  expect(pitchAccents('学校', 'ガッコウ')).toEqual([0]);
  expect(pitchAccents('橋', 'はし')).toEqual([2]);
  expect(pitchAccents('端', 'はし')).toEqual([0]);
  expect(pitchAccents('端', 'はじ')).toEqual([]);
  expect(pitchAccents('抱く', 'だく')).toEqual([0]);
  expect(pitchAccents('抱く', 'いだく')).toEqual([2]);
  expect(pitchAccents('往く', 'ゆく')).toEqual([0]);
  expect(pitchAccents('おばけ', 'おばけ')).toEqual([2]);
  expect(pitchAccents('はし', 'はし')).toEqual([]);
  expect(pitchAccents('明日', 'あす')).toEqual([2]);
  expect(pitchAccents('麦酒', 'びーる')).toEqual([1]);
});
