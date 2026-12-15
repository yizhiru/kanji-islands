import { Info, Volume2, Repeat, Square } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { PronunciationController } from '../core/usePronunciation';

export function Pronunciation({
  word,
  readings,
  speech,
}: {
  word: string;
  readings: string[];
  speech: PronunciationController;
}) {
  const { canPlay, engineName, speaking, playWord, hasRecording } = speech;
  const hasRecordedReading = readings.some((reading) => hasRecording(word, reading));
  const [lastPlayed, setLastPlayed] = useState<{ word: string; reading: string }>();
  const repeatReading =
    readings.find(
      (r) =>
        word === lastPlayed?.word && r === lastPlayed.reading && (canPlay || hasRecording(word, r)),
    ) ?? readings.find((r) => canPlay || hasRecording(word, r));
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
              onClick={() => {
                setLastPlayed({ word, reading });
                playWord(word, reading);
              }}
            >
              <Volume2 size={14} /> {speaking === reading ? '正在朗读' : '朗读'}
              {readings.length > 1 && <span lang="ja">{reading}</span>}
            </button>
          );
        })}
        {readings.length > 0 && (
          <button
            className="text-button"
            disabled={!hasRecordedReading && !canPlay}
            title={repeatReading ? '循环播放「' + repeatReading + '」' : ''}
            aria-label={speech.drill ? '停止循环' : '循环播放单词'}
            onClick={() => {
              if (speech.drill) speech.stop();
              else if (repeatReading) speech.practice([{ word, reading: repeatReading }], true);
            }}
          >
            {speech.drill ? <Square size={13} /> : <Repeat size={14} />}
            {speech.drill ? '停止循环' : '循环'}
            {readings.length > 1 && repeatReading && <span lang="ja">{repeatReading}</span>}
          </button>
        )}
        {readings.length > 0 && (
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
              音调图中的实心点表示各拍的高低，空心点表示后接助词。
              {hasRecordedReading && '优先播放 Kanji alive 真人录音。'}
              {canPlay
                ? `${hasRecordedReading ? '缺少录音时使用' : ''}${engineName === '系统日语语音' ? '系统' : engineName}合成语音，仅供读音参考。`
                : readings.some((reading) => !hasRecording(word, reading))
                  ? window.islands
                    ? '请在「设置 → 日语朗读」中下载语音模型。'
                    : '本机未检测到日语语音。'
                  : ''}
            </p>
          </div>
        )}
      </div>
      {speech.downloadMessage && <small role="status">{speech.downloadMessage}</small>}
      {speech.engine === 'voicevox' && speech.localStatus?.state === 'ready' && (
        <small className="voicevox-credit">VOICEVOX:{speech.voicevoxVoice.name}</small>
      )}
    </div>
  );
}
