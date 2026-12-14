import { pitchSteps } from '../src/core/pitchAccent';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { schedule, recordActivity, addDays, dueCards } from '../src/core/review';
import { lessonKey, mixLessons, validLessons } from '../src/core/lessons';
import { parseQuizBook } from '../src/core/quizBook';
import { bundledQuizzes, quizCoverage } from '../src/core/quizSources';
import { shikkenBooks } from '../src/core/shikken';

it('schedules by calendar days, keeps overdue cards first and bounds growth', () => {
  const date = '2024-2-28';
  const good = schedule(date, 'good');
  expect(schedule(date, 'again').due).toBe(date);
  expect(schedule(date, 'hard').due).toBe('2024-2-29');
  expect(schedule(date, 'good', good)).toEqual(good);
  expect(good.due).toBe('2024-3-2');
  const easy = schedule(good.due, 'easy', good);
  expect(easy.interval).toBe(9);
  expect(schedule(easy.due, 'hard', easy).interval).toBe(4);
  expect(schedule(easy.due, 'easy', { ...easy, interval: 180 }).interval).toBe(365);
  expect(addDays('2026-1-1', -1)).toBe('2025-12-31');
  expect(
    dueCards(
      ['easy', 'good', 'new', 'again'].map((key) => ({ key })),
      { easy, good, again: schedule(date, 'again') },
      good.due,
    ),
  ).toEqual([{ key: 'again' }, { key: 'good' }]);
});
it('separates ratings from graded answers without mutating history', () => {
  const date = '2026-2-1';
  const initial = recordActivity({}, date, 1, { review: false });
  const next = recordActivity(initial, date, 0, { review: true });
  const history = recordActivity(next, date, 0, { type: 'gloss', correct: false });
  expect(initial[date]).toEqual({ newWords: 1, cards: 1, reviews: 0, quiz: {} });
  expect(history[date]).toEqual({
    newWords: 1,
    cards: 2,
    reviews: 1,
    quiz: { gloss: { correct: 0, incorrect: 1 } },
  });
});
it('keeps the same spelling independent across lessons and mixes lessons from the start', () => {
  const groups = [1, 2].map((number) => ({
    number,
    id: '初级第' + number + '课',
    volume: '初级上册',
    cards: ['私', '学校'].map((word) => ({ word, lesson: '初级第' + number + '课' })),
  }));
  const mixed = mixLessons(groups);
  expect(mixed.map((c) => c.word)).toEqual(['私', '私', '学校', '学校']);
  expect(new Set(mixed.map(lessonKey)).size).toBe(4);
  expect(validLessons(['初级第48课', '中级第32课', '高级第24课'])).toBe(true);
  expect(validLessons(['高级第25课'])).toBe(false);
});
for (const level of ['N3', 'N2', 'N1']) {
  it('validates the ' + level + ' bank and aligns it with the first 100 study cards', () => {
    const book = shikkenBooks.find((item) => item.level === level)!;
    const quiz = parseQuizBook(readFileSync('public/' + bundledQuizzes.get(book.id), 'utf8'));
    const available = book.cards.map((card, i) => ({ card, key: String(i) }));
    expect(quizCoverage(available, [quiz]).covered).toBe(100);
    expect(quiz.cards).toHaveLength(100);
    quiz.cards.forEach(({ word, reading, questions }, i) => {
      expect(book.cards[i]).toMatchObject({ word, reading });
      for (const q of questions) {
        if ('choices' in q) expect(q.choices.filter((x) => x === q.answer)).toHaveLength(1);
        if (q.type === 'reading') expect(q.answer).toBe(reading);
        if ('answers' in q) expect(q.answers).toContain(reading);
      }
    });
  });
}

it('counts contracted sounds as one mora and distinguishes flat and final drops', () => {
  expect(pitchSteps('はっぴょう', 0).map((p) => p.kana)).toEqual([
    'は',
    'っ',
    'ぴょ',
    'う',
    '助词',
  ]);
  expect(pitchSteps('はし', 0).map((p) => p.high)).toEqual([false, true, true]);
  expect(pitchSteps('はし', 2).map((p) => p.high)).toEqual([false, true, false]);
  expect(pitchSteps('はし', 1).map((p) => p.high)).toEqual([true, false, false]);
  expect(pitchSteps('はし', 3)).toEqual([]);
});
