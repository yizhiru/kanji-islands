import { usePersonalData } from '../core/personalData';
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
  onRemoveMany,
  onSelect,
  onClose,
}: {
  vocab: Vocabulary;
  words: ReadonlySet<string>;
  setSaved: (id: string, saved: boolean) => Promise<boolean>;
  speech: PronunciationController;
  message: string;
  onNotify: (message: string) => void;
  onRemoveMany: (ids: string[]) => Promise<number>;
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
  const [labels, writeLabels] = usePersonalData('labels', {}, onNotify);
  const [group, setGroup] = useState('');
  const [tag, setTag] = useState('');
  const [selection, setSelection] = useState(new Set<string>());
  const [batch, setBatch] = useState(false);
  const [action, setAction] = useState('group');
  const [value, setValue] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  const listedWords = [...words].reverse().map((id) => vocab.get(id));
  const groups = [...new Set(listedWords.map((w) => labels[w.id]?.group).filter(Boolean))];
  const tags = [...new Set(listedWords.flatMap((w) => labels[w.id]?.tags ?? []))];
  const scoped = listedWords.filter(
    ({ id }) =>
      (!group || (labels[id]?.group ?? '') === group) && (!tag || labels[id]?.tags.includes(tag)),
  );
  const matches = scoped.filter((word) =>
    [
      word.text,
      ...word.entries.flatMap((entry) => [
        entry.reading_hiragana,
        ...entry.meanings_zh,
        ...entry.meanings_en,
      ]),
    ].some((text) => text.toLowerCase().includes(query.trim().toLowerCase())),
  );
  const checked = matches.filter((w) => selection.has(w.id));
  const targets = batch ? checked : matches;
  function resetSelection() {
    setConfirm(false);
    setSelection(new Set());
    setValue('');
  }
  function practiceSet() {
    speech.stop();
    onNotify('');
    setRound({ cards: targets.map((w) => ({ word: w.text })), startIndex: 0 });
  }
  function follow() {
    if (speech.drill) {
      speech.stop();
      return;
    }
    const items = targets.map((w) => ({
      word: w.text,
      reading: w.entries[0]?.reading_hiragana || (/^[ぁ-ゖァ-ヶー]+$/u.test(w.text) ? w.text : ''),
    }));
    if (
      !items.some((i) => i.reading && (speech.canPlay || speech.hasRecording(i.word, i.reading)))
    ) {
      setFeedback({ text: '没有可播放的读音，请检查日语朗读设置。', error: true });
      return;
    }
    setFeedback(undefined);
    speech.practice(items);
  }
  function organize() {
    const name = value.trim();
    const ok = writeLabels((current) => {
      const next = { ...current };
      for (const { id } of checked) {
        const old = current[id] ?? { group: '', tags: [] };
        const entry =
          action === 'group'
            ? { ...old, group: name }
            : {
                ...old,
                tags:
                  action === 'add'
                    ? [...new Set([...old.tags, name])]
                    : old.tags.filter((t) => t !== name),
              };
        if (entry.group || entry.tags.length) next[id] = entry;
        else delete next[id];
      }
      return next;
    });
    if (ok) {
      setFeedback({ text: '已更新 ' + checked.length + ' 个生词。' });
      resetSelection();
      setTag('');
      setGroup('');
    } else setFeedback({ text: '无法保存分组或标签，请检查存储空间。', error: true });
  }
  async function removeChecked() {
    setImporting(true);
    try {
      const count = await onRemoveMany(checked.map((w) => w.id));
      setFeedback({ text: '已移出 ' + Math.abs(count) + ' 个生词。' });
      resetSelection();
      setGroup('');
      setTag('');
    } catch {
      setFeedback({ text: '移出失败，请重试。', error: true });
    } finally {
      setImporting(false);
    }
  }
  function startPractice(firstWord?: string) {
    onNotify('');
    speech.stop();
    if (firstWord !== undefined) {
      const start = scoped.findIndex((word) => word.id === firstWord);
      if (start >= 0) {
        setRound({
          cards: scoped.slice(start).map((word) => ({ word: word.text })),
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
        onChange={(event) => {
          setQuery(event.target.value);
          resetSelection();
        }}
      />
      {words.size > 0 && (
        <div className="label-tools">
          <select
            aria-label="按分组筛选"
            value={group}
            onChange={(e) => {
              setGroup(e.target.value);
              resetSelection();
            }}
          >
            <option value="">全部分组</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <select
            aria-label="按标签筛选"
            value={tag}
            onChange={(e) => {
              setTag(e.target.value);
              resetSelection();
            }}
          >
            <option value="">全部标签</option>
            {tags.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <button
            className="text-button"
            aria-pressed={batch}
            onClick={() => {
              resetSelection();
              setBatch(!batch);
              setFeedback(undefined);
            }}
          >
            {batch ? '完成整理' : '批量整理'}
          </button>
        </div>
      )}
      {batch && words.size > 0 && (
        <section className="batch-editor" aria-label="整理生词">
          <div className="batch-line">
            <label>
              <input
                type="checkbox"
                checked={!!matches.length && checked.length === matches.length}
                onChange={(e) => {
                  setSelection(new Set(e.target.checked ? matches.map((w) => w.id) : []));
                  setConfirm(false);
                }}
              />
              全选当前结果
            </label>
            <span>已选 {checked.length} 词</span>
          </div>
          <div className="batch-line">
            <select
              aria-label="整理方式"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setValue('');
                setConfirm(false);
              }}
            >
              <option value="group">设置分组</option>
              <option value="add">添加标签</option>
              <option value="remove">移除标签</option>
            </select>
            <input
              aria-label="分组或标签名称"
              list="known-labels"
              maxLength={32}
              value={value}
              placeholder={action === 'group' ? '输入组名，留空移出组' : '输入标签名'}
              onChange={(e) => {
                setValue(e.target.value);
                setConfirm(false);
              }}
            />
            <datalist id="known-labels">
              {(action === 'group' ? groups : tags).map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <button
              className="secondary-button"
              disabled={importing || !checked.length || (action !== 'group' && !value.trim())}
              onClick={organize}
            >
              应用
            </button>
          </div>
          <div className="batch-line">
            {confirm ? (
              <>
                <span>从生词本移出 {checked.length} 词？</span>
                <button className="text-button" onClick={() => setConfirm(false)}>
                  取消
                </button>
                <button
                  className="text-button danger"
                  disabled={importing}
                  onClick={() => void removeChecked()}
                >
                  确认移出
                </button>
              </>
            ) : (
              <button
                className="text-button danger"
                disabled={!checked.length}
                onClick={() => setConfirm(true)}
              >
                批量移出
              </button>
            )}
          </div>
        </section>
      )}
      <div className="notebook-backup-actions">
        <button
          type="button"
          className="primary-button practice-entry"
          disabled={
            !words.size ||
            importing ||
            !progress.ready ||
            (!!(batch || group || tag) && !targets.length)
          }
          onClick={() => (batch || group || tag ? practiceSet() : startPractice())}
        >
          <BookOpen size={16} aria-hidden="true" />
          {batch || group || tag
            ? '练习所选词'
            : canResume
              ? '继续上次练习'
              : next.length
                ? '开始练习'
                : '复习词汇'}
        </button>
        <button
          className="text-button"
          onClick={follow}
          disabled={!speech.drill && !targets.length}
        >
          {speech.drill ? '停止跟读' : '连续跟读'}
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
      {speech.drill && (
        <p className="follow-status" role="status">
          {speech.drill.step} / {speech.drill.total} · {speech.drill.word}（{speech.drill.reading}）
          · {speech.drill.waiting ? '请跟读' : '正在朗读'}
        </p>
      )}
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
            {batch && (
              <input
                type="checkbox"
                aria-label={'选择生词' + word.text}
                checked={selection.has(word.id)}
                onChange={(e) => {
                  const next = new Set(selection);
                  if (e.target.checked) next.add(word.id);
                  else next.delete(word.id);
                  setSelection(next);
                  setConfirm(false);
                }}
              />
            )}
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
                {labels[word.id] && (
                  <small className="word-labels">
                    {[labels[word.id].group, ...labels[word.id].tags.map((t) => '#' + t)]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                )}
              </span>
            </button>
            {!batch && (
              <>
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
              </>
            )}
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
          onStudy={(card, rating) => progress.recordCard(cardId(card), rating)}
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
