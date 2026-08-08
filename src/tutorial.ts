import { initializeThorVGScene, playTransformationEffect, renderThorVGFrame, resizeThorVGScene } from './thorvg-scene';
import './style.css';
import './tutorial.css';

type Point = { x: number; y: number };
type SegmentMode = 'inherit' | 'line' | 'curve';

const target: Point[] = [
  { x: .50, y: .16 }, { x: .68, y: .27 }, { x: .75, y: .47 }, { x: .67, y: .70 },
  { x: .50, y: .82 }, { x: .33, y: .70 }, { x: .25, y: .47 }, { x: .32, y: .27 },
];
const starter: Point[] = [
  { x: .43, y: .21 }, { x: .62, y: .24 }, { x: .70, y: .42 }, { x: .62, y: .65 },
  { x: .48, y: .75 }, { x: .30, y: .67 }, { x: .34, y: .43 }, { x: .27, y: .30 },
];
const stepCopy = [
  { eyebrow: '01 · INPUT', title: '카메라 점이 메타몽의 몸이 됩니다', body: '전신·손·얼굴 중 하나를 고르면 특징점이 닫힌 경로가 됩니다. 실제 게임에서는 이 점을 10초 동안 안정적으로 캡처해요.', action: '다음: 점 편집' },
  { eyebrow: '02 · EDIT', title: '도구를 써서 윤곽선을 맞춰보세요', body: '실습에서는 TP를 쓰지 않습니다. 점을 드래그하고, 아래 아이템을 선택해 도형을 바꿔보세요.', action: '다음: 변신 보기' },
  { eyebrow: '03 · TRANSFORM', title: '닫힌 경로가 변신을 완성합니다', body: '정답에 충분히 가까워지면 ThorVG가 사용자의 메타몽 path를 목표 path로 보간해 변신 연출을 만듭니다.', action: '' },
];
const toolCopy = {
  move: '이동: 보라색 점을 드래그해 원하는 위치로 옮깁니다.',
  add: '점 추가: 선분을 누르면 그 위치에 새 점을 넣습니다.',
  curve: '선분 곡선: 선분을 누르면 해당 구간을 곡선/직선으로 전환합니다.',
  magnet: '윤곽 자석: 점을 누르면 가장 가까운 흰 점선 윤곽으로 붙습니다.',
  delete: '삭제: 점을 눌러 제거합니다. 최소 3점은 유지됩니다.',
  patch: '윤곽 패치: 선분 양끝을 정답 윤곽에 붙이고 곡선으로 전환합니다.',
  pin: '핀: 점을 고정/해제합니다. 고정점은 삭제·자석·거울에서 보호됩니다.',
  mirror: '대칭 거울: 선택 점 반대편의 가장 가까운 점을 대칭 위치로 옮깁니다.',
} as const;
type Tool = keyof typeof toolCopy;
type CurveMode = 'line' | 'smooth';

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <section class="tutorial-page">
    <header class="tutorial-header"><a href="./index.html" class="tutorial-back">← 수업 목록</a><div><p>DITTO ACADEMY · PRACTICE ROOM</p><h1>튜토리얼</h1></div><span>ThorVG WebCanvas</span></header>
    <main class="tutorial-layout">
      <section class="tutorial-stage-card">
        <div class="tutorial-stage-head"><div><p id="tutorial-eyebrow">01 · INPUT</p><h2 id="tutorial-title"></h2></div><span id="tutorial-step">1 / 3</span></div>
        <div class="tutorial-stage" id="tutorial-stage"><canvas id="result-overlay"></canvas><div class="tutorial-stage-note" id="stage-note">카메라 특징점 → 메타몽 path</div></div>
        <div class="tutorial-tools" id="tutorial-tools" hidden><div><b>아이템 체험</b><small id="tool-copy"></small></div><span><button type="button" data-tool="move" class="active">이동</button><button type="button" data-tool="delete">삭제</button><button type="button" data-tool="add">+ 점</button><button type="button" data-action="interpolate">보간 ×2</button><button type="button" data-tool="curve">곡선/직선</button><button type="button" data-tool="patch">윤곽 패치</button><button type="button" data-tool="magnet">윤곽 자석</button><button type="button" data-tool="pin">핀</button><button type="button" data-tool="mirror">대칭 거울</button><button type="button" data-time="5">+5초</button><button type="button" data-time="10">+10초</button><button type="button" data-curve="line">전체 직선</button><button type="button" data-curve="smooth">전체 곡선</button></span></div>
        <div class="tutorial-actions"><button type="button" id="tutorial-reset" hidden>점 초기화</button><button type="button" id="tutorial-next">다음: 점 편집</button></div>
      </section>
      <aside class="tutorial-guide"><p id="tutorial-copy"></p><ol><li class="active">입력 점 이해</li><li>점·선분 편집</li><li>ThorVG 변신</li></ol><div class="tutorial-tip"><b>TIP</b><span>실습 2단계에서는 아이템을 TP 없이 마음껏 써볼 수 있어요.</span></div></aside>
    </main>
  </section>`;

const stage = document.querySelector<HTMLElement>('#tutorial-stage')!;
const next = document.querySelector<HTMLButtonElement>('#tutorial-next')!;
const reset = document.querySelector<HTMLButtonElement>('#tutorial-reset')!;
let step = 0;
let points = starter.map(copy);
let segmentModes: SegmentMode[] = Array.from({ length: points.length }, () => 'inherit');
let pinned = new Set<number>();
let curveMode: CurveMode = 'line';
let tutorialEndsAt = 0;
let dragging = -1;
let tool: Tool = 'move';

void initialize();

async function initialize(): Promise<void> {
  resize();
  await initializeThorVGScene(Math.round(stage.clientWidth || 960), Math.round(stage.clientHeight || 600));
  update();
  window.addEventListener('resize', () => { resize(); window.setTimeout(update, 120); });
}

function resize(): void {
  const rect = stage.getBoundingClientRect();
  resizeThorVGScene(Math.max(1, Math.round(rect.width || 960)), Math.max(1, Math.round(rect.height || 600)));
}

function update(): void {
  const content = stepCopy[step];
  text('tutorial-eyebrow', content.eyebrow); text('tutorial-title', content.title); text('tutorial-copy', content.body);
  text('tutorial-step', `${step + 1} / 3`); next.textContent = content.action; next.hidden = step === 2;
  reset.hidden = step !== 1;
  document.querySelector<HTMLElement>('#tutorial-tools')!.hidden = step !== 1;
  text('tool-copy', toolCopy[tool]);
  document.querySelectorAll('.tutorial-guide li').forEach((item, index) => item.classList.toggle('active', index === step));
  text('stage-note', step === 0 ? '카메라 특징점 → 메타몽 path' : step === 1 ? '도구를 선택해 직접 편집해 보세요' : '닫힌 path → 변신 성공');
  renderThorVGFrame({ candidate: points, target: step === 0 ? [] : target, targetKind: 'circle', closed: true, curveMode: step === 1 ? curveMode : 'smooth', segmentModes, pinnedPoints: [...pinned] });
}

next.addEventListener('click', () => {
  if (step >= 2) return;
  step += 1; update();
  if (step === 2) window.setTimeout(() => playTransformationEffect({ candidate: points, target: [], morphTarget: target, targetKind: 'circle', closed: true, curveMode: 'smooth' }, 1500), 120);
});
reset.addEventListener('click', () => { points = starter.map(copy); segmentModes = Array.from({ length: points.length }, () => 'inherit'); pinned.clear(); curveMode = 'line'; tool = 'move'; syncToolButtons(); update(); });
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((button) => button.addEventListener('click', () => { tool = button.dataset.tool as Tool; syncToolButtons(); update(); }));
document.querySelectorAll<HTMLButtonElement>('[data-action="interpolate"]').forEach((button) => button.addEventListener('click', () => { if (step !== 1 || points.length >= 32) return; const next: Point[] = []; const modes: SegmentMode[] = []; points.forEach((point, index) => { const after = points[(index + 1) % points.length]; next.push(point, { x: (point.x + after.x) * .5, y: (point.y + after.y) * .5 }); modes.push(segmentModes[index] ?? 'inherit', 'inherit'); }); points = next; segmentModes = modes; pinned.clear(); update(); }));
document.querySelectorAll<HTMLButtonElement>('[data-time]').forEach((button) => button.addEventListener('click', () => { tutorialEndsAt += Number(button.dataset.time) * 1000; text('stage-note', `연습 시간 +${button.dataset.time}초`); }));
document.querySelectorAll<HTMLButtonElement>('[data-curve]').forEach((button) => button.addEventListener('click', () => { curveMode = button.dataset.curve as CurveMode; update(); }));stage.addEventListener('pointerdown', (event) => {
  if (step !== 1) return;
  const point = eventPoint(event); const anchor = nearest(point); const segment = nearestSegment(point);
  if (tool === 'delete') { if (anchor >= 0 && !pinned.has(anchor) && points.length > 3) { points.splice(anchor, 1); segmentModes.splice(anchor, 1); pinned = new Set([...pinned].filter(value => value !== anchor).map(value => value > anchor ? value - 1 : value)); update(); } return; }
  if (tool === 'add') { insertPoint(segment, point); update(); return; }
  if (tool === 'curve') { segmentModes[segment] = segmentModes[segment] === 'curve' ? 'line' : 'curve'; update(); return; }
  if (tool === 'patch') { const end = (segment + 1) % points.length; if (!pinned.has(segment) && !pinned.has(end)) { points[segment] = nearestTarget(points[segment]); points[end] = nearestTarget(points[end]); segmentModes[segment] = 'curve'; update(); } return; }
  if (tool === 'pin') { if (anchor >= 0) { pinned.has(anchor) ? pinned.delete(anchor) : pinned.add(anchor); update(); } return; }
  if (tool === 'magnet') { if (anchor >= 0 && !pinned.has(anchor)) { points[anchor] = nearestTarget(points[anchor]); update(); } return; }
  if (tool === 'mirror') { if (anchor >= 0 && !pinned.has(anchor)) mirrorPoint(anchor); return; }
  if (anchor < 0 || pinned.has(anchor)) return;
  dragging = anchor; stage.setPointerCapture(event.pointerId); event.preventDefault();
});
stage.addEventListener('pointermove', (event) => {
  if (dragging < 0) return;
  points[dragging] = eventPoint(event); update(); event.preventDefault();
});
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);

function release(event: PointerEvent): void {
  if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
  dragging = -1;
}
function eventPoint(event: PointerEvent): Point { const rect = stage.getBoundingClientRect(); return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) }; }
function nearest(point: Point): number { let result = -1; let distance = Infinity; points.forEach((candidate, index) => { const current = Math.hypot(candidate.x - point.x, candidate.y - point.y); if (current < distance) { distance = current; result = index; } }); return distance < .09 ? result : -1; }
function nearestSegment(point: Point): number { let result = 0; let distance = Infinity; points.forEach((start, index) => { const end = points[(index + 1) % points.length]; const dx = end.x - start.x; const dy = end.y - start.y; const ratio = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / Math.max(.00001, dx * dx + dy * dy))); const current = Math.hypot(point.x - (start.x + dx * ratio), point.y - (start.y + dy * ratio)); if (current < distance) { distance = current; result = index; } }); return result; }
function insertPoint(segment: number, point: Point): void { const index = segment + 1; points.splice(index, 0, point); segmentModes.splice(index, 0, segmentModes[segment] ?? 'inherit'); segmentModes[segment] = 'inherit'; }
function nearestTarget(point: Point): Point { let result = target[0]; let distance = Infinity; target.forEach((start, index) => { const end = target[(index + 1) % target.length]; const dx = end.x - start.x; const dy = end.y - start.y; const ratio = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / Math.max(.00001, dx * dx + dy * dy))); const candidate = { x: start.x + dx * ratio, y: start.y + dy * ratio }; const current = Math.hypot(point.x - candidate.x, point.y - candidate.y); if (current < distance) { distance = current; result = candidate; } }); return result; }
function syncToolButtons(): void { document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((button) => button.classList.toggle('active', button.dataset.tool === tool)); }
function clamp(value: number): number { return Math.max(.03, Math.min(.97, value)); }
function copy(point: Point): Point { return { ...point }; }
function text(id: string, value: string): void { document.getElementById(id)!.textContent = value; }
function mirrorPoint(index: number): void { const center = centroid(points); const reflected = { x: clamp(center.x * 2 - points[index].x), y: points[index].y }; let other = -1; let distance = Infinity; points.forEach((point, candidate) => { if (candidate === index || pinned.has(candidate)) return; const current = Math.hypot(point.x - reflected.x, point.y - reflected.y); if (current < distance) { distance = current; other = candidate; } }); if (other >= 0) { points[other] = reflected; update(); } }
function centroid(values: Point[]): Point { const total = values.reduce((sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }), { x: 0, y: 0 }); return { x: total.x / values.length, y: total.y / values.length }; }