import { GripVertical, Plus } from 'lucide-react';
import { type PointerEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';

type DragOrigin = { source: 'answer'; from: number } | { source: 'candidate'; chunk: number };

interface Gesture {
  pointerId: number;
  origin: DragOrigin;
  x: number;
  y: number;
  dragging: boolean;
}

interface DropTarget {
  index: number;
  after: boolean;
}

function dropTarget(list: HTMLElement | null, x: number, y: number): DropTarget | null {
  if (!list) return null;
  const bounds = list.getBoundingClientRect();
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;

  let closest = { index: 0, after: false };
  let closestDistance = Infinity;
  const buttons = list.querySelectorAll<HTMLButtonElement>('button[data-chunk]');
  for (const [index, button] of buttons.entries()) {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    const distance = Math.hypot(Math.max(left - x, x - right, 0), Math.max(top - y, y - bottom, 0));
    if (distance < closestDistance) {
      closest = { index, after: x > (left + right) / 2 };
      closestDistance = distance;
    }
  }
  return closest;
}

export function ScrambleAnswer({
  chunks,
  order,
  options,
  disabled,
  renderChunk,
  onChange,
}: {
  chunks: string[];
  order: number[];
  options: number[];
  disabled: boolean;
  renderChunk: (text: string) => ReactNode;
  onChange: (order: number[]) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const restoreFocus = useRef<number | null>(null);
  const help = useId();
  const [pending, setPending] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ origin: DragOrigin; target: DropTarget | null } | null>(
    null,
  );
  const inserting = pending !== null && !disabled;
  const dropping = preview?.origin.source === 'candidate' && preview.target !== null;

  useLayoutEffect(() => {
    if (inserting) list.current?.querySelector<HTMLButtonElement>('.quiz-insert-chunk')?.focus();
  }, [inserting, pending]);

  useLayoutEffect(() => {
    const chunk = restoreFocus.current;
    if (chunk === null) return;
    restoreFocus.current = null;
    list.current
      ?.querySelector<HTMLButtonElement>(`button[data-chunk="${chunk}"]`)
      ?.focus({ preventScroll: true });
  }, [order]);

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= order.length) return;
    const updated = [...order];
    const [chunk] = updated.splice(from, 1);
    updated.splice(to, 0, chunk);
    onChange(updated);
  }

  function insert(chunk: number, position: number) {
    if (order.includes(chunk)) return;
    restoreFocus.current = chunk;
    onChange([...order.slice(0, position), chunk, ...order.slice(position)]);
    setPending(null);
  }

  function clearGesture() {
    gesture.current = null;
    setPreview(null);
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, origin: DragOrigin) {
    if (!event.isPrimary || event.button !== 0 || gesture.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = {
      pointerId: event.pointerId,
      origin,
      x: event.clientX,
      y: event.clientY,
      dragging: false,
    };
  }

  function updateDrag(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (!active.dragging) {
      if (Math.hypot(event.clientX - active.x, event.clientY - active.y) < 5) return;
      active.dragging = true;
      setPending(null);
    }
    setPreview({
      origin: active.origin,
      target: dropTarget(list.current, event.clientX, event.clientY),
    });
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (active.dragging) {
      suppressClick.current = true;
      const target = dropTarget(list.current, event.clientX, event.clientY);
      if (target) {
        if (active.origin.source === 'answer') move(active.origin.from, target.index);
        else insert(active.origin.chunk, target.index + Number(target.after));
      }
    }
    clearGesture();
  }

  function dropSide(index: number) {
    if (preview?.target?.index !== index) return;
    if (preview.origin.source === 'candidate') return preview.target.after ? 'after' : 'before';
    if (preview.origin.from !== index) return preview.origin.from < index ? 'after' : 'before';
  }

  function insertionSlot(position: number) {
    const label = position === order.length ? '插到句末' : `插到第 ${position + 1} 个语块前`;
    return (
      <button
        className="secondary-button quiz-insert-chunk"
        type="button"
        aria-label={label}
        title={label}
        onClick={() => {
          if (pending !== null) insert(pending, position);
        }}
      >
        <Plus size={18} aria-hidden="true" />
      </button>
    );
  }

  return (
    <div
      className="quiz-scramble"
      onPointerDownCapture={(event) => {
        if (event.isPrimary && event.button === 0 && !gesture.current)
          suppressClick.current = false;
      }}
      onPointerMove={updateDrag}
      onPointerUp={endDrag}
      onPointerCancel={(event) => {
        if (event.pointerId === gesture.current?.pointerId) clearGesture();
      }}
      onLostPointerCapture={(event) => {
        if (event.pointerId === gesture.current?.pointerId) clearGesture();
      }}
      onClickCapture={(event) => {
        if (!suppressClick.current || event.detail === 0) return;
        suppressClick.current = false;
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !gesture.current) return;
        event.preventDefault();
        suppressClick.current = gesture.current.dragging;
        clearGesture();
      }}
    >
      <div
        ref={list}
        className="quiz-response quiz-options"
        role="group"
        aria-label="已选语块"
        data-receiving-chunk={dropping || undefined}
      >
        {order.length === 0 && !inserting && (
          <p>{dropping ? '松手放入语块。' : '点选下方语块，或拖到这里。'}</p>
        )}
        {order.map((chunk, index) => (
          <div className="quiz-chunk-position" key={chunk}>
            {inserting && insertionSlot(index)}
            <button
              className="secondary-button quiz-option quiz-sortable-chunk"
              type="button"
              lang="ja"
              aria-label={chunks[chunk]}
              data-chunk={chunk}
              data-dragging={
                (preview?.origin.source === 'answer' && preview.origin.from === index) || undefined
              }
              data-drop-side={dropSide(index)}
              aria-describedby={disabled ? undefined : help}
              aria-keyshortcuts="ArrowLeft ArrowRight"
              disabled={disabled}
              onPointerDown={(event) => startDrag(event, { source: 'answer', from: index })}
              onKeyDown={(event) => {
                if (gesture.current) return;
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                event.preventDefault();
                const to = index + (event.key === 'ArrowLeft' ? -1 : 1);
                if (to < 0 || to >= order.length) return;
                restoreFocus.current = chunk;
                move(index, to);
              }}
              onClick={() => onChange(order.filter((value) => value !== chunk))}
            >
              <GripVertical size={15} aria-hidden="true" />
              <span>{renderChunk(chunks[chunk])}</span>
            </button>
          </div>
        ))}
        {inserting && insertionSlot(order.length)}
      </div>
      {inserting && (
        <p className="quiz-chunk-help" id={help} role="status">
          点击「+」插入「<span lang="ja">{renderChunk(chunks[pending])}</span>」。
        </p>
      )}
      {!inserting && order.length > 0 && !disabled && (
        <p className="quiz-chunk-help" id={help}>
          拖动语块插入或换位。已选语块可用左右键换位，点击可撤回。
        </p>
      )}
      <div className="quiz-options" role="group" aria-label="待选语块">
        {options.map((chunk) => (
          <button
            key={chunk}
            className="secondary-button quiz-option quiz-sortable-chunk"
            type="button"
            lang="ja"
            aria-label={chunks[chunk]}
            aria-pressed={inserting && pending === chunk}
            data-dragging={
              (preview?.origin.source === 'candidate' && preview.origin.chunk === chunk) ||
              undefined
            }
            disabled={disabled || order.includes(chunk)}
            onPointerDown={(event) => startDrag(event, { source: 'candidate', chunk })}
            onClick={() => {
              if (gesture.current) return;
              if (!order.length) insert(chunk, 0);
              else setPending((current) => (current === chunk ? null : chunk));
            }}
          >
            <GripVertical size={15} aria-hidden="true" />
            <span>{renderChunk(chunks[chunk])}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
