import { usePersonalData, initialAppearance } from './core/personalData';
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Info,
  Check,
  Dices,
  Eye,
  EyeOff,
  GitBranch,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  RotateCcw,
  Search,
  Settings2,
  Undo2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { version as appVersion } from '../package.json';
import type { Dataset, PackedDataset, Filter, Network, Scope } from './core/types';
import {
  MAX_WORDS,
  expandNetwork,
  collapsedNetwork,
  graphOf,
  removeExpansion,
  startNetwork,
} from './core/network';
import { HISTORY_LIMIT, loadExploration, saveExploration } from './core/explorationHistory';
import { DEFAULT_VOCABULARY_ORDER } from './core/vocabularyOrder';
import { loadDisplaySettings, saveDisplaySettings } from './core/displaySettings';
import { Notebook } from './components/Notebook';
import { useNotebook } from './core/notebook';
import { migrateStudyProgress } from './core/studyProgress';
import { usePronunciation } from './core/usePronunciation';
import { loadRecordings, type WordRecordings } from './core/recordings';
import {
  entriesFor,
  decodeDataset,
  formatReferences,
  hiragana,
  kanjiOf,
  matchingReadings,
  normalize,
  wordReferences,
  Vocabulary,
  wordId,
} from './core/vocabulary';
import { NetworkCanvas } from './components/NetworkCanvas';
import { WordDetails } from './components/WordDetails';
import { useDictionaries } from './core/dictionaries/useDictionaries';
import { Settings } from './components/Settings';

const PracticeLibrary = lazy(() => import('./components/PracticeLibrary'));

const scopeNames: Record<Scope, string> = {
  all: '标准词库',
  textbook: '标日',
  beginner: '初级',
  intermediate: '中级',
};

function About({ vocab, onClose }: { vocab: Vocabulary; onClose: () => void }) {
  const [notices, setNotices] = useState('');
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="about-dialog"
      aria-labelledby={titleId}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-heading">
        <h2 id={titleId}>关于汉字岛</h2>
        <button className="icon-button" aria-label="关闭关于" onClick={onClose}>
          <X size={19} />
        </button>
      </div>
      <div className="about-meta">
        <span>
          版本 <strong>{appVersion}</strong>
        </span>
        <a href="https://github.com/yizhiru" target="_blank" rel="noreferrer">
          开发者 GitHub <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
      <p>词汇成岛，汉字相连。点击词中的汉字，探索关联词。</p>
      <h3 className="about-sources-title">词库与来源</h3>
      <div className="about-stat">
        <strong>{vocab.data.metadata.entryCount.toLocaleString()}</strong>
        <span>已整合词条</span>
        <strong>{vocab.words.size.toLocaleString()}</strong>
        <span>不同词形</span>
      </div>
      <p>
        <b>标准词库：</b>JMdict / Jitendex 通用日语词典。
      </p>
      <p>
        <b>标日词库：</b>
        收录《标准日本语》初、中级
        {vocab.data.textbookIndex?.some((source) => source.level === '高级') && '和高级'}
        词汇。课次来自教材词表，词典释义不等于教材原文。
      </p>
      {vocab.data.metadata.tomoshiVersion && (
        <p>
          教材写法匹配、补充读音及部分专有名词来自{' '}
          <a
            href="https://github.com/tomoshi-app/tomoshi-dict-data"
            target="_blank"
            rel="noreferrer"
          >
            Tomoshi（Y1Z）
          </a>{' '}
          和 EDRDG（JMdict / JMnedict），采用 CC BY-SA 4.0。仅供检索的假名可用于查词。
        </p>
      )}
      <p>
        <b>中文释义：</b>优先使用用户导入的词典。内置来源为
        {vocab.data.metadata.chineseVersion?.startsWith('Tomoshi')
          ? ' Tomoshi'
          : ' Jitendex 中文版'}
        。
      </p>
      <p>
        <b>英文释义：</b>Jitendex / JMdict。
      </p>
      <p>
        <b>音调：</b>Stephen Kraus / Jitendex MDict，采用{' '}
        <a href="https://jitendex.org/pages/legal.html" target="_blank" rel="noreferrer">
          CC BY-SA 4.0
        </a>
        。
      </p>
      <p>支持在设置中导入本地 Yomitan 词典；不内置或自动下载明镜。每种语言的释义均标注实际来源。</p>
      <p>上次的词网、生词本和用户词典保存在本机。桌面版可在设置中选择日语朗读引擎。</p>
      <p>内置词典派生数据采用 CC BY-SA 4.0。应用代码采用 MIT。用户词典遵循各自许可。</p>
      <p>
        真人录音与例词读音数据来自{' '}
        <a href="https://github.com/kanjialive/kanji-data-media" target="_blank" rel="noreferrer">
          Kanji alive
        </a>
        ，采用{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>
        。
      </p>
      <button
        className="secondary-button"
        onClick={async () => {
          try {
            const response = await fetch(`${import.meta.env.BASE_URL}dictionary-notices.txt`);
            if (!response.ok) throw new Error();
            setNotices(await response.text());
          } catch {
            setNotices('许可文件读取失败，请检查应用资源。');
          }
        }}
      >
        查看完整署名与许可 <ArrowRight size={15} />
      </button>
      {notices && <pre className="license-text">{notices}</pre>}
    </dialog>
  );
}

function Explorer({ vocab, recordings }: { vocab: Vocabulary; recordings: WordRecordings }) {
  const [initial] = useState(loadExploration);
  const [initialDisplay] = useState(loadDisplaySettings);
  const [filter, setFilter] = useState(initial.filter);
  const [timeline, setTimeline] = useState(initial.timeline);
  useEffect(() => {
    saveExploration({ filter, timeline });
  }, [filter, timeline]);
  const network = timeline.present;
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState(false);
  const [suggestionLimit, setSuggestionLimit] = useState(8);
  const [focused, setFocused] = useState(false);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);
  const [showPartOfSpeech, setShowPartOfSpeech] = useState(initialDisplay.showPartOfSpeech);
  const [showReading, setShowReading] = useState(initialDisplay.showReading);
  const [builtinMeanings, setBuiltinMeanings] = useState(initialDisplay.builtinMeanings);
  const [autoPlay, setAutoPlay] = useState(true);
  const [speechRequest, setSpeechRequest] = useState(0);
  const [autoCollapse, setAutoCollapse] = useState(initialDisplay.autoCollapse);
  const [visibleKanjiCount, setVisibleKanjiCount] = useState(initialDisplay.visibleKanjiCount);
  const [relatedSort, setRelatedSort] = useState(initialDisplay.relatedSort);
  const [vocabularyOrder, setVocabularyOrder] = useState(initialDisplay.vocabularyOrder);
  const activeOrder = relatedSort === 'custom' ? vocabularyOrder : DEFAULT_VOCABULARY_ORDER;
  useEffect(() => {
    saveDisplaySettings({
      autoCollapse,
      visibleKanjiCount,
      showReading,
      showPartOfSpeech,
      builtinMeanings,
      relatedSort,
      vocabularyOrder,
    });
  }, [
    autoCollapse,
    visibleKanjiCount,
    showReading,
    showPartOfSpeech,
    builtinMeanings,
    relatedSort,
    vocabularyOrder,
  ]);
  const [detailsCollapsed, setDetailsCollapsed] = useState(false);
  const [about, setAbout] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [textbookQuery, setTextbookQuery] = useState<{ wordId: string; text: string }>();
  const [removedWord, setRemovedWord] = useState<string | null>(null);
  const notify = useCallback((value: string) => {
    setRemovedWord(null);
    setMessage(value);
  }, []);
  const [history, writeHistory] = usePersonalData('history', [], notify);
  const [appearance, writeAppearance] = usePersonalData('appearance', initialAppearance, notify);
  useEffect(() => {
    const root = document.documentElement;
    root.style.colorScheme = appearance.theme === 'system' ? 'light dark' : appearance.theme;
    root.style.fontSize = appearance.size + '%';
    root.style.setProperty('--text-scale', String(appearance.size / 100));
  }, [appearance]);
  const recent = !query.trim() && !composing;
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => {
    if (composing) return [];
    if (recent)
      return history
        .map((id) => vocab.get(id))
        .filter((word) => filter.scope === 'all' || vocab.inScope(filter).includes(word));
    return vocab.search(query, filter, suggestionLimit + 1, activeOrder);
  }, [vocab, query, filter, activeOrder, suggestionLimit, composing, history, recent]);
  const suggestions = results.slice(0, suggestionLimit);
  const normalizedQuery = hiragana(query).toLowerCase();
  function showMoreSuggestions() {
    input.current?.focus();
    setSuggestionIndex(suggestionLimit);
    setSuggestionLimit((limit) => limit + 8);
  }
  useEffect(() => {
    if (focused && suggestionIndex >= 0)
      document
        .getElementById(`suggestion-${suggestionIndex}`)
        ?.scrollIntoView({ block: 'nearest' });
  }, [suggestionIndex, focused]);
  const graph = graphOf(network, vocab);
  const visibleNetwork = useMemo(
    () => (autoCollapse ? collapsedNetwork(network, vocab, visibleKanjiCount) : network),
    [network, vocab, autoCollapse, visibleKanjiCount],
  );
  const scopeWords = vocab.inScope(filter).length;
  const commit = (next: Network) =>
    setTimeline((current) =>
      JSON.stringify(next) === JSON.stringify(current.present)
        ? current
        : {
            present: next,
            past: [...current.past, current.present].slice(-HISTORY_LIMIT),
            future: [],
          },
    );
  const notebook = useNotebook(notify);
  const dictionaries = useDictionaries(notify);
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [lesson, setLesson] = useState<string>();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const selectedWord = vocab.get(network.selected);
  const speech = usePronunciation(
    selectedWord.text,
    [...new Set(selectedWord.entries.map((e) => e.reading_hiragana).filter(Boolean))],
    autoPlay,
    speechRequest,
    notify,
    recordings,
  );
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 5000);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('dialog[open]')) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        input.current?.focus();
      } else if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        event.code === 'KeyR' &&
        !event.repeat &&
        !(
          event.target instanceof HTMLElement &&
          (event.target.isContentEditable ||
            event.target.closest('input, textarea, select, [contenteditable]'))
        )
      ) {
        event.preventDefault();
        setShowReading((value) => !value);
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  const start = (value: string, chosenId?: string, matchedQuery = value) => {
    const text = normalize(value);
    if (!text) {
      input.current?.focus();
      return;
    }
    if ([...text].length > 32) {
      notify('起点请控制在 32 个字符以内。');
      return;
    }
    const exactMatches = chosenId ? [] : vocab.exactLookupMatches(text, filter);
    if (exactMatches.length > 1) {
      setFocused(true);
      setSuggestionIndex(-1);
      input.current?.focus();
      notify('这个输入对应多个词典条目，请选择一项。');
      return;
    }
    let id = chosenId ?? exactMatches[0]?.id ?? wordId(text);
    if (!vocab.words.has(id) && !kanjiOf(text).length) {
      const matches =
        text === normalize(query) && !composing
          ? results
          : vocab.search(text, filter, undefined, activeOrder);
      if (matches.length) id = matches[0].id;
      else {
        notify('这个输入没有可连接的汉字。请从搜索建议选择词汇，或输入含汉字的日语词。');
        return;
      }
    }
    if (filter.lessons && !vocab.inScope(filter).some((word) => word.id === id)) {
      notify('这个词不在所选课次中，请选择课内词汇或切换词库范围。');
      return;
    }
    if (query.trim() || focused)
      writeHistory((rows) => [id, ...rows.filter((key) => key !== id)].slice(0, 30));
    setSuggestionLimit(8);
    commit(startNetwork(id));
    setTextbookQuery({ wordId: id, text: hiragana(matchedQuery).toLowerCase() });
    setSpeechRequest((n) => n + 1);
    setQuery('');
    setFocused(false);
    setSuggestionIndex(-1);
  };
  const expand = (kanji: string, base = network) => {
    if (base.words.length >= MAX_WORDS) {
      notify(`当前网络已有 ${MAX_WORDS} 个词，可以从新词重新开始探索。`);
      return;
    }
    const next = expandNetwork(
      base,
      kanji,
      vocab,
      filter,
      relatedSort === 'notebook' ? notebook.words : undefined,
      activeOrder,
    );
    if (next === base) {
      notify(`当前范围没有其他含「${kanji}」的词。`);
      return;
    }
    commit(next);
    if (next.words.length === base.words.length)
      notify(`含「${kanji}」的关联词已全部在当前网络中。`);
  };
  const select = (id: string) => {
    if (network.words.includes(id)) {
      commit({ ...network, selected: id });
      setSpeechRequest((n) => n + 1);
      return;
    }
    if (network.words.length >= MAX_WORDS) {
      notify('当前词网已达上限，请从新词开始探索。');
      return;
    }
    const shared = vocab.get(network.selected).kanji.find((k) => vocab.get(id).kanji.includes(k));
    if (!shared) return;
    commit({
      ...network,
      selected: id,
      words: [...network.words, id],
      expansions: network.expansions.some((e) => e.kanji === shared)
        ? network.expansions
        : [...network.expansions, { kanji: shared, parent: network.selected, limit: 0 }],
    });
    setSpeechRequest((n) => n + 1);
  };
  const changeFilter = (next: Filter) => {
    setFilter(next);
    setSuggestionIndex(-1);
    setSuggestionLimit(8);
    setTimeline({ present: startNetwork(network.selected), past: [], future: [] });
  };
  return (
    <div className="app-shell">
      <header className="site-header">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            start('発表');
          }}
          aria-label="汉字岛首页"
        >
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          <strong>汉字岛</strong>
        </a>
        <h1 className="header-tagline">词汇成岛，汉字相连。</h1>
        <div className="header-actions">
          <button
            className="about-button"
            onClick={() => {
              speech.stop();
              setLibraryOpen(true);
            }}
          >
            词本练习
          </button>
          <button
            className="about-button"
            onClick={() => {
              speech.stop();
              setNotebookOpen(true);
            }}
          >
            生词本 · {notebook.words.size}
          </button>
          <button
            className="about-button"
            onClick={() => {
              if (speech.drill) speech.stop();
              setSettingsOpen(true);
            }}
          >
            <Settings2 size={16} />
            设置
          </button>
          <button className="about-button" onClick={() => setAbout(true)}>
            <Info size={16} aria-hidden="true" />
            关于
          </button>
        </div>
      </header>
      <main>
        <div className="search-and-filter">
          <form
            className="search-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (composing) return;
              const suggestion = focused ? suggestions[suggestionIndex] : undefined;
              start(suggestion?.text ?? query, suggestion?.id, query);
            }}
          >
            <Search size={19} />
            <label className="sr-only" htmlFor="word-search">
              输入起始词
            </label>
            <input
              id="word-search"
              ref={input}
              value={query}
              placeholder="搜索单词、假名或释义…"
              autoComplete="off"
              spellCheck={false}
              maxLength={64}
              role="combobox"
              aria-autocomplete="list"
              aria-controls="search-suggestions"
              aria-expanded={focused && suggestions.length > 0}
              aria-activedescendant={
                suggestionIndex >= 0 ? `suggestion-${suggestionIndex}` : undefined
              }
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={() => setComposing(false)}
              onChange={(e) => {
                setSuggestionLimit(8);
                setQuery(e.target.value);
                setSuggestionIndex(-1);
                setFocused(true);
              }}
              onFocus={() => setFocused(true)}
              onBlur={() =>
                setTimeout(() => {
                  if (document.activeElement !== input.current) setFocused(false);
                }, 150)
              }
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || composing) return;
                if (e.key === 'Escape') {
                  setFocused(false);
                  setSuggestionIndex(-1);
                }
                if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && suggestions.length) {
                  e.preventDefault();
                  setFocused(true);
                  if (
                    e.key === 'ArrowDown' &&
                    suggestionIndex === suggestionLimit - 1 &&
                    results.length > suggestionLimit
                  ) {
                    showMoreSuggestions();
                    return;
                  }
                  setSuggestionIndex((i) =>
                    i === -1 && e.key === 'ArrowUp'
                      ? suggestions.length - 1
                      : (i + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) %
                        suggestions.length,
                  );
                }
              }}
            />
            <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
            <button className="primary-button" type="submit">
              开始探索 <ArrowRight size={16} />
            </button>
            {focused && suggestions.length > 0 && (
              <div className="search-suggestions" key={query}>
                {recent && (
                  <div className="recent-header">
                    <strong>搜索历史</strong>
                    <button
                      type="button"
                      className="text-button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        writeHistory(() => []);
                        setSuggestionIndex(-1);
                      }}
                    >
                      清空历史
                    </button>
                  </div>
                )}
                <div id="search-suggestions" role="listbox" aria-label="词库搜索结果">
                  {suggestions.map((word, i) => {
                    const entries = entriesFor(word, filter);
                    const matched = matchingReadings(entries, normalizedQuery);
                    const entry = matched[0] ?? entries[0];
                    const senses = matched.length ? matched : entries;
                    const zh = builtinMeanings.zh ? senses.flatMap((e) => e.meanings_zh) : [];
                    const gloss = [
                      ...new Set(
                        zh.length
                          ? zh
                          : builtinMeanings.en
                            ? senses.flatMap((e) => e.meanings_en)
                            : [],
                      ),
                    ]
                      .slice(0, 3)
                      .join('；');
                    const links = (word.textbookLinks ?? []).filter(
                      (link) =>
                        hiragana(link.word).toLowerCase() === normalizedQuery ||
                        hiragana(link.reading).toLowerCase() === normalizedQuery,
                    );
                    const matchedText = [...new Set(links.map((link) => link.word))]
                      .filter((form) => form !== word.text)
                      .join('、');
                    const lessons = formatReferences(
                      links.flatMap((link) => link.sources),
                      filter,
                    );
                    return (
                      <button
                        type="button"
                        key={word.id}
                        id={`suggestion-${i}`}
                        role="option"
                        aria-selected={i === suggestionIndex}
                        className={i === suggestionIndex ? 'active' : ''}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => start(word.text, word.id, query)}
                      >
                        <span lang="ja">{word.text}</span>
                        <small>
                          {showReading && entry?.reading_hiragana}
                          {gloss && (
                            <span className="suggestion-meaning" title={gloss}>
                              {gloss}
                            </span>
                          )}{' '}
                          {matchedText && <span lang="ja">{matchedText}</span>}
                          <span>{lessons || wordReferences(word, filter)}</span>
                        </small>
                        <ArrowRight size={15} />
                      </button>
                    );
                  })}
                </div>
                {results.length > suggestionLimit && (
                  <button
                    type="button"
                    className="text-button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={showMoreSuggestions}
                  >
                    查看更多结果
                  </button>
                )}
              </div>
            )}
          </form>
          <button
            className="random-button"
            onClick={() => {
              const word = vocab.random(filter);
              if (word) start(word.text, word.id);
              else notify('这个范围暂时没有可连接的词，请更换课次。');
            }}
          >
            <Dices size={18} />
            随机起点
          </button>
          <div className="scope-control" aria-label="选择词库范围">
            {(['all', 'textbook'] as Scope[]).map((scope) => (
              <button
                key={scope}
                aria-pressed={filter.scope === scope}
                className={filter.scope === scope ? 'active' : ''}
                onClick={() => changeFilter({ scope })}
              >
                {scope === 'textbook' && filter.lessons
                  ? `标日 · ${filter.lessons.length}课 ×`
                  : scopeNames[scope]}
              </button>
            ))}
          </div>
        </div>
        <div className={`workspace ${detailsCollapsed ? 'details-collapsed' : ''}`}>
          <section className="graph-panel" aria-label="探索工作区">
            <div className="workspace-toolbar">
              <div className="network-title">
                <GitBranch size={17} />
                <strong>当前词网</strong>
                <span className="network-stat" data-testid="network-stat">
                  {network.words.length} 个词 <i /> {network.expansions.length} 个汉字 <i />{' '}
                  {graph.edges.length} 条连接
                </span>
              </div>
              <div className="toolbar-actions">
                <div className="reading-controls" role="group" aria-label="读音与朗读">
                  <button
                    className={`reading-toggle ${showReading ? 'active' : ''}`}
                    aria-label="显示读音"
                    aria-pressed={showReading}
                    aria-keyshortcuts="Alt+R"
                    title={`${showReading ? '隐藏' : '显示'}词卡读音（Alt+R）`}
                    onClick={() => setShowReading((v) => !v)}
                  >
                    {showReading ? <Eye size={15} /> : <EyeOff size={15} />}
                    显示读音
                    <kbd aria-hidden="true">Alt R</kbd>
                  </button>
                  <button
                    className={`reading-toggle ${autoPlay ? 'active' : ''}`}
                    aria-label="选中自动朗读"
                    aria-pressed={autoPlay}
                    title="选中词卡时自动朗读第一个读音；多读音可在详情中分别播放"
                    onClick={() => setAutoPlay((v) => !v)}
                  >
                    {autoPlay ? <Volume2 size={15} /> : <VolumeX size={15} />}
                    自动朗读
                  </button>
                </div>
                <button
                  className="icon-button"
                  title="撤回上一步"
                  aria-label="撤回上一步"
                  disabled={!timeline.past.length}
                  onClick={() =>
                    setTimeline((t) => ({
                      present: t.past.at(-1)!,
                      past: t.past.slice(0, -1),
                      future: [t.present, ...t.future],
                    }))
                  }
                >
                  <Undo2 size={16} />
                </button>
                <button
                  className="icon-button"
                  title="重做"
                  aria-label="重做"
                  disabled={!timeline.future.length}
                  onClick={() =>
                    setTimeline((t) => ({
                      present: t.future[0],
                      past: [...t.past, t.present],
                      future: t.future.slice(1),
                    }))
                  }
                >
                  <Redo2 size={16} />
                </button>
                <span className="toolbar-divider" />
                <button
                  className="icon-button"
                  title="重置当前词网"
                  aria-label="重置当前词网"
                  onClick={() => commit(startNetwork(network.root))}
                >
                  <RotateCcw size={16} />
                </button>
                <button
                  className="icon-button"
                  aria-label={detailsCollapsed ? '展开词汇详情' : '收起词汇详情'}
                  title={detailsCollapsed ? '展开词汇详情' : '收起词汇详情，扩大词网'}
                  aria-expanded={!detailsCollapsed}
                  aria-controls="word-details"
                  onClick={() => setDetailsCollapsed((v) => !v)}
                >
                  {detailsCollapsed ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
                </button>
              </div>
            </div>
            <NetworkCanvas
              vocab={vocab}
              network={visibleNetwork}
              fullNetwork={network}
              onPins={(pins) => commit({ ...network, pins })}
              onOpen={(map) => {
                speech.stop();
                setFilter(map.filter);
                setTimeline({ present: map.network, past: [], future: [] });
                setTextbookQuery(undefined);
                setQuery('');
                setSuggestionIndex(-1);
                setFocused(false);
              }}
              notebookWords={notebook.words}
              onRemoveSaved={async (id) => {
                if (await notebook.setSaved(id, false)) {
                  setMessage(`已将「${vocab.get(id).text}」移出生词本`);
                  setRemovedWord(id);
                }
              }}
              filter={filter}
              showPartOfSpeech={showPartOfSpeech}
              showReading={showReading}
              onSelect={select}
              onExpand={expand}
              onHub={(kanji) => {
                const parent = network.expansions.find((e) => e.kanji === kanji)!.parent;
                expand(kanji, { ...network, selected: parent });
              }}
              onNotify={notify}
              hiddenCount={network.words.length - visibleNetwork.words.length}
              onOpenSettings={() => setSettingsOpen(true)}
              onRemoveHub={(kanji) => commit(removeExpansion(network, kanji, vocab))}
            />
          </section>
          <WordDetails
            onLesson={(id) => {
              speech.stop();
              setLesson(id);
              setLibraryOpen(true);
            }}
            dictionaries={dictionaries.dictionaries}
            builtinMeanings={builtinMeanings}
            vocab={vocab}
            network={network}
            filter={filter}
            textbookQuery={
              textbookQuery?.wordId === network.selected ? textbookQuery.text : undefined
            }
            onSelect={select}
            onLookup={start}
            onNotify={notify}
            speech={speech}
            notebook={notebook.words}
            onToggleNotebook={notebook.toggle}
            relatedSort={relatedSort}
            onRelatedSort={setRelatedSort}
            vocabularyOrder={activeOrder}
            onVocabularyOrder={setVocabularyOrder}
            collapsed={detailsCollapsed}
          />
        </div>
        <footer className="page-footer">
          <div>
            <span className="live-dot" />
            <span>
              {filter.lessons?.length
                ? filter.lessons.length === 1
                  ? filter.lessons[0]
                  : `标日选课 · ${filter.lessons.length} 课`
                : scopeNames[filter.scope]}{' '}
              · {scopeWords.toLocaleString()} 个词形
            </span>
          </div>
        </footer>
      </main>
      <div className={`toast ${message ? 'visible' : ''}`} role="status" aria-live="polite">
        {message && (
          <>
            <Check size={16} />
            {message}
            {removedWord && !notebook.words.has(removedWord) && (
              <button
                className="toast-undo"
                onClick={async () => {
                  if (await notebook.setSaved(removedWord, true)) notify('已恢复到生词本');
                }}
              >
                撤回
              </button>
            )}
          </>
        )}
      </div>
      {libraryOpen && (
        <Suspense fallback={null}>
          <PracticeLibrary
            initialLessons={lesson ? [lesson] : filter.lessons}
            onExplore={(ids, word) => {
              setLibraryOpen(false);
              setLesson(undefined);
              setFilter({ scope: 'textbook', lessons: ids });
              setTimeline({ present: startNetwork(wordId(word)), past: [], future: [] });
              setQuery('');
              setTextbookQuery(undefined);
              setSuggestionIndex(-1);
            }}
            words={notebook.words}
            setSaved={notebook.setSaved}
            vocab={vocab}
            speech={speech}
            message={message}
            onNotify={notify}
            onClose={() => {
              setLibraryOpen(false);
              setLesson(undefined);
            }}
          />
        </Suspense>
      )}
      {notebookOpen && (
        <Notebook
          vocab={vocab}
          words={notebook.words}
          setSaved={notebook.setSaved}
          speech={speech}
          message={message}
          onNotify={notify}
          onImport={notebook.merge}
          onRemoveMany={notebook.removeMany}
          onSelect={(id) => {
            speech.stop();
            start(vocab.get(id).text, id);
            setNotebookOpen(false);
            setDetailsCollapsed(false);
          }}
          onClose={() => {
            speech.stop();
            setNotebookOpen(false);
          }}
        />
      )}
      {about && <About vocab={vocab} onClose={() => setAbout(false)} />}
      {settingsOpen && (
        <Settings
          appearance={appearance}
          onAppearance={(value) => writeAppearance(() => value)}
          dictionaries={dictionaries}
          builtinMeanings={builtinMeanings}
          onBuiltinMeaningsChange={setBuiltinMeanings}
          speech={speech}
          showPartOfSpeech={showPartOfSpeech}
          onShowPartOfSpeech={setShowPartOfSpeech}
          autoCollapse={autoCollapse}
          visibleKanjiCount={visibleKanjiCount}
          onAutoCollapse={setAutoCollapse}
          onVisibleKanjiCount={setVisibleKanjiCount}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  const [data, setData] = useState<{ vocab: Vocabulary; recordings: WordRecordings } | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    void migrateStudyProgress().catch(() => {
      // Practice retries and reports a storage error if migration is still blocked.
    });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    const vocabulary = fetch(`${import.meta.env.BASE_URL}vocabulary.json`, {
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error(`无法读取本地词库（${response.status}）`);
      return response.json() as Promise<Dataset | PackedDataset>;
    });
    Promise.all([vocabulary, loadRecordings(controller.signal)])
      .then(([dictionary, recordings]) => {
        if (!controller.signal.aborted)
          setData({ vocab: new Vocabulary(decodeDataset(dictionary)), recordings });
      })
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, [attempt]);
  if (error)
    return (
      <div className="loading-screen">
        <WifiOff size={38} />
        <h1>词库还没有准备好</h1>
        <p>{error}</p>
        <p>在项目中执行 npm run data:build 后重试。</p>
        <button className="primary-button" onClick={() => setAttempt((n) => n + 1)}>
          重新读取
        </button>
      </div>
    );
  if (!data)
    return (
      <div className="loading-screen" role="status">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
        <h1>汉字岛</h1>
        <p>正在铺开本地词库…</p>
        <span className="loading-line" />
      </div>
    );
  return <Explorer vocab={data.vocab} recordings={data.recordings} />;
}
