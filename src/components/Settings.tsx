import { SpeechResources } from './SpeechResources';
import { type Appearance, speechRates } from '../core/personalData';
import { useEffect, useId, useRef, useState } from 'react';
import { LearningBackupSettings } from './LearningBackup';
import { X } from 'lucide-react';
import voicevoxVoices from '../../electron/voicevox-voices.json';
import type { DictionaryController } from '../core/dictionaries/useDictionaries';
import type { BuiltinMeanings } from '../core/displaySettings';
import type { PronunciationController } from '../core/usePronunciation';
import type { SpeechEngine } from '../core/types';
import { MAX_WORDS } from '../core/network';

const speechDownload = {
  voicevox: '首次朗读将从官方 GitHub 下载模型和词典（约 83 MB），之后可离线使用。',
  kokoro: '首次朗读将下载约 373 MB 的语音资源，之后可离线使用。',
  openjtalk: '首次朗读将下载约 25 MB 的语音资源，之后可离线使用。',
  stylebert: '首次朗读将下载约 1.55 GB 的声线和日语 BERT 模型，之后可离线使用。',
};

interface Props {
  appearance: Appearance;
  onAppearance: (value: Appearance) => void;
  dictionaries: DictionaryController;
  builtinMeanings: BuiltinMeanings;
  onBuiltinMeaningsChange: (value: BuiltinMeanings) => void;
  speech: PronunciationController;
  showPartOfSpeech: boolean;
  onShowPartOfSpeech: (enabled: boolean) => void;
  autoCollapse: boolean;
  visibleKanjiCount: number;
  onAutoCollapse: (enabled: boolean) => void;
  onVisibleKanjiCount: (count: number) => void;
  onClose: () => void;
}

export function Settings({
  appearance,
  onAppearance,
  dictionaries,
  builtinMeanings,
  onBuiltinMeaningsChange,
  speech,
  showPartOfSpeech,
  onShowPartOfSpeech,
  autoCollapse,
  visibleKanjiCount,
  onAutoCollapse,
  onVisibleKanjiCount,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const helpId = useId();
  const posHelpId = useId();
  const meaningsHelpId = useId();
  const [restoring, setRestoring] = useState(false);
  const [countInput, setCountInput] = useState(String(visibleKanjiCount));
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="settings-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => (restoring ? event.preventDefault() : onClose())}
      onClick={(event) => {
        if (restoring || event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          onClose();
      }}
    >
      <div className="modal-heading">
        <h2 id={titleId}>设置</h2>
        <button
          className="icon-button"
          aria-label="关闭设置"
          disabled={restoring}
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </div>
      <section inert={restoring} className="settings-section" aria-label="外观与快捷键">
        <h3>外观与快捷键</h3>
        <label className="speech-engine-choice">
          外观
          <select
            value={appearance.theme}
            onChange={(event) =>
              onAppearance({ ...appearance, theme: event.target.value as Appearance['theme'] })
            }
          >
            <option value="light">浅色</option>
            <option value="dark">深色</option>
            <option value="system">跟随系统</option>
          </select>
        </label>
        <label className="speech-engine-choice">
          界面字号
          <select
            value={appearance.size}
            onChange={(event) => onAppearance({ ...appearance, size: Number(event.target.value) })}
          >
            {[90, 100, 110, 120].map((n) => (
              <option key={n} value={n}>
                {n}%{n === 100 ? ' · 标准' : ''}
              </option>
            ))}
          </select>
        </label>
        <details className="shortcut-list">
          <summary>快捷键说明</summary>
          {[
            [/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K', '聚焦搜索'],
            ['↑ ↓ / Enter', '选择搜索结果 / 开始探索'],
            ['Alt R', '显示或隐藏词卡读音'],
            ['A / S / D', '卡片假名 / 释义 / 朗读'],
            ['1 – 4', '忘记了 / 有点难 / 记得 / 很简单'],
            ['← / → 或 F', '上一词 / 记得并继续'],
            ['G', '卡片练习快捷键'],
            ['Esc', '关闭当前面板'],
          ].map(([key, label]) => (
            <p key={key}>
              <kbd>{key}</kbd>
              {label}
            </p>
          ))}
        </details>
      </section>
      <section inert={restoring} className="settings-section" aria-label="词网显示">
        <h3>词网显示</h3>
        <label className="settings-toggle">
          <span>显示词性角标</span>
          <input
            type="checkbox"
            role="switch"
            aria-describedby={posHelpId}
            checked={showPartOfSpeech}
            onChange={(event) => onShowPartOfSpeech(event.target.checked)}
          />
        </label>
        <p id={posHelpId}>
          词卡右下角显示「名」「五段」「い形」等简称。词性取自内置 Jitendex 词库中的 JMdict
          义项标注。
        </p>
        <label className="settings-toggle">
          <span>自动折叠</span>
          <input
            type="checkbox"
            role="switch"
            aria-describedby={helpId}
            checked={autoCollapse}
            onChange={(event) => onAutoCollapse(event.target.checked)}
          />
        </label>
        <p id={helpId}>完整显示最近展开的汉字所关联的词汇，自动收起更早的词群。</p>
        <label className="settings-count">
          保留最近
          <input
            type="number"
            aria-label="自动折叠保留汉字数"
            title={`保留数量可设为 1–${MAX_WORDS}`}
            min={1}
            max={MAX_WORDS}
            step={1}
            value={countInput}
            disabled={!autoCollapse}
            onChange={(event) => {
              setCountInput(event.target.value);
              const count = event.target.valueAsNumber;
              if (Number.isInteger(count) && count >= 1 && count <= MAX_WORDS)
                onVisibleKanjiCount(count);
            }}
            onBlur={() => setCountInput(String(visibleKanjiCount))}
          />
          个汉字
        </label>
        <p>默认保留 2 个。当前词、共用词和必要连接始终保留；关闭自动折叠可显示全部词网。</p>
      </section>
      <section
        inert={restoring}
        className="settings-section settings-meanings"
        aria-label="内置释义"
      >
        <h3>内置释义</h3>
        {(
          [
            ['zh', '显示内置中文释义'],
            ['en', '显示内置英文释义'],
          ] as const
        ).map(([language, label]) => (
          <label className="settings-toggle" key={language}>
            <span>{label}</span>
            <input
              type="checkbox"
              role="switch"
              aria-describedby={meaningsHelpId}
              checked={builtinMeanings[language]}
              onChange={(event) =>
                onBuiltinMeaningsChange({ ...builtinMeanings, [language]: event.target.checked })
              }
            />
          </label>
        ))}
        <p id={meaningsHelpId}>仅控制词汇详情的内置释义。导入词典的内容按词典启用状态显示。</p>
      </section>
      <section inert={restoring} className="settings-section" aria-label="日语朗读">
        <h3>日语朗读</h3>
        <p>单词优先播放本地真人录音。缺少录音的单词和例句使用合成语音。</p>
        <label className="speech-engine-choice">
          朗读语速
          <select
            value={speech.rate}
            onChange={(e) => speech.setRate(Number(e.currentTarget.value))}
          >
            {speechRates.map((n) => (
              <option key={n} value={n}>
                {n} ×
              </option>
            ))}
          </select>
        </label>
        {!window.islands?.synthesizeLocal ? (
          <p>系统日语语音：{speech.systemVoiceName || '未检测到'}</p>
        ) : (
          <>
            <label className="speech-engine-choice">
              <span>朗读引擎</span>
              <select
                value={speech.engine}
                onChange={(event) => speech.setEngine(event.target.value as SpeechEngine)}
              >
                <option value="system">系统日语语音</option>
                <option value="voicevox">VOICEVOX</option>
                <option value="kokoro">Kokoro · jf_alpha</option>
                <option value="openjtalk">Open JTalk · Mei</option>
                <option value="stylebert">Style-Bert-VITS2 · つくよみちゃん</option>
              </select>
            </label>
            {speech.engine === 'voicevox' && (
              <label className="speech-engine-choice">
                <span>角色</span>
                <select
                  value={speech.voicevoxVoice.id}
                  onChange={(event) => speech.selectVoicevoxVoice(Number(event.target.value))}
                >
                  {voicevoxVoices.map((voice) => (
                    <option key={voice.id} value={voice.id}>
                      {voice.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {speech.engine !== 'system' && speech.localStatus ? (
              <>
                <p className="speech-resource-status" role="status">
                  {speech.downloadMessage ||
                    (speech.localStatus.state === 'ready'
                      ? '语音资源已就绪，可离线朗读。'
                      : speech.localStatus.state === 'error'
                        ? speech.localStatus.message
                        : speechDownload[speech.engine])}
                </p>
                {speech.localStatus.state === 'downloading' && (
                  <progress
                    className="speech-progress"
                    aria-label="语音资源下载进度"
                    value={speech.localStatus.done}
                    max={speech.localStatus.total}
                  />
                )}
                <button
                  className="secondary-button speech-preview"
                  disabled={!!speech.downloadMessage || !!speech.speaking}
                  onClick={speech.preview}
                >
                  {speech.localStatus.state === 'missing'
                    ? '下载并试听'
                    : speech.localStatus.state === 'error'
                      ? '重试并试听'
                      : '试听'}
                </button>
                {speech.engine === 'openjtalk' && (
                  <p>HTS Voice “Mei” · Nagoya Institute of Technology · CC BY 3.0</p>
                )}
                {speech.engine === 'voicevox' && (
                  <p className="voicevox-credit">VOICEVOX:{speech.voicevoxVoice.name}</p>
                )}
                {speech.engine === 'stylebert' && <p>つくよみちゃん · CV 夢前黎</p>}
              </>
            ) : (
              <p>
                {speech.systemVoiceName
                  ? `本机日语语音：${speech.systemVoiceName}`
                  : '未检测到本机日语语音。可选择其他引擎下载离线语音。'}
              </p>
            )}
          </>
        )}
        {window.islands?.localSpeechSizes && <SpeechResources speech={speech} />}
      </section>
      <section inert={restoring} className="settings-section" aria-label="用户词典">
        <h3>用户词典</h3>
        <p>
          选择本地 Yomitan v3 ZIP
          词典。文件仅保存在此设备，不会上传；本软件不内置或自动下载明镜词典。
        </p>
        <label className="dictionary-import">
          导入 Yomitan 词典
          <input
            type="file"
            accept=".zip,application/zip"
            aria-label="导入 Yomitan 词典"
            disabled={!dictionaries.ready || !!dictionaries.progress || dictionaries.changing}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) dictionaries.importFile(file);
              event.target.value = '';
            }}
          />
        </label>
        <details className="dictionary-help">
          <summary>如何获取词典</summary>
          <p>下载 Yomitan 格式的 ZIP，回到此处导入，无需解压或购买 API。</p>
          <ul>
            <li>
              <a
                href="https://yomidevs.github.io/wiktionary-to-yomitan/download/"
                target="_blank"
                rel="noreferrer"
              >
                维基词典下载
              </a>
              ：Source 选 Japanese，Target 选 Chinese 或 Japanese，Format 选 Yomitan。 文本采用 CC
              BY-SA 等开放许可，具体以词条和词典包声明为准（
              <a
                href="https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use"
                target="_blank"
                rel="noreferrer"
              >
                使用条款
              </a>
              ）。
            </li>
            <li>
              <a href="https://jitendex.org/pages/downloads.html" target="_blank" rel="noreferrer">
                Jitendex 下载
              </a>
              ：选择 Jitendex for Yomitan；日英词典，采用
              <a href="https://jitendex.org/pages/legal.html" target="_blank" rel="noreferrer">
                CC BY-SA 4.0
              </a>
              。
            </li>
          </ul>
          <p>明镜词典需用户自行取得有权使用的 Yomitan 词典包，此处不提供下载链接。</p>
        </details>
        {dictionaries.progress && (
          <div className="dictionary-progress" role="status">
            <span>{dictionaries.progress}</span>
            <button
              className="text-button"
              disabled={dictionaries.saving}
              onClick={dictionaries.cancel}
            >
              取消导入
            </button>
          </div>
        )}
        <p>标准与标日词库优先使用启用词典的中文释义。多部词典按最近导入优先。</p>
        <p className="muted">请导入你有权使用的词典；用户导入不改变词典本身的许可。</p>
        {!dictionaries.dictionaries.length && <p className="muted">尚未导入用户词典。</p>}
        {dictionaries.changing && <p role="status">正在保存词典更改…</p>}
        {dictionaries.dictionaries.map((dictionary) => (
          <div className="user-dictionary" key={dictionary.id}>
            <strong>{dictionary.title}</strong>
            <small>
              {dictionary.revision} · {dictionary.entryCount.toLocaleString()} 个词条 ·{' '}
              {dictionary.termCount.toLocaleString()} 条索引
            </small>
            <div className="dictionary-actions">
              <label>
                <input
                  type="checkbox"
                  checked={dictionary.enabled}
                  aria-label={`启用词典${dictionary.title}`}
                  disabled={!!dictionaries.progress || dictionaries.changing}
                  onChange={(event) =>
                    void dictionaries.toggle(dictionary.id, event.target.checked)
                  }
                />
                启用
              </label>
              <button
                className="text-button"
                aria-label={`删除词典${dictionary.title}`}
                disabled={!!dictionaries.progress || dictionaries.changing}
                onClick={() => void dictionaries.remove(dictionary.id)}
              >
                删除
              </button>
            </div>
          </div>
        ))}
      </section>
      <LearningBackupSettings
        onRestoring={setRestoring}
        disabled={!!dictionaries.progress || dictionaries.changing}
      />
      <p className="settings-note">设置更改立即生效。</p>
    </dialog>
  );
}
