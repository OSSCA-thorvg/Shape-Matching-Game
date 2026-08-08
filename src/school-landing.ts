import backgroundUrl from '../resources/school-background.png?url';
import teacherUrl from '../resources/school-teacher-cutout.png?url';
import titleUrl from '../resources/school-title-crop.png?url';
import startButtonUrl from '../resources/school-start-button-crop.png?url';
import './school-landing.css';

export function createSchoolLanding(onStart: () => void): HTMLElement {
  const landing = document.createElement('section');
  landing.className = 'school-landing';
  landing.style.setProperty('--school-background', `url(${backgroundUrl})`);
  landing.innerHTML = `
    <img class="landing-teacher" src="${teacherUrl}" alt="메타몽 학교 선생님">
    <main class="landing-content">
      <p class="landing-kicker">WELCOME TO</p>
      <div class="landing-blob" aria-hidden="true"><i></i><i></i><b></b></div>
      <h1 class="sr-only">메타몽 변신 학교</h1><img class="landing-title-image" src="${titleUrl}" alt="메타몽 변신 학교">
      <p class="landing-copy">카메라 포즈와 도형 편집으로<br>메타몽 변신을 도와주세요!</p>
      <button type="button" class="landing-start" id="landing-start"><img src="${startButtonUrl}" alt=""><span class="sr-only">게임 시작</span></button>
      <p class="landing-note">DITTO ACADEMY · THORVG HACKATHON</p>
    </main>`;
  landing.querySelector<HTMLButtonElement>('#landing-start')?.addEventListener('click', onStart);
  return landing;
}
