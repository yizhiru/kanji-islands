import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { LearningBackup } from '../../src/core/learningBackup';

async function download(page: Page): Promise<LearningBackup> {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出学习备份' }).click();
  const file = await pending;
  return JSON.parse(await readFile(await file.path(), 'utf8'));
}

async function preview(page: Page, backup: unknown) {
  await page.getByLabel('选择学习备份文件').setInputFiles({
    name: 'learning.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
}

test.beforeEach(async ({ page }) => {
  await page.route('**/vocabulary.json', (route) =>
    route.fulfill({
      json: { version: 1, metadata: { entryCount: 0 }, entries: [] },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: '设置', exact: true }).click();
});

test('restores a portable learning snapshot only after confirmation and rolls back failed writes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 680 });
  await page.getByRole('button', { name: '关闭设置' }).click();
  await page.getByRole('combobox', { name: '输入起始词' }).fill('日本語');
  await page.getByRole('button', { name: '开始探索' }).click();
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  const upload = page.getByLabel('选择练习词本文件');
  const selected = page.getByRole('combobox', { name: '选择词本' }).locator('option:checked');
  await expect(page.getByRole('button', { name: '导入词本或题库' })).toBeEnabled();
  await upload.setInputFiles({
    name: '旅途.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('word,reading\n旅行,りょこう\n東京,とうきょう'),
  });
  await expect(selected).toContainText('旅途');
  await page.getByRole('button', { name: '开始练习' }).click();
  await page.getByRole('button', { name: '从本词本移除' }).click();
  await page.getByRole('button', { name: '退出练习' }).click();
  await expect(selected).toContainText('旅途 · 1 条');
  await upload.setInputFiles('tests/fixtures/shikken-n4-quiz-100.json');
  await expect(selected).toContainText('100 条');
  await page.getByRole('button', { name: '关闭词本练习' }).click();
  await page.evaluate(() => {
    localStorage.setItem('kanji-islands.quiz-ruby', 'off');
    localStorage.setItem('kanji-islands.notebook.v1', '["word:東京"]');
    localStorage.setItem('kanji-islands.study-mode.shikken-n5', 'quiz');
    localStorage.setItem(
      'kanji-islands.study-progress.shikken-n5',
      JSON.stringify({
        goal: 7,
        date: '2026-1-1',
        learned: ['書く\tかく'],
        today: ['書く\tかく'],
        cards: ['書く\tかく'],
        quiz: {
          q: {
            type: 'gloss',
            signature: 123,
            correct: 1,
            incorrect: 2,
            last: 'incorrect',
            date: '2026-1-1',
            time: 1,
          },
        },
      }),
    );
  });
  const settings = page.getByRole('button', { name: '设置', exact: true });
  await settings.click();
  const backup = await download(page);
  expect(backup.books).toHaveLength(2);
  expect(backup.removedCards).toHaveLength(1);
  expect(backup.studyProgress[0]).toMatchObject({
    goal: 7,
    mode: 'quiz',
    quiz: { q: { incorrect: 2 } },
  });
  expect(backup.exploration.timeline.present.selected).toBe('word:日本語');
  expect(backup.notebook).toEqual(['word:東京']);
  const empty = {
    ...backup,
    notebook: [],
    books: [],
    studyProgress: [],
    removedCards: [],
    display: { ...backup.display, showReading: false },
  };
  await preview(page, empty);
  const confirm = page.getByRole('button', { name: '确认覆盖并恢复' });
  await expect(confirm).toBeInViewport();
  await expect(page.getByRole('group', { name: '核对学习备份' })).toBeFocused();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await preview(page, empty);
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'kanji-islands.display-settings.v1') {
        Storage.prototype.setItem = original;
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      original.call(this, key, value);
    };
  });
  await confirm.click();
  await expect(page.getByRole('alert')).toContainText('恢复失败');
  await expect(page.getByRole('alert')).toBeInViewport();
  expect(await download(page)).toEqual({ ...backup, createdAt: expect.any(String) });
  await confirm.click();
  await settings.click();
  expect(await download(page)).toEqual({ ...empty, createdAt: expect.any(String) });
  await page.evaluate(() => {
    localStorage.setItem('unrelated', 'keep');
    localStorage.setItem('kanji-islands.quiz-ruby', 'on');
  });
  await preview(page, backup);
  await confirm.click();
  await expect(page.getByRole('button', { name: '生词本 · 1' })).toBeVisible();
  await settings.click();
  expect(await download(page)).toEqual({ ...backup, createdAt: expect.any(String) });
  expect(await page.evaluate(() => localStorage.getItem('unrelated'))).toBe('keep');
});

test('rejects malformed, incompatible and inconsistent backups before writing', async ({
  page,
}) => {
  const backup = await download(page);
  for (const invalid of [
    { format: 'kanji-islands-notebook', version: 1, words: [] },
    { ...backup, version: 2 },
    { ...backup, notebook: [123] },
    { ...backup, studyProgress: [{ bookId: 'notebook', goal: 0 }] },
    { ...backup, removedCards: [{ bookId: 'gone', key: '0' }] },
    {
      ...backup,
      books: [
        {
          id: 'b',
          name: '坏题库',
          source: '测试',
          cards: [{ word: '犬', reading: 'いぬ', questions: [{}] }],
        },
      ],
    },
  ]) {
    await preview(page, invalid);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('button', { name: '确认覆盖并恢复' })).toHaveCount(0);
  }
  expect(await download(page)).toEqual({ ...backup, createdAt: expect.any(String) });
});
