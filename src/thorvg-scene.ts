import ThorVG from '@thorvg/webcanvas';
import thorvgWasmUrl from '../node_modules/@thorvg/webcanvas/dist/thorvg.wasm?url';
import characterUrl from '../resources/character1.svg?url';
import pikachuUrl from '../resources/pikachu.png?url';
import { gameResources } from './game-resources';
import type { PreviewBox } from './png-target';

type Point = { x: number; y: number };
type CurveMode = 'line' | 'smooth';
type SegmentMode = 'inherit' | 'line' | 'curve';
type SegmentControl = { c1: Point; c2: Point };
type TargetKind = 'circle' | 'triangle' | 'square' | 'character' | 'pikachu';
type TVGModule = Awaited<ReturnType<typeof ThorVG.init>>;
type TVGCanvas = InstanceType<TVGModule['Canvas']>;
type TVGPicture = InstanceType<TVGModule['Picture']>;

export type ThorVGFrame = {
  candidate: Point[];
  target: Point[];
  targetKind: TargetKind;
  closed: boolean;
  previewBox?: PreviewBox;
  showTargetPreview?: boolean;
  previewOpacity?: number;
  previewUrl?: string;
  successEffect?: boolean;
  transitionProgress?: number;
  morphTarget?: Point[];
  effectPath?: Point[];
  curveMode?: CurveMode;
  segmentModes?: SegmentMode[];
  selectedSegment?: number;
  pinnedPoints?: number[];
  segmentControls?: Array<SegmentControl | undefined>;
};

let TVG: TVGModule | undefined;
let canvas: TVGCanvas | undefined;
let curveMode: 'line' | 'smooth' = 'line';
let characterPicture: TVGPicture | undefined;
let pikachuPicture: TVGPicture | undefined;
const resourcePictures = new Map<string, TVGPicture>();
let canvasWidth = 1280;
let canvasHeight = 720;
let transformationRaf = 0;

export async function initializeThorVGScene(width = 1280, height = 720): Promise<void> {
  if (canvas) return;
  TVG = await ThorVG.init({
    renderer: 'sw',
    locateFile: (path: string) => thorvgWasmUrl.replace('thorvg.wasm', path.split('/').pop() ?? 'thorvg.wasm'),
  });
  canvasWidth = width;
  canvasHeight = height;
  canvas = new TVG.Canvas('#result-overlay', { width, height, enableDevicePixelRatio: false });
  await preparePictures();
}

export function resizeThorVGScene(width: number, height: number): void {
  if (width === canvasWidth && height === canvasHeight) return;
  canvasWidth = width;
  canvasHeight = height;
  if (canvas) {
    canvas.destroy();
    canvas = undefined;
    characterPicture = undefined;
    pikachuPicture = undefined;
    resourcePictures.clear();
    void initializeThorVGScene(width, height);
  }
}

export function setThorVGCurveMode(mode: 'line' | 'smooth'): void {
  curveMode = mode;
}

export function renderThorVGFrame(frame: ThorVGFrame): void {
  if (transformationRaf) { cancelAnimationFrame(transformationRaf); transformationRaf = 0; }
  renderFrame(frame);
}

export function playTransformationEffect(frame: ThorVGFrame): void {
  if (transformationRaf) cancelAnimationFrame(transformationRaf);
  const startedAt = performance.now();
  const duration = 16500; // Debug slow-motion: inspect every transformation layer.
  const morphSource = sampleFramePath(frame.candidate, frame.segmentModes, frame.segmentControls, frame.curveMode, 96);
  const alignedTarget = frame.morphTarget?.length && morphSource.length >= 3 ? alignClosedPath(morphSource, frame.morphTarget, 96) : undefined;
  const tick = (now: number): void => {
    const progress = Math.min(1, (now - startedAt) / duration);
    const morph = smoothStep((progress - .08) / .60);
    const candidate = alignedTarget ? interpolatePath(morphSource, alignedTarget, morph, 96) : morphSource;
    renderFrame({ ...frame, candidate, effectPath: frame.candidate, curveMode: 'smooth', showTargetPreview: true, transitionProgress: progress });
    if (progress < 1) transformationRaf = requestAnimationFrame(tick);
    else {
      transformationRaf = 0;
      renderFrame({ ...frame, candidate: [], showTargetPreview: true, previewOpacity: 255, successEffect: false });
    }
  };
  transformationRaf = requestAnimationFrame(tick);
}

function renderFrame(frame: ThorVGFrame): void {
  if (!TVG || !canvas) return;
  canvas.remove();
  const transition = frame.transitionProgress;
  const reveal = transition === undefined ? 1 : smoothStep((transition - .67) / .26);
  const dittoOpacity = transition === undefined ? 255 : Math.round(215 * (1 - smoothStep((transition - .62) / .25)));
  const preview = frame.previewUrl
    ? resourcePictures.get(frame.previewUrl)
    : frame.targetKind === 'character' ? characterPicture : frame.targetKind === 'pikachu' ? pikachuPicture : undefined;
  if (preview && frame.showTargetPreview !== false) {
    const box = frame.previewBox ?? { x: .215, y: .215, width: .57, height: .57 };
    preview.size(box.width * canvasWidth, box.height * canvasHeight);
    preview.transform({ e11: 1, e12: 0, e13: box.x * canvasWidth, e21: 0, e22: 1, e23: box.y * canvasHeight, e31: 0, e32: 0, e33: 1 });
    preview.opacity(transition === undefined ? (frame.previewOpacity ?? 58) : Math.round(reveal * 255));
    canvas.add(preview);
  }

  if (frame.target.length >= 3) {
    const target = makePath(frame.target, true);
    target.fill(255, 210, 82, 38);
    target.stroke({ width: 9, color: [255, 255, 255, 185], dash: [20, 12] });
    canvas.add(target);
  }

  if (frame.candidate.length >= 2 && dittoOpacity > 0) {
    const body = makePath(frame.candidate, frame.closed, frame.curveMode, frame.segmentModes, frame.segmentControls);
    if (frame.closed) {
      if (transition === undefined) body.fill(194, 154, 238, 215);
      else body.fill(dittoGlowGradient(frame.candidate, dittoOpacity));
    }
    body.opacity(dittoOpacity);
    body.stroke({ width: 7, color: [255, 138, 220, dittoOpacity], dash: [12, 7] });
    canvas.add(body);
    if (frame.closed) addFace(frame.candidate, dittoOpacity);
    if (transition === undefined) addControlPoints(frame.candidate, frame.pinnedPoints ?? []);
    if (transition === undefined && frame.selectedSegment !== undefined) addSelectedSegment(frame.candidate, frame.selectedSegment, frame.segmentModes, frame.curveMode, frame.segmentControls);
  }

  if (transition !== undefined) addTransformationAura(transition, frame.effectPath ?? frame.candidate, frame.curveMode);
  if (transition === undefined && frame.successEffect) addSuccessEffect();
  canvas.update().render();
}
export function renderThorVGSilhouette(points: Point[]): void {
  renderThorVGFrame({ candidate: points, target: [], targetKind: 'circle', closed: true });
}
export function clearThorVGScene(): void {
  canvas?.clear();
}

function makePath(points: Point[], closed: boolean, mode: CurveMode = curveMode, segments: SegmentMode[] = [], controls: Array<SegmentControl | undefined> = []): InstanceType<TVGModule['Shape']> {
  const shape = new TVG!.Shape();
  const pixel = points.map((point) => ({ x: point.x * canvasWidth, y: point.y * canvasHeight }));
  shape.moveTo(pixel[0].x, pixel[0].y);
  const limit = closed ? pixel.length : pixel.length - 1;
  for (let index = 0; index < limit; index += 1) {
    const current = pixel[index];
    const next = pixel[(index + 1) % pixel.length];
    const previous = pixel[(index - 1 + pixel.length) % pixel.length];
    const after = pixel[(index + 2) % pixel.length];
    const segmentMode = segments[index] ?? 'inherit';
    const curved = segmentMode === 'curve' || (segmentMode === 'inherit' && mode === 'smooth');
    if (!curved) {
      shape.lineTo(next.x, next.y);
      continue;
    }
    // Catmull-Rom-derived cubic: the path passes through both anchors while keeping local tangency.
    const override = controls[index];
    const c1 = override ? { x: override.c1.x * canvasWidth, y: override.c1.y * canvasHeight } : { x: current.x + (next.x - previous.x) / 6, y: current.y + (next.y - previous.y) / 6 };
    const c2 = override ? { x: override.c2.x * canvasWidth, y: override.c2.y * canvasHeight } : { x: next.x - (after.x - current.x) / 6, y: next.y - (after.y - current.y) / 6 };
    shape.cubicTo(c1.x, c1.y, c2.x, c2.y, next.x, next.y);
  }
  if (closed) shape.close();
  return shape;
}
function addControlPoints(points: Point[], pinned: number[]): void {
  if (!TVG || !canvas) return;
  points.forEach((point, index) => {
    const x = point.x * canvasWidth;
    const y = point.y * canvasHeight;
    const outer = new TVG!.Shape();
    outer.appendCircle(x, y, 11, 11);
    outer.fill(255, 255, 255, 255);
    const inner = new TVG!.Shape();
    inner.appendCircle(x, y, 8, 8);
    inner.fill(pinned.includes(index) ? 255 : 255, pinned.includes(index) ? 210 : 61, pinned.includes(index) ? 82 : 142, 255);
    const center = new TVG!.Shape();
    center.appendCircle(x, y, 3, 3);
    center.fill(7, 17, 31, 255);
    canvas!.add(outer).add(inner).add(center);
  });
}

function addSelectedSegment(points: Point[], index: number, segments: SegmentMode[] = [], mode: CurveMode = curveMode, controls: Array<SegmentControl | undefined> = []): void {
  if (!TVG || !canvas || points.length < 2 || index < 0) return;
  const start = points[index % points.length];
  const end = points[(index + 1) % points.length];
  const path = new TVG.Shape();
  path.moveTo(start.x * canvasWidth, start.y * canvasHeight);
  const segmentMode = segments[index] ?? 'inherit';
  const curved = segmentMode === 'curve' || (segmentMode === 'inherit' && mode === 'smooth');
  if (curved) {
    const previous = points[(index - 1 + points.length) % points.length];
    const after = points[(index + 2) % points.length];
    const override = controls[index];
    path.cubicTo(
      override ? override.c1.x * canvasWidth : start.x * canvasWidth + (end.x - previous.x) * canvasWidth / 6,
      override ? override.c1.y * canvasHeight : start.y * canvasHeight + (end.y - previous.y) * canvasHeight / 6,
      override ? override.c2.x * canvasWidth : end.x * canvasWidth - (after.x - start.x) * canvasWidth / 6,
      override ? override.c2.y * canvasHeight : end.y * canvasHeight - (after.y - start.y) * canvasHeight / 6,
      end.x * canvasWidth, end.y * canvasHeight,
    );
  } else path.lineTo(end.x * canvasWidth, end.y * canvasHeight);
  path.stroke({ width: 13, color: [255, 210, 82, 210], cap: TVG.StrokeCap.Round, join: TVG.StrokeJoin.Round });
  canvas.add(path);
}
function dittoGlowGradient(points: Point[], opacity: number): InstanceType<TVGModule['RadialGradient']> {
  const xs = points.map((point) => point.x * canvasWidth);
  const ys = points.map((point) => point.y * canvasHeight);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const radius = Math.max(80, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * .7);
  const fill = new TVG!.RadialGradient(cx, cy, radius, cx - radius * .24, cy - radius * .30, 0);
  fill.addStop(0, [244, 215, 255, opacity]).addStop(.42, [203, 132, 241, opacity]).addStop(1, [94, 55, 156, Math.round(opacity * .75)]);
  return fill;
}

function addTransformationAura(progress: number, path: Point[], mode: CurveMode = curveMode): void {
  if (!TVG || !canvas || path.length < 3) return;
  const gradient = () => auraGradient(path, progress);
  const stroke = (width: number, fill: InstanceType<TVGModule['LinearGradient']>) => ({ width, gradient: fill, cap: TVG!.StrokeCap.Round, join: TVG!.StrokeJoin.Round });

  // CardEffect principle: every layer follows exactly one contour and shares one moving light direction.
  const outerBloom = new TVG.Scene();
  outerBloom.add(makePath(path, true, mode).stroke(stroke(64, gradient())));
  outerBloom.gaussianBlur(32, 0, 0, 96).blend(TVG.BlendMethod.Screen);
  canvas.add(outerBloom);

  const middleBloom = new TVG.Scene();
  middleBloom.add(makePath(path, true, mode).stroke(stroke(30, gradient())));
  middleBloom.gaussianBlur(13, 0, 0, 98).blend(TVG.BlendMethod.Screen);
  canvas.add(middleBloom);

  // This tight blur retains high edge contrast without leaving a solid visible stroke.
  const edgeEnergy = new TVG.Scene();
  edgeEnergy.add(makePath(path, true, mode).stroke(stroke(12, gradient())));
  edgeEnergy.gaussianBlur(3.5, 0, 0, 100).blend(TVG.BlendMethod.Screen);
  canvas.add(edgeEnergy);

  // Keep only the inner half of a blurred wide stroke: the light fades inward instead of filling the body.
  const innerFade = new TVG.Scene();
  innerFade.add(makePath(path, true, mode).stroke(stroke(34, gradient())));
  innerFade.clip(makePath(path, true, mode));
  innerFade.gaussianBlur(8, 0, 0, 96).blend(TVG.BlendMethod.Screen);
  canvas.add(innerFade);
}

function auraGradient(path: Point[], progress: number): InstanceType<TVGModule['LinearGradient']> {
  const xs = path.map((point) => point.x * canvasWidth);
  const ys = path.map((point) => point.y * canvasHeight);
  const cx = (Math.min(...xs) + Math.max(...xs)) * .5;
  const cy = (Math.min(...ys) + Math.max(...ys)) * .5;
  const radius = Math.max(120, Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * .72);
  const phase = progress * Math.PI * 2;
  const dx = Math.cos(phase) * radius;
  const dy = Math.sin(phase * .83) * radius;
  const fill = new TVG!.LinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  fill.addStop(0, [61, 20, 112, 64])
    .addStop(.28, [125, 52, 204, 150])
    .addStop(.48, [255, 189, 255, 236])
    .addStop(.61, [186, 77, 244, 182])
    .addStop(1, [68, 24, 123, 62])
    .build();
  return fill;
}
function resampleClosedPath(points: Point[], count: number): Point[] {
  const lengths = [0];
  for (let index = 1; index <= points.length; index += 1) {
    const from = points[index - 1]; const to = points[index % points.length];
    lengths.push(lengths[index - 1] + Math.hypot(to.x - from.x, to.y - from.y));
  }
  const total = lengths[lengths.length - 1] || 1;
  return Array.from({ length: count }, (_, sample) => {
    const distance = sample / count * total;
    let edge = 1;
    while (edge < lengths.length - 1 && lengths[edge] < distance) edge += 1;
    const from = points[edge - 1]; const to = points[edge % points.length];
    const ratio = (distance - lengths[edge - 1]) / Math.max(.000001, lengths[edge] - lengths[edge - 1]);
    return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
  });
}
function sampleFramePath(points: Point[], segments: SegmentMode[] = [], controls: Array<SegmentControl | undefined> = [], mode: CurveMode = curveMode, count = 96): Point[] {
  if (points.length < 3) return points;
  const dense: Point[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const start = points[index]; const end = points[(index + 1) % points.length];
    const previous = points[(index - 1 + points.length) % points.length]; const after = points[(index + 2) % points.length];
    const segmentMode = segments[index] ?? 'inherit';
    const curved = segmentMode === 'curve' || (segmentMode === 'inherit' && mode === 'smooth');
    dense.push(start);
    if (!curved) continue;
    const override = controls[index];
    const c1 = override?.c1 ?? { x: start.x + (end.x - previous.x) / 6, y: start.y + (end.y - previous.y) / 6 };
    const c2 = override?.c2 ?? { x: end.x - (after.x - start.x) / 6, y: end.y - (after.y - start.y) / 6 };
    for (let step = 1; step < 8; step += 1) {
      const t = step / 8; const u = 1 - t;
      dense.push({ x: u ** 3 * start.x + 3 * u ** 2 * t * c1.x + 3 * u * t ** 2 * c2.x + t ** 3 * end.x, y: u ** 3 * start.y + 3 * u ** 2 * t * c1.y + 3 * u * t ** 2 * c2.y + t ** 3 * end.y });
    }
  }
  return resampleClosedPath(dense, count);
}
function alignClosedPath(source: Point[], target: Point[], count: number): Point[] {
  const a = resampleClosedPath(source, count);
  const b = resampleClosedPath(target, count);
  let bestShift = 0; let reverse = false; let minimum = Infinity;
  for (let shift = 0; shift < count; shift += 1) for (const direction of [1, -1]) {
    let distance = 0;
    for (let index = 0; index < count; index += 1) {
      const next = b[(index + direction * shift + count * 2) % count];
      distance += (a[index].x - next.x) ** 2 + (a[index].y - next.y) ** 2;
    }
    if (distance < minimum) { minimum = distance; bestShift = shift; reverse = direction === -1; }
  }
  return a.map((_, index) => b[(index + (reverse ? -bestShift : bestShift) + count * 2) % count]);
}
function interpolatePath(source: Point[], target: Point[], progress: number, count: number): Point[] {
  const a = resampleClosedPath(source, count);
  return a.map((point, index) => ({ x: point.x + (target[index].x - point.x) * progress, y: point.y + (target[index].y - point.y) * progress }));
}
function smoothStep(value: number): number { const clamped = Math.max(0, Math.min(1, value)); return clamped * clamped * (3 - 2 * clamped); }
function addSuccessEffect(): void {
  if (!TVG || !canvas) return;
  const centerX = canvasWidth / 2;
  const centerY = canvasHeight / 2;
  const radius = Math.min(canvasWidth, canvasHeight) * .31;
  const colors: Array<[number, number, number, number]> = [[255, 210, 82, 230], [194, 154, 238, 235], [255, 126, 174, 225], [133, 224, 255, 225]];
  for (let index = 0; index < 12; index += 1) {
    const angle = -Math.PI / 2 + index * Math.PI * 2 / 12;
    const distance = radius * (.88 + (index % 2) * .18);
    const x = centerX + Math.cos(angle) * distance;
    const y = centerY + Math.sin(angle) * distance;
    const sparkle = new TVG.Shape();
    addStar(sparkle, x, y, 18 + (index % 3) * 5, 7 + (index % 2) * 2);
    sparkle.fill(...colors[index % colors.length]);
    canvas.add(sparkle);
  }

}
function addStar(shape: InstanceType<TVGModule['Shape']>, x: number, y: number, outer: number, inner: number): void {
  for (let point = 0; point < 10; point += 1) {
    const angle = -Math.PI / 2 + point * Math.PI / 5;
    const radius = point % 2 === 0 ? outer : inner;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (point === 0) shape.moveTo(px, py); else shape.lineTo(px, py);
  }
  shape.close();
}
function addFace(points: Point[], opacity = 255): void {
  if (!TVG || !canvas) return;
  const xs = points.map((point) => point.x * canvasWidth);
  const ys = points.map((point) => point.y * canvasHeight);
  const minX = Math.min(...xs); const maxX = Math.max(...xs);
  const minY = Math.min(...ys); const maxY = Math.max(...ys);
  const width = maxX - minX; const height = maxY - minY;
  if (width < 40 || height < 40) return;
  const centerX = (minX + maxX) / 2;
  const eyeY = minY + height * .43;
  const gap = width * .13;
  const radius = Math.max(4, Math.min(12, Math.min(width, height) * .035));
  [centerX - gap, centerX + gap].forEach((eyeX) => {
    const eye = new TVG!.Shape(); eye.appendCircle(eyeX, eyeY, radius, radius); eye.fill(53, 36, 69, opacity); canvas!.add(eye);
  });
  const mouth = new TVG.Shape();
  const mouthY = eyeY + height * .13;
  mouth.moveTo(centerX - width * .09, mouthY);
  mouth.cubicTo(centerX - width * .04, mouthY + height * .06, centerX + width * .04, mouthY + height * .06, centerX + width * .09, mouthY);
  mouth.stroke({ width: Math.max(4, radius * .7), color: [53, 36, 69, opacity] });
  canvas.add(mouth);
}

async function preparePictures(): Promise<void> {
  if (!TVG) return;
  const [svg, png] = await Promise.all([
    fetch(characterUrl).then((response) => response.text()),
    fetch(pikachuUrl).then((response) => response.arrayBuffer()),
  ]);
  characterPicture = new TVG.Picture();
  characterPicture.load(svg, { type: 'svg' });
  pikachuPicture = new TVG.Picture();
  pikachuPicture.load(new Uint8Array(png), { type: 'png' });
  await Promise.all(gameResources.map(async (resource) => {
    const bytes = await fetch(resource.url).then((response) => response.arrayBuffer());
    const picture = new TVG!.Picture();
    picture.load(new Uint8Array(bytes), { type: 'png' });
    resourcePictures.set(resource.url, picture);
  }));
}

