import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { quizLabels, type QuizType } from '../core/quizBook';
import { addDays, dayNumber, type DailyActivity } from '../core/review';
import { practiceTransaction, requestResult } from '../core/practiceStorage';
import type { StudyProgress } from '../core/studyProgress';

type History = Record<string, DailyActivity>;

function combine(records: History[]) {
  const totals: History = {};
  for (const record of records) {
    for (const [date, day] of Object.entries(record)) {
      const total: DailyActivity = (totals[date] ??= {
        cards: 0,
        reviews: 0,
        newWords: 0,
        quiz: {},
      });
      total.cards += day.cards;
      total.reviews += day.reviews;
      total.newWords += day.newWords;
      for (const type of Object.keys(day.quiz) as QuizType[]) {
        const count = (total.quiz[type] ??= { correct: 0, incorrect: 0 });
        count.correct += day.quiz[type]!.correct;
        count.incorrect += day.quiz[type]!.incorrect;
      }
    }
  }
  return totals;
}

function results(days: DailyActivity[]) {
  const counts = new Map<QuizType, { right: number; total: number }>();
  let right = 0,
    total = 0;
  for (const day of days) {
    for (const type of Object.keys(day.quiz) as QuizType[]) {
      const { correct, incorrect } = day.quiz[type]!;
      const row = counts.get(type) ?? { right: 0, total: 0 };
      row.right += correct;
      row.total += correct + incorrect;
      right += correct;
      total += correct + incorrect;
      counts.set(type, row);
    }
  }
  const weak = [...counts]
    .filter(([, row]) => row.right < row.total)
    .sort(([, a], [, b]) => a.right / a.total - b.right / b.total || b.total - a.total);
  return { total, right, weak };
}

const rate = (n: number, total: number) =>
  total ? Math.round((n / total) * 100) + '%' : '暂无作答';

export function LearningStats({
  history,
  bookId,
  today,
  bookName,
}: {
  history: History;
  bookId: string;
  today: string;
  bookName: string;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  const [others, setOthers] = useState<History>();
  const all = useMemo(() => others && combine([others, history]), [others, history]);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState(today);
  const active = all ?? history;
  const [year, month] = selected.split('-').map(Number);
  const first = year + '-' + month + '-1';
  const offset = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const count = new Date(year, month, 0).getDate();
  const monthEnd = addDays(first, count - 1);
  const nextMonth = addDays(monthEnd, 1);
  const monthDays = Array.from({ length: count }, (_, i) => addDays(first, i));
  const days = monthDays.map((date) => active[date]).filter(Boolean);
  const current = active[selected];
  const dayResult = results(current ? [current] : []);
  const latest = dayNumber(today) < dayNumber(monthEnd) ? today : monthEnd;
  const weeks = [-3, -2, -1, 0].map((i) => {
    const start = addDays(latest, 7 * i - 6);
    const dates = Array.from({ length: 7 }, (_, j) => addDays(start, j));
    const entries = dates.map((date) => active[date]).filter(Boolean);
    return { start, entries, ...results(entries) };
  });
  const summary = results(weeks.flatMap((w) => w.entries));
  async function toggle() {
    if (all) {
      setOthers(undefined);
      return;
    }
    try {
      setError(false);
      const rows = await practiceTransaction('studyProgress', 'readonly', (tx) =>
        requestResult<(StudyProgress & { bookId: string })[]>(
          tx.objectStore('studyProgress').getAll(),
        ),
      );
      // The current book can change while the stats panel stays open during practice.
      setOthers(
        combine(rows.filter((row) => row.bookId !== bookId).map((row) => row.activity ?? {})),
      );
    } catch {
      setError(true);
    }
  }
  return (
    <section ref={panel} className="learning-stats" aria-label="学习统计">
      <div className="stats-heading">
        <strong>{all ? '全部词本' : bookName}</strong>
        <button className="text-button" onClick={() => void toggle()}>
          {all ? '仅看本词本' : '全部词本'}
        </button>
      </div>
      {error && <p role="alert">无法读取全部记录，请重试。</p>}
      <div className="stats-heading">
        <button
          className="icon-button"
          aria-label="上个月"
          onClick={() => setSelected(addDays(first, -1))}
        >
          <ChevronLeft size={16} />
        </button>
        <strong>
          {year} 年 {month} 月 · 学习 {days.length} 天
        </strong>
        <button
          className="icon-button"
          aria-label="下个月"
          disabled={dayNumber(nextMonth) > dayNumber(today)}
          onClick={() => setSelected(today.startsWith(nextMonth.slice(0, -1)) ? today : nextMonth)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="study-calendar" role="group" aria-label="学习日历">
        {[...'一二三四五六日'].map((d) => (
          <span key={d}>{d}</span>
        ))}
        {monthDays.map((date, i) => (
          <button
            key={date}
            aria-label={date + (active[date] ? ' 已学习' : '')}
            aria-pressed={selected === date}
            style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
            disabled={dayNumber(date) > dayNumber(today)}
            className={active[date] ? 'studied' : ''}
            onClick={() => setSelected(date)}
          >
            {i + 1}
          </button>
        ))}
      </div>
      <p className="library-note" aria-live="polite">
        {selected.split('-')[2]} 日 ·{' '}
        {current
          ? `新词 ${current.newWords} · 卡片 ${current.cards} 次（复习 ${current.reviews} 次） · 答对 ${dayResult.right}/${dayResult.total} 题`
          : '没有学习记录'}
      </p>
      <h4>正确率趋势 · 截至 {latest} 的 4 周</h4>
      {weeks.map(({ start, right, total }) => (
        <div className="accuracy-row" key={start}>
          <span>{start.split('-').slice(1).join('/')} 起</span>
          <progress max={total || 1} value={right} aria-label={start + ' 起正确率'} />
          <span>{total ? `${rate(right, total)} · ${right}/${total}` : '—'}</span>
        </div>
      ))}
      <h4>薄弱题型 · 近 4 周</h4>
      {summary.weak.slice(0, 3).map(([type, { right, total }]) => (
        <p key={type}>
          {quizLabels[type]} · {rate(right, total)}（错 {total - right} / {total} 题）
        </p>
      ))}
      {!summary.weak.length && (
        <p>{summary.total ? '本期作答全部正确。' : '完成语境题后可查看分析。'}</p>
      )}
      <p className="library-note">
        仅统计启用日历后的记录。正确率按语境题提交次数计算，跳题和卡片自评不计入。
      </p>
    </section>
  );
}
