import { usePersonalData } from './personalData';
import { useCallback, useEffect, useRef, useState } from 'react';

import voicevoxVoices from '../../electron/voicevox-voices.json';
import { speechChunks } from './speechChunks';
import { recordingFor, type WordRecordings } from './recordings';
import type { LocalSpeechEngine, LocalSpeechStatus, SpeechEngine } from './types';

const preferenceKey = 'kanji-islands.speech-engine';
const voicevoxVoiceKey = 'kanji-islands.voicevox-voice';
export const engineNames = {
  system: '系统日语语音',
  voicevox: 'VOICEVOX',
  stylebert: 'Style-Bert-VITS2',
} as const;
const fallbackWaitMs = 2500;

export function usePronunciation(
  word: string,
  readings: string[],
  autoPlay: boolean,
  request: number,
  onNotify: (message: string) => void,
  recordings: WordRecordings,
) {
  const [rate, writeRate] = usePersonalData('rate', 1, onNotify);
  const [drill, setDrill] = useState<{
    word: string;
    reading: string;
    step: number;
    total: number;
    loop: boolean;
    waiting: boolean;
  }>();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speaking, setSpeaking] = useState('');
  const [engine, setPreference] = useState<SpeechEngine>(() => {
    if (!window.islands?.synthesizeLocal) return 'system';
    try {
      if (localStorage.getItem(preferenceKey) === 'stylebert') return 'stylebert';
    } catch {
      /* Use the desktop default when storage is unavailable. */
    }
    return 'voicevox';
  });
  useEffect(() => {
    // Migrate old engine names and the original boolean on desktop only.
    if (engine === 'system') return;
    try {
      localStorage.setItem(preferenceKey, engine);
      localStorage.removeItem('kanji-islands.prefer-voicevox');
    } catch {
      /* Session only. */
    }
  }, [engine]);
  const [voicevoxVoice, setVoicevoxVoice] = useState(() => {
    try {
      const stored = localStorage.getItem(voicevoxVoiceKey);
      return voicevoxVoices.find((option) => String(option.id) === stored) ?? voicevoxVoices[0];
    } catch {
      return voicevoxVoices[0];
    }
  });
  const local = engine === 'system' ? null : engine;
  const [resources, setResources] = useState<Record<LocalSpeechEngine, LocalSpeechStatus>>({
    voicevox: { state: 'missing' },
    stylebert: { state: 'missing' },
  });
  useEffect(() => {
    const bridge = window.islands;
    if (!bridge?.localSpeechStatus) return;
    let mounted = true;
    const changed = new Set<LocalSpeechEngine>();
    const unsubscribe = bridge.onLocalSpeechStatus((name, value) => {
      changed.add(name);
      setResources((previous) => ({ ...previous, [name]: value }));
    });
    void bridge
      .localSpeechStatus()
      .then((snapshot) => {
        if (mounted)
          setResources((previous) => ({
            voicevox: changed.has('voicevox') ? previous.voicevox : snapshot.voicevox,
            stylebert: changed.has('stylebert') ? previous.stylebert : snapshot.stylebert,
          }));
      })
      .catch(() => {});
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);
  const releaseAudio = useRef<(() => void) | null>(null);
  const speechID = useRef(0);
  const lastRequest = useRef(request);
  const missingVoiceReported = useRef(false);
  const readingKey = readings.join('|');
  const voice = voices[0];
  const stopAudio = useCallback(() => {
    releaseAudio.current?.();
    releaseAudio.current = null;
    window.speechSynthesis?.cancel();
  }, []);

  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const update = () =>
      setVoices(
        window.speechSynthesis
          .getVoices()
          .filter((v) => /^ja(?:[-_]|$)/i.test(v.lang) && v.localService),
      );
    update();
    window.speechSynthesis.addEventListener('voiceschanged', update);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', update);
  }, []);

  useEffect(() => {
    setSpeaking('');
    setDrill(undefined);
    return () => {
      speechID.current++;
      stopAudio();
    };
  }, [word, readingKey, stopAudio]);

  const stop = useCallback(() => {
    speechID.current++;
    stopAudio();
    setSpeaking('');
    setDrill(undefined);
  }, [stopAudio]);

  const setEngine = (value: LocalSpeechEngine) => {
    stop();
    setPreference(value);
  };
  const selectVoicevoxVoice = (id: number) => {
    const selected = voicevoxVoices.find((option) => option.id === id);
    if (!selected) return;
    stop();
    setVoicevoxVoice(selected);
    try {
      localStorage.setItem(voicevoxVoiceKey, String(id));
    } catch {
      /* Session only. */
    }
  };
  const localStatus = local ? resources[local] : null;
  const localReady = localStatus?.state === 'ready';
  const canPlay = localReady || !!voice;
  useEffect(() => {
    const bridge = window.islands;
    if (!local || !localReady || !bridge?.warmLocalSpeech) return;
    const warmup = window.setTimeout(() => {
      void bridge.warmLocalSpeech?.(local).catch(() => {});
    }, 150);
    return () => window.clearTimeout(warmup);
  }, [local, localReady]);
  const downloadMessage =
    localStatus?.state === 'downloading'
      ? localStatus.done === localStatus.total
        ? '正在准备离线语音…'
        : `正在下载 ${engineNames[local!]} · ${Math.floor((localStatus.done / localStatus.total) * 100)}%`
      : localStatus?.state === 'preparing'
        ? '正在准备语音资源…'
        : '';

  const play = useCallback(
    (
      reading: string,
      {
        automatic,
        recording,
        preview,
        completed,
      }: {
        automatic?: boolean;
        recording?: string;
        preview?: boolean;
        completed?: () => void;
      } = {},
    ) => {
      if (!completed) setDrill(undefined);
      if (!reading.trim()) {
        stop();
        if (!automatic) onNotify('这个词暂无可朗读的读音。');
        return;
      }
      const bridge = window.islands;
      // Only an explicit preview may download a missing model. Normal playback
      // can use a local system voice during installation or after removal.
      const useLocal = local && (preview || localReady);
      if (!recording && !useLocal && !voice) {
        stop();
        if (!automatic || !missingVoiceReported.current)
          onNotify(
            bridge?.synthesizeLocal
              ? '请在「设置 → 日语朗读」中下载语音模型。'
              : '本机未检测到日语语音，请安装后朗读。',
          );
        missingVoiceReported.current = true;
        return;
      }
      missingVoiceReported.current = false;
      // Each attempt owns its callbacks and audio; a new click or fallback retires the old one.
      const engines: (SpeechEngine | 'recording')[] = [];
      if (recording) engines.push('recording');
      if (local && useLocal) engines.push(local);
      if (voice && !preview) engines.push('system');
      const chunks = speechChunks(reading);
      let part = 0;
      let index = 0;
      function attempt() {
        const id = ++speechID.current;
        stopAudio();
        const current = () => speechID.current === id;
        const engine = engines[index++];
        const finish = () => {
          if (current()) stop();
        };
        const ended = () => {
          if (!current()) return;
          if (!completed) return finish();
          speechID.current++;
          stopAudio();
          setSpeaking('');
          completed();
        };
        const fail = () => {
          if (!current()) return;
          if (index < engines.length) attempt();
          else {
            finish();
            onNotify(
              engine === 'recording'
                ? '真人录音播放失败，请重试或在设置中检查日语朗读引擎。'
                : local
                  ? `${engineNames[local]} 朗读失败，可在设置中查看状态并重试。`
                  : '朗读失败，请在设置中检查系统日语语音。',
            );
          }
        };
        setSpeaking(reading);
        if (engine === 'system') {
          const speakNext = () => {
            try {
              const utterance = new SpeechSynthesisUtterance(chunks[part]);
              utterance.voice = voice;
              utterance.lang = 'ja-JP';
              utterance.rate = rate;
              utterance.onend = () => {
                if (!current()) return;
                if (++part < chunks.length) speakNext();
                else ended();
              };
              utterance.onerror = (event) => {
                if (['interrupted', 'canceled'].includes(event.error)) finish();
                else fail();
              };
              window.speechSynthesis.speak(utterance);
            } catch {
              fail();
            }
          };
          speakNext();
          return;
        }
        // A recording should load quickly. A local engine may be downloading its model.
        const controller = engine === 'recording' ? new AbortController() : undefined;
        const timer = controller ? window.setTimeout(fail, fallbackWaitMs) : undefined;
        releaseAudio.current = () => {
          controller?.abort();
          window.clearTimeout(timer);
        };

        const loadClip = async (text: string) => {
          if (engine === 'recording') {
            const response = await fetch(
              `${import.meta.env.BASE_URL}recordings/${recording}.opus`,
              { signal: controller?.signal },
            );
            if (!response.ok) throw new Error('Recording unavailable');
            return new Blob([await response.arrayBuffer()], { type: 'audio/ogg; codecs=opus' });
          }
          const style = engine === 'voicevox' ? voicevoxVoice.id : undefined;
          const wav = await bridge!.synthesizeLocal(engine, text, style);
          return new Blob([wav], { type: 'audio/wav' });
        };

        const playClip = async (pending: Promise<Blob | null>) => {
          try {
            const clip = await pending;
            if (!current()) return;
            if (!clip) return fail();
            const player = new Audio();
            const url = URL.createObjectURL(clip);
            releaseAudio.current = () => {
              window.clearTimeout(timer);
              player.onended = null;
              player.onerror = null;
              player.pause();
              player.removeAttribute('src');
              URL.revokeObjectURL(url);
            };
            // Only one clip ahead. Defer a prefetch failure until this clip has
            // ended so fallback starts at the first unplayed part.
            let next: Promise<Blob | null> | undefined;
            player.onended = () => {
              if (!current()) return;
              if (!next) return ended();
              releaseAudio.current?.();
              releaseAudio.current = null;
              part++;
              void playClip(next);
            };
            player.onerror = fail;
            player.src = url;
            player.playbackRate = rate;
            const started = player.play();
            if (current() && engine !== 'recording' && part + 1 < chunks.length)
              next = loadClip(chunks[part + 1]).catch(() => null);
            await started;
            window.clearTimeout(timer);
          } catch {
            fail();
          }
        };
        void playClip(loadClip(chunks[part]));
      }
      attempt();
    },
    [voice, local, localReady, voicevoxVoice, onNotify, stopAudio, stop, rate],
  );

  const playWord = useCallback(
    (word: string, reading: string, automatic = false) =>
      play(reading, { automatic, recording: recordingFor(recordings, word, reading) }),
    [play, recordings],
  );
  function practice(items: { word: string; reading: string }[], loop = false) {
    stop();
    const queue = items.filter(
      ({ word, reading }) => reading && (canPlay || recordingFor(recordings, word, reading)),
    );
    if (!queue.length) {
      onNotify('没有可播放的读音，请检查日语朗读设置。');
      return;
    }
    function run(step: number) {
      const { word, reading } = queue[step % queue.length];
      const state = { word, reading, loop, step: step + 1, total: queue.length, waiting: false };
      setDrill(state);
      play(reading, {
        recording: recordingFor(recordings, word, reading),
        completed() {
          setDrill({ ...state, waiting: true });
          const timer = window.setTimeout(
            () => {
              releaseAudio.current = null;
              if (loop || step + 1 < queue.length) run(step + 1);
              else stop();
            },
            loop ? 1000 : Math.max(1600, (reading.length * 300) / rate),
          );
          releaseAudio.current = () => window.clearTimeout(timer);
        },
      });
    }
    run(0);
  }
  const firstReading = readings[0] ?? '';
  useEffect(() => {
    if (request === lastRequest.current) return;
    lastRequest.current = request;
    if (autoPlay) playWord(word, firstReading, true);
  }, [request, autoPlay, playWord, word, firstReading]);

  return {
    rate,
    setRate: (n: number) => {
      stop();
      writeRate(() => n);
    },
    drill,
    practice,
    resources,
    engine,
    setEngine,
    voicevoxVoice,
    selectVoicevoxVoice,
    localStatus,
    downloadMessage,
    engineName: engineNames[localReady ? engine : 'system'],
    systemVoiceName: voice?.name,
    canPlay,
    speaking,
    stop,
    play: (text: string) => play(text),
    preview: () => play('日本語を勉強しています。', { preview: true }),
    playWord,
    hasRecording: (word: string, reading: string) => !!recordingFor(recordings, word, reading),
  };
}

export type PronunciationController = ReturnType<typeof usePronunciation>;
