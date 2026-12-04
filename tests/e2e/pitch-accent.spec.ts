import { expect, test } from '@playwright/test';

test('shows inline pitch numbers per reading and only reveals them on demand in practice', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  const readings = page.getByLabel('平假名读音', { exact: true });
  await expect(readings).toHaveText('はっぴょう 0');
  const flatAccent = readings.getByRole('img', { name: '音调 0，平板型' });
  await expect(flatAccent).toBeVisible();
  await expect(flatAccent).toHaveCSS('font-size', '15px');
  await expect(flatAccent).toHaveCSS('font-weight', '600');
  expect((await flatAccent.boundingBox())!.width).toBeGreaterThanOrEqual(22);
  await page.getByRole('button', { name: '选中自动朗读', exact: true }).click();
  const search = page.getByRole('combobox', { name: '输入起始词' });
  const start = page.getByRole('button', { name: '开始探索' });
  await search.fill('抱く');
  await start.click();
  await expect(readings).toHaveText('いだく 2 / だく 0 / うだく');
  const numbers = readings.getByRole('img');
  await expect(numbers).toHaveText(['2', '0']);
  const detail = page.getByRole('complementary', { name: '词汇详情' });
  await detail
    .locator('.selected-word-block')
    .screenshot({ path: testInfo.outputPath('pitch-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(readings.getByRole('img', { name: '音调 2，第 2 拍后降调' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await detail
    .locator('.selected-word-block')
    .screenshot({ path: testInfo.outputPath('pitch-mobile.png') });

  await search.fill('緑化');
  await start.click();
  await expect(readings).toHaveText('りょっか / りょくか');
  await expect(readings.getByRole('img')).toHaveCount(0);

  await search.fill('橋');
  await start.click();
  await page.getByRole('button', { name: '加入生词本', exact: true }).click();
  await page.getByRole('button', { name: '词本练习', exact: true }).click();
  await page.getByRole('button', { name: '开始练习' }).click();
  const practice = page.getByRole('dialog', { name: '我的生词本' });
  const accent = practice.getByRole('img', { name: '音调 2，第 2 拍后降调' });
  await expect(accent).toHaveCount(0);
  await practice.getByRole('button', { name: '显示假名' }).click();
  await expect(accent).toBeVisible();
  await expect(practice.locator('.practice-kana .pitch-reading')).toHaveText('はし 2');
  expect((await accent.boundingBox())!.width).toBeGreaterThanOrEqual(28);
  await practice
    .getByRole('region', { name: '当前单词' })
    .screenshot({ path: testInfo.outputPath('pitch-practice.png') });
});
