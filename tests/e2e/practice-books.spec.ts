import { expect, test } from '@playwright/test';

test('practices the live notebook from the library and syncs removal and undo', async ({
  page,
}) => {
  await page.goto('/');
  const open = page.getByRole('button', { name: '词本练习', exact: true });
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const choose = library.getByLabel('选择词本');
  const start = library.getByRole('button', { name: '开始练习' });
  await open.click();
  await choose.selectOption({ label: '我的生词本 · 0 条' });
  await expect(library.getByText(/还没有生词/)).toBeVisible();
  await expect(start).toHaveCount(0);
  await expect(library.getByRole('button', { name: '删除此词本' })).toHaveCount(0);
  await library.getByRole('button', { name: '关闭词本练习' }).click();
  await page.getByRole('button', { name: '加入生词本', exact: true }).click();
  await expect(page.getByRole('button', { name: '生词本 · 1', exact: true })).toBeVisible();
  await page.reload();
  await open.click();
  await expect(choose.locator('option:checked')).toHaveText('我的生词本 · 1 条');
  await start.click();
  const practice = page.getByRole('dialog', { name: '我的生词本', exact: true });
  await expect(practice.getByRole('button', { name: '朗读発表' })).toBeVisible();
  const remove = practice.getByRole('button', { name: '移出生词本' });
  await remove.click();
  await expect(practice.getByText('本轮练习完成')).toBeVisible();
  await practice.getByRole('button', { name: '撤回移除' }).click();
  await expect(practice.getByRole('button', { name: '朗读発表' })).toBeVisible();
  await remove.click();
  await practice.getByRole('button', { name: '返回词本选择' }).click();
  await expect(choose.locator('option:checked')).toHaveText('我的生词本 · 0 条');
  await expect(start).toHaveCount(0);
  await choose.selectOption('shikken-n2');
  await expect(start).toBeEnabled();
  await library.getByRole('button', { name: '关闭词本练习' }).click();
  await page.reload();
  await page.getByRole('button', { name: '生词本 · 0', exact: true }).click();
  await expect(page.getByText(/生词本还是空的/)).toBeVisible();
});

test('adjusts the daily goal while keeping completed words and automatically resuming', async ({
  page,
}, testInfo) => {
  await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
  await page.goto('/');
  const open = page.getByRole('button', { name: '词本练习', exact: true });
  await open.click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  await expect(library.getByLabel('练习分组')).toHaveCount(0);
  const goal = library.getByRole('spinbutton', { name: '每日词量' });
  await expect(goal).toHaveValue('20');
  await goal.fill('3');
  await expect(library.getByText('已完成 0 / 3 词 · 待学 3 词')).toBeVisible();
  await library.getByRole('button', { name: '开始练习' }).click();

  const practice = page.getByRole('dialog', { name: 'N2 核心词汇', exact: true });
  const card = practice.locator('.practice-word');
  const first = (await card.getAttribute('aria-label'))!.replace('朗读', '');
  await expect(practice.getByRole('button', { name: '下一个', exact: true })).toHaveAttribute(
    'aria-keyshortcuts',
    'ArrowRight F',
  );
  const helpButton = practice.getByRole('button', { name: '快捷键', exact: true });
  await helpButton.click();
  const help = page.getByRole('dialog', { name: '练习快捷键', exact: true });
  await expect(help.locator('kbd')).toHaveText(['A', 'S', 'D', '→ / F', '←', 'G', 'Esc']);
  await page.keyboard.press('f');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(helpButton).toBeFocused();
  await expect(practice.getByText('1 / 3', { exact: true })).toBeVisible();
  await page.keyboard.press('g');
  await help.screenshot({ path: testInfo.outputPath('shortcut-guide.png') });
  await page.keyboard.press('g');
  await page.keyboard.press('a');
  await page.keyboard.press('s');
  await expect(practice.locator('.practice-kana')).toBeVisible();
  await expect(practice.locator('.practice-meaning')).toBeVisible();
  await page.keyboard.press('Control+f');
  await expect(practice.getByText('1 / 3', { exact: true })).toBeVisible();
  await page.keyboard.down('f');
  await page.keyboard.down('f');
  await page.keyboard.up('f');
  await expect(practice.getByText('2 / 3', { exact: true })).toBeVisible();
  await expect(practice.locator('.practice-kana, .practice-meaning')).toHaveCount(0);
  const second = await card.getAttribute('aria-label');
  await practice.getByRole('button', { name: '查看词本进度' }).click();
  await practice.getByRole('button', { name: '已背 1', exact: true }).click();
  await expect(practice.getByRole('list', { name: '已背单词' })).toContainText(first);
  await practice.screenshot({ path: testInfo.outputPath('study-progress.png') });
  await practice.getByRole('button', { name: '退出练习' }).click();
  await expect(library.getByRole('searchbox', { name: '搜索进度中的单词' })).toHaveCount(0);

  await goal.fill('1');
  await expect(library.getByText('已完成 1 / 1 词')).toBeVisible();
  await expect(library.getByRole('button', { name: '复习词汇' })).toBeVisible();
  await goal.fill('5');
  await expect(library.getByText('已完成 1 / 5 词 · 待学 4 词')).toBeVisible();

  await page.reload();
  await open.click();
  await expect(goal).toHaveValue('5');
  await library.getByRole('button', { name: '继续上次练习' }).click();
  await expect(practice.getByText('2 / 5', { exact: true })).toBeVisible();
  await expect(card).toHaveAttribute('aria-label', second!);
  await practice.getByRole('button', { name: '退出练习' }).click();

  await page.clock.setFixedTime(new Date('2026-12-08T03:00:00Z'));
  await page.reload();
  await open.click();
  await expect(library.getByText('已完成 0 / 5 词 · 待学 5 词')).toBeVisible();
  await library.getByRole('button', { name: '开始练习' }).click();
  await expect(card).toHaveAttribute('aria-label', second!);
  await practice.getByRole('button', { name: '查看词本进度' }).click();
  await practice.getByRole('button', { name: '已背 1', exact: true }).click();
  await expect(practice.getByRole('list', { name: '已背单词' })).toContainText(first);
});

test('offers all levels, keeps alternate readings and uses the original English when the sense differs', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  await page.goto('/');
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const choose = library.getByLabel('选择词本');
  const start = library.getByRole('button', { name: '开始练习' });
  for (const level of ['N5', 'N4', 'N3', 'N2', 'N1']) {
    await choose.selectOption(`shikken-${level.toLowerCase()}`);
    await expect(library.getByRole('button', { name: '删除此词本' })).toHaveCount(0);
    await start.click();
    const cards = page.getByRole('dialog', { name: `${level} 核心词汇`, exact: true });
    await cards.getByText('词表来源', { exact: true }).click();
    await expect(cards.getByRole('link', { name: `Shikken ${level} 词表` })).toHaveAttribute(
      'href',
      `https://shikken.app/en/jlpt-${level.toLowerCase()}-vocabulary-list/`,
    );
    await cards.getByRole('button', { name: '退出练习' }).click();
  }

  await choose.selectOption('shikken-n5');
  await start.click();
  const practice = page.getByRole('dialog', { name: 'N5 核心词汇', exact: true });
  await page.keyboard.press('s');
  await expect(practice.locator('.practice-meaning')).toContainText('做');
  await page.keyboard.press('f');
  await expect(practice.getByText('2 / 20', { exact: true })).toBeVisible();
  await page.keyboard.press('f');
  await expect(practice.getByText('3 / 20', { exact: true })).toBeVisible();
  await page.keyboard.press('a');
  await expect(practice.locator('.practice-kana')).toContainText('わたくし');
  await practice.getByRole('button', { name: '从本词本移除' }).click();
  await expect(practice.getByRole('button', { name: '撤回移除' })).toBeVisible();
  await expect(practice.getByRole('button', { name: '朗读私' })).toBeFocused();
  await page.keyboard.press('a');
  await expect(practice.locator('.practice-kana')).toContainText('わたし');
  await page.keyboard.press('Escape');
  await expect(choose.locator('option:checked')).toHaveText('N5 核心词汇 · 676 条');

  await choose.selectOption('shikken-n1');
  await expect(choose.locator('option:checked')).toHaveText('N1 核心词汇 · 3,043 条');
  await expect(library.getByText('已完成 0 / 20 词 · 待学 20 词')).toBeVisible();
  await choose.selectOption('shikken-n5');
  await expect(library.getByText('已完成 2 / 20 词 · 待学 18 词')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  await choose.selectOption('shikken-n5');
  await expect(choose.locator('option:checked')).toHaveText('N5 核心词汇 · 676 条');
  await library.getByRole('button', { name: '关闭词本练习' }).click();
  await page.evaluate(() => localStorage.setItem('kanji-islands.practice-group.shikken-n5', '22'));
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  await choose.selectOption('shikken-n5');
  await library.getByRole('button', { name: '继续上次练习' }).click();
  for (let position = 4; position <= 8; position++) {
    await practice.getByRole('button', { name: '下一个', exact: true }).click();
    await expect(practice.getByText(`${position} / 20`, { exact: true })).toBeVisible();
  }
  await expect(practice.getByRole('button', { name: '朗读いくら' })).toBeVisible();
  await practice.getByRole('button', { name: '显示释义' }).click();
  await expect(practice.locator('.practice-meaning')).toHaveText('how much');
});

test('upgrades existing CSV books and isolates removals by book', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('kanji-islands-practice-books', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('books', { keyPath: 'id' });
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('books', 'readwrite');
          const shared = { word: '紅葉', reading: 'こうよう' };
          tx.objectStore('books').add({
            id: 'legacy-a',
            name: '词本甲',
            cards: [
              { word: '紅葉', reading: 'もみじ' },
              ...Array.from({ length: 19 }, (_, i) => ({ word: `練習${i}` })),
              shared,
            ],
          });
          tx.objectStore('books').add({ id: 'legacy-b', name: '词本乙', cards: [shared] });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  const open = page.getByRole('button', { name: '词本练习', exact: true });
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const choose = library.getByLabel('选择词本');
  const start = library.getByRole('button', { name: '开始练习' });
  await page.evaluate(() => localStorage.setItem('kanji-islands.practice-group.legacy-a', '1'));
  await open.click();
  await choose.selectOption('legacy-a');
  await start.click();
  const a = page.getByRole('dialog', { name: '词本甲', exact: true });
  await a.getByRole('button', { name: '从本词本移除' }).click();
  await a.getByRole('button', { name: '退出练习' }).click();
  await page.reload();
  await open.click();
  await choose.selectOption({ label: '词本甲 · 20 条' });
  await start.click();
  await expect(a.getByText('1 / 20', { exact: true })).toBeVisible();
  await a.getByRole('button', { name: '显示假名' }).click();
  await expect(a.locator('.practice-kana')).toContainText('もみじ');
  await a.getByRole('button', { name: '退出练习' }).click();
  await choose.selectOption({ label: '词本乙 · 1 条' });
  await start.click();
  const b = page.getByRole('dialog', { name: '词本乙', exact: true });
  await expect(b.getByRole('button', { name: '朗读紅葉' })).toBeVisible();
  await b.getByRole('button', { name: '从本词本移除' }).click();
  await b.getByRole('button', { name: '撤回移除' }).click();
  await expect(b.getByRole('button', { name: '朗读紅葉' })).toBeVisible();
  await b.getByRole('button', { name: '从本词本移除' }).click();
  await b.getByRole('button', { name: '返回词本选择' }).click();
  await expect(start).toHaveCount(0);
  await library.getByRole('button', { name: '恢复全部 1 条词汇' }).click();
  await expect(choose.locator('option:checked')).toHaveText('词本乙 · 1 条');
  await expect(choose.locator('option[value="legacy-a"]')).toHaveText('词本甲 · 20 条');
  await expect(start).toBeEnabled();
});

test('imports an independent book, practices offline words and deletes only the selected book', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const open = page.getByRole('button', { name: '词本练习', exact: true });
  await open.click();
  const library = page.getByRole('dialog', { name: '词本练习', exact: true });
  const file = library.getByLabel('选择练习词本文件');
  const choose = library.getByLabel('选择词本');
  const download = page.waitForEvent('download');
  await library.getByRole('link', { name: '下载示例' }).click();
  expect((await download).suggestedFilename()).toBe('练习词本示例.csv');
  await expect(choose).toBeEnabled();
  await file.setInputFiles({
    name: '错误.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('word,reading\n春,はる\n,あき'),
  });
  await expect(library.getByRole('alert')).toContainText('第 2 条词汇缺少单词');
  const core = choose.locator('optgroup[label="N5–N1 核心词库"]');
  const custom = choose.locator('optgroup[label="自定义词本"]');
  await expect(core.locator('option')).toHaveText([
    'N5 核心词汇 · 677 条',
    'N4 核心词汇 · 632 条',
    'N3 核心词汇 · 1,652 条',
    'N2 核心词汇 · 1,739 条',
    'N1 核心词汇 · 3,043 条',
  ]);
  await expect(custom.locator('option')).toHaveText(['我的生词本 · 0 条']);
  const csv = {
    name: '我的听写.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('\uFEFFword,reading,meaning\r\n漢字島ノート,かんじじまのーと,"练习, 示例"'),
  };
  await file.setInputFiles(csv);
  await expect(choose.locator('option:checked')).toHaveText('我的听写 · 1 条');
  await expect(custom.locator('option')).toHaveText(['我的生词本 · 0 条', '我的听写 · 1 条']);
  await library.screenshot({ path: testInfo.outputPath('import-mobile.png') });
  await library.getByRole('button', { name: '开始练习' }).click();
  const practice = page.getByRole('dialog', { name: '我的听写', exact: true });
  await expect(practice.getByRole('button', { name: '朗读漢字島ノート' })).toBeVisible();
  const cardReading = practice
    .getByRole('region', { name: '当前单词' })
    .getByText('かんじじまのーと');
  await expect(cardReading).toHaveCount(0);
  await practice.getByRole('button', { name: '显示假名' }).click();
  await expect(cardReading).toBeVisible();
  await practice.getByRole('button', { name: '显示释义' }).click();
  await expect(practice.getByText('练习, 示例')).toBeVisible();
  await practice.getByRole('button', { name: '完成练习' }).click();
  await practice.getByRole('button', { name: '返回词本选择' }).click();
  await page.reload();
  await open.click();
  await choose.selectOption({ label: '我的听写 · 1 条' });
  await file.setInputFiles(csv);
  await expect(choose.locator('option:checked')).toHaveText('我的听写（2） · 1 条');
  await library.getByRole('button', { name: '删除此词本' }).click();
  await library.getByRole('button', { name: '确认删除' }).click();
  await expect(choose.locator('option')).toHaveCount(7);
  await expect(choose.getByRole('option', { name: '我的听写 · 1 条' })).toHaveCount(1);
  await library.getByRole('button', { name: '关闭词本练习' }).click();
  await expect(page.getByRole('button', { name: '生词本 · 0' })).toBeVisible();
});
