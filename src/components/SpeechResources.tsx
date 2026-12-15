import { useEffect, useState } from 'react';
import { engineNames, type PronunciationController } from '../core/usePronunciation';
import type { SpeechModel } from '../core/types';
import { Trash2 } from 'lucide-react';

const modelNames = {
  voicevox: engineNames.voicevox,
  stylebert: engineNames.stylebert,
  kokoro: 'Kokoro',
  openjtalk: 'Open JTalk',
};
const models = Object.keys(modelNames) as SpeechModel[];

export function SpeechResources({ speech }: { speech: PronunciationController }) {
  const [sizes, setSizes] = useState<Record<SpeechModel, number | null>>();
  const [pending, setPending] = useState<SpeechModel>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const state = Object.values(speech.resources)
    .map((s) => s.state)
    .join();
  useEffect(() => {
    let active = true;
    window.islands
      ?.localSpeechSizes?.()
      .then((next) => {
        if (active) setSizes(next);
      })
      .catch(() => {
        if (active) setError('无法读取语音资源占用。');
      });
    return () => {
      active = false;
    };
  }, [state, busy]);
  async function remove(name: SpeechModel) {
    if (!window.islands?.removeLocalSpeech) return;
    setBusy(true);
    setError('');
    if (speech.engine === name) speech.stop();
    try {
      await window.islands.removeLocalSpeech(name);
      setSizes((previous) => previous && { ...previous, [name]: 0 });
      setPending(undefined);
    } catch {
      setError('暂时无法删除，请等引擎停止工作后重试。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="speech-storage">
      <summary>
        管理离线语音
        {sizes && ' · ' + bytes(Object.values(sizes).reduce<number>((sum, n) => sum + (n ?? 0), 0))}
      </summary>
      <p>引擎闲置 5 分钟后自动释放内存。删除模型可释放磁盘空间。</p>
      {sizes &&
        models.map((name) => {
          const size = sizes[name];
          const legacy = name === 'kokoro' || name === 'openjtalk';
          if (legacy && !size && size !== null) return null;
          const loading =
            !legacy && ['preparing', 'downloading'].includes(speech.resources[name].state);
          return (
            <div className="storage-row" key={name}>
              <span>
                {modelNames[name]}
                {legacy && '（旧版）'}
              </span>
              <span>
                {loading ? '准备中' : size === null ? '读取失败' : size ? bytes(size) : '未下载'}
              </span>
              <button
                className="icon-button"
                aria-label={'删除 ' + modelNames[name] + ' 模型'}
                disabled={busy || !size || loading}
                onClick={() => {
                  setPending(name);
                  setError('');
                }}
              >
                <Trash2 size={15} />
              </button>
            </div>
          );
        })}
      {pending && (
        <div className="inline-confirm">
          <p>
            删除 {modelNames[pending]} 的本地资源？
            {pending === 'kokoro' || pending === 'openjtalk'
              ? '此引擎已停用，删除后无法在当前版本重新下载。'
              : '再次使用需手动下载。'}
          </p>
          <button
            className="secondary-button"
            disabled={busy}
            onClick={() => setPending(undefined)}
          >
            取消
          </button>
          <button
            className="text-button danger"
            disabled={busy}
            onClick={() => void remove(pending)}
          >
            {busy ? '正在删除…' : '确认删除模型'}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
function bytes(n: number) {
  return n >= 1e9
    ? (n / 1e9).toFixed(2) + ' GB'
    : n >= 1e6
      ? (n / 1e6).toFixed(1) + ' MB'
      : Math.ceil(n / 1000) + ' KB';
}
