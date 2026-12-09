import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Download, Upload, X } from 'lucide-react';
import { useNotebookPracticeBook } from '../core/notebook';
import {
  deletePracticeBook,
  loadPracticeBooks,
  loadRemovedCards,
  parsePracticeCsv,
  restorePracticeCards,
  savePracticeBook,
  setCardRemoved,
  type PracticeBook,
  type PracticeCard,
} from '../core/practiceBooks';
import { parseQuizBook, quizLabels } from '../core/quizBook';
import { bundledQuizzes, loadBundledQuiz, quizCoverage, type QuizBook } from '../core/quizSources';
import { n2Book as n2, shikkenBooks, shikkenLevels } from '../core/shikken';
import {
  migrateStudyProgress,
  orderedNotebookCards,
  prioritizeStudyKeys,
  useStudyProgress,
} from '../core/studyProgress';
import type { PronunciationController } from '../core/usePronunciation';
import { type Vocabulary, wordId } from '../core/vocabulary';
import { wordReadingKey } from '../core/japaneseText';
import { BookPractice } from './BookPractice';
import type { StudyCard } from '../core/quizSession';

// Keep the existing removal identifiers. Imported rows keep their original indices.
function removalKey(book: PracticeBook, card: PracticeCard, row: number) {
  return shikkenLevels.has(book.id) ? JSON.stringify([card.word, card.reading]) : String(row);
}

function studyKey(book: PracticeBook, card: PracticeCard, row: number) {
  if (book.id === 'notebook') return wordId(card.word);
  if (shikkenLevels.has(book.id)) return wordReadingKey(card.word, card.reading ?? '');
  return String(row);
}

function resumeOrder(
  book: PracticeBook,
  cards: readonly StudyCard[],
  { legacyGroup, legacyOrder }: ReturnType<typeof useStudyProgress>,
) {
  if (book.id === 'notebook') {
    const lookup = new Map(cards.map((item) => [item.card, item]));
    return orderedNotebookCards(
      cards.map((item) => item.card),
      legacyOrder,
    ).map((card) => lookup.get(card)!);
  }
  // The old selector only recorded a starting point, so all unstudied words remain eligible.
  if (legacyGroup && book.cards[legacyGroup * 20]) {
    const later = new Set(book.cards.slice(legacyGroup * 20));
    const index = cards.findIndex(({ card }) => later.has(card));
    if (index > 0) return [...cards.slice(index), ...cards.slice(0, index)];
  }
  return cards;
}

interface Props {
  words: ReadonlySet<string>;
  setSaved: (id: string, saved: boolean) => Promise<boolean>;
  vocab: Vocabulary;
  speech: PronunciationController;
  message: string;
  onNotify: (message: string) => void;
  onClose: () => void;
}

export default function PracticeLibrary({
  words,
  setSaved,
  vocab,
  speech,
  message,
  onNotify,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [books, setBooks] = useState<PracticeBook[]>([]);
  const [removals, setRemovals] = useState(new Map<string, Set<string>>());
  const notebook = useNotebookPracticeBook(words, vocab);
  const bookGroups = [
    { label: 'N5–N1 核心词库', books: shikkenBooks },
    { label: '自定义词本', books: [notebook, ...books] },
  ];
  const choices = bookGroups.flatMap((group) => group.books);
  const [selected, setSelected] = useState(words.size ? notebook.id : n2.id);
  const book: PracticeBook = choices.find((item) => item.id === selected) ?? n2;
  const personal = book.id === notebook.id;
  const shikkenLevel = shikkenLevels.get(book.id);
  const bundledFile = bundledQuizzes.get(book.id);
  const useSharedQuiz = !shikkenLevel && !book.source;
  const [quizFiles, setQuizFiles] = useState(new Map<string, QuizBook | null>());
  const [practicing, setPracticing] = useState(false);
  const [busy, setBusy] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [draftGoal, setDraftGoal] = useState<string | null>(null);
  const progress = useStudyProgress(book.id, onNotify);

  const catalog = useMemo(() => {
    const result = new Map<string, StudyCard[]>();
    for (const source of [...shikkenBooks, ...books]) {
      const excluded = removals.get(source.id);
      result.set(
        source.id,
        source.cards.flatMap((card, row) =>
          excluded?.has(removalKey(source, card, row))
            ? []
            : [{ key: studyKey(source, card, row), card }],
        ),
      );
    }
    return result;
  }, [books, removals]);

  const available = useMemo(
    () =>
      catalog.get(book.id) ??
      book.cards.map((card, row) => ({ key: studyKey(book, card, row), card })),
    [book, catalog],
  );
  const needsBundled = useSharedQuiz && available.length > 0;
  const requiredFiles = useMemo(
    () => (bundledFile ? [bundledFile] : needsBundled ? [...bundledQuizzes.values()] : []),
    [bundledFile, needsBundled],
  );
  const quizFailed = requiredFiles.some((file) => quizFiles.get(file) === null);
  const quizLoading = requiredFiles.some((file) => !quizFiles.has(file));
  const quiz = useMemo(() => {
    if (quizFailed || quizLoading) return undefined;
    const sources = requiredFiles.flatMap((file) => quizFiles.get(file) ?? []);
    const imported = useSharedQuiz
      ? books.filter((source) => source.source).sort((a, b) => a.id.localeCompare(b.id))
      : [];
    return quizCoverage(available, [...sources, ...imported]);
  }, [available, books, quizFailed, quizFiles, quizLoading, requiredFiles, useSharedQuiz]);

  useEffect(() => {
    const missing = requiredFiles.filter((file) => !quizFiles.has(file));
    if (!missing.length) return;
    let active = true;
    void Promise.allSettled(missing.map(loadBundledQuiz)).then((results) => {
      if (!active) return;
      setQuizFiles((current) => {
        const loaded = new Map(current);
        for (const [index, result] of results.entries()) {
          loaded.set(missing[index], result.status === 'fulfilled' ? result.value : null);
        }
        return loaded;
      });
    });
    return () => {
      active = false;
    };
  }, [quizFiles, requiredFiles]);

  function retryQuiz() {
    setQuizFiles((current) => {
      const retry = new Map(current);
      for (const file of requiredFiles) if (retry.get(file) === null) retry.delete(file);
      return retry;
    });
  }

  const ordered = resumeOrder(book, available, progress);
  const { done, next } = prioritizeStudyKeys(
    ordered,
    (item) => item.key,
    progress.learned,
    progress.today,
    progress.goal,
  );
  const review = done.length ? done : ordered.slice(0, progress.goal);
  const today = next.length ? [...done, ...next] : review;
  const cardCount = available.filter(({ key }) => progress.cards.has(key)).length;
  const quizHistory = new Map<string, { correct: number; incorrect: number }>();
  for (const attempt of Object.values(progress.quiz)) {
    const type = quizLabels[attempt.type];
    const tally = quizHistory.get(type) ?? { correct: 0, incorrect: 0 };
    tally.correct += attempt.correct;
    tally.incorrect += attempt.incorrect;
    quizHistory.set(type, tally);
  }

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    let active = true;
    Promise.all([loadPracticeBooks(), loadRemovedCards()])
      .then(([loaded, removed]) => {
        if (!active) return;
        const byBook = new Map<string, Set<string>>();
        for (const { bookId, key } of removed) {
          const keys = byBook.get(bookId) ?? new Set<string>();
          keys.add(key);
          byBook.set(bookId, keys);
        }
        setRemovals(byBook);
        setBooks(loaded);
      })
      .catch(() => {
        if (active) setFeedback('无法读取本机的词本和练习记录，请重新打开词本练习。');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
      element.close();
    };
  }, []);

  function selectBook(next: PracticeBook) {
    setSelected(next.id);
    setConfirmDelete(false);
    setFeedback('');
    setDraftGoal(null);
  }

  async function changeCardRemoval(card: PracticeCard, removed: boolean) {
    if (personal) return setSaved(wordId(card.word), !removed);
    const key = removalKey(book, card, book.cards.indexOf(card));
    await setCardRemoved(book.id, key, removed);
    setRemovals((current) => {
      const updated = new Set(current.get(book.id));
      if (removed) updated.add(key);
      else updated.delete(key);
      return new Map(current).set(book.id, updated);
    });
    return true;
  }

  async function restoreBook() {
    setBusy(true);
    try {
      await restorePracticeCards(book.id);
      setRemovals((current) => {
        const next = new Map(current);
        next.delete(book.id);
        return next;
      });
    } catch {
      setFeedback('恢复词条失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  async function importBook(file: File) {
    setBusy(true);
    setFeedback('');
    try {
      if (file.size > 5 * 1024 * 1024)
        throw new Error('请选择 5 MB 以内的 UTF-8 CSV 或 JSON 文件。');
      const content = await file.text();
      const imported = /\.json$/i.test(file.name)
        ? parseQuizBook(content)
        : {
            cards: parsePracticeCsv(content),
            name: file.name.replace(/\.csv$/i, '').trim() || '自定义词本',
          };
      const names = new Set(choices.map((item) => item.name));
      let name = imported.name;
      for (let i = 2; names.has(name); i++) name = `${imported.name}（${i}）`;
      const newBook = { ...imported, id: crypto.randomUUID(), name };
      await savePracticeBook(newBook);
      setBooks((current) => [...current, newBook]);
      selectBook(newBook);
    } catch (error) {
      setFeedback(
        error instanceof Error && !(error instanceof DOMException)
          ? error.message
          : '词本保存失败，请检查本机存储空间后重试。',
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeBook() {
    setBusy(true);
    try {
      await migrateStudyProgress();
      await deletePracticeBook(book.id);
      setBooks((current) => current.filter((item) => item.id !== book.id));
      selectBook(n2);
    } catch {
      setFeedback('词本删除失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  function start() {
    onNotify('');
    speech.stop();
    setPracticing(true);
  }

  return (
    <dialog
      ref={dialog}
      className="settings-dialog library-dialog"
      aria-labelledby="library-title"
      onCancel={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-heading">
        <h2 id="library-title">词本练习</h2>
        <button className="icon-button" aria-label="关闭词本练习" onClick={onClose}>
          <X size={19} />
        </button>
      </div>
      <label className="library-field">
        选择词本
        <select
          value={book.id}
          disabled={busy}
          onChange={(event) =>
            selectBook(choices.find((item) => item.id === event.target.value) ?? n2)
          }
        >
          {bookGroups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.books.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ·{' '}
                  {(catalog.get(item.id)?.length ?? item.cards.length).toLocaleString()} 条
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {available.length > 0 ? (
        <>
          <div className="library-daily">
            <div>
              <h3>今日学习</h3>
              <p className="library-note" aria-live="polite">
                {progress.ready
                  ? `已完成 ${progress.today.size} / ${progress.goal} 词${next.length > 0 ? ` · 待学 ${next.length} 词` : ''}`
                  : progress.loadFailed
                    ? '无法读取学习进度，请重新打开词本练习。'
                    : '正在读取学习进度…'}
              </p>
            </div>
            <label className="library-goal">
              每日词量
              <input
                key={book.id}
                type="number"
                min={1}
                disabled={busy || !progress.ready}
                value={progress.ready ? (draftGoal ?? progress.goal) : ''}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => {
                  setDraftGoal(event.currentTarget.value);
                  void progress.setGoal(event.currentTarget.valueAsNumber);
                }}
                onBlur={() => setDraftGoal(null)}
              />
            </label>
          </div>
          <div className="library-start">
            <button
              className="primary-button"
              disabled={busy || !progress.ready || !today.length}
              onClick={start}
            >
              {next.length || quiz?.covered
                ? done.length && next.length
                  ? '继续上次练习'
                  : '开始练习'
                : '复习词汇'}
              <ArrowRight size={16} />
            </button>
          </div>
          {cardCount > 0 && <p className="library-note">已用卡片练过 {cardCount} 词。</p>}
          {progress.reviewed.size > 0 && (
            <p className="library-note">今日已复习旧错题 {progress.reviewed.size} 道。</p>
          )}
          {quizHistory.size > 0 && (
            <details className="library-source">
              <summary>按题型查看作答记录</summary>
              <ul className="library-note">
                {Array.from(quizHistory, ([type, { correct, incorrect }]) => (
                  <li key={type}>
                    {type} · 答对 {correct} 次 · 答错 {incorrect} 次
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      ) : (
        !busy && (
          <p className="library-note">
            {personal
              ? '还没有生词。在单词详情中点击「加入生词本」，就能在这里练习。'
              : '这个词本的词已全部移除。'}
            {!personal && (
              <button className="text-button" onClick={() => void restoreBook()}>
                恢复全部 {book.cards.length} 条词汇
              </button>
            )}
          </p>
        )
      )}
      <section className="library-import" aria-label="自定义词本">
        <h3>自定义词本</h3>
        <p className="library-note" id="practice-import-help">
          支持 CSV 词表和汉字岛 JSON 题库。导入后可在「选择词本」中找到。
        </p>
        <div className="library-tools">
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv,.json,application/json"
            aria-label="选择练习词本文件"
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void importBook(file);
            }}
          />
          <button
            className="secondary-button"
            aria-describedby="practice-import-help"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            <Upload size={15} /> 导入词本或题库
          </button>
          <a
            className="text-button"
            href={`${import.meta.env.BASE_URL}practice-example.csv`}
            download="练习词本示例.csv"
          >
            <Download size={15} /> 下载示例
          </a>
          {!personal && !shikkenLevel && !confirmDelete && (
            <button className="text-button" disabled={busy} onClick={() => setConfirmDelete(true)}>
              删除此词本
            </button>
          )}
        </div>
        {confirmDelete && (
          <div className="library-delete">
            <p>从本机删除「{book.name}」？</p>
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              取消
            </button>
            <button className="text-button" disabled={busy} onClick={() => void removeBook()}>
              确认删除
            </button>
          </div>
        )}
        {feedback && (
          <p role="alert" className="library-error">
            {feedback}
          </p>
        )}
      </section>
      {practicing && (
        <BookPractice
          key={book.id}
          book={book}
          quiz={quiz}
          onRetryQuiz={quizFailed ? retryQuiz : undefined}
          available={available}
          today={today}
          done={done}
          next={next}
          progress={progress}
          personal={personal}
          matchEnglishSense={Boolean(shikkenLevel)}
          vocab={vocab}
          speech={speech}
          message={message}
          onStudyCard={(card) =>
            progress.recordCard(studyKey(book, card, book.cards.indexOf(card)))
          }
          onSetRemoved={changeCardRemoval}
          onNotify={onNotify}
          onClose={() => setPracticing(false)}
        />
      )}
    </dialog>
  );
}
