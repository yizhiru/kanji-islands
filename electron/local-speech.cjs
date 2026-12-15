const { spawn } = require('node:child_process');
const { lstat, readdir, rm } = require('node:fs/promises');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');
const voicevoxVoices = require('./voicevox-voices.json');

const engines = ['voicevox', 'stylebert'];
// Retired model directories are visible only to disk accounting and removal.
const modelDirectories = [...engines, 'kokoro', 'openjtalk'];
const maxCachedBytes = 12 * 1024 * 1024;
const maxCachedClips = 64;

// One warm worker per selected engine. During a download, keep only the most
// recent waiting utterance so rapidly browsing words never fills a speech queue.
async function diskBytes(file) {
  const stat = await lstat(file);
  if (stat.isSymbolicLink()) return 0;
  if (!stat.isDirectory()) return stat.size;
  let total = 0;
  for (const child of await readdir(file)) total += await diskBytes(path.join(file, child));
  return total;
}

function createLocalSpeech(executable, cache, notify, idleMs = 300_000) {
  const deleting = new Set();
  const workers = new Map();
  const states = new Map();
  const audioCache = new Map();
  let cachedBytes = 0;

  function cacheAudio(key, audio) {
    if (audio.byteLength > maxCachedBytes) return;
    cachedBytes -= audioCache.get(key)?.byteLength ?? 0;
    audioCache.delete(key);
    audioCache.set(key, audio);
    cachedBytes += audio.byteLength;
    while (audioCache.size > maxCachedClips || cachedBytes > maxCachedBytes) {
      const [oldestKey, oldestAudio] = audioCache.entries().next().value;
      audioCache.delete(oldestKey);
      cachedBytes -= oldestAudio.byteLength;
    }
  }

  function setWaitingRequest(worker, request = null) {
    worker.next?.reject(new Error('已切换朗读内容。'));
    worker.next = request;
  }
  function status(engine) {
    return (
      states.get(engine) ?? {
        state: existsSync(path.join(cache, engine, 'ready.json')) ? 'ready' : 'missing',
      }
    );
  }
  function update(engine, value) {
    states.set(engine, value);
    notify(engine, value);
  }
  function release(engine, worker) {
    clearTimeout(worker.timer);
    workers.delete(engine);
    worker.child.kill();
  }
  function idle(engine, worker) {
    clearTimeout(worker.timer);
    worker.timer = setTimeout(() => {
      if (workers.get(engine) === worker && !worker.active) release(engine, worker);
    }, idleMs);
    worker.timer.unref();
  }
  function open(engine) {
    const child = spawn(executable, [engine, path.join(cache, engine)], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const worker = { child, active: null, next: null, warmOnly: false };
    workers.set(engine, worker);
    function closed() {
      if (workers.get(engine) !== worker) return;
      workers.delete(engine);
      clearTimeout(worker.timer);
      for (const request of [worker.active, worker.next])
        request?.reject(new Error('朗读引擎已退出，请重试。'));
      update(engine, { state: 'error', message: '朗读引擎已退出，请重试。' });
      child.kill();
    }
    function armTimer() {
      clearTimeout(worker.timer);
      worker.timer = setTimeout(closed, 180_000);
    }
    child.on('error', closed);
    child.on('exit', closed);
    child.stdin.on('error', closed);
    child.stderr.on('data', (chunk) => console.warn('[speech]', chunk.toString().trimEnd()));
    worker.send = (request) => {
      worker.active = request;
      armTimer();
      child.stdin.write(
        JSON.stringify(
          request.prepare ? { prepare: true } : { text: request.text, style: request.style },
        ) + '\n',
      );
    };
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (!worker.active || workers.get(engine) !== worker) return;
      try {
        const message = JSON.parse(line);
        if (message.state) {
          armTimer();
          update(engine, message);
          return;
        }
        if (message.error) {
          if (worker.active.prepare) worker.warmOnly = false;
          update(engine, { state: 'error', message: message.error });
          worker.active.reject(new Error(message.error));
        } else if (worker.active.prepare && message.prepared === true) {
          worker.active.resolve();
        } else {
          const wav = Buffer.from(message.wav, 'base64');
          if (
            wav.length < 44 ||
            wav.length > 16 * 1024 * 1024 ||
            wav.toString('ascii', 0, 4) !== 'RIFF' ||
            wav.toString('ascii', 8, 12) !== 'WAVE'
          )
            throw new Error('Invalid waveform');
          if (status(engine).state !== 'ready') update(engine, { state: 'ready' });
          const audio = wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.length);
          cacheAudio(worker.active.key, audio);
          worker.active.resolve(audio);
        }
        clearTimeout(worker.timer);
        worker.active = null;
        const next = worker.next;
        worker.next = null;
        if (next) worker.send(next);
        else idle(engine, worker);
      } catch {
        closed();
      }
    });
    return worker;
  }
  return {
    statuses: () => Object.fromEntries(engines.map((engine) => [engine, status(engine)])),
    async sizes() {
      const rows = await Promise.all(
        modelDirectories.map(async (engine) => {
          try {
            return [engine, await diskBytes(path.join(cache, engine))];
          } catch (err) {
            return [engine, err.code === 'ENOENT' ? 0 : null];
          }
        }),
      );
      return Object.fromEntries(rows);
    },
    async remove(engine) {
      if (!modelDirectories.includes(engine)) throw new Error('未知语音引擎。');
      const worker = workers.get(engine);
      if (deleting.has(engine) || worker?.active) throw new Error('引擎正在工作，请稍后再试。');
      deleting.add(engine);
      try {
        if (worker) {
          const stopped = new Promise((resolve) => worker.child.once('exit', resolve));
          release(engine, worker);
          await stopped;
        }
        for (const [key, clip] of audioCache) {
          if (JSON.parse(key)[0] !== engine) continue;
          cachedBytes -= clip.byteLength;
          audioCache.delete(key);
        }
        await rm(path.join(cache, engine), { recursive: true, force: true, maxRetries: 3 });
        if (engines.includes(engine)) update(engine, { state: 'missing' });
      } catch (error) {
        if (engines.includes(engine))
          update(engine, { state: 'error', message: '删除失败，请重试或重新下载。' });
        throw error;
      } finally {
        deleting.delete(engine);
      }
    },
    async warmup(engine) {
      if (
        !engines.includes(engine) ||
        deleting.has(engine) ||
        status(engine).state !== 'ready' ||
        workers.has(engine) ||
        [...workers.values()].some((worker) => worker.warmOnly)
      )
        return;
      const worker = open(engine);
      worker.warmOnly = true;
      const request = Promise.withResolvers();
      worker.send({ ...request, prepare: true });
      return request.promise;
    },
    async synthesize(engine, text, style = voicevoxVoices[0].id) {
      if (
        !engines.includes(engine) ||
        typeof text !== 'string' ||
        !text.trim() ||
        text.length > 500
      )
        throw new Error('无效的朗读请求（最多 500 字）。');
      if (deleting.has(engine)) throw new Error('正在删除语音资源。');
      if (engine === 'voicevox' && !voicevoxVoices.some((voice) => voice.id === style))
        throw new Error('无效的 VOICEVOX 角色。');
      const voice = engine === 'voicevox' ? style : undefined;
      const key = JSON.stringify([engine, voice, text]);
      const cached = audioCache.get(key);
      const running = workers.get(engine);
      if (cached) {
        if (running) {
          setWaitingRequest(running);
          if (!running.active) idle(engine, running);
        }
        audioCache.delete(key);
        audioCache.set(key, cached);
        return cached;
      }
      const worker = running ?? open(engine);
      worker.warmOnly = false;
      if (worker.active?.key === key) {
        setWaitingRequest(worker);
        return worker.active.promise;
      }
      if (worker.next?.key === key) return worker.next.promise;
      if (['missing', 'error'].includes(status(engine).state))
        update(engine, { state: 'preparing' });
      const request = { ...Promise.withResolvers(), key, text, style: voice };
      if (!worker.active) worker.send(request);
      else setWaitingRequest(worker, request);
      return request.promise;
    },
    close() {
      for (const [engine, worker] of workers) release(engine, worker);
    },
  };
}
module.exports = { createLocalSpeech };
