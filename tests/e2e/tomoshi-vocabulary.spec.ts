import { expect, test } from '@playwright/test';

test('shows Wiktionary antonyms and opens their dictionary entries', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: '输入起始词' });
  await search.fill('高い');
  await search.press('Enter');

  const details = page.getByRole('complementary', { name: '词汇详情' });
  const relations = details.getByRole('region', { name: '近反义词', exact: true });
  await expect(details.getByRole('button', { name: '近反义词', exact: true })).toHaveCount(0);
  await expect(details.getByRole('link', { name: 'Jisho 词典' })).toHaveCount(0);
  await expect(relations).toBeVisible();
  await expect(relations.locator('summary').filter({ hasText: '近义词' })).toHaveCount(0);
  const sourceButton = relations.getByRole('button', { name: '近反义词来源' });
  const sourcePopover = relations.getByRole('dialog', { name: '近反义词来源' });
  const sourceLink = sourcePopover.getByRole('link', { name: '日语 Wiktionary' });
  const sourceLabel = sourcePopover.getByText('来源', { exact: true });
  await expect(sourceButton).toHaveText('');
  await expect(sourceLabel).toBeHidden();
  await expect(sourceLink).toBeHidden();
  await sourceButton.press('Enter');
  await expect(sourceLink).toBeVisible();
  await expect(sourceLink).toHaveAttribute(
    'href',
    'https://ja.wiktionary.org/wiki/%E3%81%9F%E3%81%8B%E3%81%84?oldid=2421939',
  );
  await page.keyboard.press('Tab');
  await expect(sourceLink).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sourcePopover).toBeHidden();
  await sourceButton.hover();
  await expect(sourceLabel).toBeVisible();
  await expect(sourceLink).toBeVisible();
  await sourceLink.hover();
  await expect(sourceLink).toBeVisible();
  await relations.getByRole('heading', { name: '近反义词', exact: true }).hover();
  await expect(sourcePopover).toBeHidden();
  const antonyms = relations.locator('details').filter({ hasText: '反义词' });
  await expect(antonyms.locator('summary')).toContainText('低い、安い');
  await expect(antonyms.getByRole('button', { name: '安い' })).toBeHidden();
  await antonyms.locator('summary').press('Enter');
  await expect(antonyms.getByRole('button', { name: '低い' })).toBeVisible();
  await expect(antonyms.getByRole('listitem').filter({ hasText: '安い' })).toContainText('价格');

  await details.getByRole('button', { name: '隐藏释义' }).click();
  await expect(relations).toBeHidden();
  await details.getByRole('button', { name: '揭晓释义' }).click();
  await antonyms.locator('summary').click();
  await antonyms.getByRole('button', { name: '安い', exact: true }).click();
  await expect(details.getByRole('heading', { name: '安い', exact: true })).toBeFocused();
  await expect(details.getByLabel('平假名读音')).toContainText('やすい');
  await expect(relations.locator('summary').filter({ hasText: '近义词' })).toContainText('廉価');
  await page.getByRole('button', { name: '撤回上一步' }).click();
  await expect(details.getByRole('heading', { name: '高い', exact: true })).toBeVisible();
});

test('opens verified kana relations without guessing ambiguous spellings', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: '输入起始词' });
  await search.fill('低い');
  await search.press('Enter');

  const details = page.getByRole('complementary', { name: '词汇详情' });
  const relations = details.getByRole('region', { name: '近反义词', exact: true });
  await relations.locator('summary').filter({ hasText: '反义词' }).click();
  await relations.getByRole('button', { name: 'たかい', exact: true }).click();
  await expect(details.getByRole('heading', { name: '高い', exact: true })).toBeFocused();
  await expect(details.getByLabel('平假名读音')).toContainText('たかい');

  await search.fill('冷やす');
  await search.press('Enter');
  await expect(details.getByRole('heading', { name: '冷やす', exact: true })).toBeVisible();
  await relations.locator('summary').filter({ hasText: '近义词' }).click();
  await expect(relations.getByRole('listitem').getByText('さます', { exact: true })).toBeVisible();
  await expect(relations.getByRole('button', { name: 'さます', exact: true })).toHaveCount(0);
});

test('omits relationship sections for words without a matching Wiktionary record', async ({
  page,
}) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: '输入起始词' });
  const details = page.getByRole('complementary', { name: '词汇详情' });
  const relations = details.getByRole('region', { name: '近反义词', exact: true });
  await expect(relations.getByRole('button', { name: '近反义词来源' })).toBeVisible();
  await search.fill('生成');
  const response = page.waitForResponse((item) => item.url().includes('/word-relations/'));
  await search.press('Enter');
  expect((await response).ok()).toBe(true);
  await expect(details.getByRole('heading', { name: '生成', exact: true })).toBeVisible();
  await expect(relations).toHaveCount(0);
});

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

test('shares the two senses of 平均 while preserving both readings and the verified lesson', async ({
  page,
}) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: '输入起始词' });
  await search.fill('平均');
  await search.press('Enter');
  const details = page.getByRole('complementary', { name: '词汇详情' });
  for (const reading of ['へいきん', 'へいぎん']) {
    await expect(
      details.getByRole('button', { name: '朗读' + reading, exact: true }),
    ).toBeVisible();
  }
  await expect(details.locator('.entry-meanings')).toHaveCount(1);
  await expect(details.locator('.variant-label')).toHaveText([
    'へいきん · 标日中级16※',
    'へいぎん',
  ]);
  await expect(details.locator('.chinese-gloss')).toHaveText([
    '平均；平均值；均值',
    '平衡；均衡；均势',
  ]);
  await expect(details.locator('.english-gloss')).toHaveText([
    'average; mean',
    'balance; equilibrium',
  ]);
});
