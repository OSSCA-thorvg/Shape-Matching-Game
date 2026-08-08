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
  transitionProgress?: number;
  morphTarget?: Point[];
  effectPath?: Point[];
  curveMode?: CurveMode;
  segmentModes?: SegmentMode[];
  selectedSegment?: number;
  pinnedPoints?: number[];
  segmentControls?: Array<SegmentControl | undefined>;
  failureProgress?: number;
  auraTheme?: string;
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
let interactionRaf = 0;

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
  if (interactionRaf) { cancelAnimationFrame(interactionRaf); interactionRaf = 0; }
  renderFrame(frame);
}
export function playFailureEffect(frame: ThorVGFrame, duration = 750): void {
  if (transformationRaf) cancelAnimationFrame(transformationRaf);
  const startedAt = performance.now();
  const tick = (now: number): void => {
    const progress = Math.min(1, (now - startedAt) / duration);
    renderFrame({ ...frame, failureProgress: progress });
    if (progress < 1) transformationRaf = requestAnimationFrame(tick);
    else { transformationRaf = 0; renderFrame({ ...frame, failureProgress: 1 }); }
  };
  transformationRaf = requestAnimationFrame(tick);
}
export function playTransformationEffect(frame: ThorVGFrame, duration = 5000): void {
  if (transformationRaf) cancelAnimationFrame(transformationRaf);
  const startedAt = performance.now();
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
      renderFrame({ ...frame, candidate: [], showTargetPreview: true, previewOpacity: 255 });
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
      if (transition === undefined) body.fill(dittoBodyGradient(frame.candidate, Math.min(170, dittoOpacity)));
      else body.fill(dittoGlowGradient(frame.candidate, dittoOpacity));
    }    body.opacity(dittoOpacity);
    body.stroke({ width: 5, color: [35, 24, 48, 220], cap: TVG!.StrokeCap.Round, join: TVG!.StrokeJoin.Round });
    canvas.add(body);
    if (frame.closed && transition === undefined) addDittoSurface(frame.candidate);
    if (frame.closed) addFace(frame.candidate, dittoOpacity);
    if (transition === undefined) addControlPoints(frame.candidate, frame.pinnedPoints ?? []);
    if (transition === undefined && frame.selectedSegment !== undefined) addSelectedSegment(frame.candidate, frame.selectedSegment, frame.segmentModes, frame.curveMode, frame.segmentControls);
    if (frame.failureProgress !== undefined) addFailurePulse(frame.candidate, frame.target, frame.failureProgress);
  }

  if (transition !== undefined) addTransformationAura(transition, frame.effectPath ?? frame.candidate, frame.curveMode, frame.auraTheme);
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
    const pinnedPoint = pinned.includes(index);
    const glowFill = new TVG!.RadialGradient(x, y, 24, x, y, 0);
    glowFill.addStop(0, pinnedPoint ? [255, 232, 170, 190] : [249, 222, 255, 178])
      .addStop(.28, pinnedPoint ? [255, 210, 113, 60] : [202, 144, 244, 52])
      .addStop(1, pinnedPoint ? [255, 210, 113, 0] : [202, 144, 244, 0]);
    const glow = new TVG!.Shape();
    glow.appendCircle(x, y, 24, 24);
    glow.fill(glowFill);
    const ring = new TVG!.Shape();
    ring.appendCircle(x, y, 9, 9);
    ring.stroke({ width: 1, color: pinnedPoint ? [255, 228, 158, 92] : [238, 209, 255, 76] });
    const flare = new TVG!.Shape();
    flare.moveTo(x - 16, y); flare.lineTo(x + 16, y);
    flare.moveTo(x, y - 16); flare.lineTo(x, y + 16);
    flare.stroke({ width: 1, color: pinnedPoint ? [255, 229, 161, 58] : [241, 220, 255, 48], cap: TVG!.StrokeCap.Round });
    const center = new TVG!.Shape();
    center.appendCircle(x, y, 3.6, 3.6);
    center.fill(pinnedPoint ? 255 : 249, pinnedPoint ? 238 : 222, pinnedPoint ? 184 : 255, 220);
    canvas!.add(glow).add(flare).add(ring).add(center);
  });
}

export function addLuminousPath(points: Point[], closed: boolean, mode: CurveMode, segments: SegmentMode[], controls: Array<SegmentControl | undefined>): void {
  if (!TVG || !canvas) return;
  const stroke = (width: number, color: [number, number, number, number]) => makePath(points, closed, mode, segments, controls).stroke({ width, color, cap: TVG!.StrokeCap.Round, join: TVG!.StrokeJoin.Round });
  const outer = new TVG.Scene();
  outer.add(stroke(30, [194, 148, 255, 120]));
  outer.gaussianBlur(13, 0, 0, 92).blend(TVG.BlendMethod.Screen);
  canvas.add(outer);
  const inner = new TVG.Scene();
  inner.add(stroke(12, [241, 202, 255, 165]));
  inner.gaussianBlur(4, 0, 0, 96).blend(TVG.BlendMethod.Screen);
  canvas.add(inner);
  canvas.add(stroke(1.2, [255, 240, 253, 175]));
}function addFailurePulse(candidate: Point[], target: Point[], progress: number): void {
  if (!TVG || !canvas || candidate.length < 2) return;
  const pulse = .35 + .65 * Math.abs(Math.sin(progress * Math.PI * 4));
  for (let index = 0; index < candidate.length; index += 1) {
    const start = candidate[index]; const end = candidate[(index + 1) % candidate.length]; const mid = { x: (start.x + end.x) * .5, y: (start.y + end.y) * .5 };
    const mismatch = !target.length || Math.min(...target.map((point) => Math.hypot(point.x - mid.x, point.y - mid.y))) > .11;
    if (!mismatch) continue;
    const path = new TVG.Shape(); path.moveTo(start.x * canvasWidth, start.y * canvasHeight); path.lineTo(end.x * canvasWidth, end.y * canvasHeight); path.stroke({ width: 12, color: [222, 74, 153, Math.round(170 * pulse)], cap: TVG.StrokeCap.Round }); canvas.add(path);
  }
}function addSelectedSegment(points: Point[], index: number, segments: SegmentMode[] = [], mode: CurveMode = curveMode, controls: Array<SegmentControl | undefined> = []): void {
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
  path.stroke({ width: 5, color: [255, 224, 156, 82], cap: TVG.StrokeCap.Round, join: TVG.StrokeJoin.Round });
  canvas.add(path);
}
function dittoBodyGradient(points: Point[], opacity: number): InstanceType<TVGModule['RadialGradient']> {
  const xs = points.map((point) => point.x * canvasWidth);
  const ys = points.map((point) => point.y * canvasHeight);
  const minX = Math.min(...xs); const maxX = Math.max(...xs);
  const minY = Math.min(...ys); const maxY = Math.max(...ys);
  const width = maxX - minX; const height = maxY - minY;
  const fill = new TVG!.RadialGradient(minX + width * .32, minY + height * .24, Math.max(72, Math.max(width, height) * .86), minX + width * .20, minY + height * .12, 0);
  fill.addStop(0, [235, 207, 255, opacity])
    .addStop(.38, [202, 151, 239, opacity])
    .addStop(.76, [170, 113, 220, Math.round(opacity * .96)])
    .addStop(1, [128, 78, 184, Math.round(opacity * .92)]);
  return fill;
}
function addDittoSurface(points: Point[]): void {
  if (!TVG || !canvas || points.length < 3) return;
  const xs = points.map((point) => point.x * canvasWidth);
  const ys = points.map((point) => point.y * canvasHeight);
  const minX = Math.min(...xs); const maxX = Math.max(...xs);
  const minY = Math.min(...ys); const maxY = Math.max(...ys);
  const width = maxX - minX; const height = maxY - minY;
  const sheen = new TVG.Scene();
  const highlight = new TVG.Shape();
  highlight.appendCircle(minX + width * .31, minY + height * .25, Math.max(18, width * .19), Math.max(13, height * .12));
  highlight.fill(255, 246, 255, 88);
  const bloom = new TVG.Shape();
  bloom.appendCircle(minX + width * .67, minY + height * .72, Math.max(24, width * .24), Math.max(18, height * .16));
  bloom.fill(112, 67, 177, 52);
  sheen.add(highlight).add(bloom);
  sheen.clip(makePath(points, true));
  sheen.gaussianBlur(Math.max(8, Math.min(width, height) * .055), 0, 0, 100);
  canvas.add(sheen);
}function dittoGlowGradient(points: Point[], opacity: number): InstanceType<TVGModule['RadialGradient']> {
  const xs = points.map((point) => point.x * canvasWidth);
  const ys = points.map((point) => point.y * canvasHeight);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const radius = Math.max(80, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * .7);
  const fill = new TVG!.RadialGradient(cx, cy, radius, cx - radius * .24, cy - radius * .30, 0);
  fill.addStop(0, [244, 215, 255, opacity]).addStop(.42, [203, 132, 241, opacity]).addStop(1, [94, 55, 156, Math.round(opacity * .75)]);
  return fill;
}

function addTransformationAura(progress: number, path: Point[], mode: CurveMode = curveMode, theme?: string): void {
  if (!TVG || !canvas || path.length < 3) return;
  const gradient = () => auraGradient(path, progress, theme);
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

function auraGradient(path: Point[], progress: number, theme?: string): InstanceType<TVGModule['LinearGradient']> {
  const xs = path.map((point) => point.x * canvasWidth);
  const ys = path.map((point) => point.y * canvasHeight);
  const cx = (Math.min(...xs) + Math.max(...xs)) * .5;
  const cy = (Math.min(...ys) + Math.max(...ys)) * .5;
  const radius = Math.max(120, Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * .72);
  const phase = progress * Math.PI * 2;
  const dx = Math.cos(phase) * radius;
  const dy = Math.sin(phase * .83) * radius;
  const fill = new TVG!.LinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  const accent: [number, number, number] = theme === 'pika' ? [255, 190, 28] : (theme === 'gorapa' || theme === 'kkobuk') ? [67, 184, 242] : [255, 189, 255];
  fill.addStop(0, [61, 20, 112, 64])
    .addStop(.28, [125, 52, 204, 150])
    .addStop(.48, [...accent, 236])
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

