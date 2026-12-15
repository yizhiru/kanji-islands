import { isMeikyo, MeikyoMeanings } from './MeikyoMeanings';
import { Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PronunciationController } from '../core/usePronunciation';
import type { Entry, Word } from '../core/types';
import type { BuiltinMeanings } from '../core/displaySettings';
import { hasLanguage, lookupDictionaries } from '../core/dictionaries/storage';
import type {
  DictionaryInfo,
  DictionaryLanguage,
  DictionaryMatch,
} from '../core/dictionaries/types';

function ImportedLanguage({
  matches,
  language,
  speech,
}: {
  matches: DictionaryMatch[];
  language: DictionaryLanguage;
  speech: PronunciationController;
}) {
  return (
    <div className="imported-definitions">
      {matches.map((match) => (
        <div className="imported-entry" key={`${match.dictionary.id}:${match.entry.id}`}>
          <p className="imported-heading" lang="ja">
            {match.entry.heading}
          </p>
          {match.via && <p className="sense-note">{match.via}；以下保留目标词条的解释和限制。</p>}
          {match.entry.blocks
            .filter((b) => b[language] && (language === 'ja' || b.kind !== 'example'))
            .map((block, i, blocks) => (
              <div className={`imported-block imported-${block.kind}`} key={i}>
                {block.context && (i === 0 || block.context !== blocks[i - 1].context) && (
                  <p className="imported-context" lang="ja">
                    {block.context}
                  </p>
                )}
                <p>
                  {block.kind === 'definition' && block.label && <b>{block.label} </b>}
                  {block[language]}
                  {language === 'ja' && block.kind === 'example' && (
                    <button
                      className="text-button example-play"
                      aria-label={`朗读例句 ${block.ja}`}
                      title={speech.canPlay ? '朗读例句' : '请在设置中查看朗读方式'}
                      disabled={!speech.canPlay}
                      onClick={() => speech.play(block.ja)}
                    >
                      <Volume2 size={14} aria-hidden="true" />
                    </button>
                  )}
                </p>
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}

function selectDefinitions(matches: DictionaryMatch[]) {
  const choose = (language: DictionaryLanguage) => {
    const first = matches.find((m) => hasLanguage(m.entry, language));
    return first
      ? matches.filter(
          (m) => m.dictionary.id === first.dictionary.id && hasLanguage(m.entry, language),
        )
      : [];
  };
  const chinese = choose('zh'),
    japanese = choose('ja'),
    english = choose('en');
  const imported = [chinese, japanese, english];
  return {
    imported,
    matches: matches.filter((match) => imported.some((selected) => selected.includes(match))),
  };
}
type Lookup = ReturnType<typeof selectDefinitions> & { error?: string };

export function useMeaningGroups(word: Word, dictionaries: DictionaryInfo[], enabled: boolean) {
  const [result, setResult] = useState<{
    word: Word;
    dictionaries: DictionaryInfo[];
    lookups: Lookup[];
  }>();
  useEffect(() => {
    if (!enabled || !word.entries.length || !dictionaries.some((d) => d.enabled)) return;
    let active = true;
    // Imported dictionaries can restrict a definition to a single reading.
    void Promise.all(
      word.entries.map(async (entry) => {
        try {
          return selectDefinitions(await lookupDictionaries(word.text, entry, dictionaries));
        } catch {
          return { ...selectDefinitions([]), error: '用户词典读取失败。' };
        }
      }),
    ).then((lookups) => {
      if (active) setResult({ word, dictionaries, lookups });
    });
    return () => {
      active = false;
    };
  }, [word, dictionaries, enabled]);

  const lookups =
    result?.word === word && result.dictionaries === dictionaries ? result.lookups : undefined;
  const groups = new Map<string, { variants: Entry[]; lookup?: Lookup }>();
  word.entries.forEach((entry, i) => {
    const lookup = lookups?.[i];
    const key = JSON.stringify([
      entry.dictionarySource,
      entry.jmdict_id,
      entry.senses.map((sense) => sense.id),
      entry.inflection,
      lookup?.matches.map((m) => [m.dictionary.id, m.entry.id, m.via, m.term.text]),
      lookup?.error,
    ]);
    const group = groups.get(key);
    if (group) group.variants.push(entry);
    else groups.set(key, { variants: [entry], lookup });
  });
  return [...groups.values()];
}

export function EntryMeanings({
  entry,
  chineseVersion,
  lookup,
  builtinMeanings,
  speech,
}: {
  entry: Entry;
  chineseVersion: string;
  lookup?: Lookup;
  builtinMeanings: BuiltinMeanings;
  speech: PronunciationController;
}) {
  const { matches, imported } = lookup ?? selectDefinitions([]);
  const [chinese, japanese, english] = imported;
  const structured = imported.filter((selected) => selected.some((match) => isMeikyo(match.entry)));
  const structuredIds = new Set(structured.map((selected) => selected[0].dictionary.id));
  const hasStructured = (selected: DictionaryMatch[]) =>
    selected.length > 0 && structuredIds.has(selected[0].dictionary.id);
  return (
    <>
      {lookup?.error && (
        <p role="status" className="sense-note">
          {lookup.error}
        </p>
      )}
      {lookup &&
        !lookup.error &&
        !builtinMeanings.zh &&
        !builtinMeanings.en &&
        imported.every((selected) => !selected.length) && (
          <p className="muted">启用的词典暂无该词条的释义。</p>
        )}
      {[...structuredIds].map((id) => (
        <MeikyoMeanings
          key={id}
          matches={matches.filter((match) => match.dictionary.id === id)}
          speech={speech}
        />
      ))}
      {!hasStructured(chinese) && (chinese.length > 0 || builtinMeanings.zh) && (
        <details className="meaning-language" lang="zh-CN" open>
          <summary>
            <h4>中文释义</h4>
            <span className="definition-source" lang="zh-CN">
              {chinese.length
                ? chinese[0].dictionary.title
                : entry.dictionarySource === 'tomoshi' || chineseVersion?.startsWith('Tomoshi')
                  ? 'Tomoshi'
                  : 'Jitendex 中文版'}
            </span>
          </summary>
          {chinese.length ? (
            <ImportedLanguage matches={chinese} language="zh" speech={speech} />
          ) : (
            <>
              <ol className="sense-list">
                {entry.senses.map((sense) => (
                  <li key={sense.id}>
                    <div className="chinese-gloss">
                      {sense.zh.join('；') ||
                        (builtinMeanings.en
                          ? '暂无可靠对应的中文释义，请参阅英文。'
                          : '暂无可靠对应的中文释义。')}
                    </div>
                    {sense.notes_zh.length > 0 && (
                      <div className="sense-note">{sense.notes_zh.join('；')}</div>
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
        </details>
      )}
      {(
        [
          ['ja', '日文释义', japanese],
          ['en', '英文释义', english],
        ] as const
      ).map(
        ([language, label, selected]) =>
          selected.length > 0 &&
          !hasStructured(selected) && (
            <details className="meaning-language" lang={language} key={language} open>
              <summary>
                <h4>{label}</h4>
                <span className="definition-source" lang="zh-CN">
                  {selected[0].dictionary.title}
                </span>
              </summary>
              <ImportedLanguage matches={selected} language={language} speech={speech} />
            </details>
          ),
      )}
      {builtinMeanings.en && (
        <details className="meaning-language" lang="en" open>
          <summary>
            <h4>英文释义</h4>
            <span className="definition-source" lang="zh-CN">
              {entry.dictionarySource === 'tomoshi' ? 'Tomoshi / JMnedict' : 'Jitendex / JMdict'}
            </span>
          </summary>
          <ol className="sense-list">
            {entry.senses.map((sense) => (
              <li key={sense.id}>
                <div className="english-gloss">{sense.en.join('; ')}</div>
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
