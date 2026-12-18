import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}
async function open(page: Page, day = 7) {
  await page.clock.setFixedTime(new Date('2026-12-0' + day + 'T03:00:00Z'));
  await page.goto('/');
  await button(page, '词本练习').click();
  await expect(page.getByLabel('每日词量')).toBeEnabled();
}
test('repeats forgotten cards and restores the next day’s queue independently of new words', async ({
  page,
}, info) => {
  const keyErrors: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('same key')) keyErrors.push(message.text());
  });
  await open(page);
  await page.getByLabel('每日词量').fill('2');
  await expect(page.getByText('已完成 0 / 2 词 · 待学 2 词')).toBeVisible();
  await button(page, '开始练习').click();
  await expect(button(page, '朗读揚げる')).toBeVisible();
  await button(page, '忘记了').click();
  await expect(button(page, '朗读挙げる')).toBeVisible();
  await page.keyboard.press('4');
  await expect(button(page, '朗读揚げる')).toBeVisible();
  await button(page, '有点难').click();
  await button(page, '返回词本选择').click();
  await expect(page.getByText('已完成 2 / 2 词')).toBeVisible();
  await button(page, '关闭词本练习').click();
  await button(page, '设置').click();
  const download = page.waitForEvent('download');
  await button(page, '导出学习备份').click();
  const path = await (await download).path();
  await page.getByLabel('选择学习备份文件').setInputFiles({
    name: 'review.json',
    mimeType: 'application/json',
    buffer: await readFile(path),
  });
  await page.clock.setFixedTime(new Date('2026-12-08T03:00:00Z'));
  await Promise.all([
    page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
    button(page, '确认覆盖并恢复').click(),
  ]);
  await button(page, '词本练习').click();
  await button(page, '复习到期词 · 1').click();
  await expect(button(page, '朗读揚げる')).toBeVisible();
  await button(page, '记得').click();
  await button(page, '返回词本选择').click();
  await expect(page.getByText('已完成 0 / 2 词 · 待学 2 词')).toBeVisible();
  await expect(page.getByText(/待复习 0 词/)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 740 });
  await button(page, '查看学习统计').click();
  await expect(page.getByText(/新词 0 · 卡片 1 次（复习 1 次）/)).toBeVisible();
  await button(page, '2026-12-7 已学习').click();
  await expect(page.getByText(/新词 2 · 卡片 3 次（复习 1 次）/)).toBeVisible();
  await button(page, '全部词本').click();
  await expect(button(page, '仅看本词本')).toBeVisible();
  await page.locator('.learning-stats').screenshot({ path: info.outputPath('stats.png') });
  await button(page, '开始练习').click();
  await button(page, '很简单').click();
  await button(page, '退出练习').click();
  await button(page, '2026-12-8 已学习').click();
  await expect(page.getByText(/新词 1 · 卡片 2 次（复习 1 次）/)).toBeVisible();
  await button(page, '上个月').click();
  await expect(page.getByText('2026 年 11 月 · 学习 0 天')).toBeVisible();
  expect(keyErrors).toEqual([]);
});
test('mixes lessons, tracks mastery by lesson and returns from the scoped word network', async ({
  page,
}, info) => {
  await open(page);
  await button(page, '标日按课练习').click();
  const volume = page.getByLabel('教材分册');
  const levels: [string, number][] = [
    ['初级', 24],
    ['中级', 16],
  ];
  if (existsSync('data/biaori/标日高级上下册-合并总词汇表.md')) levels.push(['高级', 12]);
  await expect(volume.locator('option')).toHaveCount(levels.length * 2);
  for (const [v, n] of levels) {
    for (const half of ['上册', '下册']) {
      await volume.selectOption(v + half);
      await expect(page.locator('.lesson-grid button')).toHaveCount(n);
    }
  }
  await volume.selectOption('初级上册');
  await button(page, '初级第2课').click();
  await expect(page.getByText('已选 2 课')).toBeVisible();
  await button(page, '整课复习').click();
  await button(page, '记得').click();
  await button(page, '有点难').click();
  await button(page, '退出练习').click();
  await expect(button(page, '初级第1课').locator('small')).toHaveText(/^1 \/ /);
  await expect(button(page, '初级第2课').locator('small')).toHaveText(/^0 \/ /);
  await page.locator('.library-dialog').screenshot({ path: info.outputPath('lesson.png') });
  await button(page, '探索所选课词网').click();
  await expect(page.getByText('标日 · 2课 ×')).toBeVisible();
  await button(page, '词本练习').click();
  await expect(page.getByText('已选 2 课')).toBeVisible();
  await button(page, '关闭词本练习').click();
  const link = page.getByRole('button', { name: /练习初级第[12]课/ }).first();
  const name = (await link.innerText()).slice(2);
  await link.click();
  await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('已选 1 课')).toBeVisible();
});
test('imports a new bank, grades it and shows weaknesses and outstanding mistakes', async ({
  page,
}) => {
  await open(page);
  await page.getByLabel('选择练习词本文件').setInputFiles('public/shikken-n2-quiz.json');
  const selector = page.getByLabel('选择词本');
  await expect(selector.locator('option:checked')).toContainText('Shikken N2 全词题库');
  const id = await selector.inputValue();
  await page.getByLabel('每日词量').fill('1');
  await expect(page.getByText('已完成 0 / 1 词 · 待学 1 词')).toBeVisible();
  await button(page, '开始练习').click();
  await page.getByText('语境练习', { exact: true }).click();
  await page.getByLabel('练习题型').selectOption('fill');
  await page.getByRole('textbox', { name: '答案' }).fill('失敗');
  await button(page, '提交答案').click();
  await expect(page.getByText('再看一下答案')).toBeVisible();
  await button(page, '退出练习').click();
  await button(page, '查看学习统计').click();
  await expect(page.getByText('搭配填空 · 0%（错 1 / 1 题）')).toBeVisible();
  await expect(page.getByText('0% · 0/1')).toBeVisible();
  await open(page, 8);
  await selector.selectOption(id);
  await expect(page.getByText('待复习 1 词 · 昨日错题 1 道')).toBeVisible();
});
