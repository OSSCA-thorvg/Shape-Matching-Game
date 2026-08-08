import backgroundUrl from '../resources/school-background.png?url';
import teacherUrl from '../resources/school-teacher-cutout.png?url';
import type { GameResource } from './game-resources';
import './school-home.css';

const COMPLETED_LESSONS_KEY = 'ditto-academy-completed-lessons';
const SCHOOL_POINTS_KEY = 'ditto-academy-points';

export function createSchoolHome(resources: GameResource[], onOpenLesson: (resource: GameResource) => void): HTMLElement {
  const home = document.createElement('section');
  home.className = 'school-home';
  home.style.setProperty('--school-background', `url(${backgroundUrl})`);
  home.innerHTML = `
    <header class="school-header">
      <div class="school-brand"><span class="school-crest">D</span><div><p>DITTO ACADEMY</p><h1>메타몽 학교</h1></div></div>
      <div class="student-stats"><div><span>학년</span><b>1</b></div><div><span>변신 포인트</span><b id="school-points">0 TP</b></div></div>
    </header>
    <section class="school-welcome">
      <div><p class="eyebrow">TODAY'S TRANSFORMATION CLASS</p><h2>오늘은 어떤 포켓몬으로<br>변신해 볼까?</h2><p>수업 카드를 골라 실루엣을 배우고, 카메라 포즈와 편집으로 변신을 완성하세요.</p></div>
      <img src="${teacherUrl}" alt="메타몽 학교 선생님" class="school-teacher">
    </section>
    <section class="lesson-list" aria-labelledby="lesson-list-title">
      <div class="lesson-list-head"><div><p class="eyebrow">TRANSFORMATION CLASSES</p><h2 id="lesson-list-title">변신 수업</h2></div><span>${resources.length}개 수업</span></div>
      <div class="lesson-grid">
        ${resources.map((resource, index) => `
          <button type="button" class="lesson-card" data-lesson="${resource.id}" aria-label="${resource.label} 변신 수업">
            <span class="lesson-number">${String(index + 1).padStart(2, '0')}</span>
            <span class="lesson-card-character" aria-hidden="true"><img src="${resource.url}" alt=""></span>
            <span class="lesson-card-footer"><b class="lesson-card-name">???</b><small>첫 클리어 50 TP · 재도전 5 TP</small></span>
          </button>
        `).join('')}
      </div>
    </section>`;

  home.querySelectorAll<HTMLButtonElement>('[data-lesson]').forEach((button) => {
    button.addEventListener('click', () => {
      const resource = resources.find((item) => item.id === button.dataset.lesson);
      if (resource) onOpenLesson(resource);
    });
  });
  const tutorialLink = document.createElement('a');
  tutorialLink.className = 'school-tutorial-link';
  tutorialLink.href = './tutorial.html';
  tutorialLink.textContent = '튜토리얼';
  home.querySelector('.student-stats')?.prepend(tutorialLink);
  completedLessonIds().forEach((id) => revealLessonCard(home, id, resources));
  refreshPoints(home);
  return home;
}
export function completeLesson(home: HTMLElement, resource: GameResource): void {
  const completed = new Set(completedLessonIds());
  completed.add(resource.id);
  localStorage.setItem(COMPLETED_LESSONS_KEY, JSON.stringify([...completed]));
  revealLessonCard(home, resource.id, [resource]);
}

export function awardLesson(home: HTMLElement, resource: GameResource): { earned: number; total: number; firstClear: boolean } {
  const firstClear = !completedLessonIds().includes(resource.id);
  const earned = firstClear ? 50 : 5;
  completeLesson(home, resource);
  const total = readPoints() + earned;
  try { localStorage.setItem(SCHOOL_POINTS_KEY, String(total)); } catch { /* Keep the current-session display even if storage is unavailable. */ }
  refreshPoints(home, total);
  return { earned, total, firstClear };
}

export function getSchoolPoints(): number {
  return readPoints();
}

export function spendSchoolPoints(home: HTMLElement, cost: number): { total: number } | undefined {
  const current = readPoints();
  if (cost <= 0 || current < cost) return undefined;
  const total = current - cost;
  try { localStorage.setItem(SCHOOL_POINTS_KEY, String(total)); } catch { /* Keep the current-session display if storage is unavailable. */ }
  refreshPoints(home, total);
  return { total };
}

function readPoints(): number {
  try { return Math.max(0, Number.parseInt(localStorage.getItem(SCHOOL_POINTS_KEY) ?? '0', 10) || 0); } catch { return 0; }
}
function refreshPoints(home: HTMLElement, total = readPoints()): void {
  const target = home.querySelector<HTMLElement>('#school-points');
  if (target) target.textContent = `${total} TP`;
}
function completedLessonIds(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(COMPLETED_LESSONS_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

function revealLessonCard(home: HTMLElement, resourceId: string, resources: GameResource[]): void {
  const resource = resources.find((item) => item.id === resourceId);
  const card = home.querySelector<HTMLElement>(`[data-lesson="${resourceId}"]`);
  if (!resource || !card) return;
  card.classList.add('completed');
  card.querySelector<HTMLElement>('.lesson-card-name')!.textContent = resource.label;
}

