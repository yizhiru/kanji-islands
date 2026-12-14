import { useState } from 'react';
import { lessonKey, type LessonGroup } from '../core/lessons';
import type { Review } from '../core/review';

export function LessonPicker({
  groups,
  selected,
  onChange,
  onExplore,
  removed,
  reviews,
  learned,
}: {
  groups: LessonGroup[];
  selected: string[];
  onChange: (ids: string[]) => void;
  onExplore: () => void;
  removed?: Set<string>;
  reviews: Record<string, Review>;
  learned: Set<string>;
}) {
  const [volume, setVolume] = useState(
    () => groups.find((g) => selected.includes(g.id))?.volume ?? groups[0].volume,
  );
  const volumes = [...new Set(groups.map((g) => g.volume))];
  const visible = groups.filter((g) => g.volume === volume);
  return (
    <section aria-label="标日按课练习" className="lesson-picker">
      <label className="library-field">
        教材分册
        <select
          value={volume}
          onChange={(e) => {
            const v = e.target.value;
            setVolume(v);
            onChange([groups.find((g) => g.volume === v)!.id]);
          }}
        >
          {volumes.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <p className="library-note">可多选合练。每课按「记得」或「很简单」的词数显示掌握度。</p>
      <div className="lesson-grid">
        {visible.map((group) => {
          const keys = group.cards.map(lessonKey).filter((k) => !removed?.has(k));
          const known = keys.filter((k) => ['good', 'easy'].includes(reviews[k]?.rating)).length;
          const checked = selected.includes(group.id);
          return (
            <button
              key={group.id}
              type="button"
              aria-pressed={checked}
              aria-label={group.id}
              title={`已学 ${keys.filter((k) => learned.has(k)).length} 词，掌握 ${known} 词`}
              onClick={() =>
                onChange(
                  checked && selected.length > 1
                    ? selected.filter((id) => id !== group.id)
                    : checked
                      ? selected
                      : [...selected, group.id],
                )
              }
            >
              第 {group.number} 课
              <small>
                {known} / {keys.length}
              </small>
            </button>
          );
        })}
      </div>
      <div className="lesson-tools">
        <span>已选 {selected.length} 课</span>
        <button
          className="text-button"
          onClick={() =>
            onChange(
              selected.length === visible.length ? [visible[0].id] : visible.map((g) => g.id),
            )
          }
        >
          {selected.length === visible.length ? '只选首课' : '全选本册'}
        </button>
        <button className="text-button" onClick={onExplore}>
          探索所选课词网
        </button>
      </div>
    </section>
  );
}
