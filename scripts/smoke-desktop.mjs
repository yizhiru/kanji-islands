import { _electron as electron } from 'playwright';
import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.KANJI_DEV_URL;
const profile = await mkdtemp(path.join(tmpdir(), 'kanji-desktop-test-'));
const profileArg = `--user-data-dir=${profile}`;
const options = process.env.KANJI_PACKAGED_EXECUTABLE
  ? { executablePath: path.resolve(process.env.KANJI_PACKAGED_EXECUTABLE), args: [profileArg], env }
  : { args: ['.', profileArg], env };
const studyBookId = 'legacy-study';
const studyBookName = '旧版学习进度';
const progressKey = `kanji-islands.study-progress.${studyBookId}`;

async function seedLegacyStudyProgress(page) {
  return page.evaluate(
    async ({ studyBookId, studyBookName, progressKey }) => {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('kanji-islands-practice-books', 2);
        open.onupgradeneeded = () => {
          open.result.createObjectStore('books', { keyPath: 'id' });
          open.result.createObjectStore('removedCards', { keyPath: ['bookId', 'key'] });
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const cards = [
        ['開ける', 'あける', 'ドアを＿＿。'],
        ['閉める', 'しめる', '窓を＿＿。'],
        ['読む', 'よむ', '本を＿＿。'],
        ['書く', 'かく', '手紙を＿＿。'],
      ].map(([word, reading, text]) => ({
        word,
        reading,
        questions: [{ type: 'gloss', prompt: '填词。', text, answers: [word], explanation: word }],
      }));
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['books', 'removedCards'], 'readwrite');
        tx.objectStore('books').add({
          id: studyBookId,
          name: studyBookName,
          source: '旧版测试词表',
          cards,
        });
        tx.objectStore('removedCards').add({ bookId: studyBookId, key: '3' });
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
      db.close();
      const now = new Date();
      const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-');
      const id = JSON.stringify(['0', 0]);
      const quiz = {
        [id]: {
          type: 'gloss',
          signature: 123,
          correct: 2,
          incorrect: 1,
          last: 'correct',
          date,
          time: now.getTime(),
        },
      };
      localStorage.setItem(
        progressKey,
        JSON.stringify({
          goal: 2,
          date,
          learned: ['0'],
          today: ['0'],
          cards: ['0'],
          answered: [id],
          reviewed: [],
          quiz,
        }),
      );
      localStorage.setItem(`kanji-islands.study-mode.${studyBookId}`, 'quiz');
      localStorage.setItem(
        'kanji-islands.notebook-progress.v1',
        JSON.stringify({
          id: 'legacy-round',
          order: ['word:発表', 'word:発音'],
          position: 1,
        }),
      );
      return quiz;
    },
    { studyBookId, studyBookName, progressKey },
  );
}

async function readStudyStorage(page) {
  return page.evaluate(
    (studyBookId) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('kanji-islands-practice-books');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('studyProgress');
          const book = tx.objectStore('studyProgress').get(studyBookId);
          const notebook = tx.objectStore('studyProgress').get('notebook');
          tx.oncomplete = () => {
            resolve({
              version: db.version,
              book: book.result,
              notebook: notebook.result,
            });
            db.close();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
    studyBookId,
  );
}

async function openStudyBook(page, completed, goal) {
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const choose = library.getByLabel('选择词本');
  await choose.selectOption(studyBookId);
  await expect(choose.locator('option:checked')).toHaveText(`${studyBookName} · 3 条`);
  await expect(library.getByLabel('每日词量')).toHaveValue(String(goal));
  await expect(
    library.getByText(`已完成 ${completed} / ${goal} 词`, { exact: false }),
  ).toBeVisible();
  await library.getByRole('button', { name: '继续上次练习' }).click();
  const practice = page.getByRole('dialog', { name: studyBookName, exact: true });
  await expect(practice.getByRole('radio', { name: '语境练习' })).toBeChecked();
  await practice.getByRole('button', { name: '查看词本进度' }).click();
  await practice.getByRole('button', { name: `已背 ${completed}`, exact: true }).click();
  const learned = practice.getByRole('list', { name: '已背单词' });
  await expect(learned).toContainText('開ける');
  if (completed === 2) await expect(learned).toContainText('閉める');
  return { library, practice };
}

let desktop;
let page;
try {
  desktop = await electron.launch(options);
  page = await desktop.firstWindow();
  await page.getByTestId('word-node').waitFor();
  const legacyQuiz = await seedLegacyStudyProgress(page);
  await desktop.close();
  desktop = await electron.launch(options);
  page = await desktop.firstWindow();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const requests = [];
  // A packaged app must operate through its local protocol, with no web server.
  page.on('request', (request) => requests.push(request.url()));
  await page.getByTestId('word-node').waitFor();
  assert.equal(await page.title(), '汉字岛');
  await page.waitForFunction((key) => localStorage.getItem(key) === null, progressKey);
  const migrated = await readStudyStorage(page);
  assert.equal(migrated.version, 3);
  assert.deepEqual(migrated.book.quiz, legacyQuiz);
  assert.deepEqual(migrated.notebook.learned, ['word:発表']);
  assert.deepEqual(migrated.notebook.legacyOrder, ['word:発音']);
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  await page.getByRole('button', { name: '开始练习', exact: true }).click();
  const practice = page.getByRole('dialog', { name: 'N2 核心词汇', exact: true });
  await practice.getByText('1 / 20').waitFor();
  await practice.getByRole('button', { name: '退出练习' }).click();
  await page.getByLabel('选择练习词本文件').setInputFiles('public/practice-example.csv');
  await page
    .getByLabel('选择词本')
    .locator('option:checked')
    .filter({ hasText: 'practice-example' })
    .waitFor({ state: 'attached' });
  await page.getByRole('button', { name: '开始练习', exact: true }).click();
  await page.getByRole('dialog', { name: 'practice-example' }).getByText('1 / 2').waitFor();
  await page.getByRole('button', { name: '退出练习' }).click();
  for (const level of ['N5', 'N4', 'N3', 'N2', 'N1']) {
    await page.getByLabel('选择词本').selectOption(`shikken-${level.toLowerCase()}`);
    await page.getByRole('button', { name: '开始练习', exact: true }).click();
    const quiz = page.getByRole('dialog', { name: `${level} 核心词汇`, exact: true });
    await quiz.getByText('语境练习', { exact: true }).click();
    const types = quiz.getByLabel('练习题型');
    await types.locator('option[value="fill"]').waitFor({ state: 'attached' });
    await types.selectOption('fill');
    await quiz.getByLabel('答案', { exact: true }).waitFor();
    if (level === 'N5') {
      await types.selectOption('matching');
      const words = quiz.getByRole('group', { name: '日语单词', exact: true });
      await words.waitFor();
      const word = words.getByRole('button', { name: '此の', exact: true });
      const count = Number(
        await quiz.getByRole('progressbar', { name: '练习进度' }).getAttribute('max'),
      );
      for (let skipped = 0; skipped < count - 1 && !(await word.count()); skipped++) {
        await quiz.getByRole('button', { name: '跳过此题' }).click();
        await quiz.getByRole('button', { name: '下一题' }).click();
      }
      const reading = word.locator('rt');
      const ruby = quiz.getByRole('switch', { name: '假名注音' });
      await expect(reading).toHaveText('こ');
      await expect(words.getByRole('button', { name: '家', exact: true }).locator('rt')).toHaveText(
        'いえ',
      );
      await ruby.uncheck();
      await expect(words.locator('rt')).toHaveCount(0);
      await ruby.check();
      await expect(reading).toBeVisible();
    }
    await quiz.getByRole('button', { name: '退出练习' }).click();
    assert.ok(
      requests.some((url) => url === `islands://app/shikken-${level.toLowerCase()}-quiz.json`),
    );
  }
  await page.getByRole('button', { name: '关闭词本练习' }).click();
  const { library, practice: resumed } = await openStudyBook(page, 1, 2);
  await expect(resumed.locator('.quiz-sentence')).toContainText('窓');
  await resumed.getByLabel('答案', { exact: true }).fill('閉める');
  await resumed.getByRole('button', { name: '提交答案' }).click();
  await expect(resumed.getByText('答对了', { exact: true })).toBeVisible();
  await resumed.getByRole('button', { name: '退出练习' }).click();
  await library.getByText('按题型查看作答记录', { exact: true }).click();
  await expect(library.getByText('搭配填空 · 答对 3 次 · 答错 1 次')).toBeVisible();
  await library.getByLabel('每日词量').fill('3');
  await expect(library.getByText('已完成 2 / 3 词 · 待学 1 词')).toBeVisible();
  await library.getByRole('button', { name: '关闭词本练习' }).click();
  // Dispatch a complete drag in one task so React processes the position
  // update after pointerup has cleared the active drag.
  const canvas = page.getByTestId('network-canvas');
  const transform = await canvas.locator('svg > g').getAttribute('transform');
  await canvas.evaluate((element) => {
    element.setPointerCapture = () => {};
    for (const [type, x, y] of [
      ['pointerdown', 300, 300],
      ['pointermove', 350, 350],
      ['pointerup', 350, 350],
    ]) {
      element.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x, clientY: y }),
      );
    }
  });
  await page.waitForFunction(
    (before) =>
      document
        .querySelector('[data-testid="network-canvas"] svg > g')
        ?.getAttribute('transform') !== before &&
      !!document.querySelector('[data-testid="word-node"]'),
    transform,
  );
  const selectedKana = page.getByLabel('平假名读音', { exact: true });
  assert.equal(await selectedKana.textContent(), 'はっぴょう 0');
  assert.equal(
    await page.getByRole('button', { name: '显示读音', exact: true }).getAttribute('aria-pressed'),
    'true',
  );
  assert.equal(
    await page
      .getByRole('button', { name: '选中自动朗读', exact: true })
      .getAttribute('aria-pressed'),
    'true',
  );
  assert.equal(await page.getByRole('button', { name: '朗读当前词', exact: true }).count(), 0);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  assert.equal(await page.getByRole('switch', { name: '自动折叠', exact: true }).isChecked(), true);
  const collapseCount = page.getByRole('spinbutton', { name: '自动折叠保留汉字数', exact: true });
  assert.equal(await collapseCount.inputValue(), '2');
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
  assert.match(page.url(), /^islands:\/\/app\/index\.html$/);
  const recordedWord = await page.evaluate(async () => {
    const { clips } = await (await fetch('./recordings/index.json')).json();
    const source = await fetch(`./recordings/${clips['学校\tがっこう']}.opus`);
    if (!source.ok) throw new Error('Bundled recording unavailable');
    const decoder = new OfflineAudioContext(1, 1, 32000);
    const decoded = await decoder.decodeAudioData(await source.arrayBuffer());
    return {
      duration: decoded.duration,
      audible: decoded.getChannelData(0).some((sample) => Math.abs(sample) > 0.01),
    };
  });
  assert(
    recordedWord.duration > 0.1 && recordedWord.audible,
    'Bundled recording is silent or empty',
  );
  assert.deepEqual(await page.evaluate(() => Object.keys(window.islands)), [
    'localSpeechStatus',
    'localSpeechSizes',
    'removeLocalSpeech',
    'warmLocalSpeech',
    'synthesizeLocal',
    'onLocalSpeechStatus',
    'openSource',
    'copyText',
  ]);
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  // Exercise deletion only against a disposable model inside this launch's isolated profile.
  assert.equal(
    await realpath(await desktop.evaluate(({ app }) => app.getPath('userData'))),
    await realpath(profile),
  );
  const testModel = path.join(profile, 'speech', 'v1', 'kokoro');
  await mkdir(testModel, { recursive: true });
  await writeFile(path.join(testModel, 'fixture.bin'), Buffer.alloc(12000));
  assert.equal((await page.evaluate(() => window.islands.localSpeechSizes())).kokoro, 12000);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByText('管理离线语音 · 12 KB').click();
  await page.getByRole('button', { name: '删除 Kokoro 模型' }).click();
  await page.getByRole('button', { name: '确认删除模型' }).click();
  await expect(page.getByRole('button', { name: '删除 Kokoro 模型' })).toBeDisabled();
  await expect
    .poll(() => page.evaluate(async () => (await window.islands.localSpeechSizes()).kokoro))
    .toBe(0);
  await page.getByRole('button', { name: '关闭设置' }).click();
  await page.getByRole('button', { name: '复制单词', exact: true }).click();
  assert.equal(await desktop.evaluate(({ clipboard }) => clipboard.readText()), '発表');
  await desktop.evaluate(({ shell }) => {
    globalThis.externalURLs = [];
    shell.openExternal = async (url) => {
      globalThis.externalURLs.push(url);
    };
  });
  await page.getByRole('button', { name: '关于', exact: true }).click();
  const about = page.getByRole('dialog', { name: '关于汉字岛' });
  const appVersion = await desktop.evaluate(({ app }) => app.getVersion());
  await about.getByText(appVersion, { exact: true }).waitFor();
  await about.getByRole('link', { name: '开发者 GitHub' }).click();
  assert.deepEqual(await desktop.evaluate(() => globalThis.externalURLs), [
    'https://github.com/yizhiru',
  ]);
  await about.getByRole('button', { name: '关闭关于' }).click();
  assert.equal(
    await page.evaluate(async () => {
      try {
        await window.islands.copyText('');
        return false;
      } catch {
        return true;
      }
    }),
    true,
  );
  await page.getByRole('button', { name: '展开汉字発', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="word-node"]').length > 1,
  );
  const first = await page.getByTestId('word-node').count();
  assert(first > 1);
  await page.locator('[data-word="発音"]').hover();
  await page.getByRole('button', { name: '复制词卡单词発音', exact: true }).click();
  assert.equal(await desktop.evaluate(({ clipboard }) => clipboard.readText()), '発音');
  assert.equal(await page.getByRole('heading', { name: '発表', exact: true }).count(), 1);
  await page.getByRole('button', { name: '选中词汇発音', exact: true }).click();
  assert.equal(await selectedKana.textContent(), 'はつおん 0');
  await page.getByRole('button', { name: '展开汉字音', exact: true }).click();
  await page.waitForFunction(
    (count) => document.querySelectorAll('[data-testid="word-node"]').length > count,
    first,
  );
  assert((await page.getByTestId('word-node').count()) > first);
  const fullCount = await page.getByTestId('word-node').count();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await collapseCount.fill('1');
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
  await page.waitForFunction(
    (count) => document.querySelectorAll('[data-testid="word-node"]').length < count,
    fullCount,
  );
  assert.equal(await selectedKana.textContent(), 'はつおん 0');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await collapseCount.fill('2');
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
  await page.waitForFunction(
    (count) => document.querySelectorAll('[data-testid="word-node"]').length === count,
    fullCount,
  );
  const pdfWindow = desktop.waitForEvent('window');
  await page.evaluate(() => window.islands.openSource('初级', 1));
  const viewer = await pdfWindow;
  await viewer.waitForURL(/beginner\.pdf|chrome-extension:/);
  // Chromium may wrap the local file in its built-in PDF viewer.
  assert.match(viewer.url(), /beginner\.pdf|chrome-extension:/);
  await viewer.close();
  await page.locator('.details-panel').evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.locator('.toast.visible').waitFor({ state: 'hidden' });
  await mkdir('output/app', { recursive: true });
  await page.screenshot({ path: 'output/app/desktop.png' });
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.screenshot({ path: 'output/app/settings.png' });
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
  const expandedCount = await page.getByTestId('word-node').count();
  await page.getByRole('button', { name: '删除汉字発及其分支', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="word-node"]').length === 1,
  );
  assert.equal(await page.getByRole('heading', { name: '発表', exact: true }).count(), 1);
  assert.equal(
    await page.getByRole('button', { name: '继续展开共用汉字音', exact: true }).count(),
    0,
  );
  await page.getByRole('button', { name: '撤回上一步', exact: true }).click();
  await page.waitForFunction(
    (count) => document.querySelectorAll('[data-testid="word-node"]').length === count,
    expandedCount,
  );
  await page.reload();
  await page.waitForFunction(
    (count) => document.querySelectorAll('[data-testid="word-node"]').length === count,
    expandedCount,
  );
  assert.equal(await page.getByRole('heading', { name: '発音', exact: true }).count(), 1);

  // Add another character branch from a visible word, then grow the real
  // network to the application limit with folding disabled.
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('switch', { name: '自动折叠', exact: true }).uncheck();
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
  const branch = await page.getByTestId('word-node').evaluateAll((nodes) => {
    for (const node of nodes) {
      const word = node.getAttribute('data-word');
      const kanji = [...word].find((c) => /\p{Unified_Ideograph}/u.test(c) && !'発音'.includes(c));
      if (kanji && word !== '発表') return { word, kanji };
    }
    return null;
  });
  assert(branch, 'expected a visible word with another character');
  await page.getByRole('button', { name: `选中词汇${branch.word}`, exact: true }).click();
  await page.getByRole('button', { name: `展开汉字${branch.kanji}`, exact: true }).click();
  await page
    .getByRole('button', { name: `继续展开共用汉字${branch.kanji}`, exact: true })
    .waitFor();
  const stat = page.getByTestId('network-stat');
  const wordCount = async () => Number((await stat.textContent()).match(/(\d+) 个词/)[1]);
  let count = await wordCount();
  for (let batch = 0; count < 160 && batch < 25; batch++) {
    const previous = count;
    await page.getByRole('button', { name: '继续展开共用汉字発', exact: true }).click();
    await page.waitForFunction(
      (before) => {
        const text = document.querySelector('[data-testid="network-stat"]')?.textContent ?? '';
        return Number(text.match(/(\d+) 个词/)?.[1]) > before;
      },
      previous,
      { timeout: 30000 },
    );
    count = await wordCount();
  }
  assert.equal(count, 160, 'large network should reach the word limit');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="word-node"]').length === 160,
    null,
    { timeout: 30000 },
  );
  await page.getByRole('button', { name: '继续展开共用汉字発', exact: true }).click();
  await page.getByText('当前网络已有 160 个词，可以从新词重新开始探索。').waitFor();

  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('switch', { name: '自动折叠', exact: true }).check();
  await collapseCount.fill('1');
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="word-node"]').length < 160,
    null,
    { timeout: 30000 },
  );
  assert.equal(await wordCount(), 160, 'folding must preserve the complete network');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('switch', { name: '自动折叠', exact: true }).uncheck();
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="word-node"]').length === 160,
    null,
    { timeout: 30000 },
  );
  await page.reload();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="network-stat"]')?.textContent?.includes('160 个词'),
    null,
    { timeout: 60000 },
  );
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('switch', { name: '自动折叠', exact: true }).uncheck();
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="word-node"]').length === 160,
    null,
    { timeout: 60000 },
  );
  assert.equal(await wordCount(), 160, 'large network should survive reload');
  assert.equal(await page.getByRole('heading', { name: '発表', exact: true }).count(), 1);
  assert.deepEqual(errors, []);
  assert(!requests.some((url) => /^https?:/.test(url)));
  const versions = await desktop.evaluate(({ app }) => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node,
    packaged: app.isPackaged,
  }));
  assert.equal(versions.version, JSON.parse(await readFile('package.json', 'utf8')).version);
  await page.keyboard.press('Alt+r');
  assert.equal(
    await page.getByRole('button', { name: '显示读音', exact: true }).getAttribute('aria-pressed'),
    'false',
  );
  // Simulate a retry after a successful migration whose legacy cleanup was interrupted.
  await page.evaluate(({ key, old }) => localStorage.setItem(key, JSON.stringify(old)), {
    key: progressKey,
    old: migrated.book,
  });
  await desktop.close();
  desktop = await electron.launch(options);
  page = await desktop.firstWindow();
  await page.getByTestId('word-node').first().waitFor({ timeout: 60000 });
  assert.equal(
    await page.getByRole('button', { name: '显示读音', exact: true }).getAttribute('aria-pressed'),
    'false',
  );
  await page.getByRole('button', { name: '设置', exact: true }).click();
  assert.equal(
    await page.getByRole('switch', { name: '自动折叠', exact: true }).isChecked(),
    false,
  );
  assert.equal(
    await page.getByRole('spinbutton', { name: '自动折叠保留汉字数' }).inputValue(),
    '1',
  );
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
  await page.waitForFunction((key) => localStorage.getItem(key) === null, progressKey);
  const restored = await readStudyStorage(page);
  assert.deepEqual(restored.book.quiz[JSON.stringify(['0', 0])], Object.values(legacyQuiz)[0]);
  assert.equal(restored.book.quiz[JSON.stringify(['1', 0])].correct, 1);
  const reopened = await openStudyBook(page, 2, 3);
  await expect(reopened.practice.locator('.quiz-sentence')).toContainText('本');
  await writeFile(
    'output/app/desktop-check.json',
    JSON.stringify(
      {
        ...versions,
        runtime: 'local islands:// protocol',
        errors,
        passed: [
          'context isolation',
          'offline vocabulary',
          'offline Shikken practice and local CSV practice',
          'kana annotations in the packaged N5 matching exercise',
          'legacy localStorage study progress migration and study resumption after restarting',
          'two-hop expansion',
          'reading and automatic speech are enabled by default in one toolbar group',
          'automatic folding is configurable in settings and defaults to two recent characters',
          'local PDF',
          'restore expanded exploration after reload',
          'native clipboard from cards and details',
          'allowlisted dictionary opener',
          'remove kanji branch and detached descendants, then undo',
          '160-word network expansion, limit, folding, unfolding and reload',
          'rapid drag and release keeps the network visible',
        ],
      },
      null,
      2,
    ),
  );
  console.log('Desktop smoke test passed:', versions);
} catch (error) {
  if (page && !page.isClosed()) {
    await mkdir('output/app', { recursive: true });
    await page
      .screenshot({ path: 'output/app/desktop-failure.png', timeout: 5000 })
      .catch(() => {});
  }
  throw error;
} finally {
  await desktop?.close();
  await rm(profile, { recursive: true, force: true });
}
