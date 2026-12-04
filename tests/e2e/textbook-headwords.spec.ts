import { expect, test } from '@playwright/test';

test('looks up a textbook form by spelling or reading and groups its lessons under the headword', async ({
  page,
}) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: '输入起始词' });
  const details = page.getByRole('complementary', { name: '词汇详情' });
  const forms = details.getByRole('region', { name: '标日教材写法' });

  for (const query of ['歩いて', 'あるいて']) {
    await search.fill(query);
    await search.press('Enter');
    await expect(details.getByRole('heading', { name: '歩く', exact: true })).toBeVisible();
    const matchedForm = forms.locator('dl > div').first();
    await expect(matchedForm).toContainText('歩いて');
    await expect(matchedForm).toContainText('标日初级6※');
    await expect(matchedForm).toContainText('「歩く」的て形');
    await expect(forms.getByText('标日初级14※')).toBeVisible();
  }

  await search.fill('お世話になります');
  await search.press('Enter');
  await expect(details.getByRole('heading', { name: 'お世話になる', exact: true })).toBeVisible();
  await expect(forms.locator('dl > div').filter({ hasText: 'お世話になりました' })).toContainText(
    '标日初级24※',
  );
  await expect(forms.locator('dl > div').first()).toContainText('お世話になります');
  await expect(forms.locator('dl > div').first()).toContainText('标日中级10');
  await expect(forms.locator('dl > div').first()).toContainText('「お世話になる」的礼貌体');
});

test('keeps competing dictionary matches available for explicit selection', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: '输入起始词' });
  await search.fill('あげる');
  await search.press('Enter');

  const matches = page.getByRole('listbox', { name: '词库搜索结果' });
  await expect(matches.getByRole('option')).toHaveCount(3);
  for (const form of ['上げる', '揚げる', '挙げる']) {
    await expect(matches.getByRole('option').filter({ hasText: form })).toContainText('初级8');
  }
  await search.press('ArrowDown');
  await search.press('ArrowDown');
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page.getByRole('heading', { name: '挙げる', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '标日教材写法' })).toContainText('あげる');
});
