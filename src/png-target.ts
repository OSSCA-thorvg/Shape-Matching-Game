export type PngTargetPoint = { x: number; y: number };
export type PreviewBox = { x: number; y: number; width: number; height: number };
export type PngTarget = { points: PngTargetPoint[]; previewBox: PreviewBox; recommendedAnchors: number; cornerAnchors: number };

type Edge = { start: PngTargetPoint; end: PngTargetPoint };

const rasterSize = 320;
const alphaThreshold = 48;
const maxContourPoints = 240;

export async function loadPngTarget(url: string): Promise<PngTarget> {
  const image = await loadImage(url);
  const canvas = document.createElement('canvas');
  canvas.width = rasterSize;
  canvas.height = rasterSize;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('PNG contour canvas is unavailable.');
  // Keep the source aspect ratio. The contour and the ThorVG Picture must share this same letterboxed coordinate space.
  const fitScale = Math.min(rasterSize / image.naturalWidth, rasterSize / image.naturalHeight);
  const drawWidth = image.naturalWidth * fitScale;
  const drawHeight = image.naturalHeight * fitScale;
  const drawX = (rasterSize - drawWidth) / 2;
  const drawY = (rasterSize - drawHeight) / 2;
  context.drawImage(image, drawX, drawY, drawWidth, drawHeight);
  const pixels = context.getImageData(0, 0, rasterSize, rasterSize).data;

  const mask = new Uint8Array(rasterSize * rasterSize);
  let minX = rasterSize;
  let minY = rasterSize;
  let maxX = 0;
  let maxY = 0;
  let count = 0;
  for (let y = 0; y < rasterSize; y += 1) {
    for (let x = 0; x < rasterSize; x += 1) {
      if (pixels[(y * rasterSize + x) * 4 + 3] <= alphaThreshold) continue;
      mask[y * rasterSize + x] = 1;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      count += 1;
    }
  }
  if (!count) throw new Error('PNG has no non-transparent pixels.');

  const rawContour = traceOuterBoundary(mask, rasterSize, rasterSize);
  if (rawContour.length < 3) throw new Error('PNG contour could not be traced.');

  const contentWidth = Math.max(1, maxX - minX);
  const contentHeight = Math.max(1, maxY - minY);
  const stageAspect = 16 / 9;
  const scaleX = Math.min(.56 / contentWidth, .68 / (contentHeight * stageAspect));
  const scaleY = scaleX * stageAspect;
  const contentCenter = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const mapPoint = (point: PngTargetPoint): PngTargetPoint => ({
    x: .5 + (point.x - contentCenter.x) * scaleX,
    y: .5 + (point.y - contentCenter.y) * scaleY,
  });

  const recommendation = recommendAnchors(rawContour, contentWidth, contentHeight);
  return {
    points: rawContour.map(mapPoint),
    recommendedAnchors: recommendation.total,
    cornerAnchors: recommendation.corners,
    previewBox: {
      x: .5 + (drawX - contentCenter.x) * scaleX,
      y: .5 + (drawY - contentCenter.y) * scaleY,
      width: drawWidth * scaleX,
      height: drawHeight * scaleY,
    },
  };
}

function recommendAnchors(points: PngTargetPoint[], width: number, height: number): { total: number; corners: number } {
  const samples = sampleClosedContour(points, 72);
  const candidates: Array<{ index: number; turn: number }> = [];
  for (let index = 0; index < samples.length; index += 1) {
    const previous = samples[(index - 1 + samples.length) % samples.length];
    const current = samples[index];
    const next = samples[(index + 1) % samples.length];
    const ax = previous.x - current.x; const ay = previous.y - current.y;
    const bx = next.x - current.x; const by = next.y - current.y;
    const cosine = (ax * bx + ay * by) / Math.max(.0001, Math.hypot(ax, ay) * Math.hypot(bx, by));
    const turn = Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI;
    if (turn >= 32) candidates.push({ index, turn });
  }
  // Keep only separated local turn peaks: anti-aliased PNG stair-steps should not become many recommendations.
  const peaks = candidates.filter((candidate) => !candidates.some((other) => other !== candidate && circularDistance(candidate.index, other.index, samples.length) < 5 && other.turn > candidate.turn));
  const corners = Math.min(16, peaks.length);
  const elongation = Math.max(width, height) / Math.max(1, Math.min(width, height));
  const longShapeBonus = elongation > 1.8 ? 3 : elongation > 1.35 ? 1 : 0;
  return { corners, total: Math.max(8, Math.min(24, 6 + corners + longShapeBonus)) };
}

function circularDistance(a: number, b: number, length: number): number {
  const direct = Math.abs(a - b);
  return Math.min(direct, length - direct);
}
function traceOuterBoundary(mask: Uint8Array, width: number, height: number): PngTargetPoint[] {
  const edges: Edge[] = [];
  const opaque = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  const add = (x1: number, y1: number, x2: number, y2: number): void => { edges.push({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 } }); };

  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    if (!opaque(x, y)) continue;
    if (!opaque(x, y - 1)) add(x, y, x + 1, y);
    if (!opaque(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!opaque(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!opaque(x - 1, y)) add(x, y + 1, x, y);
  }

  const starts = new Map<string, number[]>();
  edges.forEach((edge, index) => {
    const key = pointKey(edge.start);
    const list = starts.get(key) ?? [];
    list.push(index);
    starts.set(key, list);
  });

  const used = new Uint8Array(edges.length);
  let outer: PngTargetPoint[] = [];
  let outerArea = 0;
  for (let index = 0; index < edges.length; index += 1) {
    if (used[index]) continue;
    const loop: PngTargetPoint[] = [];
    const firstKey = pointKey(edges[index].start);
    let current = index;
    for (let step = 0; step < edges.length; step += 1) {
      if (used[current]) break;
      const edge = edges[current];
      used[current] = 1;
      loop.push(edge.start);
      const endKey = pointKey(edge.end);
      if (endKey === firstKey) break;
      const next = (starts.get(endKey) ?? []).find((candidate) => !used[candidate]);
      if (next === undefined) break;
      current = next;
    }
    const area = Math.abs(polygonArea(loop));
    if (loop.length >= 3 && area > outerArea) { outer = loop; outerArea = area; }
  }
  return sampleClosedContour(outer, maxContourPoints);
}

function sampleClosedContour(points: PngTargetPoint[], maximum: number): PngTargetPoint[] {
  if (points.length <= maximum) return points;
  const lengths = [0];
  for (let i = 1; i <= points.length; i += 1) {
    const from = points[i - 1];
    const to = points[i % points.length];
    lengths.push(lengths[i - 1] + Math.hypot(to.x - from.x, to.y - from.y));
  }
  const total = lengths[lengths.length - 1];
  const targetCount = Math.min(maximum, Math.max(48, Math.ceil(total / 2)));
  return Array.from({ length: targetCount }, (_, sample) => {
    const distance = sample / targetCount * total;
    let edge = 1;
    while (edge < lengths.length - 1 && lengths[edge] < distance) edge += 1;
    const from = points[edge - 1];
    const to = points[edge % points.length];
    const ratio = (distance - lengths[edge - 1]) / Math.max(.000001, lengths[edge] - lengths[edge - 1]);
    return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
  });
}

function polygonArea(points: PngTargetPoint[]): number {
  return points.reduce((area, point, index) => {
    const next = points[(index + 1) % points.length];
    return area + point.x * next.y - next.x * point.y;
  }, 0) / 2;
}
function pointKey(point: PngTargetPoint): string { return `${point.x},${point.y}`; }

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('PNG image could not be loaded.'));
    image.src = url;
  });
}
