import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);

it('prepares installed voices silently and shares pending or cached synthesis for the same voice and text', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'kanji-local-speech-'));
  const requests: unknown[] = [];
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill() {
      child.emit('exit');
      child.stdout.end();
      child.stderr.end();
    },
  });
  const spawn = vi.spyOn(require('node:child_process'), 'spawn').mockReturnValue(child);
  const { createLocalSpeech } = require('../electron/local-speech.cjs');
  const speech = createLocalSpeech('speech-worker', profile, () => {});
  const reply = (response: unknown) => child.stdout.write(JSON.stringify(response) + '\n');
  const audio = Buffer.alloc(44);
  audio.write('RIFF');
  audio.write('WAVE', 8);
  child.stdin.on('data', (chunk) => requests.push(JSON.parse(chunk.toString())));

  try {
    await speech.warmup('voicevox');
    expect(spawn).not.toHaveBeenCalled();
    await mkdir(join(profile, 'voicevox'));
    await writeFile(join(profile, 'voicevox/ready.json'), '{}');

    const warmed = speech.warmup('voicevox');
    const first = speech.synthesize('voicevox', '図書館に行きます。', 2);
    const duplicate = speech.synthesize('voicevox', '図書館に行きます。', 2);
    expect(requests).toEqual([{ prepare: true }]);
    reply({ state: 'ready' });
    reply({ prepared: true });
    await warmed;
    expect(requests).toEqual([{ prepare: true }, { text: '図書館に行きます。', style: 2 }]);
    reply({ wav: audio.toString('base64') });
    const [result, shared] = await Promise.all([first, duplicate]);
    expect(shared).toBe(result);
    expect(await speech.synthesize('voicevox', '図書館に行きます。', 2)).toBe(result);
    expect(requests).toHaveLength(2);

    const differentVoice = speech.synthesize('voicevox', '図書館に行きます。', 3);
    expect(requests.at(-1)).toEqual({ text: '図書館に行きます。', style: 3 });
    const waiting = speech.synthesize('voicevox', '明日は雨です。', 3);
    const replaced = expect(waiting).rejects.toThrow('已切换朗读内容');
    expect(await speech.synthesize('voicevox', '図書館に行きます。', 2)).toBe(result);
    await replaced;
    reply({ wav: audio.toString('base64') });
    await differentVoice;
    expect(requests).toHaveLength(3);
    expect(spawn).toHaveBeenCalledTimes(1);
  } finally {
    speech.close();
    spawn.mockRestore();
    await rm(profile, { recursive: true, force: true });
  }
});

it('releases idle workers and removes only a confirmed inactive engine directory', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'islands-idle-'));
  const spawn = vi.spyOn(require('node:child_process'), 'spawn');
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(() => child.emit('exit')),
  });
  spawn.mockReturnValue(child);
  delete require.cache[require.resolve('../electron/local-speech.cjs')];
  const { createLocalSpeech } = require('../electron/local-speech.cjs');
  const speech = createLocalSpeech('worker', profile, () => {}, 20);
  try {
    for (const name of ['stylebert', 'voicevox']) {
      await mkdir(join(profile, name));
      await writeFile(join(profile, name, 'ready.json'), '{}');
    }
    expect(await speech.sizes()).toMatchObject({ stylebert: 2, voicevox: 2, kokoro: 0 });
    const warming = speech.warmup('stylebert');
    await expect(speech.remove('stylebert')).rejects.toThrow('正在工作');
    child.stdout.write('{"prepared":true}\n');
    await warming;
    await vi.waitFor(() => expect(child.kill).toHaveBeenCalledOnce());
    expect(speech.statuses().stylebert.state).toBe('ready');
    await expect(speech.remove('../')).rejects.toThrow('未知');
    await speech.remove('stylebert');
    expect(await speech.sizes()).toMatchObject({ stylebert: 0, voicevox: 2 });
    expect(speech.statuses().stylebert.state).toBe('missing');
  } finally {
    speech.close();
    spawn.mockRestore();
    await rm(profile, { recursive: true, force: true });
  }
});

it('counts retired models only for cleanup and never starts their workers', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'islands-retired-'));
  const notify = vi.fn();
  const { createLocalSpeech } = require('../electron/local-speech.cjs');
  const speech = createLocalSpeech('worker', profile, notify);
  try {
    for (const name of ['kokoro', 'openjtalk', 'voicevox', 'stylebert']) {
      await mkdir(join(profile, name));
      await writeFile(join(profile, name, 'ready.json'), '{}');
    }
    expect(speech.statuses()).toEqual({
      voicevox: { state: 'ready' },
      stylebert: { state: 'ready' },
    });
    expect(await speech.sizes()).toEqual({ kokoro: 2, openjtalk: 2, voicevox: 2, stylebert: 2 });
    for (const name of ['kokoro', 'openjtalk']) {
      await speech.warmup(name);
      await expect(speech.synthesize(name, 'テスト')).rejects.toThrow('无效');
      await speech.remove(name);
    }
    expect(notify).not.toHaveBeenCalled();
    expect(await speech.sizes()).toEqual({ kokoro: 0, openjtalk: 0, voicevox: 2, stylebert: 2 });
  } finally {
    speech.close();
    await rm(profile, { recursive: true, force: true });
  }
});
