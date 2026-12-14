import type { GraphEdge, GraphNode } from './network';

type Node = GraphNode & { x?: number; y?: number; width: number };
export async function exportNetworkImage(
  nodes: Node[],
  edges: GraphEdge[],
  selected: string,
  subtitle: (id: string) => string,
) {
  if (!nodes.length) return;
  const left = Math.min(...nodes.map((n) => n.x! - n.width / 2)) - 36;
  const top = Math.min(...nodes.map((n) => n.y!)) - 86;
  const width = Math.max(...nodes.map((n) => n.x! + n.width / 2)) - left + 36;
  const height = Math.max(...nodes.map((n) => n.y!)) - top + 86;
  const scale = Math.min(2, 8192 / width, 8192 / height, Math.sqrt(16000000 / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8f8f1';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.translate(-left, -top);
  const index = new Map(nodes.map((n) => [n.id, n]));
  for (const edge of edges) {
    const a = index.get(edge.source),
      b = index.get(edge.target);
    if (!a || !b) continue;
    ctx.strokeStyle = edge.target === selected ? '#78945b' : '#b5c3a7';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(a.x!, a.y!);
    ctx.lineTo(b.x!, b.y!);
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const node of nodes) {
    const x = node.x!,
      y = node.y!,
      hub = node.kind === 'kanji';
    ctx.beginPath();
    if (hub) ctx.arc(x, y, 24, 0, 2 * Math.PI);
    else ctx.roundRect(x - node.width / 2, y - 44, node.width, 88, 11);
    ctx.fillStyle = hub ? '#e4ebd3' : node.id === selected ? '#f0f4df' : '#fffefa';
    ctx.fill();
    ctx.strokeStyle = node.id === selected ? '#799168' : '#bdc9af';
    ctx.stroke();
    ctx.fillStyle = '#303f36';
    ctx.font = hub ? '21px serif' : '25px serif';
    ctx.fillText(node.text, x, y - (hub ? 0 : 10), node.width - 12);
    if (!hub) {
      ctx.font = '13px sans-serif';
      ctx.fillStyle = '#496342';
      ctx.fillText(subtitle(node.id), x, y + 19, node.width - 14);
    }
    if (node.root) {
      ctx.beginPath();
      ctx.arc(x, y - 44, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#c78256';
      ctx.fill();
    }
  }
  const file = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!file) throw new Error('无法生成图片');
  const link = document.createElement('a');
  link.download = '汉字岛-' + nodes.find((n) => n.root)?.text + '.png';
  link.href = URL.createObjectURL(file);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
