import { FaceLandmarker, FilesetResolver, HandLandmarker, PoseLandmarker, type FaceLandmarkerResult, type HandLandmarkerResult, type NormalizedLandmark, type PoseLandmarkerResult } from '@mediapipe/tasks-vision';
import { initializeThorVGScene, playFailureEffect, playTransformationEffect, renderThorVGFrame, resizeThorVGScene, setThorVGCurveMode } from './thorvg-scene';
import { loadPngTarget, type PreviewBox } from './png-target';
import { defaultGameResource, gameResources, type GameResource } from './game-resources';
import { awardLesson, createSchoolHome, getSchoolPoints, spendSchoolPoints } from './school-home';
import { createSchoolLanding } from './school-landing';
import schoolBackgroundUrl from '../resources/school-background.png?url';
import backgroundMusicUrl from '../resources/pokemon-center-bgm-2m19s.mp3?url';
import './style.css';
import './game-flow.css';

type Point = { x: number; y: number };
type Phase = 'ready' | 'capture' | 'edit' | 'result';
 type InputMode = 'full' | 'hands' | 'face';
type Candidate = { points: Point[]; quality: number };
type SegmentMode = 'inherit' | 'line' | 'curve';
type SegmentControl = { c1: Point; c2: Point };
type TargetProjection = { point: Point; edge: number; ratio: number };

const MP_VERSION = '0.10.22-rc.20250304';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const HAND_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FACE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const FULL_CONTOUR = [0, 7, 11, 13, 15, 19, 17, 15, 23, 25, 27, 31, 29, 27, 28, 30, 32, 28, 26, 24, 16, 18, 20, 16, 14, 12, 8];
const HAND_CONTOUR = [0, 1, 2, 4, 8, 12, 16, 20, 17];
const CAPTURE_SECONDS = 10;
const EDIT_SECONDS = 30;
const SUCCESS_SCORE = 72;

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <header class="game-hero">
    <div><p class="eyebrow">DITTO TRANSFORM LAB</p><h1>Shape Matching Game</h1><p>10초 동안 포즈를 잡고, 30초 동안 점을 편집해 피카츄로 변신하세요.</p></div>
    <nav><button type="button" id="back-to-school" class="school-back">수업 목록</button><button type="button" class="nav-disabled" disabled aria-disabled="true" title="수업 중에는 사용할 수 없습니다.">Input Lab</button><button type="button" class="nav-disabled" disabled aria-disabled="true" title="수업 중에는 사용할 수 없습니다.">Anchor Debug</button><span id="engine-state">모델 준비 중</span></nav>
  </header>
  <ol class="phase-track" aria-label="게임 진행 단계">
    <li data-phase="capture"><b>01</b><span>10초 촬영<small>안정 프레임 선택</small></span></li>
    <li data-phase="edit"><b>02</b><span>30초 편집<small>점 이동 · 선 조절</small></span></li>
    <li data-phase="result"><b>03</b><span>변신 판정<small>캐릭터 공개</small></span></li>
  </ol>
  <section class="input-picker"><div><p class="step">CHOOSE YOUR INPUT</p><h2>어떤 방식으로 변신할까요?</h2></div><div class="input-options"><button data-input="full" class="active"><b>전신</b><small>27점 · 큰 동작</small></button><button data-input="hands"><b>한 손</b><small>9점 · 마법인장 실루엣</small></button><button data-input="face"><b>얼굴 표정</b><small>눈썹·입 연결 마스크 14점</small></button></div></section><main class="game-layout">
    <section class="play-card">
      <div class="play-head"><div><p class="step" id="phase-label">READY</p><h2 id="phase-title">피카츄 포즈를 준비하세요</h2></div><strong id="clock">--</strong></div>
      <div class="game-stage" id="game-stage">
        <video id="camera" playsinline muted></video><canvas id="camera-still"></canvas><canvas id="result-overlay"></canvas>
        <div class="capture-guide" id="capture-guide"><span>선택한 입력 부위가 화면 안에 들어오게 해주세요</span></div>
        <div class="result-card" id="result-card" hidden><p id="result-kicker">TRANSFORM RESULT</p><strong id="result-score">0</strong><h2 id="result-title"></h2><p id="result-copy"></p></div>
      </div>
            <div class="edit-toolbar" id="edit-toolbar" hidden>
        <div class="edit-tool-group"><small>점</small><button type="button" data-tool="move" class="active">이동</button><button type="button" data-tool="delete">삭제</button><button type="button" data-tool="add" data-cost="5">+ 점</button><button type="button" data-action="interpolate" data-cost="8">보간 ×2</button></div>
        <div class="edit-tool-group"><small>선분</small><button type="button" data-tool="curve" data-cost="4">선분 곡선/직선</button><button type="button" data-tool="patch" data-cost="10">윤곽 패치 ★</button></div>
        <div class="edit-tool-group"><small>점 보정</small><button type="button" data-tool="magnet" data-cost="10">윤곽 자석 · 점 이동</button><button type="button" data-tool="pin" data-cost="2">핀</button><button type="button" data-tool="mirror" data-cost="8">대칭 거울</button></div>
        <div class="edit-tool-group time-items"><small>시간 아이템</small><button type="button" data-time-bonus="5" data-cost="10">+5초</button><button type="button" data-time-bonus="10" data-cost="20">+10초</button></div><div class="edit-tool-group global-curve"><small>전체</small><button type="button" data-curve="line" class="active">전체 직선</button><button type="button" data-curve="smooth">전체 곡선</button><button type="button" id="reset-points">초기화</button></div>
      </div>      <div class="primary-actions"><button type="button" id="start-game" class="primary" disabled>모델 준비 중</button><button type="button" id="finish-edit" class="primary" hidden>이대로 변신!</button><button type="button" id="retry" class="secondary" hidden>다시 도전</button><button type="button" id="return-school" class="secondary" hidden>수업 목록으로</button></div>
      <p class="status-copy" id="status-copy">카메라 영상은 브라우저 밖으로 전송되지 않습니다.</p>
    </section>
    <aside class="mission-card">
      <p class="step">TODAY'S TARGET</p><h2 id="target-name">${defaultGameResource.label}</h2>
      
      <div class="target-thumb"><img id="target-image" src="${defaultGameResource.url}" alt="target character"><i></i></div>
      <p>Only the contour is shown until you complete the transformation.</p>
      <dl><div><dt>현재 점</dt><dd id="point-count">0</dd></div><div><dt>추천 anchor</dt><dd id="recommended-points">--</dd></div><div><dt>Similarity</dt><dd id="live-score">0%</dd></div><div><dt>Pass</dt><dd>${SUCCESS_SCORE}%</dd></div></dl><p class="anchor-help" id="anchor-help">리소스를 분석하면 권장 점 수를 알려드려요.</p>
      <div class="hint"><b>TIP</b><span>Choose a character whose silhouette feels fun for your input mode.</span></div>
    </aside>
  </main>`;

const schoolLanding = createSchoolLanding(showSchoolHome);
const schoolHome = createSchoolHome(gameResources, (resource) => { void openLesson(resource); });
const backgroundMusic = new Audio(backgroundMusicUrl);
const musicButton = document.createElement('button');
let musicEnabled = localStorage.getItem('ditto-academy-bgm') !== 'off';
backgroundMusic.loop = true;
backgroundMusic.preload = 'auto';
backgroundMusic.volume = .25;
musicButton.type = 'button';
musicButton.className = 'music-toggle';
musicButton.setAttribute('aria-label', '배경 음악 켜기 또는 끄기');
musicButton.setAttribute('aria-pressed', 'false');
musicButton.addEventListener('click', () => {
  musicEnabled = backgroundMusic.paused;
  localStorage.setItem('ditto-academy-bgm', musicEnabled ? 'on' : 'off');
  if (musicEnabled) void playBackgroundMusic();
  else backgroundMusic.pause();
  syncMusicButton();
});
backgroundMusic.addEventListener('play', syncMusicButton);
backgroundMusic.addEventListener('pause', syncMusicButton);
document.body.append(musicButton);
syncMusicButton();
const lessonView = document.createElement('section');
lessonView.id = 'lesson-view';
lessonView.style.setProperty('--school-background', `url(${schoolBackgroundUrl})`);
Array.from(app.children).forEach((child) => lessonView.append(child));
app.append(schoolLanding, schoolHome, lessonView);
schoolHome.hidden = true;
lessonView.hidden = true;

const video = get<HTMLVideoElement>('camera');
const stage = get<HTMLElement>('game-stage');
const startButton = get<HTMLButtonElement>('start-game');
const finishButton = get<HTMLButtonElement>('finish-edit');
const retryButton = get<HTMLButtonElement>('retry');
const returnSchoolButton = get<HTMLButtonElement>('return-school');
document.querySelector('.mission-card')?.append(get('result-card'));
const lessonPoints = document.createElement('span');
lessonPoints.id = 'lesson-points';
document.querySelector('.game-hero nav')?.append(lessonPoints);
refreshLessonPoints();
let fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
let landmarker: PoseLandmarker | undefined;
let handLandmarker: HandLandmarker | undefined;
let faceLandmarker: FaceLandmarker | undefined;
let inputMode: InputMode = 'full';
let stream: MediaStream | undefined;
let selectedResource: GameResource = defaultGameResource;
let target: Point[] = [];
let rawTarget: Point[] = [];
let previewBox: PreviewBox | undefined;
let rawPreviewBox: PreviewBox | undefined;
let phase: Phase = 'ready';
let points: Point[] = [];
let capturedPoints: Point[] = [];
let candidates: Candidate[] = [];
let captureEndsAt = 0;
let editEndsAt = 0;
let lastVideoTime = -1;
let raf = 0;
let timer = 0;
let geometryAnimationRaf = 0;
let dragging = -1;
let tool: 'move' | 'delete' | 'add' | 'curve' | 'patch' | 'corner' | 'pin' | 'magnet' | 'mirror' = 'move';
let editCurveMode: 'line' | 'smooth' = 'line';
let segmentModes: SegmentMode[] = [];
let segmentControls: Array<SegmentControl | undefined> = [];
let pinnedPoints = new Set<number>();
let selectedSegment = -1;
let recommendedAnchors = 0;
let cornerAnchors = 0;
let faceNeutral: Map<number, Point> | undefined;
let usedTimeBonuses = new Set<number>();
let schoolReady = false;

void initialize();

async function initialize(): Promise<void> {
  try {
    const [visionFileset, loadedTarget] = await Promise.all([FilesetResolver.forVisionTasks(WASM_URL), loadPngTarget(selectedResource.url)]);
    fileset = visionFileset;
    rawTarget = loadedTarget.points;
    rawPreviewBox = loadedTarget.previewBox;
    layoutTargetForStage();
    landmarker = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' }, runningMode: 'VIDEO', numPoses: 1,
      minPoseDetectionConfidence: .45, minPosePresenceConfidence: .45, minTrackingConfidence: .45,
    });
    await initializeThorVGScene(1280, 720);
    setText('engine-state', 'ThorVG · Pose 준비 완료');
    startButton.disabled = false;
    startButton.textContent = '연습 시작';
    drawScene(false);
    schoolReady = true;
  } catch (error) {
    setText('engine-state', 'ThorVG · Pose 준비 완료');
    setText('status-copy', `紐⑤뜽??以鍮꾪븯吏 紐삵뻽?듬땲?? ${error instanceof Error ? error.message : String(error)}`);
  }
}

document.querySelectorAll<HTMLButtonElement>('[data-input]').forEach((button) => button.addEventListener('click', () => {
  if (phase !== 'ready') return;
  inputMode = button.dataset.input as InputMode;
  document.querySelectorAll('[data-input]').forEach((node) => node.classList.toggle('active', node === button));
  setText('status-copy', `${button.querySelector('b')?.textContent ?? inputMode} preset selected.`);
}));
startButton.addEventListener('click', () => void startCapture());
finishButton.addEventListener('click', finishEdit);
retryButton.addEventListener('click', resetGame);
returnSchoolButton.addEventListener('click', goToSchool);
get<HTMLButtonElement>('back-to-school').addEventListener('click', goToSchool);
document.querySelectorAll<HTMLButtonElement>('[data-time-bonus]').forEach((button) => button.addEventListener('click', () => useTimeBonus(Number(button.dataset.timeBonus), button))); 
get<HTMLButtonElement>('reset-points').addEventListener('click', () => { points = capturedPoints.map(copyPoint); resetGeometryState(); updateEditScene(); });
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((button) => button.addEventListener('click', () => {
  tool = button.dataset.tool as typeof tool;
  document.querySelectorAll('[data-tool]').forEach((node) => node.classList.toggle('active', node === button));
  setText('status-copy', toolHelp(tool));
}));
document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((button) => button.addEventListener('click', () => {
  if (phase !== 'edit') return;
  if (button.dataset.action === 'interpolate' && points.length < 32 && usePointItem(8, '보간 ×2')) interpolateAllSegments();
  updateEditScene();
}));
document.querySelectorAll<HTMLButtonElement>('[data-curve]').forEach((button) => button.addEventListener('click', () => {
  editCurveMode = button.dataset.curve as 'line' | 'smooth';
  setThorVGCurveMode(editCurveMode);
  document.querySelectorAll('[data-curve]').forEach((node) => node.classList.toggle('active', node === button));
  updateEditScene();
}));
stage.addEventListener('pointerdown', pointerDown);
stage.addEventListener('pointermove', pointerMove);
stage.addEventListener('pointerup', pointerUp);
stage.addEventListener('pointercancel', pointerUp);
window.addEventListener('resize', resizeScene);

async function startCapture(): Promise<void> {
  try {
    await ensureInputModel();
    if (!stream) {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } });
      video.srcObject = stream;
      await video.play();
    }
    resizeScene();
    phase = 'capture'; candidates = []; points = []; capturedPoints = []; faceNeutral = inputMode === 'face' ? undefined : faceNeutral;
    captureEndsAt = performance.now() + CAPTURE_SECONDS * 1000;
    startButton.hidden = true; retryButton.hidden = true; finishButton.hidden = true;
    get('edit-toolbar').hidden = true; get('result-card').hidden = true; get('capture-guide').hidden = false;
    setText('phase-label', 'CAPTURE'); setText('phase-title', selectedResource.label + ' 실루엣에 맞춰 포즈를 잡으세요');
    setText('status-copy', '?吏곸엫怨?媛?쒖꽦??鍮꾧탳??5珥?以?媛???덉젙?곸씤 ?쒓컙???먮룞 ?좏깮?⑸땲??');
    updatePhaseTrack();
    cancelAnimationFrame(raf); loop();
  } catch (error) {
    setText('status-copy', `移대찓?쇰? ?쒖옉?????놁뒿?덈떎: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function loop(): void {
  if (phase !== 'capture' || !stream || !landmarker) return;
  const now = performance.now();
  const left = Math.max(0, (captureEndsAt - now) / 1000);
  setText('clock', `${left.toFixed(1)}s`);
  if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const detected = detectInput(now);
    if (detected) {
      const candidate = detected.points;
      const visibility = detected.visibility;
      const previous = candidates[candidates.length - 1]?.points;
      const motion = previous ? meanDistance(candidate, previous) : 0;
      candidates.push({ points: candidate, quality: visibility - motion * 7 });
      if (candidates.length > 90) candidates.shift();
      points = candidate;
      setText('point-count', String(points.length));
      drawScene(false);
    }
  }
  if (left <= 0) return beginEdit();
  raf = requestAnimationFrame(loop);
}

function beginEdit(): void {
  phase = 'edit'; cancelAnimationFrame(raf);
  const best = [...candidates].sort((a, b) => b.quality - a.quality)[0];
  points = (best?.points ?? fallbackContour()).map(copyPoint);
  capturedPoints = points.map(copyPoint);
  resetGeometryState();
  resetTimeBonuses();
  editEndsAt = performance.now() + EDIT_SECONDS * 1000;
  video.classList.remove('frozen');
  get('capture-guide').hidden = true; get('edit-toolbar').hidden = false; finishButton.hidden = false;
  setText('phase-label', 'EDIT'); setText('phase-title', 'Drag the points to complete the shape');
  setText('status-copy', '?먯쓣 ?쒕옒洹명븯嫄곕굹 ??젣?섍퀬 吏곸꽑/怨≪꽑??鍮꾧탳?대낫?몄슂.');
  updatePhaseTrack(); updateEditScene();
  window.clearInterval(timer); timer = window.setInterval(updateEditTimer, 50); updateEditTimer();
}

function resetTimeBonuses(): void {
  usedTimeBonuses = new Set<number>();
  document.querySelectorAll<HTMLButtonElement>('[data-time-bonus]').forEach((button) => { button.disabled = false; });
}

function useTimeBonus(seconds: number, button: HTMLButtonElement): void {
  if (phase !== 'edit' || usedTimeBonuses.has(seconds)) return;
  const cost = seconds === 5 ? 10 : 20;
  if (!usePointItem(cost, `시간 +${seconds}초`)) return;
  editEndsAt += seconds * 1000; usedTimeBonuses.add(seconds); button.disabled = true;
  setText('status-copy', `시간 아이템 사용 · ${cost} TP · 편집 시간 +${seconds}초`); updateEditTimer();
}
function refreshLessonPoints(): void {
  lessonPoints.textContent = `${getSchoolPoints()} TP`;
}

function updateLessonHeader(resource = selectedResource): void {
  const heading = document.querySelector<HTMLHeadingElement>('.game-hero h1');
  const description = document.querySelector<HTMLParagraphElement>('.game-hero > div > p:last-child');
  if (heading) heading.textContent = `Lesson ${resource.label}`;
  if (description) description.textContent = `${resource.label} 포즈를 준비하세요.`;
  if (phase === 'ready') setText('phase-title', `${resource.label} 포즈를 준비하세요.`);
}

function usePointItem(cost: number, label: string): boolean {
  if (getSchoolPoints() < cost) {
    setText('status-copy', `${label}에는 ${cost} TP가 필요해요. 현재 ${getSchoolPoints()} TP입니다.`);
    return false;
  }
  const spent = spendSchoolPoints(schoolHome, cost);
  if (!spent) return false;
  refreshLessonPoints();
  return true;
}
function updateEditTimer(): void {
  const left = Math.max(0, (editEndsAt - performance.now()) / 1000);
  setText('clock', `${left.toFixed(1)}s`);
  if (left <= 0) finishEdit();
}

function finishEdit(): void {
  if (phase !== 'edit') return;
  phase = 'result'; window.clearInterval(timer); dragging = -1;
  const score = compareShapes(points, target, segmentModes, segmentControls, editCurveMode);
  const success = score >= SUCCESS_SCORE;
  get('edit-toolbar').hidden = true; finishButton.hidden = true; retryButton.hidden = false; returnSchoolButton.hidden = false; get('result-card').hidden = false;
  setText('clock', 'DONE'); setText('phase-label', 'RESULT'); setText('phase-title', success ? 'Transform success!' : 'Almost there');
  setText('result-score', `${Math.round(score)}%`);
  setText('result-title', success ? selectedResource.label + '로 변신했습니다!' : '실루엣을 조금 더 다듬어보세요');
  setText('result-copy', success ? '메타몽의 형태 위로 정답 캐릭터를 공개했습니다.' : '다시 촬영하거나 같은 점에서 편집을 재도전할 수 있습니다.');
  get('result-card').classList.toggle('success', success);
  document.querySelector('.target-thumb')?.classList.toggle('revealed', success);
  const reward = success ? awardLesson(schoolHome, selectedResource) : undefined;
  if (reward) {
    setText('result-kicker', '변신 성공 · +' + reward.earned + ' TP');
    setText('result-copy', selectedResource.label + ' 변신 수업 완료! 현재 ' + reward.total + ' TP를 모았어요. 수업 목록에서 다음 변신에 도전하세요.');
  }
  setText('status-copy', success ? 'TRANSFORM SUCCESS' : `Need % more to pass.`);
  const resultFrame = {
    candidate: success ? points : points,
    target: success ? [] : target,
    morphTarget: success ? target : undefined,
    targetKind: 'pikachu' as const,
    closed: true,
    previewBox,
    showTargetPreview: success,
    previewOpacity: success ? 255 : 0,
    previewUrl: selectedResource.url,
    curveMode: editCurveMode,
    segmentModes,
    segmentControls,
  };
  if (success) playTransformationEffect({ ...resultFrame, auraTheme: selectedResource.id });
  else playFailureEffect({ ...resultFrame, auraTheme: selectedResource.id });
  updatePhaseTrack();
}

function resetGame(): void {
  phase = 'ready'; window.clearInterval(timer); cancelAnimationFrame(raf);
  points = []; candidates = []; resetGeometryState(); video.classList.remove('frozen');
  document.querySelector('.target-thumb')?.classList.remove('revealed');
  startButton.hidden = false; retryButton.hidden = true; returnSchoolButton.hidden = true; finishButton.hidden = true; get('result-card').hidden = true; get('capture-guide').hidden = false;
  setText('result-kicker', 'TRANSFORM RESULT');
  setText('clock', '--'); setText('phase-label', 'READY'); setText('phase-title', '?쇱뭅痢??ъ쫰瑜?以鍮꾪븯?몄슂'); setText('live-score', '0%'); setText('point-count', '0');
  setText('status-copy', '移대찓???곸긽? 釉뚮씪?곗? 諛뽰쑝濡??꾩넚?섏? ?딆뒿?덈떎.');
  updateLessonHeader();
  updatePhaseTrack(); drawScene(false);
}

function pointerDown(event: PointerEvent): void {
  if (phase !== 'edit' || points.length < 3) return;
  const point = eventPoint(event);
  const anchor = nearestPoint(point);
  const anchorHit = anchor >= 0 && pixelDistance(points[anchor], point) <= 34;
  const segment = nearestSegment(point);
  const segmentHit = segment >= 0 && segmentDistance(point, segment) <= 38;

  if (tool === 'delete' && anchorHit) {
    if (points.length > 3 && !pinnedPoints.has(anchor)) removeAnchor(anchor);
    else setText('status-copy', pinnedPoints.has(anchor) ? '핀을 먼저 해제해야 이 점을 지울 수 있어요.' : '폐곡선은 최소 3점이 필요해요.');
    updateEditScene(); return;
  }
  if (tool === 'add' && segmentHit) {
    if (!usePointItem(5, '점 추가')) return;
    insertAnchor(segment, point); selectedSegment = segment;
    setText('status-copy', '점 추가 · 5 TP 사용'); updateEditScene(); return;
  }
  if (tool === 'curve' && segmentHit) {
    if (!usePointItem(4, '선분 곡선/직선')) return;
    selectedSegment = segment;
    const current = segmentModes[segment] ?? 'inherit';
    const effectivelyCurved = current === 'curve' || (current === 'inherit' && editCurveMode === 'smooth');
    segmentModes[segment] = effectivelyCurved ? 'line' : 'curve';
    setText('status-copy', `선분 전환 · 4 TP · ${effectivelyCurved ? '직선' : '곡선'}`); updateEditScene(); return;
  }
  if (tool === 'patch' && segmentHit) {
    if (getSchoolPoints() < 10) { usePointItem(10, '윤곽 패치'); return; }
    if (!patchSegmentToTarget(segment)) return;
    usePointItem(10, '윤곽 패치');
    setText('status-copy', '윤곽 패치 · 10 TP 사용'); updateEditScene(); return;
  }
  if (tool === 'corner' && anchorHit) {
    const incoming = (anchor - 1 + points.length) % points.length;
    const outgoing = anchor;
    const smooth = effectiveSegmentMode(incoming) === 'curve' && effectiveSegmentMode(outgoing) === 'curve';
    segmentModes[incoming] = smooth ? 'line' : 'curve'; segmentModes[outgoing] = smooth ? 'line' : 'curve';
    selectedSegment = outgoing;
    setText('status-copy', smooth ? '선택 점을 모서리로 바꿨어요.' : '선택 점 주변을 매끈하게 이었어요.'); updateEditScene(); return;
  }
  if (tool === 'pin' && anchorHit) {
    if (!usePointItem(2, '핀')) return;
    if (pinnedPoints.has(anchor)) { pinnedPoints.delete(anchor); setText('status-copy', '핀 해제 · 2 TP 사용'); }
    else { pinnedPoints.add(anchor); setText('status-copy', '핀 고정 · 2 TP 사용'); }
    updateEditScene(); return;
  }
  if (tool === 'magnet' && anchorHit) {
    if (pinnedPoints.has(anchor)) { setText('status-copy', '핀 고정점은 윤곽 자석으로 이동할 수 없어요.'); }
    else if (usePointItem(10, '윤곽 자석')) {
      animateAnchorTo(anchor, nearestTargetPoint(points[anchor]));
      setText('status-copy', '윤곽 자석 · 10 TP 사용');
    }
    updateEditScene(); return;
  }
  if (tool === 'mirror' && anchorHit) {
    if (getSchoolPoints() < 8) { usePointItem(8, '대칭 거울'); return; }
    if (!applyMirror(anchor)) { updateEditScene(); return; }
    usePointItem(8, '대칭 거울');
    setText('status-copy', '대칭 거울 · 8 TP 사용'); updateEditScene(); return;
  }
  if (!anchorHit) return;
  dragging = anchor; stage.setPointerCapture(event.pointerId); event.preventDefault();
}

function pointerMove(event: PointerEvent): void {
  if (phase !== 'edit' || dragging < 0) return;
  points[dragging] = eventPoint(event); updateEditScene(); event.preventDefault();
}

function pointerUp(event: PointerEvent): void {
  if (dragging >= 0 && stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
  dragging = -1;
}

function resetGeometryState(): void {
  segmentModes = Array.from({ length: points.length }, () => 'inherit');
  segmentControls = Array.from({ length: points.length }, () => undefined);
  pinnedPoints = new Set<number>(); selectedSegment = -1;
}

function effectiveSegmentMode(index: number): 'line' | 'curve' {
  const value = segmentModes[(index + points.length) % points.length] ?? 'inherit';
  return value === 'inherit' ? (editCurveMode === 'smooth' ? 'curve' : 'line') : value;
}

function insertAnchor(segment: number, point: Point): void {
  const mode = segmentModes[segment] ?? 'inherit';
  const index = segment + 1;
  points.splice(index, 0, point);
  segmentModes.splice(index, 0, mode); segmentControls.splice(index, 0, undefined);
  segmentControls[segment] = undefined;
  pinnedPoints = new Set([...pinnedPoints].map((value) => value >= index ? value + 1 : value));
}

function removeAnchor(index: number): void {
  points.splice(index, 1); segmentModes.splice(index, 1); segmentControls.splice(index, 1);
  pinnedPoints = new Set([...pinnedPoints].filter((value) => value !== index).map((value) => value > index ? value - 1 : value));
  selectedSegment = -1;
}

function nearestSegment(point: Point): number {
  let best = -1; let distance = Infinity;
  for (let index = 0; index < points.length; index += 1) {
    const current = segmentDistance(point, index);
    if (current < distance) { distance = current; best = index; }
  }
  return best;
}

function segmentDistance(point: Point, index: number): number {
  const rect = stage.getBoundingClientRect();
  const a = points[index]; const b = points[(index + 1) % points.length];
  const px = point.x * rect.width; const py = point.y * rect.height;
  const ax = a.x * rect.width; const ay = a.y * rect.height;
  const bx = b.x * rect.width; const by = b.y * rect.height;
  const dx = bx - ax; const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / Math.max(1, dx * dx + dy * dy)));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function interpolateAllSegments(): void {
  if (points.length >= 32) { setText('status-copy', '보간은 32점 미만에서만 사용할 수 있어요. 먼저 다듬기나 삭제를 사용해보세요.'); return; }
  const nextPoints: Point[] = []; const nextModes: SegmentMode[] = []; const nextPins = new Set<number>();
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length]; const mode = segmentModes[index] ?? 'inherit';
    const nextIndex = nextPoints.length;
    nextPoints.push(copyPoint(point), { x: (point.x + next.x) * .5, y: (point.y + next.y) * .5 });
    nextModes.push(mode, mode);
    if (pinnedPoints.has(index)) nextPins.add(nextIndex);
  });
  points = nextPoints; segmentModes = nextModes; segmentControls = Array.from({ length: nextPoints.length }, () => undefined); pinnedPoints = nextPins; selectedSegment = -1;
  setText('status-copy', '각 선분의 1/2 지점에 anchor를 추가했어요. 점 수가 2배가 됐어요.');
}

function animateAnchorTo(index: number, destination: Point, duration = 340): void {
  if (geometryAnimationRaf) cancelAnimationFrame(geometryAnimationRaf);
  const source = copyPoint(points[index]);
  const startedAt = performance.now();
  const tick = (now: number): void => {
    const ratio = Math.max(0, Math.min(1, (now - startedAt) / duration));
    const eased = ratio * ratio * (3 - 2 * ratio);
    points[index] = { x: source.x + (destination.x - source.x) * eased, y: source.y + (destination.y - source.y) * eased };
    updateEditScene();
    if (ratio < 1 && phase === 'edit') geometryAnimationRaf = requestAnimationFrame(tick);
    else geometryAnimationRaf = 0;
  };
  geometryAnimationRaf = requestAnimationFrame(tick);
}function nearestTargetPoint(point: Point): Point { return nearestTargetProjection(point)?.point ?? point; }

function nearestTargetProjection(point: Point): TargetProjection | undefined {
  if (target.length < 2) return undefined;
  let best: TargetProjection | undefined; let minimum = Infinity;
  for (let index = 0; index < target.length; index += 1) {
    const from = target[index]; const to = target[(index + 1) % target.length];
    const dx = to.x - from.x; const dy = to.y - from.y;
    const ratio = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / Math.max(.000001, dx * dx + dy * dy)));
    const projected = { x: from.x + dx * ratio, y: from.y + dy * ratio };
    const distance = squared(projected, point);
    if (distance < minimum) { minimum = distance; best = { point: projected, edge: index, ratio }; }
  }
  return best;
}

function patchSegmentToTarget(segment: number): boolean {
  if (target.length < 3) { setText('status-copy', '정답 윤곽선을 아직 불러오지 못했어요.'); return false; }
  const next = (segment + 1) % points.length;
  if (pinnedPoints.has(segment) || pinnedPoints.has(next)) { setText('status-copy', '윤곽 패치할 양끝 점의 핀을 먼저 해제하세요.'); return false; }
  const from = nearestTargetProjection(points[segment]);
  const to = nearestTargetProjection(points[next]);
  if (!from || !to) return false;
  const forward = targetArc(from, to);
  const backward = targetArc(to, from).reverse();
  const arc = polylineLength(forward) <= polylineLength(backward) ? forward : backward;
  const start = arc[0]; const end = arc[arc.length - 1];
  const oneThird = samplePolyline(arc, 1 / 3); const twoThird = samplePolyline(arc, 2 / 3);
  const controls = fitCubicControls(start, oneThird, twoThird, end);
  points[segment] = start; points[next] = end;
  segmentModes[segment] = 'curve'; segmentControls[segment] = controls; selectedSegment = segment;
  setText('status-copy', '윤곽 패치 완료: 양끝을 정답에 붙이고, 그 사이 외곽선을 한 개의 Bézier 곡선으로 근사했어요.');
  return true;
}

function targetArc(from: TargetProjection, to: TargetProjection): Point[] {
  const result = [from.point]; const count = target.length;
  const sameEdgeForward = from.edge === to.edge && to.ratio >= from.ratio;
  if (sameEdgeForward) { result.push(to.point); return result; }
  let index = (from.edge + 1) % count;
  while (index !== (to.edge + 1) % count) { result.push(target[index]); index = (index + 1) % count; }
  result.push(to.point); return result;
}

function polylineLength(values: Point[]): number {
  return values.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - values[index].x, point.y - values[index].y), 0);
}

function samplePolyline(values: Point[], progress: number): Point {
  const total = polylineLength(values); const at = total * progress;
  let walked = 0;
  for (let index = 1; index < values.length; index += 1) {
    const from = values[index - 1]; const to = values[index]; const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (walked + length >= at) { const ratio = (at - walked) / Math.max(.000001, length); return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio }; }
    walked += length;
  }
  return values[values.length - 1];
}

function fitCubicControls(start: Point, oneThird: Point, twoThird: Point, end: Point): SegmentControl {
  // Solve the cubic Bézier equations at t=1/3 and t=2/3 for its two control points.
  const a = { x: 27 * oneThird.x - 8 * start.x - end.x, y: 27 * oneThird.y - 8 * start.y - end.y };
  const b = { x: 27 * twoThird.x - start.x - 8 * end.x, y: 27 * twoThird.y - start.y - 8 * end.y };
  return { c1: { x: (2 * a.x - b.x) / 18, y: (2 * a.y - b.y) / 18 }, c2: { x: (2 * b.x - a.x) / 18, y: (2 * b.y - a.y) / 18 } };
}
function applyMirror(index: number): boolean {
  if (pinnedPoints.has(index)) { setText('status-copy', '고정된 점은 대칭 거울로 움직이지 않아요.'); return false; }
  const centerX = centroid(points).x;
  const reflected = { x: clamp(centerX * 2 - points[index].x), y: points[index].y };
  let counterpart = -1; let distance = Infinity;
  points.forEach((value, candidate) => {
    if (candidate === index || pinnedPoints.has(candidate)) return;
    const current = squared(value, reflected);
    if (current < distance) { distance = current; counterpart = candidate; }
  });
  if (counterpart < 0) { setText('status-copy', '대칭시킬 수 있는 다른 점이 없어요.'); return false; }
  points[counterpart] = reflected;
  selectedSegment = counterpart;
  setText('status-copy', '선택 점을 중심축으로 반사한 위치에 가장 가까운 다른 anchor를 옮겼어요.');
  return true;
}

function toolHelp(next: typeof tool): string {
  const help: Record<typeof tool, string> = {
    move: '점을 드래그해서 이동하세요.', delete: '점을 눌러 삭제하세요. 핀 고정점은 지워지지 않아요.', add: '선분을 눌러 원하는 위치에 점을 추가하세요.',
    curve: '선분을 눌러 해당 구간만 직선/자동 곡선으로 바꾸세요.', patch: '선분을 눌러 양끝을 정답 윤곽선에 붙이고 그 사이를 곡선으로 근사하세요.', corner: '점을 눌러 양옆 구간을 모서리/매끈으로 바꾸세요.',
    pin: '점을 눌러 자석·대칭에서 보호하세요.', magnet: '이동할 점을 누르세요. 그 점이 정답 윤곽선의 가장 가까운 위치로 이동합니다.',
    mirror: '점을 눌러 중심축 반대편의 가장 가까운 anchor를 반사 위치로 옮기세요.',
  };
  return help[next];
}

function currentEditFrame(showPreview = false) {
  return { candidate: points, target, targetKind: 'pikachu' as const, closed: true, previewBox, showTargetPreview: showPreview, previewUrl: selectedResource.url, curveMode: editCurveMode, segmentModes, segmentControls, selectedSegment, pinnedPoints: [...pinnedPoints], auraTheme: selectedResource.id };
}
function updateEditScene(): void {
  setText('point-count', String(points.length));
  const score = compareShapes(points, target, segmentModes, segmentControls, editCurveMode);
  setText('live-score', `${Math.round(score)}%`);
  renderThorVGFrame(currentEditFrame());
}
function drawScene(showPreview: boolean): void {
  renderThorVGFrame(currentEditFrame(showPreview));
}
function showSchoolHome(): void {
  if (musicEnabled) void playBackgroundMusic();
  schoolHome.hidden = false;
  schoolHome.classList.add('school-home-entering');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  requestAnimationFrame(() => schoolHome.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' }));
  window.setTimeout(() => {
    schoolLanding.classList.add('school-landing-leaving');
    window.setTimeout(() => {
      schoolLanding.hidden = true;
      schoolHome.classList.remove('school-home-entering');
      window.scrollTo({ top: 0, behavior: 'auto' });
    }, reducedMotion ? 0 : 250);
  }, reducedMotion ? 0 : 520);
}
async function playBackgroundMusic(): Promise<void> {
  try {
    await backgroundMusic.play();
  } catch {
    musicEnabled = false;
  }
  syncMusicButton();
}

function syncMusicButton(): void {
  const playing = !backgroundMusic.paused;
  musicButton.textContent = playing ? '♫ BGM 켜짐' : '♩ BGM 꺼짐';
  musicButton.classList.toggle('is-playing', playing);
  musicButton.setAttribute('aria-pressed', String(playing));
}

async function openLesson(resource: GameResource): Promise<void> {
  if (!schoolReady) return;
  await selectResource(resource);
  schoolHome.hidden = true;
  lessonView.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function goToSchool(): void {
  if (phase !== 'ready') resetGame();
  lessonView.hidden = true;
  schoolHome.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
async function selectResource(resource: GameResource): Promise<void> {
  if (phase !== 'ready') return;
  try {
    const loaded = await loadPngTarget(resource.url);
    selectedResource = resource;
    rawTarget = loaded.points;
    rawPreviewBox = loaded.previewBox;
    layoutTargetForStage();
    recommendedAnchors = loaded.recommendedAnchors; cornerAnchors = loaded.cornerAnchors;
    setText('recommended-points', String(recommendedAnchors));
    setText('anchor-help', '추천 ' + recommendedAnchors + '개 · 눈에 띄는 꺾임 ' + cornerAnchors + '개. 현재 점을 추가/삭제하며 맞춰보세요.');
    setText('target-name', resource.label);
    updateLessonHeader(resource);
    const image = get<HTMLImageElement>('target-image');
    image.src = resource.url;
    image.alt = `${resource.label} target`;
    drawScene(false);
    schoolReady = true;
  } catch (error) {
    setText('status-copy', `Unable to load ${resource.label}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    refreshLessonPoints();
  }
}
function layoutTargetForStage(): void {
  if (rawTarget.length < 3) return;
  const rect = stage.getBoundingClientRect();
  const stageAspect = (rect.width && rect.height) ? rect.width / rect.height : 16 / 9;
  const sourceAspect = 16 / 9;
  const bounds = rawTarget.reduce((box, point) => ({ minX: Math.min(box.minX, point.x), maxX: Math.max(box.maxX, point.x), minY: Math.min(box.minY, point.y), maxY: Math.max(box.maxY, point.y) }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
  const rawWidth = Math.max(.0001, bounds.maxX - bounds.minX);
  const rawHeight = Math.max(.0001, bounds.maxY - bounds.minY);
  // Keep the source silhouette's physical aspect ratio while fitting it into a generous safe frame.
  const shapeAspect = rawWidth * sourceAspect / rawHeight;
  const maxWidth = .76;
  const maxHeight = .72;
  const height = Math.min(maxHeight, maxWidth * stageAspect / shapeAspect);
  const width = height * shapeAspect / stageAspect;
  const centerX = (bounds.minX + bounds.maxX) * .5;
  const centerY = (bounds.minY + bounds.maxY) * .5;
  const scaleX = width / rawWidth;
  const scaleY = height / rawHeight;
  const transform = (point: Point): Point => ({ x: .5 + (point.x - centerX) * scaleX, y: .5 + (point.y - centerY) * scaleY });
  target = rawTarget.map(transform);
  if (rawPreviewBox) {
    const topLeft = transform({ x: rawPreviewBox.x, y: rawPreviewBox.y });
    previewBox = { x: topLeft.x, y: topLeft.y, width: rawPreviewBox.width * scaleX, height: rawPreviewBox.height * scaleY };
  }
}
function resizeScene(): void {
  // ThorVG draws in the displayed stage coordinate system, not the camera's raw orientation.
  const rect = stage.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width || 1280));
  const height = Math.max(1, Math.round(rect.height || 720));
  layoutTargetForStage();
  resizeThorVGScene(width, height);
  if (phase === 'edit') updateEditScene();
  else if (phase === 'ready' || phase === 'result') drawScene(phase === 'result');
}
async function ensureInputModel(): Promise<void> {
  startButton.disabled = true; startButton.textContent = '연습 시작';
  if (inputMode === 'hands' && !handLandmarker) handLandmarker = await HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .6, minHandPresenceConfidence: .6, minTrackingConfidence: .6 });
  if (inputMode === 'face' && !faceLandmarker) faceLandmarker = await FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'GPU' }, runningMode: 'VIDEO', numFaces: 1 });
  startButton.disabled = false; startButton.textContent = '연습 시작';
}
function detectInput(now: number): { points: Point[]; visibility: number } | undefined {
  if (inputMode === 'hands' && handLandmarker) return handContour(handLandmarker.detectForVideo(video, now));
  if (inputMode === 'face' && faceLandmarker) return faceContour(faceLandmarker.detectForVideo(video, now));
  if (!landmarker) return undefined;
  const result = landmarker.detectForVideo(video, now);
  if (inputMode === 'full') return poseContour(result, FULL_CONTOUR);
  return poseContour(result, FULL_CONTOUR);
}
function poseContour(result: PoseLandmarkerResult, preset: number[]): { points: Point[]; visibility: number } | undefined {
  const source = result.landmarks[0]; if (!source) return undefined;
  const points = preset.filter((index) => source[index]).map((index) => mapPoint(source[index]));
  const visibility = preset.reduce((sum, index) => sum + (source[index]?.visibility ?? .5), 0) / preset.length;
  return { points, visibility };
}
function projectToSafeFrame(point: Point): Point {
  const center = { x: .5, y: .5 };
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const limit = Math.max(Math.abs(dx) / .44, Math.abs(dy) / .44, 1);
  return { x: center.x + dx / limit, y: center.y + dy / limit };
}
function handContour(result: HandLandmarkerResult): { points: Point[]; visibility: number } | undefined {
  const source = result.landmarks[0];
  if (!source) return undefined;
  // A single hand has a stable perimeter order. Project cropped points rather than hiding the whole hand.
  const points = HAND_CONTOUR.filter((index) => source[index]).map((index) => projectToSafeFrame(mapPoint(source[index])));
  return points.length >= 5 ? { points, visibility: 1 } : undefined;
}
function faceContour(result: FaceLandmarkerResult): { points: Point[]; visibility: number } | undefined {
  const source = result.faceLandmarks[0]; if (!source) return undefined;
  const indices = [33, 263, 70, 107, 336, 300, 61, 291, 0, 17, 159, 145, 386, 374, 4];
  const raw = new Map<number, Point>();
  indices.forEach((index) => { if (source[index]) raw.set(index, mapPoint(source[index])); });
  if (raw.size !== indices.length) return undefined;
  if (!faceNeutral) faceNeutral = new Map([...raw].map(([index, value]) => [index, copyPoint(value)]));
  const point = (index: number): Point => raw.get(index)!;
  const neutral = (index: number): Point => faceNeutral?.get(index) ?? point(index);
  const delta = (index: number): Point => ({ x: point(index).x - neutral(index).x, y: point(index).y - neutral(index).y });
  const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
  const relative = (a: number, b: number): number => distance(point(a), point(b)) - distance(neutral(a), neutral(b));

  const leftEye = point(33); const rightEye = point(263);
  const leftBrow = point(70); const leftBrowInner = point(107);
  const rightBrowInner = point(336); const rightBrow = point(300);
  const leftMouth = point(61); const rightMouth = point(291); const upperMouth = point(0); const lowerMouth = point(17);
  const nose = delta(4);
  const leftEyeOpen = relative(159, 145); const rightEyeOpen = relative(386, 374);
  const eyeOpen = (leftEyeOpen + rightEyeOpen) * .5;
  const browLift = ((delta(70).y - delta(33).y) + (delta(300).y - delta(263).y)) * .5;
  const mouthOpen = relative(0, 17);
  const smile = ((delta(61).y - delta(0).y) + (delta(291).y - delta(0).y)) * .5;

  // Expression signals propagate beyond the mouth: brow/eye/nose changes deform the upper mask strongly.
  const browPoint = (brow: Point, eye: Point, side: number): Point => ({
    x: eye.x + (brow.x - eye.x) * 1.72 + nose.x * .9 + side * eyeOpen * .9,
    y: eye.y + (brow.y - eye.y) * 2.35 + browLift * 2.8 - eyeOpen * 1.8,
  });
  const lower = { x: upperMouth.x + (lowerMouth.x - upperMouth.x) * 1.18 + nose.x * .85, y: upperMouth.y + (lowerMouth.y - upperMouth.y) * 1.58 + mouthOpen * 1.15 };
  const topMiddle = midpoint(browPoint(leftBrowInner, leftEye, -1), browPoint(rightBrowInner, rightEye, 1));
  topMiddle.x += nose.x * 2.4; topMiddle.y += browLift * 2.1 - eyeOpen * 1.25;
  const rightSide = { x: rightEye.x + eyeOpen * 1.65, y: rightEye.y + eyeOpen * 2.8 + nose.y * .6 };
  const leftSide = { x: leftEye.x - eyeOpen * 1.65, y: leftEye.y + eyeOpen * 2.8 + nose.y * .6 };
  // Two interpolated anchors per side bridge eye/brow motion down toward the mouth.
  // They intentionally receive the upper-expression signal even while the mouth stays still.
  const upperDrive = browLift * 4.1 - eyeOpen * 2.7 + nose.y * 1.15;
  // Open/raised expression widens the bridge; closed/lowered expression narrows it.
  // The center-based outward vector and clamp prevent left/right anchors from crossing.
  // Make an eye-open pose deliberately expressive for the game: widening can reach
  // twice the previous maximum, while narrowing remains limited to avoid collapse.
  const horizontalExpression = Math.max(-.065, Math.min(.13, eyeOpen * 24.0 - browLift * 5.2));
  const faceCenterX = (leftEye.x + rightEye.x) * .5;
  const rightBridgeUpper = mix(rightSide, rightMouth, .34);
  const rightBridgeLower = mix(rightSide, rightMouth, .68);
  const leftBridgeLower = mix(leftSide, leftMouth, .68);
  const leftBridgeUpper = mix(leftSide, leftMouth, .34);
  const pushOutward = (value: Point, amount: number): void => {
    const direction = value.x >= faceCenterX ? 1 : -1;
    value.x += direction * amount;
    if (direction > 0) value.x = Math.max(value.x, faceCenterX + .014);
    else value.x = Math.min(value.x, faceCenterX - .014);
  };
  rightBridgeUpper.y += upperDrive; rightBridgeLower.y += upperDrive * .48;
  leftBridgeUpper.y += upperDrive; leftBridgeLower.y += upperDrive * .48;
  pushOutward(rightBridgeUpper, horizontalExpression);
  pushOutward(leftBridgeUpper, horizontalExpression);
  pushOutward(rightBridgeLower, horizontalExpression * .72);
  pushOutward(leftBridgeLower, horizontalExpression * .72);  const lowerLeft = mix(leftMouth, lower, .58); const lowerRight = mix(rightMouth, lower, .58);
  lowerLeft.y += smile * 1.7; lowerRight.y += smile * 1.7;
  const points = [
    browPoint(leftBrow, leftEye, -1), topMiddle, browPoint(rightBrow, rightEye, 1),
    rightSide, rightBridgeUpper, rightBridgeLower, rightMouth, lowerRight, lower, lowerLeft,
    leftMouth, leftBridgeLower, leftBridgeUpper, leftSide,
  ];
  return { points, visibility: 1 };
}function mix(a: Point, b: Point, amount: number): Point { return { x: a.x + (b.x - a.x) * amount, y: a.y + (b.y - a.y) * amount }; }
function midpoint(a: Point, b: Point): Point { return mix(a, b, .5); }
function mapPoint(point: NormalizedLandmark): Point {
  // Match the mirrored `object-fit: cover` camera presentation. On portrait phones,
  // raw camera pixels are cropped to fill the 16:9 stage; applying the same scale
  // and crop keeps ThorVG anchors on the face/hand instead of stretching them.
  const stageRect = stage.getBoundingClientRect();
  const stageWidth = stageRect.width || 1280;
  const stageHeight = stageRect.height || 720;
  const sourceWidth = video.videoWidth || 1280;
  const sourceHeight = video.videoHeight || 720;
  const scale = Math.max(stageWidth / sourceWidth, stageHeight / sourceHeight);
  const displayedWidth = sourceWidth * scale;
  const displayedHeight = sourceHeight * scale;
  return {
    // Keep partially cropped landmarks inside the playable camera frame.
    x: clamp(((1 - point.x) * displayedWidth - (displayedWidth - stageWidth) * .5) / stageWidth),
    y: clamp((point.y * displayedHeight - (displayedHeight - stageHeight) * .5) / stageHeight),
  };
}
function centroid(values: Point[]): Point { const total = values.reduce((sum, p) => ({ x: sum.x + p.x, y: sum.y + p.y }), { x: 0, y: 0 }); return { x: total.x / values.length, y: total.y / values.length }; }
function fallbackContour(): Point[] { return [{ x: .5, y: .18 }, { x: .3, y: .32 }, { x: .18, y: .5 }, { x: .3, y: .76 }, { x: .7, y: .76 }, { x: .82, y: .5 }, { x: .7, y: .32 }]; }
function eventPoint(event: PointerEvent): Point { const rect = stage.getBoundingClientRect(); return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) }; }
function nearestPoint(point: Point): number { let best = -1; let distance = Infinity; points.forEach((value, index) => { const next = pixelDistance(value, point); if (next < distance) { distance = next; best = index; } }); return best; }
function pixelDistance(a: Point, b: Point): number { const rect = stage.getBoundingClientRect(); return Math.hypot((a.x - b.x) * rect.width, (a.y - b.y) * rect.height); }
function meanDistance(a: Point[], b: Point[]): number { const count = Math.min(a.length, b.length); return count ? a.slice(0, count).reduce((sum, point, index) => sum + Math.hypot(point.x - b[index].x, point.y - b[index].y), 0) / count : 1; }

function compareShapes(candidate: Point[], targetPoints: Point[], modes: SegmentMode[] = [], controls: Array<SegmentControl | undefined> = [], mode: 'line' | 'smooth' = 'line'): number {
  if (candidate.length < 3 || targetPoints.length < 3) return 0;
  const count = 64; const a = normalize(resample(flattenEditablePath(candidate, modes, controls, mode), count)); const b = normalize(resample(targetPoints, count)); let minimum = Infinity;
  for (let shift = 0; shift < count; shift += 1) { let forward = 0; let reverse = 0; for (let i = 0; i < count; i += 1) { forward += squared(a[i], b[(i + shift) % count]); reverse += squared(a[i], b[(shift - i + count) % count]); } minimum = Math.min(minimum, forward / count, reverse / count); }
  return Math.max(0, Math.min(100, 100 * Math.exp(-minimum * 9)));
}

function flattenEditablePath(points: Point[], modes: SegmentMode[], controls: Array<SegmentControl | undefined>, mode: 'line' | 'smooth'): Point[] {
  const dense: Point[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const start = points[index]; const end = points[(index + 1) % points.length];
    const previous = points[(index - 1 + points.length) % points.length]; const after = points[(index + 2) % points.length];
    const segment = modes[index] ?? 'inherit'; const curved = segment === 'curve' || (segment === 'inherit' && mode === 'smooth');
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
  return dense;
}
function normalize(values: Point[]): Point[] { const center = values.reduce((sum, p) => ({ x: sum.x + p.x, y: sum.y + p.y }), { x: 0, y: 0 }); center.x /= values.length; center.y /= values.length; const centered = values.map((p) => ({ x: p.x - center.x, y: p.y - center.y })); const scale = Math.sqrt(centered.reduce((sum, p) => sum + p.x * p.x + p.y * p.y, 0) / values.length) || 1; return centered.map((p) => ({ x: p.x / scale, y: p.y / scale })); }
function resample(values: Point[], count: number): Point[] { const closed = [...values, values[0]]; const lengths = [0]; for (let i = 1; i < closed.length; i += 1) lengths.push(lengths[i - 1] + Math.sqrt(squared(closed[i - 1], closed[i]))); const total = lengths[lengths.length - 1] || 1; return Array.from({ length: count }, (_, sample) => { const at = sample / count * total; let edge = 1; while (edge < lengths.length - 1 && lengths[edge] < at) edge += 1; const ratio = (at - lengths[edge - 1]) / Math.max(.000001, lengths[edge] - lengths[edge - 1]); return { x: closed[edge - 1].x + (closed[edge].x - closed[edge - 1].x) * ratio, y: closed[edge - 1].y + (closed[edge].y - closed[edge - 1].y) * ratio }; }); }
function squared(a: Point, b: Point): number { return (a.x - b.x) ** 2 + (a.y - b.y) ** 2; }
function clamp(value: number): number { return Math.max(.02, Math.min(.98, value)); }
function copyPoint(point: Point): Point { return { ...point }; }
function updatePhaseTrack(): void { document.querySelectorAll<HTMLElement>('.phase-track li').forEach((item) => item.classList.toggle('active', item.dataset.phase === phase)); }
function setText(id: string, value: string): void { get<HTMLElement>(id).textContent = value; }
function get<T extends HTMLElement = HTMLElement>(id: string): T { const node = document.getElementById(id); if (!node) throw new Error(`Missing #${id}`); return node as T; }
