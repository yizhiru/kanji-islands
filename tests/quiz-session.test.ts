import { expect, it, vi } from 'vitest';
import {
  buildQuestions,
  practiceDeck,
  questionRelations,
  type StudyCard,
} from '../src/core/quizSession';
import { wordRelationFor } from '../src/core/wordRelations';
import { quizCoverage } from '../src/core/quizSources';
import { quizAnswerSentence, type QuizQuestion } from '../src/core/quizBook';

vi.mock('../src/core/wordRelations', () => ({ wordRelationFor: vi.fn() }));

it('restores correct sentences and respects the target reading for playback', () => {
  const base = { prompt: '答えてください。', explanation: '解析。' };
  const filling: QuizQuestion = {
    ...base,
    type: 'gloss',
    text: '＿＿が案内します。提示：请用汉字。',
    answers: ['私', 'わたくし'],
  };
  expect(quizAnswerSentence(filling, '私', 'わたくし')).toEqual({
    text: '私が案内します。',
    spoken: 'わたくしが案内します。',
  });
  expect(quizAnswerSentence({ ...filling, text: '私の＿＿' }, '私', 'わたくし')).toBeUndefined();

  const reading: QuizQuestion = {
    ...base,
    type: 'reading',
    text: '田中【君】は明日も来ますか',
    choices: ['くん', 'きみ', 'きん'],
    answer: 'くん',
  };
  expect(quizAnswerSentence(reading, '君', 'くん')).toEqual({
    text: '田中君は明日も来ますか',
    spoken: '田中くんは明日も来ますか',
  });
  expect(quizAnswerSentence({ ...reading, text: '【君】' }, '君', 'くん')).toBeUndefined();

  const collocation: QuizQuestion = {
    ...base,
    type: 'collocation',
    text: '授業（　）出席する。',
    choices: ['に', 'を'],
    answer: 'に',
  };
  expect(quizAnswerSentence(collocation, '出席', 'しゅっせき')?.spoken).toBe('授業に出席する。');
  expect(
    quizAnswerSentence(
      { ...collocation, type: 'morpheme', text: '出 ＋ ＿＿' },
      '出席',
      'しゅっせき',
    ),
  ).toBeUndefined();
  expect(
    quizAnswerSentence({ ...filling, text: '＿＿と＿＿を選びます。' }, '私', 'わたくし'),
  ).toBeUndefined();

  const correction: QuizQuestion = {
    ...base,
    type: 'correction',
    chunks: ['毎日', '音楽に', '聞きます。'],
    error: 1,
    choices: ['音楽を', '音楽が'],
    answer: '音楽を',
  };
  expect(quizAnswerSentence(correction, '聞く', 'きく')?.spoken).toBe('毎日音楽を聞きます。');

  const scramble: QuizQuestion = {
    ...base,
    type: 'scramble',
    chunks: ['晩ご飯の', 'あとで', '日本語を', '勉強する。'],
    alternatives: [],
  };
  expect(quizAnswerSentence(scramble, '勉強', 'べんきょう')?.spoken).toBe(
    '晩ご飯のあとで日本語を勉強する。',
  );

  const dialogue: QuizQuestion = {
    ...filling,
    text: '「よく来るんですか」「＿＿、時々」',
    answers: ['ええ'],
  };
  expect(quizAnswerSentence(dialogue, 'ええ', 'ええ')?.text).toBe(
    '「よく来るんですか」「ええ、時々」',
  );
  expect(
    quizAnswerSentence(
      { ...base, type: 'matching', pairs: [{ word: '私', match: '我' }] },
      '私',
      'わたくし',
    ),
  ).toBeUndefined();
});

it('counts unique words in usable matching questions across the whole book', () => {
  const pairs = [
    { word: '春', match: '春天' },
    { word: '夏', match: '夏天' },
    { word: '秋', match: '秋天' },
    { word: '冬', match: '冬天' },
  ];
  const cards: StudyCard[] = pairs.map(({ word }, row) => ({ key: String(row), card: { word } }));
  cards[0].card.questions = [
    { type: 'matching', prompt: '连接词语和释义。', explanation: '四季', pairs },
    {
      type: 'gloss',
      prompt: '填空。',
      text: '＿＿が来た。',
      answers: ['春'],
      explanation: '春天来了。',
    },
  ];
  expect(quizCoverage(cards, [])).toMatchObject({ covered: 4, total: 4 });
  expect(quizCoverage(cards.slice(0, 3), [])).toMatchObject({ covered: 1, total: 3 });
});

it('reuses questions only for matching readings or a single available reading', () => {
  const question = {
    type: 'gloss' as const,
    prompt: '填空。',
    text: '＿＿が来た。',
    answers: ['春'],
    explanation: '春天来了。',
  };
  const cards = [
    { word: '春', reading: 'ハル' },
    { word: '春', reading: 'はり' },
    { word: '春' },
    { word: '生物' },
    { word: '生物', reading: 'なまもの' },
  ].map((card, row) => ({ key: String(row), card }));
  const coverage = quizCoverage(cards, [
    {
      source: '示例题库',
      cards: [
        { word: '春', reading: 'はる', questions: [question] },
        { word: '生物', reading: 'せいぶつ', questions: [question] },
        { word: '生物', reading: 'なまもの', questions: [question] },
      ],
    },
  ]);
  const matched = buildQuestions([...coverage.cardsByKey.values()]);
  expect(matched.map(({ studied }) => studied[0])).toEqual(['0', '2', '4']);
  expect(coverage).toMatchObject({ covered: 3, total: 5, sources: ['示例题库'] });
});

it('groups explicitly related vocabulary without pulling other words into the daily round', async () => {
  vi.mocked(wordRelationFor).mockImplementation(async (word) =>
    word === '開ける'
      ? {
          title: '開ける',
          items: [
            { word: '閉める', reading: 'しめる', rel: 'ant' },
            { word: '開く', reading: 'あく', rel: 'syn' },
          ],
        }
      : undefined,
  );
  const cards: StudyCard[] = [
    ['開ける', 'あける'],
    ['パン', 'ぱん'],
    ['閉める', 'しめる'],
  ].map(([word, reading]) => ({
    key: word,
    card: {
      word,
      reading,
      questions: [
        { type: 'gloss', prompt: '填空。', text: '＿＿。', answers: [word], explanation: word },
      ],
    },
  }));
  const entries = buildQuestions(cards);
  const links = await questionRelations(cards, entries);
  expect([...links.get('開ける')!]).toEqual(['閉める']);
  expect([...links.get('パン')!]).toEqual([]);
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.9999);
  try {
    expect(
      practiceDeck(entries, links, new Set(cards.map(({ key }) => key))).map(({ word }) => word),
    ).toEqual(['開ける', '閉める', 'パン']);
    const pending = new Set(['パン', '閉める']);
    expect(practiceDeck(entries, links, pending)[0].word).toBe('パン');
    expect(practiceDeck(entries, links, pending, new Set(['開ける']))[0].word).toBe('開ける');
  } finally {
    random.mockRestore();
  }
});
