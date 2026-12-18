import { readFileSync } from 'node:fs';
import { expect, test, type Locator } from '@playwright/test';
import { wordReadingKey } from '../../src/core/japaneseText';
import { parsePracticeCsv } from '../../src/core/practiceBooks';
import {
  parseQuizBook,
  quizCategories,
  quizCategoryOf,
  quizLabels,
  type QuizType,
} from '../../src/core/quizBook';

const filename = 'tests/fixtures/shikken-n4-quiz-100.json';
const book = parseQuizBook(readFileSync(filename, 'utf8'));

async function reachQuestion(practice: Locator, type: QuizType, limit: number) {
  const heading = practice.getByRole('heading', { level: 3 });
  for (let skipped = 0; skipped < limit - 1; skipped++) {
    if ((await heading.innerText()) === quizLabels[type]) break;
    await practice.getByRole('button', { name: '跳过此题' }).click();
    await practice.getByRole('button', { name: '下一题' }).click();
  }
  await expect(heading).toHaveText(quizLabels[type]);
}

async function appendChunks(available: Locator, chunks: string[]) {
  for (const chunk of chunks)
    await available.getByRole('button', { name: chunk, exact: true }).click();
}

function quizText(locator: Locator, restoreBlank = false) {
  return locator.evaluateAll(
    (elements, blank) =>
      elements.map((element) => {
        const copy = element.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('rt').forEach((reading) => reading.remove());
        if (blank) copy.querySelector('.quiz-inline-answer')?.replaceWith('＿＿');
        return copy.textContent ?? '';
      }),
    restoreBlank,
  );
}

test('shows whole-book coverage inside practice and omits it from book selection', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem('kanji-islands.notebook.v1', JSON.stringify(['word:東京', 'word:する']));
  });
  await page.goto('/');
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const selector = library.getByLabel('选择词本');
  const start = library.getByRole('button', { name: /开始练习|继续上次练习/ });
  const coverage = /^语境题库覆盖 /;
  const selectionCoverage = library.getByText(/语境题库覆盖|无法读取题库覆盖统计/);
  await selector.selectOption('shikken-n2');
  await start.click();
  const core = page.getByRole('dialog', { name: 'N2 核心词汇', exact: true });
  await core.getByText('语境练习', { exact: true }).click();
  await expect(core.getByText(coverage)).toContainText('1,739 / 1,739 词');
  await core.getByRole('button', { name: '退出练习' }).click();
  await selector.selectOption('shikken-n4');
  await expect(start).toBeEnabled();
  await expect(selectionCoverage).toHaveCount(0);
  await library.screenshot({ path: testInfo.outputPath('book-selection-desktop.png') });

  await selector.selectOption('notebook');
  const goal = library.getByRole('spinbutton', { name: '每日词量' });
  await goal.fill('1');
  await expect(library.getByText('已完成 0 / 1 词 · 待学 1 词')).toBeVisible();
  await start.click();
  const practice = page.getByRole('dialog', { name: '我的生词本', exact: true });
  await practice.getByText('语境练习', { exact: true }).click();
  const practiceCoverage = practice.getByText(coverage);
  await expect(practiceCoverage).toHaveText('语境题库覆盖 1 / 2 词 · 未覆盖的 1 词可用卡片复习');
  await expect(
    practice.getByRole('status').filter({ hasText: '这一组暂无可用题目' }),
  ).toBeVisible();
  await practice.getByText('卡片复习', { exact: true }).click();
  await expect(practice.getByRole('button', { name: '朗读東京' })).toBeVisible();
  await practice.getByRole('button', { name: '完成练习' }).click();
  await practice.getByRole('button', { name: '返回词本选择' }).click();
  await expect(library.getByText('已完成 1 / 1 词')).toBeVisible();

  await goal.fill('2');
  await expect(library.getByText('已完成 1 / 2 词 · 待学 1 词')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(selectionCoverage).toHaveCount(0);
  await library.screenshot({ path: testInfo.outputPath('book-selection-mobile.png') });
  await start.click();
  await practice.getByText('语境练习', { exact: true }).click();
  await practice.getByLabel('练习题型').selectOption('fill');
  await expect(practiceCoverage).toContainText('1 / 2 词');
  await expect(practice.getByLabel('答案', { exact: true })).toBeVisible();
  await practice.screenshot({ path: testInfo.outputPath('coverage-mobile.png') });
  await practice.getByLabel('答案', { exact: true }).fill('する');
  await practice.getByRole('button', { name: '提交答案' }).click();
  await expect(practice.getByText('答对了', { exact: true })).toBeVisible();
  await expect(practice.getByText('今日进度 2 / 2 词')).toBeVisible();
  await practice.getByRole('button', { name: '退出练习' }).click();

  const file = library.getByLabel('选择练习词本文件');
  await file.setInputFiles({
    name: '覆盖统计.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('word,reading\nする,する\n東京,とうきょう\nする,しる'),
  });
  await expect(selector.locator('option:checked')).toHaveText('覆盖统计 · 3 条');
  const csv = page.getByRole('dialog', { name: '覆盖统计', exact: true });
  await start.click();
  await csv.getByText('语境练习', { exact: true }).click();
  await expect(csv.getByText(coverage)).toContainText('1 / 3 词');
  await csv.getByRole('button', { name: '退出练习' }).click();
  await file.setInputFiles({
    name: '东京题库.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'kanji-islands-quiz-book',
        version: 1,
        name: '东京题库',
        source: '测试题库',
        cards: [
          {
            word: '東京',
            reading: 'とうきょう',
            meaning: '东京',
            questions: [
              {
                type: 'gloss',
                prompt: '可填词形或假名。',
                text: '明日は＿＿に行く。',
                answers: ['東京'],
                explanation: '明天去东京。',
              },
            ],
          },
        ],
      }),
    ),
  });
  await expect(selector.locator('option:checked')).toHaveText('东京题库 · 1 条');
  await selector.selectOption({ label: '覆盖统计 · 3 条' });
  await start.click();
  await expect(csv.getByText(coverage)).toContainText('2 / 3 词');
  await csv.getByRole('button', { name: '退出练习' }).click();
  await selector.selectOption('notebook');
  await start.click();
  await expect(practiceCoverage).toHaveText('语境题库覆盖 2 / 2 词');
});

test('annotates the N5 matching words using their own readings without word segmentation', async ({
  page,
}, testInfo) => {
  const { cards, source } = parseQuizBook(readFileSync('public/shikken-n5-quiz.json', 'utf8'));
  const owner = cards.find(({ word }) => word === '此の')!;
  const matching = owner.questions.find((question) => question.type === 'matching')!;
  const name = '配对注音';
  await page.addInitScript(() => {
    Object.defineProperty(Intl, 'Segmenter', { value: undefined });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  await library.getByLabel('选择练习词本文件').setInputFiles({
    name: 'matching-readings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'kanji-islands-quiz-book',
        version: 1,
        name,
        source,
        cards: matching.pairs.map(({ word }) => {
          const card = cards.find((entry) => entry.word === word)!;
          return { ...card, questions: card === owner ? [matching] : [card.questions[0]] };
        }),
      }),
    ),
  });
  await expect(library.getByLabel('选择词本').locator('option:checked')).toContainText(name);
  await library.getByRole('button', { name: '开始练习' }).click();
  const practice = page.getByRole('dialog', { name, exact: true });
  await practice.getByText('语境练习', { exact: true }).click();
  await practice.getByLabel('练习题型').selectOption('matching');
  const words = practice.getByRole('group', { name: '日语单词' });
  await expect(words.locator('rt')).toHaveText(['こ', 'いえ', 'い', 'なか']);
  await expect(words.getByRole('button', { name: 'その', exact: true }).locator('rt')).toHaveCount(
    0,
  );
  await expect(words.getByRole('button', { name: '中', exact: true }).locator('rt')).toBeVisible();
  await practice.screenshot({ path: testInfo.outputPath('quiz-matching-readings.png') });
  const selected = words.getByRole('button', { name: '家', exact: true });
  await selected.click();
  const toggle = practice.getByRole('switch', { name: '假名注音' });
  await toggle.uncheck();
  await expect(words.locator('rt')).toHaveCount(0);
  await toggle.check();
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await expect(selected.locator('rt')).toHaveText('いえ');
});

test('interleaves four kinds of interactions at the start of a mixed round', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  await library.getByLabel('选择练习词本文件').setInputFiles(filename);
  await library.getByRole('button', { name: '开始练习' }).click();
  const practice = page.getByRole('dialog', { name: book.name, exact: true });
  await practice.getByText('语境练习', { exact: true }).click();
  await expect(practice.getByLabel('练习题型')).toHaveValue('all');
  const matching = book.cards
    .slice(0, 20)
    .flatMap((card) => card.questions)
    .find((question) => question.type === 'matching')!;
  const headings = [];
  for (let index = 0; index < 4; index++) {
    const heading = await practice.getByRole('heading', { level: 3 }).innerText();
    headings.push(heading);
    if (heading === quizLabels.matching) {
      const words = practice.getByRole('group', { name: '日语单词' });
      const hints = practice.getByRole('group', { name: '配对提示' });
      await expect(practice.getByRole('button', { name: '下一题', exact: true })).toHaveCount(0);
      for (const pair of matching.pairs) {
        await words.getByRole('button', { name: pair.word, exact: true }).click();
        await hints.getByRole('button', { name: pair.match, exact: true }).click();
      }
      await expect(practice.getByRole('button', { name: '下一题', exact: true })).toBeVisible();
      await expect(practice.getByRole('heading', { name: quizLabels.matching })).toBeVisible();
    } else if (index < 3) {
      await practice.getByRole('button', { name: '跳过此题' }).click();
    }
    if (index < 3) {
      await practice.getByRole('button', { name: '下一题' }).click();
    }
  }
  expect(headings).toContain(quizLabels.scramble);
  expect(headings).toContain(quizLabels.matching);
  expect(headings.filter((title) => title.endsWith('填空'))).toHaveLength(1);
  expect(
    headings.filter((title) =>
      [quizLabels.reading, quizLabels.correction, quizLabels.collocation].some(
        (label) => label === title,
      ),
    ),
  ).toHaveLength(1);
});

for (const level of ['n3', 'n2', 'n1']) {
  test(`grades the last new word in the ${level.toUpperCase()} core book`, async ({ page }) => {
    const cards = parsePracticeCsv(readFileSync(`src/assets/shikken-jlpt-${level}-en.csv`, 'utf8'));
    const learned = cards.slice(0, -1).map(({ word, reading }) => wordReadingKey(word, reading!));
    await page.addInitScript(
      ({ level, learned }) => {
        localStorage.setItem(
          `kanji-islands.study-progress.shikken-${level}`,
          JSON.stringify({ goal: 1, learned }),
        );
      },
      { level, learned },
    );
    await page.goto('/');
    await page.getByRole('button', { name: '词本练习', exact: true }).click();
    await page.getByLabel('选择词本').selectOption(`shikken-${level}`);
    await page.getByRole('button', { name: /开始练习|继续上次练习/ }).click();
    const practice = page.getByRole('dialog', { name: `${level.toUpperCase()} 核心词汇` });
    await practice.getByText('语境练习', { exact: true }).click();
    const total = cards.length.toLocaleString('en-US');
    await expect(practice.getByText(/^语境题库覆盖 /)).toHaveText(
      `语境题库覆盖 ${total} / ${total} 词`,
    );
    await practice.getByLabel('练习题型').selectOption('fill');
    await practice.getByLabel('答案', { exact: true }).fill(cards.at(-1)!.reading!);
    await practice.getByRole('button', { name: '提交答案' }).click();
    await expect(practice.getByText('答对了', { exact: true })).toBeVisible();
    await expect(practice.getByText('今日进度 1 / 1 词')).toBeVisible();
  });
}

for (const level of ['n5', 'n4']) {
  test(`offers the complete ${level.toUpperCase()} quiz in the built-in vocabulary book`, async ({
    page,
  }) => {
    const quizPath = `public/shikken-${level}-quiz.json`;
    const fullBook = parseQuizBook(readFileSync(quizPath, 'utf8'));
    const source = parsePracticeCsv(
      readFileSync(`src/assets/shikken-jlpt-${level}-en.csv`, 'utf8'),
    );
    expect(fullBook.cards.map(({ word, reading }) => ({ word, reading }))).toEqual(
      source.map(({ word, reading }) => ({ word, reading })),
    );
    const questions = fullBook.cards.flatMap((card) => card.questions);
    expect(new Set(questions.map((question) => question.type))).toEqual(
      new Set(Object.keys(quizLabels)),
    );
    expect(fullBook.cards.every((card) => card.questions.some((q) => q.type === 'gloss'))).toBe(
      true,
    );
    expect(questions.find((question) => question.type === 'relation')?.explanation).toContain(
      'Wiktionary',
    );

    await page.goto('/');
    const open = page.getByRole('button', { name: '词本练习', exact: true });
    await open.click();
    const library = page.getByRole('dialog', { name: '词本练习', exact: true });
    const bookSelector = library.getByLabel('选择词本');
    await bookSelector.selectOption(`shikken-${level}`);
    const title = `${level.toUpperCase()} 核心词汇`;
    await expect(bookSelector.locator('option:checked')).toHaveText(
      `${title} · ${source.length} 条`,
    );
    await expect(bookSelector.getByRole('option', { name: /全词题库/ })).toHaveCount(0);
    await expect(library.getByRole('button', { name: '导入 N4 百词题库' })).toHaveCount(0);
    await expect(library.getByText('词表与题目来源', { exact: true })).toHaveCount(0);
    await library.getByRole('button', { name: '开始练习' }).click();
    const practice = page.getByRole('dialog', { name: title, exact: true });
    const sourceLink = practice.getByRole('link', { name: `Shikken ${level.toUpperCase()} 词表` });
    const cardCredits = practice.getByText('词表来源', { exact: true });
    await cardCredits.click();
    await expect(sourceLink).toBeVisible();
    await expect(sourceLink).toHaveAttribute(
      'href',
      `https://shikken.app/en/jlpt-${level}-vocabulary-list/`,
    );
    await expect(practice.getByText(/英文释义来自 EDRDG/)).toBeVisible();
    await cardCredits.click();
    await practice.getByText('语境练习', { exact: true }).click();
    await expect(practice.getByText(/^语境题库覆盖 /)).toHaveText(
      `语境题库覆盖 ${source.length} / ${source.length} 词`,
    );
    const category = practice.getByLabel('练习题型');
    const dailyCards = fullBook.cards.slice(0, 20);
    await expect(category.getByRole('option')).toHaveCount(5);
    const quizCredits = practice.getByText('题库许可与出处', { exact: true });
    await quizCredits.click();
    await expect(sourceLink).toBeVisible();
    await expect(practice.getByText(fullBook.source, { exact: true })).toBeVisible();
    await quizCredits.click();
    await category.selectOption('fill');
    const dailyFillCount = dailyCards.flatMap((card) =>
      card.questions.filter((question) => quizCategoryOf(question) === 'fill'),
    ).length;
    await expect(category.locator('option:checked')).toHaveText(`填空题 · ${dailyFillCount} 题`);

    const fillTypes = new Set(
      dailyCards.flatMap((card) =>
        card.questions.filter((q) => quizCategoryOf(q) === 'fill').map((q) => q.type),
      ),
    );
    await reachQuestion(practice, 'gloss', fillTypes.size);
    const sentence = practice.locator('.quiz-sentence');
    const [text] = await quizText(sentence, true);
    const question = dailyCards
      .flatMap((card) => card.questions)
      .find((q) => q.type === 'gloss' && q.text === text);
    if (question?.type !== 'gloss') throw new Error(`Unknown fill question: ${text}`);
    await practice.getByLabel('答案', { exact: true }).fill(question.answers[0]);
    await practice.getByRole('button', { name: '提交答案', exact: true }).click();
    await expect(practice.getByText('答对了', { exact: true })).toBeVisible();
    await expect(practice.getByText('今日进度 1 / 20 词')).toBeVisible();
    await practice.getByText('卡片复习', { exact: true }).click();
    await expect(practice.getByText('1 / 20', { exact: true })).toBeVisible();
    await practice.getByRole('button', { name: '退出练习' }).click();
    await expect(library.getByText('已完成 1 / 20 词 · 待学 19 词')).toBeVisible();
    await library.getByRole('button', { name: '继续上次练习' }).click();
    await expect(practice.getByText('2 / 20', { exact: true })).toBeVisible();
  });
}

test('imports the N4 JSON and grades every question type', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  expect(book.cards).toHaveLength(100);
  expect(book.cards.flatMap((card) => card.questions)).toHaveLength(182);
  await page.goto('/');
  const open = page.getByRole('button', { name: '词本练习', exact: true });
  await open.click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const file = library.getByLabel('选择练习词本文件');
  await file.setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await expect(library.getByRole('alert')).toContainText('汉字岛题库 JSON');
  const chooser = page.waitForEvent('filechooser');
  await library.getByRole('button', { name: '导入词本或题库', exact: true }).click();
  await (await chooser).setFiles(filename);
  const selector = library.getByLabel('选择词本');
  await expect(selector.locator('option:checked')).toHaveText('Shikken N4 百词练习 · 100 条');
  await expect(selector.locator('optgroup[label="自定义词本"] option:checked')).toBeAttached();
  await page.reload();
  await open.click();
  await selector.selectOption({ label: 'Shikken N4 百词练习 · 100 条' });
  const practice = page.getByRole('dialog', { name: book.name, exact: true });
  await library.getByRole('button', { name: '开始练习' }).click();
  await practice.getByText('语境练习', { exact: true }).click();
  await expect(practice.getByText(/^语境题库覆盖 /)).toHaveText('语境题库覆盖 100 / 100 词');
  const quizCredits = practice.getByText('题库许可与出处', { exact: true });
  await quizCredits.click();
  await expect(practice.locator('.quiz-source')).toHaveText(book.source);
  await quizCredits.click();
  const typeSelect = practice.getByLabel('练习题型');
  await expect(typeSelect.getByRole('option')).toHaveText([
    '混合练习 · 33 题',
    '填空题 · 22 题',
    '选择题 · 9 题',
    '语块重组 · 1 题',
    '单词配对 · 1 题',
  ]);
  await practice.screenshot({ path: testInfo.outputPath('quiz-library.png') });
  await practice.getByRole('button', { name: '退出练习' }).click();
  await library.getByRole('spinbutton', { name: '每日词量' }).fill('100');
  await expect(library.getByText('已完成 0 / 100 词 · 待学 100 词')).toBeVisible();

  for (const type of Object.keys(quizLabels) as QuizType[]) {
    const firstCard = book.cards.findIndex((card) =>
      card.questions.some((question) => question.type === type),
    );
    expect(firstCard).toBeGreaterThanOrEqual(0);
    const groupQuestions = book.cards.flatMap((card) => card.questions);
    const questions = groupQuestions.filter((question) => question.type === type);
    const category = quizCategoryOf(questions[0]);
    const categoryQuestions = groupQuestions.filter(
      (question) => quizCategoryOf(question) === category,
    );
    const categoryTypes = new Set(categoryQuestions.map((question) => question.type));
    await library.getByRole('button', { name: /开始练习|继续上次练习/ }).click();
    await typeSelect.selectOption(category);
    await expect(typeSelect.locator('option:checked')).toHaveText(
      `${quizCategories[category].label} · ${categoryQuestions.length} 题`,
    );
    await reachQuestion(practice, type, categoryTypes.size);
    const candidates = questions.filter(
      (question) =>
        question.type === 'correction' ||
        question.type === 'scramble' ||
        question.type === 'matching',
    );
    let question;
    if (type === 'correction') {
      const chunks = await quizText(
        practice.getByRole('group', { name: '定位误用语块' }).getByRole('button'),
      );
      question = candidates.find(
        (item) => item.type === 'correction' && item.chunks.join('') === chunks.join(''),
      );
    } else if (type === 'scramble') {
      const chunks = await quizText(
        practice.getByRole('group', { name: '待选语块' }).getByRole('button'),
      );
      question = candidates.find(
        (item) => item.type === 'scramble' && item.chunks.every((chunk) => chunks.includes(chunk)),
      );
    } else if (type === 'matching') {
      const words = await quizText(
        practice.getByRole('group', { name: '日语单词' }).getByRole('button'),
      );
      question = candidates.find(
        (item) =>
          item.type === 'matching' &&
          item.pairs.length === words.length &&
          item.pairs.every((pair) => words.includes(pair.word)),
      );
    } else {
      const [actual] = await quizText(practice.locator('.quiz-sentence'), true);
      question = questions.find((item) => 'text' in item && item.text === actual);
    }
    if (!question) throw new Error(`当前题目没有出现在 ${type} 题库中。`);

    if ('answers' in question) {
      const answer = practice.getByLabel('答案', { exact: true });
      if (question.type === 'gloss' && question.hint) {
        await expect(
          practice.locator('.quiz-sentence').getByLabel('答案', { exact: true }),
        ).toBeVisible();
        await expect(answer).toHaveAccessibleDescription(`（${question.hint}）`);
      }
      await answer.fill(question.answers.at(-1)!);
    } else if (question.type === 'scramble') {
      await expect(practice.getByText(question.prompt, { exact: true })).toBeVisible();
      await expect(practice.locator('.quiz-translation dt')).toHaveText('中文句意');
      await expect(practice.locator('.quiz-translation dd')).toHaveText(question.translation!);
      await practice.screenshot({ path: testInfo.outputPath('quiz-scramble.png') });
      const order = question.alternatives[0] ?? question.chunks.map((_, index) => index);
      const [first, second, ...rest] = order.map((position) => question.chunks[position]);
      const available = practice.getByRole('group', { name: '待选语块' });
      const selected = practice.getByRole('group', { name: '已选语块' });
      const secondCandidate = available.getByRole('button', { name: second, exact: true });
      await secondCandidate.dragTo(selected);
      await expect.poll(() => quizText(selected.getByRole('button'))).toEqual([second]);
      await appendChunks(available, [first, ...rest]);
      const pickedSecond = selected.getByRole('button', { name: second, exact: true });
      const pickedFirst = selected.getByRole('button', { name: first, exact: true });
      await pickedSecond.dragTo(pickedFirst);
      await expect
        .poll(() => quizText(selected.getByRole('button')))
        .toEqual([first, second, ...rest]);
      await pickedFirst.click();
      await available.getByRole('button', { name: first, exact: true }).click();
      await expect
        .poll(() => quizText(selected.getByRole('button')))
        .toEqual([second, ...rest, first]);
      await pickedFirst.dragTo(pickedSecond);
      await expect
        .poll(() => quizText(selected.getByRole('button')))
        .toEqual([first, second, ...rest]);
      const last = rest.at(-1)!;
      const anchor = selected.getByRole('button', { name: rest.at(-2)!, exact: true });
      await selected.getByRole('button', { name: last, exact: true }).click();
      const lastCandidate = available.getByRole('button', { name: last, exact: true });
      await lastCandidate.dragTo(practice.getByRole('heading', { name: quizLabels.scramble }));
      await expect(lastCandidate).toBeEnabled();
      await expect
        .poll(() => quizText(selected.getByRole('button')))
        .toEqual([first, second, ...rest.slice(0, -1)]);
      const anchorBox = (await anchor.boundingBox())!;
      await lastCandidate.dragTo(anchor, {
        targetPosition: { x: anchorBox.width * 0.75, y: anchorBox.height / 2 },
      });
      await expect
        .poll(() => quizText(selected.getByRole('button')))
        .toEqual([first, second, ...rest]);
      await expect(practice.getByRole('button', { name: '提交答案' })).toBeEnabled();
      await expect(practice.getByText('答对了', { exact: true })).toHaveCount(0);
    } else if (question.type === 'matching') {
      await page.clock.install();
      await expect(practice.getByRole('button', { name: '提交答案' })).toHaveCount(0);
      const words = practice.getByRole('group', { name: '日语单词' });
      const hints = practice.getByRole('group', { name: '配对提示' });
      const [first, second, ...rest] = question.pairs;
      const firstWord = words.getByRole('button', { name: first.word, exact: true });
      const firstHint = hints.getByRole('button', { name: first.match, exact: true });
      const secondHint = hints.getByRole('button', { name: second.match, exact: true });
      await expect(practice.getByRole('timer')).toHaveCount(0);
      await page.clock.fastForward(60_000);
      await firstWord.click();
      await secondHint.click();
      const redPair = practice.locator('[data-pair-state="wrong"]');
      await expect(redPair).toHaveCount(2);
      await expect(redPair.first()).toHaveCSS('background-color', 'rgb(251, 234, 229)');
      await page.clock.fastForward(600);
      await expect(redPair).toHaveCount(0);
      await expect(secondHint).toBeEnabled();
      await firstHint.click();
      const matchedPair = practice.locator('[data-pair-state="matched"]');
      await expect(matchedPair).toHaveCount(2);
      await expect(matchedPair.first()).toHaveCSS('background-color', 'rgb(238, 239, 235)');
      await expect(words.locator('[data-pair-state="matched"]')).toBeDisabled();
      await words.getByRole('button', { name: second.word, exact: true }).click();
      await expect(firstHint).toBeDisabled();
      await secondHint.click();
      for (const pair of rest) {
        await words.getByRole('button', { name: pair.word, exact: true }).click();
        await hints.getByRole('button', { name: pair.match, exact: true }).click();
      }
    } else {
      if (question.type === 'correction')
        await practice
          .getByRole('group', { name: '定位误用语块' })
          .getByRole('button')
          .nth(question.error)
          .click();
      await practice.getByRole('button', { name: question.answer, exact: true }).click();
    }
    if (question.type !== 'matching')
      await practice.getByRole('button', { name: '提交答案' }).click();
    await expect(practice.getByText('答对了', { exact: true })).toBeVisible();
    await expect
      .poll(() => quizText(practice.locator('.quiz-feedback p')))
      .toContain(question.explanation);
    await expect(practice.getByRole('button', { name: '朗读句子', exact: true })).toHaveCount(
      type === 'matching' || type === 'morpheme' ? 0 : 1,
    );
    if (type === 'gloss' || type === 'correction' || type === 'matching')
      await practice.screenshot({ path: testInfo.outputPath(`quiz-${type}.png`) });
    if (type === 'matching') {
      await expect(practice.getByRole('button', { name: '下一题' })).toBeVisible();
    }
    await practice.getByRole('button', { name: '退出练习' }).click();
  }
});

test('toggles kana on the current exercise and remembers the setting', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const entry = page.getByRole('button', { name: '词本练习', exact: true });
  await entry.click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const name = '注音测试';
  await library.getByLabel('选择练习词本文件').setInputFiles({
    name: 'quiz-ruby.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'kanji-islands-quiz-book',
        version: 1,
        name,
        source: '测试词本',
        cards: [
          {
            word: '勉強',
            reading: 'べんきょう',
            meaning: '学习',
            questions: [
              {
                type: 'gloss',
                prompt: '用日语填空。',
                text: '学校で日本語を＿＿する。',
                answers: ['勉強'],
                explanation: '勉強する表示学习。',
                hint: '学习',
              },
            ],
          },
        ],
      }),
    ),
  });
  const start = library.getByRole('button', { name: '开始练习', exact: true });
  const practice = page.getByRole('dialog', { name, exact: true });
  const rubyToggle = practice.getByRole('switch', { name: '假名注音' });
  const sentence = practice.locator('.quiz-sentence');
  const schoolReading = sentence.locator('rt').filter({ hasText: /^がっこう$/ });
  const answer = practice.getByLabel('答案', { exact: true });
  await start.click();
  await practice.getByText('语境练习', { exact: true }).click();
  await expect(rubyToggle).toBeChecked();
  await expect(schoolReading).toBeVisible();
  await expect(sentence.locator('rt').filter({ hasText: /べんきょう/ })).toHaveCount(0);
  expect(await practice.evaluate((dialog) => dialog.scrollWidth)).toBe(390);
  await practice.screenshot({ path: testInfo.outputPath('quiz-ruby-mobile.png') });
  await answer.fill('勉強');
  await rubyToggle.press('Space');
  await expect(rubyToggle).not.toBeChecked();
  await expect(sentence.locator('rt')).toHaveCount(0);
  await expect(answer).toHaveValue('勉強');
  await practice.getByText('卡片复习', { exact: true }).click();
  await expect(rubyToggle).toBeHidden();
  await practice.getByText('语境练习', { exact: true }).click();
  await expect(rubyToggle).not.toBeChecked();
  await expect(answer).toHaveValue('勉強');

  await page.reload();
  await entry.click();
  await library.getByLabel('选择词本').selectOption({ label: `${name} · 1 条` });
  await start.click();
  await practice.getByText('语境练习', { exact: true }).click();
  await expect(rubyToggle).not.toBeChecked();
  await expect(answer).toBeVisible();
  await expect(sentence.locator('rt')).toHaveCount(0);
  await rubyToggle.check();
  await expect(schoolReading).toBeVisible();
  await answer.fill('勉強');
  await practice.getByRole('button', { name: '提交答案' }).click();
  await expect(practice.getByText('答对了', { exact: true })).toBeVisible();
  await expect(practice.locator('.quiz-reference rt')).toHaveText('べんきょう');
});

test('separates a legacy scramble instruction and translation at mobile width', async ({
  page,
}, testInfo) => {
  const card = book.cards.find((item) => item.word === '予習')!;
  const { translation, ...question } = card.questions.find((item) => item.type === 'scramble')!;
  const prompt = `${question.prompt}「${translation}」`;
  const name = '旧版语块题';
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  await library.getByLabel('选择练习词本文件').setInputFiles({
    name: 'legacy-scramble.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'kanji-islands-quiz-book',
        version: 1,
        name,
        source: book.source,
        cards: [{ ...card, questions: [{ ...question, prompt }] }],
      }),
    ),
  });
  await expect(library.getByLabel('选择词本').locator('option:checked')).toContainText(name);
  await library.getByRole('button', { name: '开始练习' }).click();
  const practice = page.getByRole('dialog', { name, exact: true });
  await practice.getByText('语境练习', { exact: true }).click();
  await expect(practice.getByText('把下列语块拼成一句话。', { exact: true })).toBeVisible();
  await expect(practice.locator('.quiz-translation dt')).toHaveText('中文句意');
  await expect(practice.locator('.quiz-translation dd')).toHaveText(
    '我每天早上上课前看教科书预习。',
  );
  expect(await practice.evaluate((dialog) => dialog.scrollWidth)).toBe(390);
  await practice.screenshot({ path: testInfo.outputPath('quiz-scramble-mobile.png') });
  const [first, second, ...rest] = question.chunks;
  const available = practice.getByRole('group', { name: '待选语块' });
  const selected = practice.getByRole('group', { name: '已选语块' });
  await appendChunks(available, [second, ...rest, first]);
  await expect.poll(() => quizText(selected.getByRole('button'))).toEqual([second, ...rest, first]);

  const pickedFirst = selected.getByRole('button', { name: first, exact: true });
  const pickedSecond = selected.getByRole('button', { name: second, exact: true });
  const from = (await pickedFirst.boundingBox())!;
  const to = (await pickedSecond.boundingBox())!;
  expect(from.y).toBeGreaterThan(to.y);
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: from.x + from.width / 2, y: from.y + from.height / 2 }],
  });
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: to.x + to.width / 2, y: to.y + to.height / 2 }],
  });
  await expect(pickedSecond).toHaveAttribute('data-drop-side', 'before');
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => quizText(selected.getByRole('button'))).toEqual(question.chunks);

  await pickedFirst.press('ArrowRight');
  await expect.poll(() => quizText(selected.getByRole('button'))).toEqual([second, first, ...rest]);
  await expect(pickedFirst).toBeFocused();
  await pickedFirst.press('ArrowLeft');
  const middle = rest[0];
  await selected.getByRole('button', { name: middle, exact: true }).click();
  const submit = practice.getByRole('button', { name: '提交答案' });
  await expect(submit).toBeDisabled();
  const candidate = available.getByRole('button', { name: middle, exact: true });
  const nextChunk = selected.getByRole('button', { name: rest[1], exact: true });
  const candidateBox = (await candidate.boundingBox())!;
  const nextBox = (await nextChunk.boundingBox())!;
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: candidateBox.x + candidateBox.width / 2, y: candidateBox.y + candidateBox.height / 2 },
    ],
  });
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: nextBox.x + nextBox.width / 4, y: nextBox.y + nextBox.height / 2 }],
  });
  await expect(nextChunk).toHaveAttribute('data-drop-side', 'before');
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => quizText(selected.getByRole('button'))).toEqual(question.chunks);
  await expect(submit).toBeEnabled();
  await practice.screenshot({ path: testInfo.outputPath('quiz-scramble-reordered-mobile.png') });
  await submit.click();
  await expect(practice.getByText('答对了', { exact: true })).toBeVisible();
});

test('reads the full correct sentence after a missed answer at a mobile width', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(public text: string) {}
      },
    });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [{ lang: 'ja-JP', localService: true }],
        cancel() {},
        addEventListener() {},
        removeEventListener() {},
        speak(utterance: SpeechSynthesisUtterance) {
          document.documentElement.dataset.spoken = utterance.text;
        },
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  await library.getByLabel('选择练习词本文件').setInputFiles(filename);
  await expect(library.getByLabel('选择词本').locator('option:checked')).toContainText('100 条');
  await library.getByRole('button', { name: '开始练习' }).click();
  const practice = page.getByRole('dialog', { name: book.name, exact: true });
  await practice.getByText('语境练习', { exact: true }).click();
  await practice.getByLabel('练习题型').selectOption('fill');
  await reachQuestion(practice, 'gloss', 3);
  const sentence = practice.locator('.quiz-sentence');
  const answer = sentence.getByLabel('答案', { exact: true });
  const listen = practice.getByRole('button', { name: '朗读句子', exact: true });
  await expect(listen).toHaveCount(0);
  const [template] = await quizText(sentence, true);
  const card = book.cards.find(({ questions }) =>
    questions.some((q) => q.type === 'gloss' && q.text === template),
  );
  const question = card?.questions.find((q) => q.type === 'gloss' && q.text === template);
  if (!card || question?.type !== 'gloss') throw new Error(`Unknown fill question: ${template}`);
  const writtenAnswer = question.answers[0];
  const spokenAnswer = writtenAnswer === card.word ? card.reading : writtenAnswer;
  await expect(answer).toHaveAccessibleDescription(/^（.+）$/);
  await expect(practice.locator('.quiz-sentence .quiz-fill-hint')).toHaveCount(0);
  await expect(practice.locator('.quiz-fill-cues .quiz-fill-hint')).toBeVisible();
  await expect(practice.getByRole('button', { name: '播放读音', exact: true })).toHaveText('');
  await expect(practice.locator('.quiz-input')).toHaveCount(0);
  await practice.screenshot({ path: testInfo.outputPath('quiz-inline-fill-mobile.png') });
  await answer.fill('これは答えではない');
  await practice.getByRole('button', { name: '提交答案' }).click();
  await expect(practice.getByText('再看一下答案', { exact: true })).toBeVisible();
  await expect
    .poll(() => quizText(practice.locator('.quiz-correct-sentence')))
    .toEqual([template.replace('＿＿', writtenAnswer)]);
  await expect(listen).toBeEnabled();
  await expect(listen).toHaveText('');
  expect(await practice.evaluate((dialog) => dialog.scrollWidth)).toBe(390);
  await practice.screenshot({ path: testInfo.outputPath('quiz-mobile.png') });
  await listen.click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-spoken',
    template.replace('＿＿', spokenAnswer),
  );
  await practice.getByRole('button', { name: '下一题', exact: true }).click();
  await expect(listen).toHaveCount(0);
  await practice.getByRole('button', { name: '跳过此题' }).click();
  await expect(practice.getByText('本题已跳过', { exact: true })).toBeVisible();
  await expect(listen).toHaveCount(0);
});

test('shares the daily words, keeps mode records and retries an old mistake outside the new word goal', async ({
  page,
}, testInfo) => {
  await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
  await page.goto('/');
  const open = page.getByRole('button', { name: '词本练习', exact: true });
  await open.click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const file = library.getByLabel('选择练习词本文件');
  const name = '语境进度测试';
  const cards = [
    ['開ける', 'あける', '打开门', 'ドアを＿＿。'],
    ['閉める', 'しめる', '关窗', '窓を＿＿。'],
    ['読む', 'よむ', '读书', '本を＿＿。'],
  ].map(([word, reading, meaning, text]) => ({
    word,
    reading,
    meaning,
    questions: [{ type: 'gloss', prompt: '填词。', text, answers: [word], explanation: meaning }],
  }));
  await file.setInputFiles({
    name: 'study-modes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'kanji-islands-quiz-book',
        version: 1,
        name,
        source: '测试词表',
        cards,
      }),
    ),
  });
  await expect(library.getByLabel('选择词本').locator('option:checked')).toHaveText(
    `${name} · 3 条`,
  );
  const practice = page.getByRole('dialog', { name, exact: true });
  await library.getByRole('spinbutton', { name: '每日词量' }).fill('1');
  await expect(library.getByText('已完成 0 / 1 词 · 待学 1 词')).toBeVisible();
  await library.getByRole('button', { name: '开始练习', exact: true }).click();
  await expect(practice.getByRole('radio', { name: '卡片复习' })).toBeChecked();
  await expect(practice.getByRole('button', { name: '朗读開ける', exact: true })).toBeVisible();
  await practice.getByRole('button', { name: '完成练习' }).click();
  await expect(practice.getByText('今日进度 1 / 1 词')).toBeVisible();
  await practice.getByText('语境练习', { exact: true }).click();
  await expect(practice.locator('.quiz-sentence')).toContainText('ドアを');
  await practice.getByLabel('答案', { exact: true }).fill('閉める');
  await practice.getByRole('button', { name: '提交答案' }).click();
  await expect(practice.getByText('再看一下答案', { exact: true })).toBeVisible();
  await practice.getByRole('button', { name: '退出练习' }).click();
  await library.getByText('按题型查看作答记录', { exact: true }).click();
  await expect(library.getByText('搭配填空 · 答对 0 次 · 答错 1 次')).toBeVisible();

  await page.clock.setFixedTime(new Date('2026-12-08T03:00:00Z'));
  await page.reload();
  await open.click();
  await library.getByLabel('选择词本').selectOption({ label: `${name} · 3 条` });
  await expect(library.getByText('已完成 0 / 1 词 · 待学 1 词')).toBeVisible();
  await library.getByRole('button', { name: '开始练习', exact: true }).click();
  await expect(practice.getByRole('radio', { name: '语境练习' })).toBeChecked();
  await expect(practice.getByText(/本轮含 1 道旧错题/)).toBeVisible();
  await practice.screenshot({ path: testInfo.outputPath('quiz-with-word-review.png') });
  await expect
    .poll(async () => (await quizText(practice.locator('.quiz-sentence')))[0])
    .toContain('窓を');
  await practice.getByLabel('答案', { exact: true }).fill('閉める');
  await practice.getByRole('button', { name: '提交答案' }).click();
  await practice.getByRole('button', { name: '下一题' }).click();
  await expect(practice.getByText('旧错题复习', { exact: true })).toBeVisible();
  await expect(practice.locator('.quiz-sentence')).toContainText('ドアを');
  await practice.getByLabel('答案', { exact: true }).fill('開ける');
  await practice.getByRole('button', { name: '提交答案' }).click();
  await expect(practice.getByText('答对了', { exact: true })).toBeVisible();
  await practice.getByRole('button', { name: '退出练习' }).click();
  await expect(library.getByText('已完成 1 / 1 词')).toBeVisible();
  await expect(library.getByText(/今日已复习旧错题 1 道/)).toBeVisible();
  await library.getByText('按题型查看作答记录', { exact: true }).click();
  await expect(library.getByText('搭配填空 · 答对 2 次 · 答错 1 次')).toBeVisible();
});

test('switches modes in one workspace, preserves drafts and remembers the mode per book', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const open = page.getByRole('button', { name: '词本练习', exact: true });
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const books = library.getByLabel('选择词本');
  const enter = library.getByRole('button', { name: /开始练习|继续上次练习/ });
  await open.click();
  await books.selectOption('shikken-n4');
  await expect(library.getByRole('radio', { name: '语境练习' })).toHaveCount(0);
  await enter.click();

  const practice = page.getByRole('dialog', { name: 'N4 核心词汇', exact: true });
  const cardMode = practice.getByRole('radio', { name: '卡片复习' });
  const quizMode = practice.getByRole('radio', { name: '语境练习' });
  const progressToggle = practice.getByRole('button', { name: /^(查看|收起)词本进度$/ });
  const progressSearch = practice.getByRole('searchbox', { name: '搜索进度中的单词' });
  await expect(cardMode).toBeChecked();
  await expect(progressToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(progressSearch).toBeHidden();
  await expect(practice.getByRole('button', { name: '朗读彼', exact: true })).toBeVisible();
  await practice.getByRole('button', { name: '下一个', exact: true }).click();
  await expect(practice.getByText('2 / 20', { exact: true })).toBeVisible();
  await practice.getByRole('button', { name: '显示假名' }).click();
  const kana = await practice.locator('.practice-kana').innerText();
  expect(kana).toContain('きみ');

  await progressToggle.click();
  await expect(practice.getByRole('list', { name: '待背单词' })).toBeVisible();
  await practice.getByRole('button', { name: '已背 1', exact: true }).click();
  await progressSearch.fill('かれ');
  await expect(practice.getByRole('list', { name: '已背单词' })).toContainText('彼');

  await cardMode.focus();
  await page.keyboard.press('ArrowRight');
  await expect(quizMode).toBeChecked();
  await expect(progressToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(progressSearch).toHaveValue('かれ');
  await expect(practice.getByRole('button', { name: '已背 1', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await practice.screenshot({ path: testInfo.outputPath('study-progress-expanded-mobile.png') });
  await progressToggle.click();
  await practice.getByLabel('练习题型').selectOption('fill');
  const answer = practice.getByLabel('答案', { exact: true });
  await answer.fill('未提交的答案');
  const question = await practice.locator('.quiz-sentence').textContent();
  await practice.screenshot({ path: testInfo.outputPath('study-modes-mobile.png') });

  await practice.getByText('卡片复习', { exact: true }).click();
  await expect(practice.getByText('2 / 20', { exact: true })).toBeVisible();
  await expect(practice.locator('.practice-kana')).toHaveText(kana);
  await expect(answer).toBeHidden();
  await practice.getByText('语境练习', { exact: true }).click();
  await expect(practice.getByLabel('练习题型')).toHaveValue('fill');
  await expect(practice.locator('.quiz-sentence')).toHaveText(question!);
  await expect(answer).toHaveValue('未提交的答案');
  await expect(practice.getByText('今日进度 1 / 20 词')).toBeVisible();
  await expect(practice.locator('[data-result]')).toHaveCount(0);
  await practice.getByRole('button', { name: '退出练习', exact: true }).click();

  await page.reload();
  await open.click();
  await books.selectOption('shikken-n4');
  await enter.click();
  await expect(quizMode).toBeChecked();
  await expect(progressToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(practice.getByLabel('练习题型')).toHaveValue('all');
  await practice.getByRole('button', { name: '退出练习', exact: true }).click();
  await books.selectOption('shikken-n5');
  await enter.click();
  await expect(
    page
      .getByRole('dialog', { name: 'N5 核心词汇', exact: true })
      .getByRole('radio', { name: '卡片复习' }),
  ).toBeChecked();
});
