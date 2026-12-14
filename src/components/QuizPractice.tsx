import { useEffect, useId, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import {
  fillPrompt,
  matchesQuizText,
  quizAnswerSentence,
  quizLabels,
  quizReference,
  scramblePrompt,
  type QuizQuestion,
} from '../core/quizBook';
import type { PronunciationController } from '../core/usePronunciation';
import type { Vocabulary } from '../core/vocabulary';
import { quizRuby, quizWordRuby } from './QuizRuby';
import { ScrambleAnswer } from './ScrambleAnswer';

import { shuffled } from '../core/practiceBooks';
import { practiceDeck, type QuizEntry } from '../core/quizSession';

function shuffledIndices(items: readonly unknown[]) {
  const order = shuffled(items.map((_, index) => index));
  if (order.every((index, position) => index === position)) order.push(order.shift()!);
  return order;
}

const mismatchFlashMs = 500;
type QuizResult = 'correct' | 'incorrect' | 'skipped';

function QuizItem({
  entry: { word, reading, question, review, pairReadings },
  vocab,
  showRuby,
  speech,
  message,
  nextLabel,
  onGrade,
  onNext,
}: {
  entry: QuizEntry;
  vocab: Vocabulary;
  showRuby: boolean;
  speech: PronunciationController;
  message: string;
  nextLabel: string;
  onGrade: (result: QuizResult) => Promise<boolean>;
  onNext: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const fillHintId = useId();
  const [input, setInput] = useState('');
  const [result, setResult] = useState<QuizResult | null>(null);
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const locked = saving || result !== null;
  const [pickedChunk, setPickedChunk] = useState<number | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const [pairWord, setPairWord] = useState<number | null>(null);
  const [matchedPairs, setMatchedPairs] = useState(() => new Set<number>());
  const [mismatch, setMismatch] = useState<{ word: number; hint: number } | null>(null);
  const [choices] = useState(() => ('choices' in question ? shuffled(question.choices) : []));
  const [chunkOptions] = useState(() =>
    question.type === 'scramble' ? shuffledIndices(question.chunks) : [],
  );
  const [matchOptions] = useState(() =>
    question.type === 'matching' ? shuffledIndices(question.pairs) : [],
  );
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (result) next.current?.focus({ preventScroll: true });
  }, [result]);
  useEffect(() => {
    if (!mismatch) return;
    const timeout = window.setTimeout(() => setMismatch(null), mismatchFlashMs);
    return () => window.clearTimeout(timeout);
  }, [mismatch]);

  const ready =
    question.type !== 'matching' &&
    (question.type === 'scramble'
      ? order.length === question.chunks.length
      : Boolean(input.trim()));
  const hintReading =
    question.type === 'gloss' &&
    reading &&
    (matchesQuizText(word, question.answers) || matchesQuizText(reading, question.answers))
      ? reading
      : undefined;
  const reviewedReading =
    question.type === 'reading' && (result === 'correct' || result === 'incorrect')
      ? question.answer
      : undefined;
  const playbackReading = hintReading ?? reviewedReading;
  const listenButton = playbackReading && (
    <button
      className="quiz-listen-button"
      type="button"
      aria-label="播放读音"
      onClick={() => speech.playWord(word, playbackReading)}
    >
      <Volume2 size={19} aria-hidden="true" />
    </button>
  );
  const scramble = question.type === 'scramble' ? scramblePrompt(question) : undefined;
  const fill = 'answers' in question ? fillPrompt(question) : undefined;
  const blankParts = 'answers' in question ? question.text.split(/(＿+|_{2,})/u) : [];
  const inlineFill = blankParts.length === 3;
  const instruction = scramble?.instruction ?? fill?.instruction ?? question.prompt;
  function japanese(text: string) {
    if (!showRuby || question.type === 'morpheme' || (question.type === 'reading' && !result))
      return text;
    return quizRuby(text, vocab, word, question.type === 'reading' ? question.answer : reading);
  }
  const hint = fill?.hint && (
    <span className="quiz-fill-hint" lang="zh-CN" id={fillHintId}>
      （{fill.hint}）
    </span>
  );
  const answerInput = fill && (
    <input
      className={inlineFill ? 'quiz-inline-answer' : undefined}
      aria-label="答案"
      aria-describedby={hint ? fillHintId : undefined}
      lang="ja"
      value={input}
      onChange={(event) => setInput(event.target.value)}
      readOnly={locked}
      autoComplete="off"
      spellCheck={false}
    />
  );
  const referenceText = result ? quizReference(question) : '';
  const reference = result && (
    <p lang="ja" className="quiz-reference">
      {question.type === 'matching' ? referenceText : japanese(referenceText)}
    </p>
  );
  const sentence =
    result === 'correct' || result === 'incorrect'
      ? quizAnswerSentence(question, word, reading)
      : undefined;
  const sentenceIsReference = !reviewedReading && sentence?.text === referenceText;

  function checkAnswer() {
    if ('answers' in question) return matchesQuizText(input, question.answers);
    if (question.type === 'correction')
      return pickedChunk === question.error && input === question.answer;
    if (question.type === 'scramble') {
      const allowed = [question.chunks.map((_, index) => index), ...question.alternatives];
      return allowed.some((indexes) =>
        indexes.every(
          (index, position) => question.chunks[index] === question.chunks[order[position]],
        ),
      );
    }
    return 'answer' in question && input === question.answer;
  }

  async function finish(outcome: QuizResult, completeMatch?: () => void) {
    if (submitting.current || result) return;
    submitting.current = true;
    setSaving(true);
    try {
      if (await onGrade(outcome)) {
        completeMatch?.();
        setResult(outcome);
      }
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  function chooseMatch(index: number) {
    if (locked || question.type !== 'matching' || pairWord === null || matchedPairs.has(index))
      return;
    if (pairWord !== index) {
      setMismatch({ word: pairWord, hint: index });
      return;
    }
    const completed = new Set(matchedPairs).add(index);
    function completeMatch() {
      setMatchedPairs(completed);
      setMismatch(null);
      setPairWord(null);
    }
    if (completed.size === question.pairs.length) void finish('correct', completeMatch);
    else completeMatch();
  }

  return (
    <form
      className="quiz-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!locked && ready) void finish(checkAnswer() ? 'correct' : 'incorrect');
      }}
    >
      <section className="quiz-task" aria-labelledby="quiz-type">
        <h3 id="quiz-type" ref={heading} tabIndex={-1}>
          {quizLabels[question.type]}
        </h3>
        {review && <p className="library-note">旧错题复习</p>}
        {hint || hintReading ? (
          <div className="quiz-fill-cues">
            {hint}
            {hintReading && listenButton}
            {instruction && <p className="quiz-instruction">{instruction}</p>}
          </div>
        ) : (
          instruction && <p className="quiz-instruction">{instruction}</p>
        )}
        {scramble?.translation && (
          <dl className="quiz-translation">
            <dt>中文句意</dt>
            <dd>{scramble.translation}</dd>
          </dl>
        )}
        {'text' in question && (
          <p className="quiz-sentence" lang="ja">
            {inlineFill ? (
              <>
                {japanese(blankParts[0])}
                {answerInput}
                {japanese(blankParts[2])}
              </>
            ) : (
              question.text.split(/(＿{2,})/u).map((part, index) =>
                index % 2 ? (
                  <span className="quiz-blank" key={index}>
                    {part}
                  </span>
                ) : (
                  japanese(part)
                ),
              )
            )}
          </p>
        )}
        {answerInput && !inlineFill && (
          <label className="quiz-input">
            答案
            {answerInput}
          </label>
        )}
        {question.type === 'correction' && (
          <div className="quiz-options" role="group" aria-label="定位误用语块">
            {question.chunks.map((chunk, index) => (
              <button
                key={index}
                className="secondary-button quiz-option"
                type="button"
                lang="ja"
                aria-label={chunk}
                aria-pressed={pickedChunk === index}
                disabled={locked}
                onClick={() => {
                  setPickedChunk(index);
                  setInput('');
                }}
              >
                <span>{japanese(chunk)}</span>
              </button>
            ))}
          </div>
        )}
        {'choices' in question && (question.type !== 'correction' || pickedChunk !== null) && (
          <div
            className="quiz-options"
            role="group"
            aria-label={question.type === 'correction' ? '替换选项' : '答案选项'}
          >
            {choices.map((choice) => (
              <button
                key={choice}
                className="secondary-button quiz-option"
                type="button"
                lang="ja"
                aria-label={choice}
                aria-pressed={input === choice}
                disabled={locked}
                onClick={() => setInput(choice)}
              >
                <span>{japanese(choice)}</span>
              </button>
            ))}
          </div>
        )}
        {question.type === 'scramble' && (
          <ScrambleAnswer
            chunks={question.chunks}
            order={order}
            options={chunkOptions}
            disabled={locked}
            renderChunk={japanese}
            onChange={setOrder}
          />
        )}
        {question.type === 'matching' && (
          <>
            {!result && (
              <p className="quiz-pair-status" role="status" data-mismatch={Boolean(mismatch)}>
                {mismatch
                  ? '这两个选项不匹配，再试一次。'
                  : `已配对 ${matchedPairs.size} / ${question.pairs.length} 组`}
              </p>
            )}
            <div className="quiz-matching">
              <div className="quiz-match-column" role="group" aria-label="日语单词">
                {question.pairs.map((pair, index) => {
                  const matched = matchedPairs.has(index);
                  return (
                    <button
                      key={pair.word}
                      className="secondary-button quiz-option"
                      type="button"
                      aria-label={matched ? `${pair.word}，${pair.match}` : pair.word}
                      aria-pressed={pairWord === index}
                      data-pair-state={
                        matched ? 'matched' : mismatch?.word === index ? 'wrong' : undefined
                      }
                      disabled={locked || matched}
                      onClick={() => {
                        setPairWord(index);
                        setMismatch(null);
                      }}
                    >
                      <span lang="ja">
                        {showRuby
                          ? quizWordRuby(pair.word, vocab, pairReadings?.[index])
                          : pair.word}
                      </span>
                      {matched && <small>{pair.match}</small>}
                    </button>
                  );
                })}
              </div>
              <div className="quiz-match-column" role="group" aria-label="配对提示">
                {matchOptions.map((index) => {
                  const matched = matchedPairs.has(index);
                  return (
                    <button
                      key={index}
                      className="secondary-button quiz-option"
                      type="button"
                      data-pair-state={
                        matched ? 'matched' : mismatch?.hint === index ? 'wrong' : undefined
                      }
                      disabled={locked || matched || pairWord === null}
                      onClick={() => chooseMatch(index)}
                    >
                      {question.pairs[index].match}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
        {message && (
          <p className="quiz-instruction" role="status">
            {message}
          </p>
        )}
        {result && (
          <div className="quiz-feedback" role="status" data-result={result}>
            <p>
              <strong>
                {result === 'correct'
                  ? '答对了'
                  : result === 'skipped'
                    ? '本题已跳过'
                    : '再看一下答案'}
              </strong>
              {question.type === 'matching' &&
                ` · 配对正确 ${matchedPairs.size} / ${question.pairs.length} 组`}
            </p>
            {reviewedReading ? (
              <div className="quiz-feedback-line">
                {reference}
                {listenButton}
              </div>
            ) : (
              !sentenceIsReference && reference
            )}
            {sentence && (
              <div className="quiz-feedback-line">
                {sentenceIsReference ? (
                  reference
                ) : (
                  <p lang="ja" className="quiz-correct-sentence">
                    {japanese(sentence.text)}
                  </p>
                )}
                <button
                  className="quiz-listen-button"
                  type="button"
                  aria-label="朗读句子"
                  title={speech.canPlay ? undefined : '请在设置中查看朗读方式'}
                  disabled={!speech.canPlay}
                  onClick={() => speech.play(sentence.spoken)}
                >
                  <Volume2 size={19} aria-hidden="true" />
                </button>
              </div>
            )}
            {question.explanation !== sentence?.text && <p>{question.explanation}</p>}
          </div>
        )}
      </section>
      <footer className="practice-actions">
        {result ? (
          <button key="next" ref={next} className="primary-button" type="button" onClick={onNext}>
            {nextLabel}
          </button>
        ) : (
          <>
            <button
              key="skip"
              className="text-button"
              type="button"
              disabled={saving}
              onClick={() => void finish('skipped')}
            >
              跳过此题
            </button>
            {question.type !== 'matching' && (
              <button
                key="submit"
                className="primary-button"
                type="submit"
                disabled={!ready || saving}
              >
                提交答案
              </button>
            )}
          </>
        )}
      </footer>
    </form>
  );
}

export function QuizPractice({
  entries,
  links,
  pending,
  cardWarmup,
  vocab,
  showRuby,
  speech,
  message,
  onNotify,
  onStudy,
  onClose,
}: {
  entries: QuizEntry[];
  links: Parameters<typeof practiceDeck>[1];
  pending: ReadonlySet<string>;
  cardWarmup: ReadonlySet<string>;
  vocab: Vocabulary;
  showRuby: boolean;
  speech: PronunciationController;
  message: string;
  onNotify: (message: string) => void;
  onStudy: (entry: QuizEntry, result: 'correct' | 'incorrect') => Promise<boolean>;
  onClose: () => void;
}) {
  const [deck, setDeck] = useState(() => practiceDeck(entries, links, pending, cardWarmup));
  const [index, setIndex] = useState(0);
  const [correct, setCorrect] = useState(0);
  const { stop } = speech;
  function next() {
    stop();
    onNotify('');
    setIndex(index + 1);
  }

  return (
    <div className="practice-layout">
      <header className="practice-header">
        <span aria-live="polite">
          {Math.min(index + 1, deck.length)} / {deck.length}
        </span>
      </header>
      <progress
        className="practice-progress"
        aria-label="练习进度"
        max={deck.length}
        value={index}
      />
      {index < deck.length ? (
        <QuizItem
          key={index}
          entry={deck[index]}
          vocab={vocab}
          showRuby={showRuby}
          nextLabel={index + 1 < deck.length ? '下一题' : '完成练习'}
          speech={speech}
          message={message}
          onGrade={async (result) => {
            if (result !== 'skipped' && !(await onStudy(deck[index], result))) return false;
            if (result === 'correct') setCorrect((previous) => previous + 1);
            return true;
          }}
          onNext={next}
        />
      ) : (
        <section className="quiz-task quiz-summary" aria-label="练习结果">
          <h3>本轮练习完成</h3>
          <p>
            答对 {correct} / {deck.length} 题
          </p>
          <div className="quiz-options">
            <button className="secondary-button" onClick={onClose}>
              返回词本选择
            </button>
            <button
              className="primary-button"
              onClick={() => {
                setDeck(practiceDeck(entries, links, pending, cardWarmup));
                setCorrect(0);
                setIndex(0);
              }}
            >
              再练一轮
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
