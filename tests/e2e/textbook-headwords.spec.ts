import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';

test('merges advanced textbook occurrences under their dictionary headwords', async ({ page }) => {
  test.skip(
    !existsSync('data/biaori/标日高级上下册-合并总词汇表.md'),
    'Requires both advanced volumes',
  );
  await page.goto('/');
  await page.getByRole('button', { name: '标日', exact: true }).click();
  const search = page.getByRole('combobox', { name: '输入起始词' });
  const details = page.getByRole('complementary', { name: '词汇详情' });
  const references = details.locator('.word-references > span');

  await search.fill('ジェットコースター');
  await search.press('Enter');
  await expect(details.getByRole('heading', { name: 'ジェットコースター' })).toBeVisible();
  await expect(references).toContainText('标日高级1※、22');

  await search.fill('会話');
  await search.press('Enter');
  await expect(details.getByRole('heading', { name: '会話', exact: true })).toBeVisible();
  await expect(references).toContainText('标日中级7▼；标日高级1※');

  await search.fill('横断する');
  await search.press('Enter');
  await expect(details.getByRole('heading', { name: '横断', exact: true })).toBeVisible();
  await expect(references).toContainText('标日高级9▼、11');
  await expect(details.getByRole('region', { name: '标日教材写法' })).toContainText('横断する');

  await search.fill('気取る');
  await search.press('Enter');
  await expect(references).toContainText(/标日高级23、23※|标日高级23※、23/);
  await details.getByRole('button', { name: '教材读音' }).click();
  const readings = details.getByRole('dialog', { name: '读音与课次' });
  await expect(readings.locator('dl > div', { hasText: 'きどる' })).toContainText('标日高级23※');
  await expect(readings.locator('dl > div', { hasText: 'けどる' })).toContainText('标日高级23');
  await expect(readings.locator('dl > div', { hasText: 'けどる' })).not.toContainText(
    '标日高级23※',
  );
});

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
  const index = (
    await matches.getByRole('option').locator(':scope > span').allTextContents()
  ).indexOf('挙げる');
  expect(index).toBeGreaterThanOrEqual(0);
  for (let i = 0; i <= index; i++) await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page.getByRole('heading', { name: '挙げる', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '标日教材写法' })).toContainText('あげる');
});

test('offers common homophones, paginates and respects IME selection', async ({ page }) => {
  await page.goto('/');
  const input = page.getByRole('combobox', { name: '输入起始词' });
  const choices = page.locator('#search-suggestions [role=option]');
  await input.fill('かく');
  await expect(choices).toHaveCount(8);
  await expect(choices.first()).toContainText('書く');
  await input.press('ArrowUp');
  await expect(choices.last()).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: '查看更多结果' }).click();
  await expect(choices).toHaveCount(16);
  await expect(choices.nth(8)).toHaveAttribute('aria-selected', 'true');
  await input.dispatchEvent('compositionstart');
  await input.fill('カエル');
  await expect(choices).toHaveCount(0);
  await input.dispatchEvent('compositionend');
  await expect(choices.filter({ hasText: '帰る' })).toBeVisible();
  await expect(choices.filter({ hasText: '蛙' })).toBeVisible();
  await choices.filter({ hasText: '帰る' }).click();
  await expect(page.getByRole('heading', { name: '帰る', exact: true })).toBeVisible();
});
