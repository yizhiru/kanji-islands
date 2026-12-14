import { hiragana, normalize, wordReadingKey } from './japaneseText';

export const quizLabels = {
  gloss: '搭配填空',
  relation: '近反义词填空',
  'verb-pair': '自他动词填空',
  reading: '读音选择',
  nuance: '语体与语气辨析',
  correction: '语境纠错',
  morpheme: '构词拼装',
  collocation: '助词与搭配选择',
  scramble: '语块重组',
  matching: '单词配对',
} as const;

export type QuizType = keyof typeof quizLabels;

export const quizCategories = {
  fill: { label: '填空题', description: '按提示填入日语单词。' },
  choice: { label: '选择题', description: '选择正确的读音或用法，也会练习句子纠错。' },
  scramble: { label: '语块重组', description: '根据中文句意，把日语语块排成一句话。' },
  matching: { label: '单词配对', description: '点击日语单词，再选择对应的释义或搭配。' },
} as const;

export type QuizCategory = keyof typeof quizCategories;

interface QuestionBase {
  prompt: string;
  explanation: string;
}

interface FillQuestion {
  text: string;
  answers: string[];
  hint?: string;
}

export type QuizQuestion = QuestionBase &
  (
    | (FillQuestion & { type: 'gloss' | 'relation' | 'verb-pair' })
    | {
        type: 'reading' | 'nuance' | 'morpheme' | 'collocation';
        text: string;
        choices: string[];
        answer: string;
      }
    | { type: 'correction'; chunks: string[]; error: number; choices: string[]; answer: string }
    | { type: 'scramble'; chunks: string[]; alternatives: number[][]; translation?: string }
    | { type: 'matching'; pairs: { word: string; match: string }[] }
  );

export function quizCategoryOf(question: QuizQuestion): QuizCategory {
  if ('answers' in question) return 'fill';
  if ('choices' in question) return 'choice';
  return question.type;
}

export type StoredQuizQuestion = QuizQuestion | (QuestionBase & FillQuestion & { type: 'audio' });

type QuizWord = {
  word: string;
  reading: string;
  meaning: string;
  questions: QuizQuestion[];
};

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('应填写一个 JSON 对象。');
  return value as Record<string, unknown>;
}

function field(value: unknown, name: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`缺少有效的 ${name}。`);
  return value.trim();
}

function list(value: unknown, name: string, min: number, max = Infinity): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max)
    throw new Error(`${name} 的条数不符合题型要求。`);
  return value;
}

function strings(value: unknown, name: string, min: number, max?: number) {
  return list(value, name, min, max).map((item) => field(item, name));
}

function isIndex(value: unknown, size: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < size;
}

function checkUnique(items: string[], name: string) {
  if (new Set(items.map(normalize)).size !== items.length) throw new Error(`${name} 有重复内容。`);
}

function selection(record: Record<string, unknown>, min = 2, max = 4) {
  const choices = strings(record.choices, 'choices', min, max);
  checkUnique(choices, 'choices');
  const answer = field(record.answer, 'answer');
  if (!choices.includes(answer)) throw new Error('正确答案须出现在 choices 中。');
  return { choices, answer };
}

export function parseQuestion(raw: unknown): StoredQuizQuestion {
  const record = object(raw);
  const { type } = record;
  const prompt = field(record.prompt, 'prompt');
  const explanation = field(record.explanation, 'explanation');
  const base = { prompt, explanation };
  switch (type) {
    case 'gloss':
    case 'audio':
    case 'relation':
    case 'verb-pair':
      return {
        ...base,
        type,
        text: field(record.text, 'text'),
        answers: strings(record.answers, 'answers', 1),
        hint: record.hint === undefined ? undefined : field(record.hint, 'hint'),
      };
    case 'reading':
    case 'nuance':
    case 'morpheme':
    case 'collocation': {
      const min = type === 'reading' ? 3 : 2;
      const max = type === 'nuance' ? 3 : 4;
      return { ...base, type, text: field(record.text, 'text'), ...selection(record, min, max) };
    }
    case 'correction': {
      const chunks = strings(record.chunks, 'chunks', 2);
      const { error } = record;
      if (!isIndex(error, chunks.length)) throw new Error('error 须指向一个有效的语块。');
      const selected = selection(record);
      if (normalize(chunks[error]) === normalize(selected.answer))
        throw new Error('纠错题的替换答案须与原语块不同。');
      return { ...base, type, chunks, error, ...selected };
    }
    case 'scramble': {
      const chunks = strings(record.chunks, 'chunks', 4, 5);
      const alternatives = list(record.alternatives ?? [], 'alternatives', 0).map((entry) => {
        const order = list(entry, 'alternatives', chunks.length, chunks.length);
        if (
          !order.every((index) => isIndex(index, chunks.length)) ||
          new Set(order).size !== order.length
        )
          throw new Error('每个备选顺序须恰好使用每个语块一次。');
        return order;
      });
      const translation =
        record.translation === undefined ? undefined : field(record.translation, 'translation');
      return { ...base, type, chunks, alternatives, translation };
    }
    case 'matching': {
      const pairs = list(record.pairs, 'pairs', 4, 5).map((rawPair) => {
        const pair = object(rawPair);
        return { word: field(pair.word, 'word'), match: field(pair.match, 'match') };
      });
      checkUnique(
        pairs.map((pair) => pair.word),
        '配对词',
      );
      checkUnique(
        pairs.map((pair) => pair.match),
        '配对提示',
      );
      return { ...base, type, pairs };
    }
    default:
      throw new Error('无法识别题型 type。');
  }
}

export function parseQuizBook(input: string): { name: string; source: string; cards: QuizWord[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(input.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('题库不是有效的 UTF-8 JSON 文件。');
  }
  const book = object(raw);
  if (book.format !== 'kanji-islands-quiz-book' || book.version !== 1)
    throw new Error('请选择汉字岛题库 JSON（v1）。');
  const name = field(book.name, 'name');
  const source = field(book.source, 'source');
  const seen = new Set<string>();
  const cards = list(book.cards, 'cards', 1).map((rawCard, index) => {
    try {
      const card = object(rawCard);
      const word = field(card.word, 'word');
      const reading = field(card.reading, 'reading');
      const meaning = field(card.meaning, 'meaning');
      const key = wordReadingKey(word, reading);
      if (seen.has(key)) throw new Error('词形和读音重复。');
      seen.add(key);
      const questions = list(card.questions, 'questions', 1).map((question, index) => {
        try {
          return parseQuestion(question);
        } catch (error) {
          throw new Error(`第 ${index + 1} 题：${(error as Error).message}`);
        }
      });
      return { word, reading, meaning, questions: mergeAudioQuestions(questions, meaning) };
    } catch (error) {
      throw new Error(`第 ${index + 1} 个词：${(error as Error).message}`);
    }
  });
  return { name, source, cards };
}

function fillQuestionKey(question: FillQuestion) {
  const answers = [...new Set(question.answers.map(hiragana))].sort();
  return JSON.stringify([normalize(question.text), answers]);
}

export function mergeAudioQuestions(questions: readonly StoredQuizQuestion[], meaning?: string) {
  const fills = new Set(
    questions.flatMap((question) => (question.type === 'gloss' ? [fillQuestionKey(question)] : [])),
  );
  return questions.flatMap((question): QuizQuestion[] => {
    if (question.type !== 'audio') return [question];
    const key = fillQuestionKey(question);
    if (fills.has(key)) return [];
    fills.add(key);
    return [
      {
        ...question,
        type: 'gloss',
        prompt: meaning ? `根据释义填词「${meaning}」。` : '补全下面的搭配。',
      },
    ];
  });
}

export function matchesQuizText(input: string, answers: readonly string[]) {
  return answers.some((answer) => hiragana(answer) === hiragana(input));
}

export function fillPrompt(question: { prompt: string; hint?: string }) {
  const legacy = /^根据释义填词「(.+?)」。\s*(.*)$/su.exec(question.prompt);
  return {
    instruction: legacy?.[2] ?? question.prompt,
    hint: question.hint ?? legacy?.[1],
  };
}

export function scramblePrompt(question: { prompt: string; translation?: string }) {
  const legacy = /^(把下列语块拼成一句话。)\s*「(.+)」$/su.exec(question.prompt);
  return {
    instruction: legacy?.[1] ?? question.prompt,
    translation: question.translation ?? legacy?.[2],
  };
}

export function quizReference(question: QuizQuestion) {
  if ('answers' in question) return question.answers.join('／');
  if (question.type === 'matching')
    return question.pairs.map(({ word, match }) => `${word} – ${match}`).join('；');
  if (question.type === 'scramble') return question.chunks.join('');
  if (question.type === 'correction')
    return question.chunks
      .map((chunk, index) => (index === question.error ? question.answer : chunk))
      .join('');
  return question.answer;
}

const sentenceBlank = /＿+|_{2,}|[（(]\s*[）)]/u;
const readingMarker = /【([^】]+)】/gu;
const sentenceEnd = /[。.!?！？][」』）】”’]*$/u;
const politeEnding =
  /(?:です|でした|でしょう|ます|ました|ません|ましょう|ください)[かねよ]?[」』]*$/u;
const dialogue = /^「[^」]+」\s*「[^」]+」$/u;

export function quizAnswerSentence(question: QuizQuestion, word: string, reading: string) {
  if (question.type === 'matching' || question.type === 'morpheme') return;

  const source =
    'text' in question
      ? question.text.replace(/(?<=[。!?！？」』])\s*(?:中文)?提示\s*[:：][\s\S]*$/u, '')
      : quizReference(question);
  let text = source.replace(readingMarker, '$1');
  let spoken = text;
  const [before, after, anotherBlank] = text.split(sentenceBlank);
  if (after !== undefined) {
    if (!('text' in question) || anotherBlank !== undefined) return;
    const answer = 'answers' in question ? question.answers[0] : question.answer;
    const spokenAnswer = reading && matchesQuizText(word, [answer]) ? reading : answer;
    text = before + answer + after;
    spoken = before + spokenAnswer + after;
  } else if (question.type === 'reading') {
    spoken = source.replace(readingMarker, () => question.answer);
  }

  if (!/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(text)) return;
  if (
    'text' in question &&
    !sentenceEnd.test(text) &&
    !politeEnding.test(text) &&
    !dialogue.test(text)
  )
    return;
  return { text, spoken };
}
