import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}
test('pins words and hubs, restores named maps and exports the whole visible graph', async ({
  page,
}, info) => {
  await page.goto('/');
  await button(page, '固定词汇発表').click();
  await button(page, '展开汉字発').click();
  await button(page, '固定汉字発').click();
  await expect(page.locator('[data-word=発表]').locator('..')).toHaveAttribute('x', '-56');
  await button(page, '我的词网').click();
  await page.getByLabel('词网名称').fill('我的発表');
  await button(page, '保存词网').click();
  await page.getByLabel('词网名称').fill('第二张');
  await button(page, '保存词网').click();
  await button(page, '关闭我的词网').click();
  await button(page, '重置当前词网').click();
  await page.reload();
  await button(page, '我的词网').click();
  await button(page, '删除词网 第二张').click();
  await button(page, '确认删除').click();
  await button(page, '打开词网 我的発表').click();
  await expect(button(page, '取消固定词汇発表')).toBeVisible();
  await expect(button(page, '取消固定汉字発')).toBeVisible();
  const pending = page.waitForEvent('download');
  await button(page, '导出词网图片').click();
  const file = await pending;
  await file.saveAs(info.outputPath('map.png'));
  const png = await readFile(await file.path());
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16)).toBeGreaterThan(500);
  await button(page, '取消固定词汇発表').click();
  await button(page, '撤回上一步').click();
  await expect(button(page, '取消固定词汇発表')).toBeVisible();
});
test('previews homophones, remembers only committed searches and restores preferences from backup', async ({
  page,
}, info) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: '输入起始词' });
  await search.fill('かえる');
  const option = page.getByRole('option').filter({ hasText: '帰る' }).first();
  await expect(option.locator('.suggestion-meaning')).toBeVisible();
  await option.click();
  await button(page, '设置').click();
  await page.getByRole('combobox', { name: '外观', exact: true }).selectOption('dark');
  await page.getByLabel('界面字号').selectOption('120');
  await page.getByLabel('朗读语速').selectOption('0.75');
  await page.getByText('快捷键说明', { exact: true }).click();
  await expect(page.getByText('聚焦搜索', { exact: false })).toBeVisible();
  const download = page.waitForEvent('download');
  await button(page, '导出学习备份').click();
  const backup = await readFile(await (await download).path());
  await page.getByRole('combobox', { name: '外观', exact: true }).selectOption('light');
  await page
    .getByLabel('选择学习备份文件')
    .setInputFiles({ name: 'settings.json', mimeType: 'application/json', buffer: backup });
  await Promise.all([page.waitForEvent('framenavigated'), button(page, '确认覆盖并恢复').click()]);
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(page.locator('html')).toHaveCSS('font-size', '19.2px');
  await page.screenshot({ path: info.outputPath('dark.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await search.focus();
  await expect(page.getByText('搜索历史', { exact: true })).toBeVisible();
  await expect(page.locator('#search-suggestions [role=option]')).toHaveCount(1);
  await button(page, '清空历史').click();
  await expect(page.locator('#search-suggestions')).toHaveCount(0);
  await button(page, '设置').click();
  await expect(page.getByLabel('朗读语速')).toHaveValue('0.75');
  await page.screenshot({ path: info.outputPath('settings-mobile.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('organizes a selection, filters practice and removes only checked words', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('kanji-islands.notebook.v1'))
      localStorage.setItem('kanji-islands.notebook.v1', '["word:発表","word:学校","word:東京"]');
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const show = button(page, '生词本 · 3');
  await show.click();
  await button(page, '批量整理').click();
  for (const [mode, name] of [
    ['group', '校园'],
    ['add', '读音'],
  ]) {
    await page.getByLabel('选择生词学校').check();
    await page.getByLabel('选择生词発表').check();
    await page.getByLabel('整理方式').selectOption(mode);
    await page.getByLabel('分组或标签名称').fill(name);
    await button(page, '应用').click();
  }
  await page.reload();
  await show.click();
  await page.getByLabel('按分组筛选').selectOption('校园');
  await page.getByLabel('按标签筛选').selectOption('读音');
  await expect(page.locator('.notebook-row')).toHaveCount(2);
  await button(page, '练习所选词').click();
  await expect(page.getByText('1 / 2', { exact: true })).toBeVisible();
  await button(page, '退出练习').click();
  await button(page, '批量整理').click();
  await page.getByLabel('全选当前结果').check();
  await page.screenshot({ path: info.outputPath('notebook-mobile.png') });
  await button(page, '批量移出').click();
  await button(page, '确认移出').click();
  await expect(page.locator('.notebook-row')).toHaveCount(1);
  await expect(button(page, '探索生词東京')).toBeVisible();
});
test('cycles a word at the chosen rate and pauses for imitation between notebook words', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(public text: string) {}
      },
    });
    localStorage.setItem('kanji-islands.notebook.v1', '["word:発表","word:発音"]');
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [{ name: 'Japanese', lang: 'ja-JP', localService: true }],
        addEventListener() {},
        removeEventListener() {},
        cancel() {},
        speak(u: SpeechSynthesisUtterance) {
          const data = document.documentElement.dataset;
          data.plays = String(Number(data.plays ?? 0) + 1);
          data.rate = String(Math.round(u.rate * 100));
          queueMicrotask(() => u.onend?.({} as SpeechSynthesisEvent));
        },
      },
    });
  });
  await page.route('**/*.opus', (route) => route.abort());
  await page.goto('/');
  await button(page, '设置').click();
  await page.getByLabel('朗读语速').selectOption('0.5');
  await button(page, '关闭设置').click();
  await button(page, '循环播放单词').click();
  await expect(page.locator('html')).toHaveAttribute('data-plays', '2');
  await button(page, '停止循环').click();
  await expect(page.locator('html')).toHaveAttribute('data-rate', '50');
  await button(page, '生词本 · 2').click();
  await button(page, '连续跟读').click();
  await expect(page.getByText(/1 \/ 2 · 発音.*请跟读/)).toBeVisible();
  await expect(page.getByText(/2 \/ 2 · 発表.*请跟读/)).toBeVisible();
  await button(page, '停止跟读').click();
  await expect(page.locator('html')).toHaveAttribute('data-plays', '4');
});

test('removes a retired model only after confirmation and preserves the new preference', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let removed = false;
    const statuses = {
      voicevox: { state: 'missing' },
      stylebert: { state: 'missing' },
    };
    localStorage.setItem('kanji-islands.speech-engine', 'kokoro');
    Object.defineProperty(window, 'islands', {
      value: {
        localSpeechStatus: async () => statuses,
        onLocalSpeechStatus: () => () => {},
        synthesizeLocal: async () => new ArrayBuffer(44),
        localSpeechSizes: async () => ({
          kokoro: removed ? 0 : 375000000,
          voicevox: 0,
          stylebert: 0,
          openjtalk: 0,
        }),
        removeLocalSpeech: async (engine: string) => {
          removed = true;
          document.documentElement.dataset.removed = engine;
        },
      },
    });
  });
  await page.goto('/');
  await button(page, '设置').click();
  await page.getByText('管理离线语音 · 375.0 MB').click();
  await button(page, '删除 Kokoro 模型').click();
  await button(page, '取消').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-removed', 'kokoro');
  await button(page, '删除 Kokoro 模型').click();
  await button(page, '确认删除模型').click();
  await expect(page.locator('html')).toHaveAttribute('data-removed', 'kokoro');
  await expect(page.getByLabel('朗读引擎')).toHaveValue('voicevox');
  await expect(button(page, '删除 Kokoro 模型')).toHaveCount(0);
  await expect(button(page, '删除 Open JTalk 模型')).toHaveCount(0);
  await expect(page.getByText('管理离线语音 · 0 KB')).toBeVisible();
});
