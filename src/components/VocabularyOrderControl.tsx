import { GripVertical } from 'lucide-react';
import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { DEFAULT_VOCABULARY_ORDER, type VocabularyOrder } from '../core/vocabularyOrder';

interface Drag {
  pointerId: number;
  from: number;
  to: number;
  tile: DOMRect;
  step: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  lifted: boolean;
}

export function VocabularyOrderControl({
  order,
  onChange,
}: {
  order: VocabularyOrder;
  onChange: (order: VocabularyOrder) => void;
}) {
  const helpId = useId();
  const [drag, setDrag] = useState<Drag | null>(null);
  const lifted = drag?.lifted ? drag : null;

  function destination(gesture: Drag, x: number) {
    const slot = gesture.from + Math.round(x / gesture.step);
    return Math.max(0, Math.min(slot, order.length - 1));
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, order[from]);
    onChange(next);
  }

  return (
    <div className="vocabulary-order">
      <ol
        aria-label="自定义词库顺序"
        className="vocabulary-order-list"
        data-reordering={Boolean(lifted) || undefined}
        onPointerMove={(event) => {
          if (event.pointerId !== drag?.pointerId) return;
          const x = event.clientX - drag.startX;
          const y = event.clientY - drag.startY;
          if (drag.lifted || Math.hypot(x, y) >= 4)
            setDrag({ ...drag, x, y, to: destination(drag, x), lifted: true });
        }}
        onPointerUp={(event) => {
          if (event.pointerId !== drag?.pointerId) return;
          if (drag.lifted) move(drag.from, destination(drag, event.clientX - drag.startX));
          setDrag(null);
        }}
        onPointerCancel={(event) => {
          if (event.pointerId === drag?.pointerId) setDrag(null);
        }}
        onLostPointerCapture={() => setDrag(null)}
      >
        {order.map((source, index) => {
          const placeholder = lifted?.from === index;
          let offset = 0;
          if (lifted) {
            const { from, to, step } = lifted;
            if (placeholder) offset = (to - from) * step;
            else if (from < index && index <= to) offset = -step;
            else if (to <= index && index < from) offset = step;
          }
          return (
            <li
              key={source}
              data-placeholder={placeholder || undefined}
              style={offset ? { transform: `translateX(${offset}px)` } : undefined}
            >
              <button
                className="vocabulary-order-tile"
                type="button"
                aria-label={`${source}，第 ${index + 1} 位`}
                aria-describedby={helpId}
                aria-keyshortcuts="ArrowLeft ArrowRight"
                onPointerDown={(event) => {
                  if (drag || !event.isPrimary || event.button !== 0) return;
                  const button = event.currentTarget;
                  const tile = button.getBoundingClientRect();
                  const row = button.closest('ol')!.getBoundingClientRect();
                  button.setPointerCapture(event.pointerId);
                  setDrag({
                    pointerId: event.pointerId,
                    from: index,
                    to: index,
                    tile,
                    step: (row.width - tile.width) / (order.length - 1),
                    startX: event.clientX,
                    startY: event.clientY,
                    x: 0,
                    y: 0,
                    lifted: false,
                  });
                }}
                onKeyDown={(event) => {
                  if (drag) {
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      setDrag(null);
                    }
                  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    event.preventDefault();
                    move(index, index + (event.key === 'ArrowLeft' ? -1 : 1));
                  }
                }}
              >
                <GripVertical size={11} aria-hidden="true" />
                {source}
              </button>
            </li>
          );
        })}
      </ol>
      {lifted &&
        createPortal(
          <div
            className="vocabulary-order-tile vocabulary-order-floating"
            aria-hidden="true"
            style={{
              width: lifted.tile.width,
              height: lifted.tile.height,
              transform: `translate3d(${lifted.tile.left + lifted.x}px, ${lifted.tile.top + lifted.y}px, 0)`,
            }}
          >
            <GripVertical size={11} />
            {order[lifted.from]}
          </div>,
          document.body,
        )}
      <div className="vocabulary-order-actions">
        <p id={helpId}>从左到右优先。可拖动，或聚焦后按方向键。</p>
        <button
          type="button"
          className="text-button"
          disabled={order.every((source, index) => source === DEFAULT_VOCABULARY_ORDER[index])}
          onClick={() => onChange(DEFAULT_VOCABULARY_ORDER)}
        >
          恢复默认
        </button>
      </div>
    </div>
  );
}
