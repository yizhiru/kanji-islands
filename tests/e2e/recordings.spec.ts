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
