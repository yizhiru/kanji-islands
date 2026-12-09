import { useEffect, useRef, useState } from 'react';
import { BookOpen, Download, Upload, X } from 'lucide-react';
import {
  MAX_BACKUP_BYTES,
  parseNotebookBackup,
  serializeNotebook,
  useNotebookPracticeBook,
} from '../core/notebook';
import { orderedNotebookCards, prioritizeStudyKeys, useStudyProgress } from '../core/studyProgress';
import type { PracticeCard } from '../core/practiceBooks';
import { type Vocabulary, wordId } from '../core/vocabulary';
import { NotebookPractice } from './NotebookPractice';
import type { PronunciationController } from '../core/usePronunciation';

export function Notebook({
  vocab,
  words,
  setSaved,
  speech,
  message,
  onNotify,
  onImport,
  onSelect,
  onClose,
}: {
  vocab: Vocabulary;
  words: ReadonlySet<string>;
  setSaved: (id: string, saved: boolean) => Promise<boolean>;
  speech: PronunciationController;
  message: string;
  onNotify: (message: string) => void;
  onImport: (ids: string[]) => Promise<number>;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { cards } = useNotebookPracticeBook(words, vocab);
  const progress = useStudyProgress('notebook', onNotify);
  const [round, setRound] = useState<{ cards: PracticeCard[]; startIndex: number } | null>(null);
  const cardId = (card: PracticeCard) => wordId(card.word);
  const ordered = orderedNotebookCards(cards, progress.legacyOrder);
  const { done, next } = prioritizeStudyKeys(
    ordered,
    cardId,
    progress.learned,
    progress.today,
    progress.goal,
  );
  const canResume = next.length > 0 && (done.length > 0 || ordered[0] !== cards[0]);
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const importBackup = async (file: File) => {
    setImporting(true);
    setFeedback(undefined);
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('备份文件超过 10 MB，请检查所选文件。');
      const added = await onImport(parseNotebookBackup(await file.text()));
      setFeedback({ text: added ? `已导入 ${added} 个生词。` : '没有新增生词。' });
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : '无法导入备份，请重试。',
        error: true,
      });
    } finally {
      setImporting(false);
    }
  };
  const exportBackup = () => {
    const url = URL.createObjectURL(
      new Blob([serializeNotebook(words)], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kanji-islands-notebook.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const [query, setQuery] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  const listedWords = [...words].reverse().map((id) => vocab.get(id));
  const matches = listedWords.filter((word) =>
    [
      word.text,
      ...word.entries.flatMap((entry) => [
        entry.reading_hiragana,
        ...entry.meanings_zh,
        ...entry.meanings_en,
      ]),
    ].some((text) => text.toLowerCase().includes(query.trim().toLowerCase())),
  );
  function startPractice(firstWord?: string) {
    onNotify('');
    speech.stop();
    if (firstWord !== undefined) {
      const start = listedWords.findIndex((word) => word.id === firstWord);
      if (start >= 0) {
        setRound({
          cards: listedWords.slice(start).map((word) => ({ word: word.text })),
          startIndex: 0,
        });
      }
      return;
    }
    const daily = next.length
      ? [...done, ...next]
      : done.length
        ? done
        : ordered.slice(0, progress.goal);
    setRound({ cards: daily, startIndex: next.length ? done.length : 0 });
  }

  return (
    <dialog
      ref={dialog}
      className="settings-dialog notebook-dialog"
      aria-label="生词本"
      onCancel={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-heading">
        <h2>生词本 · {words.size}</h2>
        <button className="icon-button" aria-label="关闭生词本" onClick={onClose}>
          <X size={19} />
        </button>
      </div>
      <p>保存在本机。可在词汇详情中添加生词，点击单词开始探索。</p>
      <input
        className="notebook-search"
        aria-label="搜索生词本"
        placeholder="搜索单词、假名或释义…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="notebook-backup-actions">
        <button
          type="button"
          className="primary-button practice-entry"
          disabled={!words.size || importing || !progress.ready}
          onClick={() => startPractice()}
        >
          <BookOpen size={16} aria-hidden="true" />
          {canResume ? '继续上次练习' : next.length ? '开始练习' : '复习词汇'}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          aria-label="选择生词备份文件"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void importBackup(file);
          }}
        />
        <button
          type="button"
          className="text-button"
          disabled={importing}
          onClick={() => fileInput.current?.click()}
        >
          <Upload size={15} aria-hidden="true" /> {importing ? '正在导入…' : '导入生词'}
        </button>
        <button type="button" className="text-button" disabled={!words.size} onClick={exportBackup}>
          <Download size={15} aria-hidden="true" /> 导出生词
        </button>
      </div>
      {progress.loadFailed && <p role="alert">无法读取学习进度，请重新打开生词本。</p>}
      {feedback && (
        <p className="notebook-backup-feedback" role={feedback.error ? 'alert' : 'status'}>
          {feedback.text}
        </p>
      )}
      {!matches.length && (
        <p>{words.size ? '没有匹配的生词。' : '生词本还是空的，添加一个单词开始积累吧。'}</p>
      )}
      <div className="notebook-list">
        {matches.map((word) => (
          <div className="notebook-row" key={word.id}>
            <button
              className="related-word"
              aria-label={`探索生词${word.text}`}
              onClick={() => onSelect(word.id)}
            >
              <span lang="ja">
                {word.text}
                <small>
                  {[...new Set(word.entries.map((entry) => entry.reading_hiragana))].join(' / ')}
                </small>
              </span>
            </button>
            <button
              className="text-button notebook-row-practice"
              aria-label={`从这里练习：${word.text}`}
              disabled={importing || !progress.ready}
              onClick={() => startPractice(word.id)}
            >
              从这里练习
            </button>
            <button
              className="text-button"
              aria-label={`删除生词${word.text}`}
              onClick={() => setSaved(word.id, false)}
            >
              删除
            </button>
          </div>
        ))}
      </div>
      {round && (
        <NotebookPractice
          title="生词练习"
          returnLabel="返回生词本"
          cards={round.cards}
          startIndex={round.startIndex}
          availableCards={cards}
          personal
          onStudy={(card) => progress.recordCard(cardId(card))}
          vocab={vocab}
          speech={speech}
          message={message}
          onSetRemoved={(card, removed) => setSaved(wordId(card.word), !removed)}
          onNotify={onNotify}
          onClose={() => setRound(null)}
        />
      )}
    </dialog>
  );
}
