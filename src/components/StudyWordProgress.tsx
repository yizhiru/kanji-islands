import { useState } from 'react';
import { Check } from 'lucide-react';
import type { PracticeCard } from '../core/practiceBooks';

const pageSize = 18;

export function StudyWordProgress({
  cards,
  learned,
}: {
  cards: readonly { key: string; card: PracticeCard }[];
  learned: ReadonlySet<string>;
}) {
  const [showLearned, setShowLearned] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const learnedCount = cards.filter(({ key }) => learned.has(key)).length;
  const needle = query.trim().toLowerCase();
  const matches = cards.filter(
    ({ key, card }) =>
      learned.has(key) === showLearned &&
      [card.word, card.reading].some((text) => text?.toLowerCase().includes(needle)),
  );

  return (
    <section className="library-progress" aria-labelledby="library-progress-title">
      <div className="library-progress-heading">
        <h3 id="library-progress-title">词本进度</h3>
        <span>
          {learnedCount.toLocaleString()} / {cards.length.toLocaleString()}
        </span>
      </div>
      <progress
        className="practice-progress"
        aria-label="已背词条"
        max={cards.length || 1}
        value={learnedCount}
      />
      <div className="library-progress-filters" role="group" aria-label="筛选单词进度">
        <button
          className="text-button"
          aria-pressed={showLearned}
          onClick={() => {
            setShowLearned(true);
            setLimit(pageSize);
          }}
        >
          已背 {learnedCount.toLocaleString()}
        </button>
        <button
          className="text-button"
          aria-pressed={!showLearned}
          onClick={() => {
            setShowLearned(false);
            setLimit(pageSize);
          }}
        >
          待背 {(cards.length - learnedCount).toLocaleString()}
        </button>
        <input
          type="search"
          aria-label="搜索进度中的单词"
          placeholder="搜索单词或假名"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(pageSize);
          }}
        />
      </div>
      {matches.length ? (
        <ul className="library-progress-words" aria-label={showLearned ? '已背单词' : '待背单词'}>
          {matches.slice(0, limit).map(({ key, card }) => (
            <li key={key}>
              {showLearned && <Check size={12} aria-hidden="true" />}
              <span lang="ja">
                {card.word}
                {card.reading && card.reading !== card.word && <small>{card.reading}</small>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="library-note">
          {needle
            ? '没有匹配的单词。'
            : showLearned
              ? '完成练习的单词会显示在这里。'
              : '本词本的单词都练过了。'}
        </p>
      )}
      {matches.length > limit && (
        <button
          className="text-button library-progress-more"
          onClick={() => setLimit(limit + pageSize)}
        >
          显示更多{' '}
          <span>
            {limit} / {matches.length.toLocaleString()}
          </span>
        </button>
      )}
    </section>
  );
}
