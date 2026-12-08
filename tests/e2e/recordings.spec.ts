import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const originalPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = async function () {
      this.muted = true;
      this.addEventListener(
        'ended',
        () => {
          document.documentElement.dataset.recordingEnds = String(
            Number(document.documentElement.dataset.recordingEnds ?? 0) + 1,
          );
        },
        { once: true },
      );
      await originalPlay.call(this);
    };
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(public text: string) {}
      },
    });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [{ name: 'Japanese', lang: 'ja-JP', localService: true }],
        addEventListener() {},
        removeEventListener() {},
        cancel() {},
        speak(utterance: SpeechSynthesisUtterance) {
          document.documentElement.dataset.synthesized = utterance.text;
        },
      },
    });
  });
});

test('decodes a bundled recording when selecting, reading and practicing a word', async ({
  page,
}) => {
  await page.goto('/');
  const state = page.locator('html');
  await page.getByRole('combobox', { name: '输入起始词' }).fill('学校');
  const delivered = page.waitForResponse(/\/recordings\/[a-f0-9]{32}\.opus$/);
  await page.getByRole('button', { name: '开始探索' }).click();
  expect((await delivered).ok()).toBe(true);
  await expect(state).toHaveAttribute('data-recording-ends', '1');
  const speak = page.getByRole('button', { name: '朗读がっこう', exact: true });
  await expect(speak).toHaveAttribute('title', '播放真人录音 · Kanji alive');
  await speak.click();
  await expect(state).toHaveAttribute('data-recording-ends', '2');
  await page.getByRole('button', { name: '加入生词本', exact: true }).click();
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  await page.getByRole('button', { name: '开始练习' }).click();
  await page.getByRole('button', { name: '朗读学校', exact: true }).press('d');
  await expect(state).toHaveAttribute('data-recording-ends', '3');
  await expect(state).not.toHaveAttribute('data-synthesized', /.+/);
});

test('only matches the same spelling and reading and falls back if its recording fails', async ({
  page,
  request,
}) => {
  const { clips } = await (await request.get('/recordings/index.json')).json();
  const bridge = clips['橋\tはし'];
  const edge = clips['端\tはし'];
  expect(bridge).toMatch(/^[a-f0-9]{32}$/);
  expect(edge).toMatch(/^[a-f0-9]{32}$/);
  expect(bridge).not.toBe(edge);
  await page.route(`**/recordings/${bridge}.opus`, (route) => route.fulfill({ status: 404 }));
  await page.goto('/');
  const state = page.locator('html');
  await page.getByRole('button', { name: '选中自动朗读', exact: true }).click();
  await page.getByRole('combobox', { name: '输入起始词' }).fill('橋');
  await page.getByRole('button', { name: '开始探索' }).click();
  const delivered = page.waitForResponse(`**/recordings/${bridge}.opus`);
  await page.getByRole('button', { name: '朗读はし', exact: true }).click();
  expect((await delivered).status()).toBe(404);
  await expect(state).toHaveAttribute('data-synthesized', 'はし');
  await expect(state).not.toHaveAttribute('data-recording-ends', /.+/);
});

test('replays the correct reading only after submitting a reading quiz', async ({
  page,
  request,
}, testInfo) => {
  const { clips } = await (await request.get('/recordings/index.json')).json();
  const correctClip = clips['橋\tはし'];
  expect(correctClip).toMatch(/^[a-f0-9]{32}$/);
  const name = '读音练习';
  const book = {
    format: 'kanji-islands-quiz-book',
    version: 1,
    name,
    source: '测试词本',
    cards: [
      {
        word: '橋',
        reading: 'はし',
        meaning: '桥',
        questions: [
          {
            type: 'reading',
            prompt: '选择「橋」的读音。',
            text: '川にかかった橋を渡った。',
            choices: ['はし', 'はち', 'はじ', 'はせ'],
            answer: 'はし',
            explanation: '「橋」表示桥梁。',
          },
        ],
      },
    ],
  };
  await page.goto('/');
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  await library.getByLabel('选择练习词本文件').setInputFiles({
    name: 'reading.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(library.getByLabel('选择词本').locator('option:checked')).toContainText(name);
  await library.getByRole('button', { name: '开始练习' }).click();
  const practice = page.getByRole('dialog', { name, exact: true });
  await practice.getByText('语境练习', { exact: true }).click();
  const playback = practice.getByRole('button', { name: '播放读音', exact: true });
  const sentencePlayback = practice.getByRole('button', { name: '朗读句子', exact: true });
  const state = page.locator('html');
  await expect(practice.getByRole('heading', { name: '读音选择', exact: true })).toBeVisible();
  await expect(practice.getByRole('group', { name: '答案选项' }).getByRole('button')).toHaveCount(
    4,
  );
  await expect(playback).toHaveCount(0);
  await expect(sentencePlayback).toHaveCount(0);
  await expect(practice.locator('.quiz-sentence ruby')).toHaveCount(0);
  await practice.getByRole('button', { name: 'はち', exact: true }).click();
  await expect(playback).toHaveCount(0);
  await practice.getByRole('button', { name: '提交答案' }).click();
  await expect(practice.getByText('再看一下答案', { exact: true })).toBeVisible();
  await expect(practice.locator('.quiz-feedback .quiz-reference')).toHaveText('はし');
  await expect(practice.locator('.quiz-sentence rt').filter({ hasText: /^はし$/ })).toBeVisible();
  await expect(state).not.toHaveAttribute('data-recording-ends', /.+/);
  await expect(playback).toHaveText('');
  await practice.screenshot({ path: testInfo.outputPath('quiz-reading-playback.png') });
  const delivered = page.waitForResponse(`**/recordings/${correctClip}.opus`);
  await playback.click();
  expect((await delivered).ok()).toBe(true);
  await expect(state).toHaveAttribute('data-recording-ends', '1');
  await sentencePlayback.click();
  await expect(state).toHaveAttribute('data-synthesized', '川にかかった橋を渡った。');
  await expect(state).toHaveAttribute('data-recording-ends', '1');

  await practice.getByRole('button', { name: '完成练习' }).click();
  await practice.getByRole('button', { name: '再练一轮' }).click();
  await practice.getByRole('button', { name: 'はし', exact: true }).click();
  await practice.getByRole('button', { name: '提交答案' }).click();
  await expect(practice.getByText('答对了', { exact: true })).toBeVisible();
  await expect(playback).toBeVisible();
});

test('merges legacy clozes and prefers the recording from a single playback button', async ({
  page,
}) => {
  const recorded = {
    text: '予定を＿＿。',
    answers: ['変える', 'かえる'],
    explanation: '予定を変える。',
  };
  const legacy = {
    format: 'kanji-islands-quiz-book',
    version: 1,
    name: '旧搭配词本',
    source: '旧版搭配题',
    cards: [
      {
        word: '変える',
        reading: 'かえる',
        meaning: '改动',
        questions: [
          {
            ...recorded,
            type: 'audio',
            prompt: '听真人录音',
            answers: [...recorded.answers].reverse(),
          },
          { ...recorded, type: 'gloss', prompt: '把安排改动。' },
        ],
      },
      {
        word: '予習',
        reading: 'よしゅう',
        meaning: '预习',
        questions: [
          {
            type: 'audio',
            text: '授業の前に＿＿する。',
            prompt: '听真人录音',
            answers: ['予習', 'よしゅう'],
            explanation: '授業の前に予習する。',
          },
        ],
      },
    ],
  };
  await page.goto('/');
  await page.evaluate(
    (book) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('kanji-islands-practice-books', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('books', { keyPath: 'id' });
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('books', 'readwrite');
          tx.objectStore('books').add({ ...book, id: 'legacy-clozes' });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            reject(tx.error);
          };
        };
      }),
    legacy,
  );
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const selector = library.getByLabel('选择词本');
  await selector.selectOption('legacy-clozes');
  await library.getByRole('button', { name: '开始练习' }).click();
  const practice = page.getByRole('dialog', { name: legacy.name, exact: true });
  await practice.getByText('语境练习', { exact: true }).click();
  const types = practice.getByLabel('练习题型');
  await expect(types.getByRole('option')).toHaveText(['混合练习 · 2 题', '填空题 · 2 题']);
  await types.selectOption('fill');
  const state = page.locator('html');
  await expect(state).not.toHaveAttribute('data-synthesized', /.+/);
  await expect(state).not.toHaveAttribute('data-recording-ends', /.+/);
  for (let index = 0; index < 2; index++) {
    const playback = practice.getByRole('button', { name: '播放读音', exact: true });
    await expect(practice.getByRole('button', { name: /^播放/ })).toHaveCount(1);
    const isRecorded = await practice.getByText('把安排改动。', { exact: true }).isVisible();
    if (isRecorded) {
      await expect(practice.getByText('把安排改动。')).toBeVisible();
      const delivered = page.waitForResponse(/\/recordings\/[a-f0-9]{32}\.opus$/);
      await playback.click();
      const response = await delivered;
      expect(response.ok()).toBe(true);
      await expect(state).toHaveAttribute('data-recording-ends', '1');
      await expect(state).not.toHaveAttribute('data-synthesized', 'かえる');
      await page.route(response.url(), (route) => route.fulfill({ status: 404 }));
      await playback.click();
      await expect(state).toHaveAttribute('data-synthesized', 'かえる');
    } else {
      await expect(
        practice.locator('.quiz-sentence').getByLabel('答案', { exact: true }),
      ).toHaveAccessibleDescription('（预习）');
      await playback.click();
      await expect(state).toHaveAttribute('data-synthesized', 'よしゅう');
    }
    await practice.getByLabel('答案', { exact: true }).fill(isRecorded ? '変える' : '予習');
    await practice.getByRole('button', { name: '提交答案' }).click();
    await expect(practice.getByText('答对了', { exact: true })).toBeVisible();
    await practice.getByRole('button', { name: index ? '完成练习' : '下一题' }).click();
  }
  await expect(practice.getByText('答对 2 / 2 题')).toBeVisible();
  await practice.getByRole('button', { name: '返回词本选择' }).click();
  await library.getByLabel('选择练习词本文件').setInputFiles({
    name: 'legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(legacy)),
  });
  await expect(selector.locator('option:checked')).toHaveText('旧搭配词本（2） · 2 条');
  await library.getByRole('button', { name: '开始练习' }).click();
  const imported = page.getByRole('dialog', { name: '旧搭配词本（2）', exact: true });
  await imported.getByText('语境练习', { exact: true }).click();
  await expect(imported.getByLabel('练习题型').getByRole('option')).toHaveText([
    '混合练习 · 2 题',
    '填空题 · 2 题',
  ]);
});
