import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkMinus,
  Check,
  Eye,
  EyeOff,
  Keyboard,
  LogOut,
  RotateCcw,
  Volume2,
  X,
} from 'lucide-react';
import type { PronunciationController } from '../core/usePronunciation';
import { practiceAnswer, type PracticeCard } from '../core/practiceBooks';
import { wordId, type Vocabulary } from '../core/vocabulary';
import { ratings, type Rating } from '../core/review';
import { WordReadings } from './WordReadings';

const shortcuts = {
  kana: { key: 'A', label: '显示或隐藏假名' },
  meaning: { key: 'S', label: '显示或隐藏释义' },
  speak: { key: 'D', label: '朗读当前词' },
  next: { key: 'ArrowRight F', label: '下一个词，或完成本轮' },
  previous: { key: 'ArrowLeft', label: '上一个词' },
  help: { key: 'G', label: '打开或关闭快捷键说明' },
  exit: { key: 'Escape', label: '关闭说明，或退出当前练习' },
} as const;
const keySymbols: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc' };

interface Props {
  cards: readonly PracticeCard[];
  availableCards: readonly PracticeCard[];
  startIndex?: number;
  personal?: boolean;
  onStudy: (card: PracticeCard, rating: Rating) => Promise<unknown>;
  matchEnglishSense?: boolean;
  title: string;
  returnLabel?: string;
  vocab: Vocabulary;
  speech: PronunciationController;
  message: string;
  onSetRemoved: (card: PracticeCard, removed: boolean) => boolean | Promise<boolean>;
  onNotify: (message: string) => void;
  onClose: () => void;
}

export function NotebookPractice(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { stop } = props.speech;
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => {
      stop();
      element.close();
    };
  }, [stop]);
  return (
    <dialog
      ref={dialog}
      className="practice-dialog"
      aria-labelledby="practice-title"
      onCancel={(event) => {
        if (event.target !== event.currentTarget || event.defaultPrevented) return;
        event.preventDefault();
        props.onClose();
      }}
    >
      <PracticeCards {...props} />
    </dialog>
  );
}

export function PracticeCards({
  cards: initialCards,
  availableCards,
  startIndex = 0,
  personal = false,
  onStudy,
  matchEnglishSense,
  title,
  returnLabel = '返回词本选择',
  vocab,
  speech,
  message,
  onSetRemoved,
  onNotify,
  onClose,
  embedded = false,
  active = true,
}: Props & { embedded?: boolean; active?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const wordButton = useRef<HTMLButtonElement>(null);
  const exitButton = useRef<HTMLButtonElement>(null);
  // A round keeps its original order and length as familiar words are removed.
  const [cards, setCards] = useState(initialCards);
  const [index, setIndex] = useState(startIndex);
  const [showKana, setShowKana] = useState(false);
  const [showMeaning, setShowMeaning] = useState(false);
  const [removed, setRemoved] = useState<PracticeCard | null>(null);
  const [saving, setSaving] = useState(false);
  const available = useMemo(
    () => new Set(availableCards.map((item) => (personal ? wordId(item.word) : item))),
    [availableCards, personal],
  );
  const isAvailable = (item: PracticeCard) => available.has(personal ? wordId(item.word) : item);
  const card = cards[index];
  const first = cards.findIndex(isAvailable);
  const previous = cards.findLastIndex((item, position) => position < index && isAvailable(item));
  const next = cards.findIndex((item, position) => position > index && isAvailable(item));
  const nextPosition = next < 0 ? cards.length : next;
  const answer = card && practiceAnswer(card, vocab, matchEnglishSense);
  const { stop } = speech;
  useEffect(() => {
    const element = panel.current?.closest('dialog');
    if (!element || !active) return;
    function shortcut(event: KeyboardEvent) {
      const target = event.target instanceof HTMLElement ? event.target : undefined;
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        target?.isContentEditable ||
        target?.closest('input:not([type="radio"]), textarea, select') ||
        (target?.matches('input[type="radio"]') && event.key.startsWith('Arrow'))
      )
        return;
      const key = event.key.toLowerCase();
      if (key === 'escape') return;
      const scope = help.current?.open ? help.current : panel.current;
      const button = Array.from(
        scope?.querySelectorAll<HTMLButtonElement>('button[aria-keyshortcuts]') ?? [],
      ).find(
        (item) =>
          (scope instanceof HTMLDialogElement || item.closest('dialog') === element) &&
          item.getAttribute('aria-keyshortcuts')?.toLowerCase().split(' ').includes(key),
      );
      if (!button) return;
      event.preventDefault();
      if (!event.repeat && (!saving || key === shortcuts.help.key.toLowerCase())) button.click();
    }
    function cancel(event: Event) {
      if (saving && event.target === element) event.preventDefault();
    }
    element.addEventListener('keydown', shortcut);
    element.addEventListener('cancel', cancel);
    return () => {
      element.removeEventListener('keydown', shortcut);
      element.removeEventListener('cancel', cancel);
    };
  }, [active, saving]);

  useEffect(() => {
    const element = panel.current?.closest('dialog');
    // Removing a card can disable or unmount the button that held focus.
    if (active && !saving && element?.open && !element.contains(document.activeElement)) {
      (wordButton.current ?? exitButton.current)?.focus({ preventScroll: true });
    }
  }, [active, index, saving]);

  const moveTo = (position: number) => {
    if (active) {
      stop();
      onNotify('');
    }
    setShowKana(false);
    setShowMeaning(false);
    setIndex(position);
    setRemoved(null);
  };

  useEffect(() => {
    if (!saving && card && !isAvailable(card)) moveTo(nextPosition);
  });

  async function advance(rating: Rating = 'good') {
    if (!card || saving) return;
    setSaving(true);
    try {
      if (!(await onStudy(card, rating))) return;
      if (rating === 'again' && !cards.includes(card, index + 1)) {
        setCards([...cards, card]);
      } else if (rating !== 'again' && cards.includes(card, index + 1)) {
        const remaining = cards.filter((item, i) => i <= index || item !== card);
        setCards(remaining);
        const following = remaining.findIndex((item, i) => i > index && isAvailable(item));
        moveTo(following < 0 ? remaining.length : following);
        return;
      }
      moveTo(nextPosition);
    } finally {
      setSaving(false);
    }
  }

  async function changeRemoval(target: PracticeCard, remove: boolean) {
    setSaving(true);
    try {
      if (await onSetRemoved(target, remove)) {
        moveTo(remove ? nextPosition : cards.indexOf(target));
        if (remove) setRemoved(target);
      }
    } catch {
      onNotify('词本保存失败，请重试。');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div ref={panel} className="practice-layout">
      <header className="practice-header">
        {!embedded && <h2 id="practice-title">{title}</h2>}
        <span aria-live="polite">
          {Math.min(index + 1, cards.length)} / {cards.length}
        </span>
        <div className="practice-header-actions">
          <button
            className="text-button"
            aria-haspopup="dialog"
            aria-keyshortcuts={shortcuts.help.key}
            onClick={() => help.current?.showModal()}
          >
            <Keyboard size={16} /> 快捷键 <kbd aria-hidden="true">{shortcuts.help.key}</kbd>
          </button>
          {!embedded && (
            <button
              className="secondary-button"
              ref={exitButton}
              aria-keyshortcuts={shortcuts.exit.key}
              disabled={saving}
              onClick={onClose}
            >
              <LogOut size={16} />
              退出练习 <kbd aria-hidden="true">Esc</kbd>
            </button>
          )}
        </div>
      </header>
      <progress
        className="practice-progress"
        aria-label="练习进度"
        max={cards.length || 1}
        value={Math.min(index + 1, cards.length)}
      />
      <div className="practice-main">
        {card ? (
          <>
            <section className="practice-card" aria-label="当前单词">
              {card.lesson && <small>{card.lesson}</small>}
              <button
                className="practice-word"
                ref={wordButton}
                lang="ja"
                aria-keyshortcuts={shortcuts.speak.key}
                aria-label={`朗读${card.word}`}
                onClick={() => speech.playWord(card.word, answer.readings[0] ?? '')}
              >
                {card.word}
                <Volume2 size={23} aria-hidden="true" />
                <kbd aria-hidden="true">{shortcuts.speak.key}</kbd>
              </button>
              {showKana ? (
                <p className="practice-kana" lang="ja">
                  {answer.readings.length ? (
                    <WordReadings word={card.word} readings={answer.readings} />
                  ) : (
                    '暂无假名'
                  )}
                </p>
              ) : (
                <p className="practice-hint">
                  {speech.speaking ? '正在朗读…' : '先自己读一遍，再点单词听发音'}
                </p>
              )}
              {showMeaning && <p className="practice-meaning">{answer.meaning || '暂无释义'}</p>}
            </section>
            <div className="practice-reveal">
              <button
                className="secondary-button"
                aria-keyshortcuts={shortcuts.kana.key}
                aria-pressed={showKana}
                onClick={() => setShowKana(!showKana)}
              >
                {showKana ? <EyeOff size={15} /> : <Eye size={15} />}
                {showKana ? '隐藏假名' : '显示假名'}{' '}
                <kbd aria-hidden="true">{shortcuts.kana.key}</kbd>
              </button>
              <button
                className="text-button"
                aria-keyshortcuts={shortcuts.meaning.key}
                aria-pressed={showMeaning}
                onClick={() => setShowMeaning(!showMeaning)}
              >
                {showMeaning ? '隐藏释义' : '显示释义'}{' '}
                <kbd aria-hidden="true">{shortcuts.meaning.key}</kbd>
              </button>
            </div>
            <div className="review-ratings" role="group" aria-label="记忆程度">
              {(Object.keys(ratings) as Rating[]).map((rating, i) => (
                <button
                  key={rating}
                  type="button"
                  aria-label={ratings[rating]}
                  disabled={saving}
                  aria-keyshortcuts={String(i + 1)}
                  onClick={() => void advance(rating)}
                >
                  {ratings[rating]}
                  <small>
                    {rating === 'again'
                      ? '本轮再练'
                      : rating === 'hard'
                        ? '缩短间隔'
                        : rating === 'good'
                          ? '正常复习'
                          : '延长间隔'}
                  </small>
                </button>
              ))}
            </div>
          </>
        ) : (
          <section className="practice-card">
            <Check size={32} />
            <h3>本轮练习完成</h3>
            {first >= 0 && (
              <button
                className="secondary-button"
                disabled={saving}
                onClick={() => {
                  setCards(initialCards);
                  moveTo(first);
                }}
              >
                <RotateCcw size={15} />
                再练一轮
              </button>
            )}
          </section>
        )}
        {removed && (
          <div className="practice-feedback">
            <span role="status">
              已将「{removed.word}」移出{personal ? '生词本' : '本词本'}
            </span>
            <button
              className="text-button"
              disabled={saving}
              onClick={() => void changeRemoval(removed, false)}
            >
              撤回移除
            </button>
          </div>
        )}
        {message && (
          <p className="practice-feedback" role="status">
            {message}
          </p>
        )}
      </div>
      <footer className="practice-actions">
        {card ? (
          <>
            <button
              className="text-button"
              disabled={saving}
              onClick={() => void changeRemoval(card, true)}
            >
              <BookmarkMinus size={17} />
              {personal ? '移出生词本' : '从本词本移除'}
            </button>
            <div className="practice-navigation">
              <button
                className="secondary-button"
                disabled={saving || previous < 0}
                aria-keyshortcuts={shortcuts.previous.key}
                onClick={() => moveTo(previous)}
              >
                上一个 <kbd aria-hidden="true">←</kbd>
              </button>
              <button
                className="primary-button"
                disabled={saving}
                aria-keyshortcuts={shortcuts.next.key}
                onClick={() => void advance()}
              >
                {next < 0 ? '完成练习' : '下一个'} <kbd aria-hidden="true">→</kbd>
              </button>
            </div>
          </>
        ) : (
          <button className="primary-button" onClick={onClose}>
            {returnLabel}
          </button>
        )}
      </footer>
      <dialog
        className="settings-dialog practice-shortcuts"
        ref={help}
        aria-labelledby="practice-shortcuts-title"
      >
        <div className="modal-heading">
          <h2 id="practice-shortcuts-title">练习快捷键</h2>
          <button
            className="icon-button"
            aria-label="关闭快捷键说明"
            aria-keyshortcuts={shortcuts.help.key}
            onClick={() => help.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <p>数字键 1–4 对应忘记了、有点难、记得、很简单。直接前进按「记得」记录。</p>
        <dl>
          {Object.values(shortcuts).map(({ key, label }) => (
            <div key={key}>
              <dt>
                <kbd>
                  {key
                    .split(' ')
                    .map((part) => keySymbols[part] ?? part)
                    .join(' / ')}
                </kbd>
              </dt>
              <dd>{label}</dd>
            </div>
          ))}
        </dl>
      </dialog>
    </div>
  );
}
