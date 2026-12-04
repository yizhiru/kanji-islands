import { expect, test } from '@playwright/test';

test('keeps the default reading and English while presenting Chinese and verified alternate readings', async ({
  page,
}) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: '输入起始词' });
  await search.fill('生成');
  await search.press('Enter');

  const details = page.getByRole('complementary', { name: '词汇详情' });
  await expect(details.getByRole('heading', { name: '生成', exact: true })).toBeVisible();
  await expect(details.getByLabel('平假名读音')).toContainText(/せいせい.*きなり/);
  const meanings = details.locator('.entry-meanings');
  const regular = meanings.filter({ hasText: 'せいせい' });
  const alternate = meanings.filter({ hasText: 'きなり' });
  await expect(regular).toContainText('Jitendex / JMdict');
  await expect(regular.locator('.english-gloss')).toContainText('generation');
  await expect(regular.locator('.chinese-gloss')).toContainText('生成');
  await expect(alternate).toContainText('Tomoshi 补充读音');
  await expect(alternate.locator('.english-gloss')).toHaveText([
    /unbleached cloth/,
    /unbleached; undyed/,
  ]);
});

test('finds a word by its search-only kana without showing the kana as a reading', async ({
  page,
}) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: '输入起始词' });
  await search.fill('あいずち');

  const options = page.getByRole('listbox', { name: '词库搜索结果' });
  await options.getByRole('option').filter({ hasText: '相槌' }).click();

  const details = page.getByRole('complementary', { name: '词汇详情' });
  await expect(details.getByRole('heading', { name: '相槌', exact: true })).toBeVisible();
  await expect(details.getByLabel('平假名读音')).toContainText('あいづち');
  await expect(details.getByLabel('平假名读音')).not.toContainText('あいずち');
  await expect(details.locator('.meaning-language[lang="zh-CN"] .definition-source')).toHaveText(
    'Tomoshi',
  );
  await expect(details.locator('.meaning-language[lang="en"] .definition-source')).toHaveText(
    'Jitendex / JMdict',
  );

  await search.fill('じんちゅう');
  for (const word of ['人柱', '陣中']) {
    await expect(options.getByRole('option').filter({ hasText: word })).toBeVisible();
  }
});
