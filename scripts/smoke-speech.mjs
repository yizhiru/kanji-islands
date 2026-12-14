import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { _electron as electron } from 'playwright';
import voicevoxVoices from '../electron/voicevox-voices.json' with { type: 'json' };

const allEngines = ['openjtalk', 'kokoro', 'voicevox', 'stylebert'];
const engines = process.argv.length > 2 ? process.argv.slice(2) : allEngines;
assert(
  engines.every((engine) => allEngines.includes(engine)),
  'Unknown speech engine',
);
const profile = await mkdtemp(path.join(tmpdir(), 'kanji-speech-'));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.KANJI_DEV_URL;
let desktop;

async function launch(offline = false) {
  const args = [`--user-data-dir=${profile}`];
  const executablePath = env.KANJI_PACKAGED_EXECUTABLE;
  if (!executablePath) args.unshift('.');
  const blocked = 'http://127.0.0.1:1';
  desktop = await electron.launch({
    executablePath,
    args,
    env: offline
      ? { ...env, https_proxy: blocked, HTTPS_PROXY: blocked, no_proxy: '', NO_PROXY: '' }
      : env,
  });
  desktop.process().stderr.on('data', (chunk) => {
    if (chunk.toString().includes('[speech]')) process.stderr.write(chunk);
  });
  const page = await desktop.firstWindow();
  // Observe the normal renderer audio element actually starting playback.
  await page.evaluate(() => {
    const original = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = async function () {
      await original.call(this);
      document.documentElement.dataset.previewPlayed = 'true';
    };
  });
  await page.getByRole('button', { name: '设置', exact: true }).click();
  return page;
}

// Decode the actual IPC response in Chromium and inspect the PCM.
async function verifyAudio(page, engine, style) {
  const audio = await page.evaluate(
    async ({ name, style }) => {
      const bytes = await window.islands.synthesizeLocal(name, 'はっぴょう', style);
      const context = new OfflineAudioContext(1, 1, 24000);
      const decoded = await context.decodeAudioData(bytes);
      const samples = decoded.getChannelData(0);
      return {
        duration: decoded.duration,
        audible: samples.some((v) => Math.abs(v) > 0.01),
        energy: samples.reduce((total, sample) => total + sample * sample, 0),
      };
    },
    { name: engine, style },
  );
  assert(audio.duration > 0.1 && audio.audible, `${engine} produced silent or empty audio`);
  return `${audio.duration}:${audio.energy}`;
}

try {
  let page = await launch(true);
  await page.getByRole('combobox', { name: '朗读引擎' }).selectOption(engines.at(-1));
  await page.getByRole('button', { name: '下载并试听' }).click();
  await page.getByRole('button', { name: '重试并试听' }).waitFor();
  await desktop.close();
  desktop = null;
  page = await launch();
  const states = () => page.evaluate(() => window.islands.localSpeechStatus());
  const initial = await states();
  for (const engine of engines) assert.equal(initial[engine].state, 'missing');
  const choice = page.getByRole('combobox', { name: '朗读引擎' });
  const pending = new Set(allEngines);
  for (const engine of engines) {
    await choice.selectOption(engine);
    // Selection alone never starts the download.
    await page.evaluate((name) => window.islands.warmLocalSpeech(name), engine);
    await page.getByRole('button', { name: '下载并试听' }).waitFor();
    assert.equal((await states())[engine].state, 'missing');
    await page.evaluate(() => delete document.documentElement.dataset.previewPlayed);
    if (engine === 'openjtalk') {
      await page.getByRole('button', { name: '关闭设置', exact: true }).click();
      await page.getByRole('button', { name: '朗读はっぴょう', exact: true }).click();
      await page.getByRole('button', { name: '设置', exact: true }).click();
    } else {
      await page.getByRole('button', { name: '下载并试听' }).click();
    }
    await page
      .getByRole('region', { name: '日语朗读' })
      .getByText('语音资源已就绪，可离线朗读。')
      .or(page.getByRole('button', { name: '重试并试听' }))
      .waitFor({ timeout: 600_000 });
    const result = (await states())[engine];
    assert.equal(result.state, 'ready', JSON.stringify(result));
    await page.getByText('语音资源已就绪，可离线朗读。').waitFor();
    await page.waitForFunction(
      () => !document.querySelector('.settings-section[aria-label="日语朗读"] button')?.disabled,
    );
    await page.waitForFunction(
      () => document.documentElement.dataset.previewPlayed === 'true',
      null,
      { timeout: 30000 },
    );
    await verifyAudio(page, engine);
    pending.delete(engine);
    const snapshot = await states();
    for (const other of pending) assert.equal(snapshot[other].state, 'missing');
    console.log(engine, 'fresh download and playback passed');
  }
  await mkdir('output/app', { recursive: true });
  await page.screenshot({ path: 'output/app/speech-settings.png' });
  await desktop.close();
  desktop = null;
  page = await launch(true);
  assert.equal(await page.getByRole('combobox', { name: '朗读引擎' }).inputValue(), engines.at(-1));
  for (const engine of engines) {
    assert.equal((await states())[engine].state, 'ready');
    await page.evaluate((name) => window.islands.warmLocalSpeech(name), engine);
    await verifyAudio(page, engine);
  }
  if (engines.includes('voicevox')) {
    await page.getByRole('combobox', { name: '朗读引擎' }).selectOption('voicevox');
    const voices = page.getByRole('combobox', { name: '角色', exact: true });
    const waveforms = new Set();
    for (const voice of voicevoxVoices) {
      await voices.selectOption(String(voice.id));
      await page
        .getByRole('region', { name: '日语朗读' })
        .getByText(`VOICEVOX:${voice.name}`, { exact: true })
        .waitFor();
      waveforms.add(await verifyAudio(page, 'voicevox', voice.id));
    }
    assert.equal(waveforms.size, voicevoxVoices.length, 'VOICEVOX voices sound identical');
    await page.getByRole('button', { name: '试听', exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.previewPlayed === 'true');
    console.log('All VOICEVOX roles synthesized distinct voices from the shared offline model.');
  }
  console.log(`${engines.join(', ')} synthesized after restart with HTTPS downloads blocked.`);
} finally {
  await desktop?.close();
  // Windows can hold the Style-Bert-VITS2 directory briefly as its child process exits.
  await rm(profile, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
}
