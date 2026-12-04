import { ExternalLink, Info, Volume2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { PronunciationController } from '../core/usePronunciation';
import { dictionaryURL } from '../core/actions';

export function Pronunciation({
  word,
  readings,
  onNotify,
  speech,
}: {
  word: string;
  readings: string[];
  onNotify: (message: string) => void;
  speech: PronunciationController;
}) {
  const { canPlay, voicevox, engineName, speaking, playWord, hasRecording } = speech;
  const hasRecordedReading = readings.some((reading) => hasRecording(word, reading));
  const helpID = useId();
  const help = useRef<HTMLDivElement>(null);
  const pinned = useRef(false);
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    if (!helpOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!help.current?.contains(event.target as Node)) {
        pinned.current = false;
        setHelpOpen(false);
      }
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [helpOpen]);
  return (
    <div className="pronunciation">
      <div className="pronunciation-actions">
        {readings.map((reading) => {
          const recorded = hasRecording(word, reading);
          return (
            <button
              key={reading}
              className="text-button"
              disabled={!recorded && !canPlay}
              aria-label={`朗读${reading}`}
              title={
                recorded
                  ? '播放真人录音 · Kanji alive'
                  : canPlay
                    ? '朗读假名'
                    : '请在设置中查看朗读方式'
              }
              onClick={() => playWord(word, reading)}
            >
              <Volume2 size={14} /> {speaking === reading ? '正在朗读' : '朗读'}
              {readings.length > 1 && <span lang="ja">{reading}</span>}
            </button>
          );
        })}
        <a
          className="text-button dictionary-link"
          href={dictionaryURL(word)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={async (event) => {
            if (!window.islands) return;
            event.preventDefault();
            try {
              await window.islands.openDictionary(word, '');
            } catch {
              onNotify('词典打开失败，请稍后重试。');
            }
          }}
        >
          Jisho 词典 <ExternalLink size={13} />
        </a>
        <div
          ref={help}
          className="pronunciation-help"
          onPointerEnter={() => setHelpOpen(true)}
          onPointerLeave={() => {
            if (!pinned.current && !help.current?.contains(document.activeElement))
              setHelpOpen(false);
          }}
          onFocus={() => setHelpOpen(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              pinned.current = false;
              setHelpOpen(false);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              pinned.current = false;
              setHelpOpen(false);
            }
          }}
        >
          <button
            className="pronunciation-help-button"
            aria-label="读音说明"
            aria-expanded={helpOpen}
            aria-controls={helpID}
            aria-describedby={helpOpen ? helpID : undefined}
            onClick={() => {
              pinned.current = !pinned.current;
              setHelpOpen(pinned.current);
            }}
          >
            <Info size={15} />
          </button>
          <p id={helpID} className="pronunciation-note" role="tooltip" hidden={!helpOpen}>
            {hasRecordedReading && '优先播放 Kanji alive 真人录音。'}
            {canPlay
              ? `${hasRecordedReading ? '缺少录音时使用' : ''}${engineName === '系统日语语音' ? '系统' : engineName}合成语音，仅供读音参考。`
              : readings.some((reading) => !hasRecording(word, reading))
                ? window.islands
                  ? '可在设置中选择 Kokoro 或 Open JTalk 朗读。'
                  : '本机未检测到日语语音。'
                : ''}
            Jisho 词典需联网。
          </p>
        </div>
      </div>
      {speech.downloadMessage && <small role="status">{speech.downloadMessage}</small>}
      {voicevox === 'ready' && !speech.localStatus && (
        <small className="voicevox-credit">VOICEVOX:四国めたん</small>
      )}
      {voicevox === 'unavailable' && !canPlay && !hasRecordedReading && (
        <small>可在设置中选择 Kokoro 或 Open JTalk 朗读。</small>
      )}
    </div>
  );
}
