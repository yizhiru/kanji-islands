import { useEffect, useMemo, useRef, useState } from 'react';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
} from 'd3-force';
import type { SimulationNodeDatum } from 'd3-force';
import { LocateFixed, Minus, Plus, Pin, ImageDown, X } from 'lucide-react';
import { partsOfSpeech } from '../core/partsOfSpeech';
import { graphOf } from '../core/network';
import type { Filter, Network } from '../core/types';
import { entriesFor, wordReferences, Vocabulary } from '../core/vocabulary';
import { exportNetworkImage } from '../core/networkImage';
import { NetworkShelf } from './NetworkShelf';
import type { SavedNetwork } from '../core/personalData';
import { CopyButton } from './CopyButton';

interface Props {
  vocab: Vocabulary;
  network: Network;
  fullNetwork: Network;
  onPins: (pins: NonNullable<Network['pins']>) => void;
  onOpen: (map: SavedNetwork) => void;
  filter: Filter;
  showPartOfSpeech: boolean;
  showReading: boolean;
  notebookWords: ReadonlySet<string>;
  onRemoveSaved: (id: string) => void;
  onSelect: (id: string) => void;
  onExpand: (kanji: string) => void;
  onHub: (kanji: string) => void;
  onRemoveHub: (kanji: string) => void;
  onNotify: (message: string) => void;
  hiddenCount: number;
  onOpenSettings: () => void;
}
interface Positioned extends SimulationNodeDatum {
  id: string;
  kind: 'word' | 'kanji';
  text: string;
  root?: boolean;
  width: number;
}
const measure = (text: string) => Math.max(112, Math.min(270, [...text].length * 25 + 44));

export function NetworkCanvas({
  vocab,
  network,
  fullNetwork,
  onPins,
  onOpen,
  filter,
  showPartOfSpeech,
  showReading,
  notebookWords,
  onRemoveSaved,
  onSelect,
  onExpand,
  onHub,
  onRemoveHub,
  onNotify,
  hiddenCount,
  onOpenSettings,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, Positioned>());
  const [nodes, setNodes] = useState<Positioned[]>([]);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
  const drag = useRef<{ x: number; y: number; initialX: number; initialY: number } | null>(null);
  const wordKey = JSON.stringify(network.words);
  const hubKey = network.expansions.map((e) => e.kanji).join('');
  const graph = useMemo(() => graphOf(network, vocab), [wordKey, hubKey, network.root, vocab]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    positions.current.clear();
    setCamera({ x: 0, y: 0, zoom: 1 });
  }, [network.root, filter]);

  useEffect(() => {
    const list: Positioned[] = graph.nodes.map((node, i) => {
      const previous = positions.current.get(node.id);
      const angle = i * 2.39996;
      return {
        ...node,
        fx: network.pins?.[node.id]?.x,
        fy: network.pins?.[node.id]?.y,
        width: node.kind === 'kanji' ? 48 : measure(node.text),
        x: previous?.x ?? (node.root ? 0 : Math.cos(angle) * 180),
        y: previous?.y ?? (node.root ? 0 : Math.sin(angle) * 150),
      };
    });
    const links = graph.edges.map((edge) => ({ source: edge.source, target: edge.target }));
    const simulation = forceSimulation(list)
      .force(
        'link',
        forceLink<Positioned, { source: string; target: string }>(links)
          .id((n) => n.id)
          .distance(155)
          .strength(0.45),
      )
      .force('charge', forceManyBody().strength(-450))
      .force(
        'collide',
        forceCollide<Positioned>()
          .radius((n) => (n.kind === 'kanji' ? 43 : n.width / 2 + 14))
          .iterations(3),
      )
      .force('x', forceX(0).strength(0.035))
      .force('y', forceY(0).strength(0.045))
      .force('center', forceCenter(0, 0))
      .stop();
    // Settle before painting so nodes remain easy to click during expansion.
    simulation.tick(180);
    const settled = list.map((n) => ({ ...n }));
    positions.current = new Map(settled.map((n) => [n.id, n]));
    setNodes(settled);
    simulation.stop();
  }, [graph, network.pins, filter]);

  const cardText = useMemo(
    () =>
      new Map(
        nodes
          .filter((node) => node.kind === 'word')
          .map((node) => {
            const word = vocab.get(node.id);
            const entries = entriesFor(word, filter);
            return [
              node.id,
              {
                word,
                reading: [...new Set(entries.map((entry) => entry.reading_hiragana))].join(' / '),
                reference: node.root
                  ? '探索起点'
                  : wordReferences(word, filter) ||
                    (word.entries.length ? '未匹配标日课次' : '自定义词汇'),
                pos: showPartOfSpeech
                  ? partsOfSpeech(entries.length ? entries : word.entries)
                  : null,
              },
            ] as const;
          }),
      ),
    [nodes, vocab, filter, showPartOfSpeech],
  );
  const byId = new Map(nodes.map((n) => [n.id, n]));
  function pinButton(node: Positioned) {
    const pinned = !!network.pins?.[node.id];
    const label =
      (pinned ? '取消固定' : '固定') + (node.kind === 'word' ? '词汇' : '汉字') + node.text;
    return (
      <button
        className="node-pin"
        title={label}
        aria-label={label}
        aria-pressed={pinned}
        onClick={(e) => {
          e.stopPropagation();
          const pins = { ...network.pins };
          if (pinned) delete pins[node.id];
          else pins[node.id] = { x: node.x!, y: node.y! };
          onPins(pins);
        }}
      >
        <Pin size={13} fill={pinned ? 'currentColor' : 'none'} />
      </button>
    );
  }
  const fit = () => {
    if (!nodes.length) return;
    const minX = Math.min(...nodes.map((n) => n.x! - n.width / 2));
    const maxX = Math.max(...nodes.map((n) => n.x! + n.width / 2));
    const minY = Math.min(...nodes.map((n) => n.y! - 60));
    const maxY = Math.max(...nodes.map((n) => n.y! + 60));
    const zoom = Math.min(
      1,
      Math.max(
        0.18,
        Math.min(
          (size.width - 100) / Math.max(200, maxX - minX),
          (size.height - 110) / Math.max(200, maxY - minY),
        ),
      ),
    );
    setCamera({ zoom, x: (-(minX + maxX) / 2) * zoom, y: (-(minY + maxY) / 2) * zoom });
  };
  const zoomBy = (factor: number) =>
    setCamera((c) => ({ ...c, zoom: Math.max(0.18, Math.min(1.8, c.zoom * factor)) }));
  useEffect(() => {
    const element = host.current;
    const wheel = (event: WheelEvent) => {
      if ((event.target as Element).closest('dialog')) return;
      event.preventDefault();
      const rect = element!.getBoundingClientRect();
      const x = event.clientX - rect.left - rect.width / 2;
      const y = event.clientY - rect.top - rect.height / 2;
      setCamera((c) => {
        const zoom = Math.max(0.18, Math.min(1.8, c.zoom * Math.exp(-event.deltaY * 0.0015)));
        const ratio = zoom / c.zoom;
        return { zoom, x: x - (x - c.x) * ratio, y: y - (y - c.y) * ratio };
      });
    };
    element?.addEventListener('wheel', wheel, { passive: false });
    return () => element?.removeEventListener('wheel', wheel);
  }, []);
  useEffect(() => {
    if (nodes.length > 1) fit();
  }, [nodes, size.width, size.height]); // Each expansion stays in view.

  return (
    <div
      ref={host}
      className="network-canvas"
      data-testid="network-canvas"
      onPointerDown={(e) => {
        if ((e.target as Element).closest('.word-node, button,dialog')) return;
        drag.current = { x: e.clientX, y: e.clientY, initialX: camera.x, initialY: camera.y };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const currentDrag = drag.current;
        const { clientX, clientY } = e;
        if (currentDrag)
          setCamera((c) => ({
            ...c,
            x: currentDrag.initialX + clientX - currentDrag.x,
            y: currentDrag.initialY + clientY - currentDrag.y,
          }));
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <svg className="network-svg" width="100%" height="100%" aria-label="词汇关联网络">
        <g
          transform={`translate(${size.width / 2 + camera.x},${size.height / 2 + camera.y + (nodes.length === 1 ? 20 : 0)}) scale(${camera.zoom})`}
        >
          {graph.edges.map((edge) => {
            const a = byId.get(edge.source),
              b = byId.get(edge.target);
            return a && b ? (
              <line
                key={edge.id}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                className={`network-edge ${edge.target === network.selected ? 'is-selected' : ''}`}
              />
            ) : null;
          })}
          {nodes.map((node) => {
            if (node.kind === 'kanji')
              return (
                <foreignObject
                  key={node.id}
                  x={node.x! - 26}
                  y={node.y! - 26}
                  width={52}
                  height={52}
                  className="hub-object"
                >
                  <div className="hub-controls">
                    {pinButton(node)}
                    <button
                      className="hub-node"
                      onClick={() => onHub(node.text)}
                      aria-label={`继续展开共用汉字${node.text}`}
                      title={`继续添加含「${node.text}」的词`}
                    >
                      {node.text}
                    </button>
                    <button
                      className="hub-remove"
                      aria-label={`删除汉字${node.text}及其分支`}
                      title={`删除「${node.text}」分支，可撤回`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onRemoveHub(node.text);
                      }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                </foreignObject>
              );
            const { word, reading, reference, pos } = cardText.get(node.id)!;
            const selected = node.id === network.selected;
            return (
              <foreignObject
                key={node.id}
                x={node.x! - node.width / 2}
                y={node.y! - 46}
                width={node.width}
                height={110}
                className="word-object"
              >
                <div
                  className={`word-node ${selected ? 'is-selected' : ''} ${node.root ? 'is-root' : ''} ${showReading ? 'show-reading' : ''}`}
                  title={showReading ? reading || '词库中暂无读音' : undefined}
                  style={{ fontSize: [...node.text].length > 8 ? '1.0625rem' : '1.5625rem' }}
                  data-testid="word-node"
                  data-word={node.text}
                  onClick={(event) => {
                    if (!(event.target as Element).closest('button')) onSelect(node.id);
                  }}
                >
                  {notebookWords.has(node.id) && (
                    <button
                      className="notebook-marker"
                      title="已加入生词本 · 点击移出"
                      aria-label={`将${word.text}移出生词本`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onRemoveSaved(node.id);
                      }}
                    />
                  )}
                  {pinButton(node)}
                  <CopyButton
                    text={node.text}
                    label={`复制词卡单词${node.text}`}
                    compact
                    onNotify={onNotify}
                  />
                  {selected ? (
                    <div className="node-glyphs" aria-label={`当前词汇${node.text}`}>
                      {[...node.text].map((c, i) =>
                        word.kanji.includes(c) ? (
                          <button
                            key={i}
                            className="glyph-button"
                            onClick={() => onExpand(c)}
                            aria-label={`展开汉字${c}`}
                            title={`展开含「${c}」的词`}
                          >
                            {c}
                          </button>
                        ) : (
                          <span key={i}>{c}</span>
                        ),
                      )}
                    </div>
                  ) : (
                    <button
                      className="word-select"
                      onClick={() => onSelect(node.id)}
                      aria-label={`选中词汇${node.text}`}
                    >
                      {node.text}
                    </button>
                  )}
                  <span className="node-subtitle node-reference">{reference}</span>
                  <span className="node-subtitle node-reading" lang="ja">
                    {reading || '词库中暂无读音'}
                  </span>
                  {pos && (
                    <span className="node-pos" title={pos.full}>
                      {pos.short}
                    </span>
                  )}
                </div>
              </foreignObject>
            );
          })}
        </g>
      </svg>
      {nodes.length === 1 && <div className="first-step">点击汉字，连接词汇</div>}
      {hiddenCount > 0 && (
        <button className="collapse-notice" onClick={onOpenSettings}>
          已折叠 {hiddenCount} 个旧词 · 设置
        </button>
      )}
      <div className="canvas-footer">
        <div className="map-actions">
          <NetworkShelf network={fullNetwork} filter={filter} onOpen={onOpen} onNotify={onNotify} />
          <button
            className="map-button"
            aria-label="导出词网图片"
            title="导出未折叠的节点为 PNG"
            disabled={!nodes.length}
            onClick={() =>
              void exportNetworkImage(nodes, graph.edges, network.selected, (id) => {
                const card = cardText.get(id);
                return (showReading ? card?.reading : card?.reference) ?? '';
              }).catch(() => onNotify('词网图片导出失败，请重试。'))
            }
          >
            <ImageDown size={16} />
            <span>导出图片</span>
          </button>
        </div>
        <div className="zoom-controls">
          <button aria-label="缩小网络" title="缩小" onClick={() => zoomBy(1 / 1.2)}>
            <Minus size={16} />
          </button>
          <span>{Math.round(camera.zoom * 100)}%</span>
          <button aria-label="放大网络" title="放大" onClick={() => zoomBy(1.2)}>
            <Plus size={16} />
          </button>
          <i />
          <button aria-label="适应全部节点" title="适应全部节点" onClick={fit}>
            <LocateFixed size={17} />
          </button>
        </div>
      </div>
    </div>
  );
}
