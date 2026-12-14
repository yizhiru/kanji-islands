import { useEffect, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import {
  exportLearningBackup,
  parseLearningBackup,
  restoreLearningBackup,
  type LearningBackup,
} from '../core/learningBackup';

export function LearningBackupSettings({
  disabled,
  onRestoring,
}: {
  disabled: boolean;
  onRestoring: (value: boolean) => void;
}) {
  const confirmation = useRef<HTMLDivElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<LearningBackup>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: 'nearest' });
    else if (pending) {
      confirmation.current?.focus({ preventScroll: true });
      confirmation.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [pending, error]);
  async function download() {
    setBusy('正在导出学习数据…');
    setError('');
    try {
      const data = await exportLearningBackup();
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data)], { type: 'application/json' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'kanji-islands-learning-' + data.createdAt.slice(0, 10) + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError('导出失败，请检查本机学习数据和存储权限。');
    } finally {
      setBusy('');
    }
  }
  async function preview(file: File) {
    setPending(undefined);
    setBusy('正在检查学习备份…');
    setError('');
    try {
      setPending(parseLearningBackup(await file.text()));
    } catch (error) {
      setError(error instanceof Error ? error.message : '无法读取学习备份。');
    } finally {
      setBusy('');
    }
  }
  async function restore(data: LearningBackup) {
    onRestoring(true);
    setBusy('正在恢复学习数据，请勿关闭应用…');
    setError('');
    try {
      await restoreLearningBackup(data);
      window.location.reload();
    } catch {
      setBusy('');
      onRestoring(false);
      setError('恢复失败，请检查本机存储空间和权限后重试。');
    }
  }
  return (
    <section className="settings-section" aria-label="学习数据">
      <h3>学习数据</h3>
      <p>
        备份生词、自定义词本和题库、学习进度、复习排期、统计、答题与移除记录、词网历史及偏好设置。用户词典和语音模型需单独安装。
      </p>
      <input
        ref={input}
        hidden
        type="file"
        accept=".json,application/json"
        aria-label="选择学习备份文件"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void preview(file);
        }}
      />
      <div className="backup-actions">
        <button
          type="button"
          className="secondary-button"
          disabled={!!busy}
          onClick={() => void download()}
        >
          <Download size={15} />
          导出学习备份
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={disabled || !!busy}
          onClick={() => input.current?.click()}
        >
          <Upload size={15} />
          恢复学习备份
        </button>
      </div>
      {pending && (
        <div
          ref={confirmation}
          className="backup-confirm"
          tabIndex={-1}
          role="group"
          aria-label="核对学习备份"
        >
          <strong>{new Date(pending.createdAt).toLocaleString('zh-CN')} 的备份</strong>
          <p>
            {pending.notebook.length} 个生词 · {pending.books.length} 本自定义词本 ·{' '}
            {pending.studyProgress.length} 本学习记录
          </p>
          <p>恢复会覆盖本机的上述学习数据和偏好，并重新加载应用。建议先导出当前备份。</p>
          <div className="backup-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={!!busy}
              onClick={() => setPending(undefined)}
            >
              取消
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={disabled || !!busy}
              onClick={() => void restore(pending)}
            >
              确认覆盖并恢复
            </button>
          </div>
        </div>
      )}
      {busy && <p role="status">{busy}</p>}
      {error && (
        <p ref={alert} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
