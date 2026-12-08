import { ArrowUpRight, ChevronDown, Info } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { hiragana, Vocabulary, wordId } from '../core/vocabulary';
import type { WordRelationCard } from '../core/wordRelations';

interface Props {
  word: string;
  showReading: boolean;
  relations: (WordRelationCard & { reading: string })[];
  vocab: Vocabulary;
  onLookup: (word: string, id: string) => void;
}

const groups = [
  ['syn', '近义词'],
  ['ant', '反义词'],
] as const;

export function WordRelations({ word, showReading, relations, vocab, onLookup }: Props) {
  const headingId = useId();
  const sourceId = useId();
  const sourcePopover = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const sources = new Map(
    relations.map(({ title, revision, reading }) => [
      `https://ja.wiktionary.org/wiki/${encodeURIComponent(title)}${revision ? `?oldid=${revision}` : ''}`,
      reading,
    ]),
  );
  return (
    <section className="word-relations" aria-labelledby={headingId}>
      <div className="section-title">
        <h3 id={headingId}>近反义词</h3>
        <div
          onPointerEnter={() => window.clearTimeout(closeTimer.current)}
          onPointerLeave={(event) => {
            if (event.pointerType !== 'mouse') return;
            // Give the pointer time to cross the gap to the source link.
            closeTimer.current = window.setTimeout(() => {
              const popover = sourcePopover.current;
              if (!popover?.contains(document.activeElement)) popover?.hidePopover();
            }, 180);
          }}
        >
          <button
            type="button"
            className="icon-button word-relation-source-button"
            popoverTarget={sourceId}
            aria-haspopup="dialog"
            aria-label="近反义词来源"
            onPointerEnter={(event) => {
              const popover = sourcePopover.current;
              if (event.pointerType === 'mouse' && popover && !popover.matches(':popover-open')) {
                popover.showPopover({ source: event.currentTarget });
              }
            }}
          >
            <Info size={16} aria-hidden="true" />
          </button>
          <div
            id={sourceId}
            ref={sourcePopover}
            className="word-relation-source-popover"
            popover="auto"
            role="dialog"
            aria-label="近反义词来源"
          >
            <span>来源</span>
            <ul>
              {[...sources].map(([href, reading]) => (
                <li key={href}>
                  <a href={href} target="_blank" rel="noreferrer">
                    日语 Wiktionary{sources.size > 1 && <span lang="ja">（{reading}）</span>}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      {relations.map(({ reading, items }) => {
        return (
          <div className="word-relation-entry" key={reading}>
            {showReading && <h4 lang="ja">{reading}</h4>}
            {groups.map(([kind, label]) => {
              const matches = items.filter((item) => item.rel === kind);
              if (!matches.length) return null;
              return (
                <details className="word-relation-group" key={kind}>
                  <summary>
                    <span className="word-relation-label">{label}</span>
                    <span className="word-relation-count">{matches.length} 个</span>
                    <ChevronDown aria-hidden="true" size={14} />
                    <span className="word-relation-preview" lang="ja" aria-hidden="true">
                      {matches
                        .slice(0, 3)
                        .map((item) => item.word)
                        .join('、')}
                      {matches.length > 3 && '…'}
                    </span>
                  </summary>
                  <ul>
                    {matches.map((item) => {
                      const candidate = vocab.words.get(wordId(item.target ?? item.word));
                      const targetReadings = new Set(
                        candidate?.entries
                          .map((entry) => hiragana(entry.reading_hiragana))
                          .filter(Boolean),
                      );
                      const canLookup =
                        candidate &&
                        candidate.id !== wordId(word) &&
                        (item.reading
                          ? targetReadings.has(hiragana(item.reading))
                          : targetReadings.size === 1);
                      return (
                        <li key={item.word}>
                          <div className="word-relation-term">
                            {canLookup ? (
                              <button
                                type="button"
                                className="word-relation-link"
                                onClick={() => onLookup(candidate.text, candidate.id)}
                                title={item.target ? `查看「${candidate.text}」` : undefined}
                                lang="ja"
                              >
                                {item.word}
                                <ArrowUpRight aria-hidden="true" size={13} />
                              </button>
                            ) : (
                              <strong lang="ja">{item.word}</strong>
                            )}
                            {item.reading && item.reading !== item.word && (
                              <span lang="ja">{item.reading}</span>
                            )}
                            {item.context && <span>{item.context}</span>}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}
