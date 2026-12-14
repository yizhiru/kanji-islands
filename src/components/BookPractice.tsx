import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { quizCategories, quizCategoryOf, type QuizCategory } from '../core/quizBook';
import {
  buildQuestions,
  priorWrongQuestions,
  questionRelations,
  type QuizEntry,
  type StudyCard,
} from '../core/quizSession';
import type { QuizCoverage } from '../core/quizSources';
import type { PracticeBook, PracticeCard } from '../core/practiceBooks';
import { shikkenLevels } from '../core/shikken';
import { type PracticeMode, type useStudyProgress } from '../core/studyProgress';
import type { PronunciationController } from '../core/usePronunciation';
import type { Vocabulary } from '../core/vocabulary';
import { PracticeCards } from './NotebookPractice';
import { QuizCoverageSummary } from './QuizCoverageSummary';
import { QuizPractice } from './QuizPractice';
import type { Rating } from '../core/review';
import { StudyWordProgress } from './StudyWordProgress';

const quizRubyPreference = 'kanji-islands.quiz-ruby';

function loadQuizRubyPreference() {
  try {
    return localStorage.getItem(quizRubyPreference) !== 'off';
  } catch {
    return true;
  }
}

interface Props {
  book: PracticeBook;
  quiz: QuizCoverage | undefined;
  onRetryQuiz?: () => void;
  available: readonly StudyCard[];
  today: readonly StudyCard[];
  done: readonly StudyCard[];
  next: readonly StudyCard[];
  progress: ReturnType<typeof useStudyProgress>;
  personal: boolean;
  matchEnglishSense: boolean;
  vocab: Vocabulary;
  speech: PronunciationController;
  message: string;
  onStudyCard: (card: PracticeCard, rating: Rating) => Promise<unknown>;
  onSetRemoved: (card: PracticeCard, removed: boolean) => Promise<boolean>;
  onNotify: (message: string) => void;
  onClose: () => void;
}

type QuizFilter = QuizCategory | 'all';
type QuizRound = {
  category: QuizFilter;
  entries: QuizEntry[];
  links: Awaited<ReturnType<typeof questionRelations>>;
  pending: ReadonlySet<string>;
  cardWarmup: ReadonlySet<string>;
};

export function BookPractice({
  book,
  quiz,
  onRetryQuiz,
  available,
  today,
  done,
  next,
  progress,
  personal,
  matchEnglishSense,
  vocab,
  speech,
  message,
  onStudyCard,
  onSetRemoved,
  onNotify,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const progressPanelId = useId();
  const [progressOpen, setProgressOpen] = useState(false);
  const [quizRound, setQuizRound] = useState<QuizRound>();
  const hasQuiz = Boolean(quiz?.covered || quizRound);
  const [selectedMode, setMode] = useState<PracticeMode>(progress.mode);
  const mode = hasQuiz ? selectedMode : 'cards';
  const cardsForToday = () => ({
    cards: today.map(({ card }) => card),
    startIndex: next.length ? done.length : 0,
  });
  const [cardRound, setCardRound] = useState(() => (mode === 'cards' ? cardsForToday() : null));
  const [quizCategory, setQuizCategory] = useState<QuizFilter>('all');
  const [showRuby, setShowRuby] = useState(loadQuizRubyPreference);
  const [roundError, setRoundError] = useState(false);
  const needQuiz = mode === 'quiz' || quizRound !== undefined;

  const quizToday =
    needQuiz && quiz ? today.map((item) => quiz.cardsByKey.get(item.key) ?? item) : [];
  const quizEntries = buildQuestions(quizToday);
  const olderMistakes =
    needQuiz && quiz
      ? priorWrongQuestions(
          [...quiz.cardsByKey.values()],
          quizToday,
          progress.learned,
          progress.quiz,
          progress.date,
        )
      : [];
  const reviewLimit = 3;
  const regularCounts = new Map<QuizCategory, number>();
  const reviewCounts = new Map<QuizCategory, number>();
  for (const { question } of quizEntries) {
    const category = quizCategoryOf(question);
    regularCounts.set(category, (regularCounts.get(category) ?? 0) + 1);
  }
  for (const { question } of olderMistakes) {
    const category = quizCategoryOf(question);
    reviewCounts.set(category, (reviewCounts.get(category) ?? 0) + 1);
  }
  const matchesCategory = (entry: QuizEntry) =>
    quizCategory === 'all' || quizCategoryOf(entry.question) === quizCategory;
  const scheduled = quizEntries.filter(matchesCategory);
  const unanswered = scheduled.filter(({ id }) => !progress.answered.has(id));
  const reviews = olderMistakes.filter(matchesCategory).slice(0, reviewLimit);
  const selection = [...(unanswered.length || reviews.length ? unanswered : scheduled), ...reviews];
  const canPrepare = selection.length > 0;
  const { stop } = speech;

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => {
      stop();
      element.close();
    };
  }, [stop]);

  const prepareQuiz = useEffectEvent(async (isActive: () => boolean) => {
    try {
      const keys = new Set(selection.flatMap(({ studied }) => studied));
      const links = await questionRelations(
        available
          .filter(({ key }) => keys.has(key))
          .map((item) => quiz?.cardsByKey.get(item.key) ?? item),
        selection,
      );
      if (!isActive()) return;
      setQuizRound({
        category: quizCategory,
        entries: selection,
        links,
        pending: new Set(next.map(({ key }) => key)),
        cardWarmup: new Set(
          done.filter(({ key }) => progress.cards.has(key)).map(({ key }) => key),
        ),
      });
    } catch {
      if (isActive()) setRoundError(true);
    }
  });

  useEffect(() => {
    if (mode !== 'quiz' || quizRound || !canPrepare || roundError) return;
    let active = true;
    void prepareQuiz(() => active);
    return () => {
      active = false;
    };
  }, [mode, quizRound, quizCategory, canPrepare, roundError]);

  function chooseMode(selected: PracticeMode) {
    stop();
    onNotify('');
    if (selected === 'cards' && !cardRound) setCardRound(cardsForToday());
    setMode(selected);
    void progress.setMode(selected);
  }

  function chooseCategory(category: QuizFilter) {
    stop();
    onNotify('');
    setRoundError(false);
    setQuizRound(undefined);
    setQuizCategory(category);
  }

  function chooseRuby(enabled: boolean) {
    setShowRuby(enabled);
    try {
      localStorage.setItem(quizRubyPreference, enabled ? 'on' : 'off');
    } catch {
      // The switch remains usable when settings cannot be saved.
    }
  }

  const hasQuestions = quizEntries.length > 0 || olderMistakes.length > 0 || Boolean(quizRound);
  const displayedReviews = quizRound
    ? quizRound.entries.filter((entry) => entry.review).length
    : reviews.length;
  const shikkenLevel = shikkenLevels.get(book.id);
  const quizSources = mode === 'quiz' ? (book.source ? [book.source] : (quiz?.sources ?? [])) : [];

  return (
    <dialog
      ref={dialog}
      className="practice-dialog book-practice"
      aria-labelledby="book-practice-title"
      onCancel={(event) => {
        if (event.target !== event.currentTarget || event.defaultPrevented) return;
        event.preventDefault();
        onClose();
      }}
    >
      <div className="book-practice-shell">
        <header className="book-practice-top">
          <div className="practice-header">
            <h2 id="book-practice-title">{book.name}</h2>
            <button className="secondary-button" type="button" onClick={onClose}>
              <X size={16} aria-hidden="true" /> 退出练习
            </button>
          </div>
          <div className="book-practice-toolbar">
            {hasQuiz && (
              <fieldset className="practice-mode-selector">
                <legend className="sr-only">练习模式</legend>
                <label>
                  <input
                    className="sr-only"
                    name="study-mode"
                    type="radio"
                    checked={mode === 'cards'}
                    onChange={() => chooseMode('cards')}
                  />
                  <span>卡片复习</span>
                </label>
                <label>
                  <input
                    className="sr-only"
                    name="study-mode"
                    type="radio"
                    checked={mode === 'quiz'}
                    onChange={() => chooseMode('quiz')}
                  />
                  <span>语境练习</span>
                </label>
              </fieldset>
            )}
            <div className="book-practice-overview">
              <p className="book-practice-daily" aria-live="polite">
                今日进度{' '}
                <strong>
                  {progress.today.size} / {progress.goal} 词
                </strong>
              </p>
              <button
                className="text-button book-progress-toggle"
                type="button"
                aria-expanded={progressOpen}
                aria-controls={progressPanelId}
                onClick={() => setProgressOpen((isOpen) => !isOpen)}
              >
                {progressOpen ? '收起词本进度' : '查看词本进度'}
                <ChevronDown aria-hidden="true" size={14} />
              </button>
            </div>
          </div>
        </header>
        <div id={progressPanelId} hidden={!progressOpen}>
          {quiz?.covered === 0 && <QuizCoverageSummary covered={0} total={quiz.total} />}
          <StudyWordProgress cards={available} learned={progress.learned} />
        </div>
        {onRetryQuiz && (
          <p className="library-note quiz-coverage">
            <span role="status">无法加载语境题库。</span>{' '}
            <button className="text-button" type="button" onClick={onRetryQuiz}>
              重试
            </button>
          </p>
        )}
        {cardRound && (
          <div className="book-practice-panel" hidden={mode !== 'cards'}>
            <PracticeCards
              title={book.name}
              cards={cardRound.cards}
              startIndex={cardRound.startIndex}
              availableCards={available.map(({ card }) => card)}
              personal={personal}
              matchEnglishSense={matchEnglishSense}
              vocab={vocab}
              speech={speech}
              message={message}
              onStudy={onStudyCard}
              onSetRemoved={onSetRemoved}
              onNotify={onNotify}
              onClose={onClose}
              embedded
              active={mode === 'cards'}
            />
          </div>
        )}
        {needQuiz && (
          <div className="book-practice-panel" hidden={mode !== 'quiz'}>
            {quiz && <QuizCoverageSummary covered={quiz.covered} total={quiz.total} />}
            {hasQuestions && (
              <div className="book-quiz-tools">
                <label className="book-quiz-filter">
                  练习题型
                  <select
                    value={quizCategory}
                    onChange={(event) => chooseCategory(event.target.value as QuizFilter)}
                  >
                    <option value="all">
                      混合练习 · {quizEntries.length + Math.min(reviewLimit, olderMistakes.length)}{' '}
                      题
                    </option>
                    {(Object.keys(quizCategories) as QuizCategory[]).map((category) => {
                      const count =
                        (regularCounts.get(category) ?? 0) +
                        Math.min(reviewLimit, reviewCounts.get(category) ?? 0);
                      return count || category === quizCategory ? (
                        <option key={category} value={category}>
                          {quizCategories[category].label} · {count} 题
                        </option>
                      ) : null;
                    })}
                  </select>
                </label>
                <label className="settings-toggle book-quiz-reading">
                  假名注音
                  <input
                    type="checkbox"
                    role="switch"
                    checked={showRuby}
                    onChange={(event) => chooseRuby(event.currentTarget.checked)}
                  />
                </label>
                {displayedReviews > 0 && (
                  <p className="library-note">本轮含 {displayedReviews} 道旧错题。</p>
                )}
              </div>
            )}
            {quizRound ? (
              <QuizPractice
                key={quizRound.category}
                entries={quizRound.entries}
                links={quizRound.links}
                pending={quizRound.pending}
                cardWarmup={quizRound.cardWarmup}
                vocab={vocab}
                showRuby={showRuby}
                speech={speech}
                message={message}
                onNotify={onNotify}
                onClose={onClose}
                onStudy={(entry, result) =>
                  progress.recordQuiz(
                    {
                      id: entry.id,
                      type: entry.question.type,
                      signature: entry.signature,
                      keys: entry.studied,
                      review: entry.review,
                    },
                    result,
                  )
                }
              />
            ) : (
              <div className="book-quiz-status" role="status">
                {roundError ? (
                  <>
                    无法准备本轮题目。{' '}
                    <button className="text-button" onClick={() => setRoundError(false)}>
                      重试
                    </button>
                  </>
                ) : canPrepare ? (
                  '正在准备题目…'
                ) : (
                  '这一组暂无可用题目，可以切换到卡片复习。'
                )}
              </div>
            )}
          </div>
        )}
        {(shikkenLevel || quizSources.length > 0) && (
          <details className="library-source book-practice-credits">
            <summary>{mode === 'quiz' ? '题库许可与出处' : '词表来源'}</summary>
            {shikkenLevel && (
              <p className="library-note">
                <a
                  href={`https://shikken.app/en/jlpt-${shikkenLevel.toLowerCase()}-vocabulary-list/`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Shikken {shikkenLevel} 词表
                </a>{' '}
                按词频排列。
                {quizSources.length === 0 &&
                  '词形、读音和英文释义来自 EDRDG / JMdict，采用 CC BY-SA 4.0 许可。'}
              </p>
            )}
            {quizSources.map((source) => (
              <p className="library-note quiz-source" key={source}>
                {source}
              </p>
            ))}
          </details>
        )}
      </div>
    </dialog>
  );
}
