import { TUTORIAL_CHAPTERS, TUTORIAL_VERSION, tutorialChapter } from './tutorialScenarios.js';

export const TUTORIAL_PROGRESS_KEY = 'magia-tcg-tutorial-progress-v1';

const defaultProgress = () => ({ version: 1, tutorialVersion: TUTORIAL_VERSION, completed: [], currentChapter: TUTORIAL_CHAPTERS[0].id, completedAt: null });

export function loadTutorialProgress() {
  try {
    const parsed = JSON.parse(localStorage.getItem(TUTORIAL_PROGRESS_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object') return defaultProgress();
    const completed = Array.isArray(parsed.completed) ? parsed.completed.filter(id => TUTORIAL_CHAPTERS.some(chapter => chapter.id === id)) : [];
    return { ...defaultProgress(), ...parsed, completed, tutorialVersion: TUTORIAL_VERSION };
  } catch {
    return defaultProgress();
  }
}

export function saveTutorialProgress(progress) {
  const normalized = { ...defaultProgress(), ...progress, completed: [...new Set(progress?.completed || [])], tutorialVersion: TUTORIAL_VERSION };
  try { localStorage.setItem(TUTORIAL_PROGRESS_KEY, JSON.stringify(normalized)); } catch {}
  return normalized;
}

export function resetTutorialProgress() {
  try { localStorage.removeItem(TUTORIAL_PROGRESS_KEY); } catch {}
  return defaultProgress();
}

export class TutorialController {
  constructor({ onProgress = null } = {}) {
    this.progress = loadTutorialProgress();
    this.chapterId = null;
    this.stepIndex = 0;
    this.notice = '';
    this.active = false;
    this.onProgress = onProgress;
  }

  get chapter() { return this.chapterId ? tutorialChapter(this.chapterId) : null; }
  get step() { return this.chapter?.steps?.[this.stepIndex] || null; }
  get completedCount() { return this.progress.completed.length; }
  get totalCount() { return TUTORIAL_CHAPTERS.length; }
  get complete() { return this.completedCount >= this.totalCount; }

  start(chapterId = this.progress.currentChapter || TUTORIAL_CHAPTERS[0].id) {
    this.chapterId = tutorialChapter(chapterId).id;
    this.stepIndex = 0;
    this.notice = '';
    this.active = true;
    this.progress.currentChapter = this.chapterId;
    this.persist();
    return this.chapter;
  }

  stop() {
    this.active = false;
    this.chapterId = null;
    this.stepIndex = 0;
    this.notice = '';
  }

  persist() {
    this.progress = saveTutorialProgress(this.progress);
    this.onProgress?.(this.progress);
    return this.progress;
  }

  actionAllowed(action, context = {}) {
    const step = this.step;
    if (!this.active || !step) return true;
    if (step.action === 'win' && action === 'attack') return context.targetKind === 'hero' && context.targetOwner === 1;
    if (step.action !== action) {
      this.notice = `지금은 「${step.title}」 단계를 진행하세요.`;
      return false;
    }
    if (action === 'playCard' && step.cardId && context.cardId && context.cardId !== step.cardId) {
      this.notice = `표시된 「${context.expectedName || step.cardId}」 카드를 사용하세요.`;
      return false;
    }
    // 대상 지정 카드·능력은 먼저 사용을 선언한 뒤 별도의 대상 선택 단계로 들어간다.
    // targetKind가 아직 없는 최초 선언은 허용하고, 실제 후보를 고를 때만 대상을 검증한다.
    const targetProvided = context.targetKind !== undefined || context.targetOwner !== undefined || context.targetId !== undefined;
    if (targetProvided && step.target === 'enemy-hero' && (context.targetKind !== 'hero' || context.targetOwner !== 1)) {
      this.notice = '상대 영웅을 대상으로 선택하세요.';
      return false;
    }
    if (targetProvided && step.target === 'enemy-unit' && (context.targetKind !== 'unit' || context.targetOwner !== 1)) {
      this.notice = '표시된 적 하수인을 대상으로 선택하세요.';
      return false;
    }
    if (targetProvided && step.target === 'friendly-unit' && (context.targetKind !== 'unit' || context.targetOwner !== 0)) {
      this.notice = '아군 하수인 하나를 대상으로 선택하세요.';
      return false;
    }
    this.notice = '';
    return true;
  }

  afterAction(action, context = {}) {
    const step = this.step;
    if (!this.active || !step) return { advanced: false, chapterComplete: false, tutorialComplete: this.complete };
    let matches = step.action === action;
    if (step.action === 'win') matches = context.gameOver === true && context.winner === 0;
    if (!matches) return { advanced: false, chapterComplete: false, tutorialComplete: this.complete };
    if (action === 'playCard' && step.cardId && context.cardId !== step.cardId) return { advanced: false, chapterComplete: false, tutorialComplete: this.complete };
    if (action === 'attack' && step.target === 'enemy-hero' && !(context.targetKind === 'hero' && context.targetOwner === 1)) return { advanced: false, chapterComplete: false, tutorialComplete: this.complete };
    this.stepIndex += 1;
    if (this.stepIndex < this.chapter.steps.length) return { advanced: true, chapterComplete: false, tutorialComplete: false };
    const completedId = this.chapter.id;
    if (!this.progress.completed.includes(completedId)) this.progress.completed.push(completedId);
    const next = TUTORIAL_CHAPTERS.find(chapter => !this.progress.completed.includes(chapter.id));
    this.progress.currentChapter = next?.id || completedId;
    if (!next) this.progress.completedAt = new Date().toISOString();
    this.persist();
    return { advanced: true, chapterComplete: true, tutorialComplete: !next, completedId, nextChapterId: next?.id || null };
  }

  markChapterComplete() {
    const step = this.step;
    this.stepIndex = Math.max(0, (this.chapter?.steps?.length || 1) - 1);
    return this.afterAction(step?.action || 'win', { gameOver: true, winner: 0, cardId: step?.cardId });
  }
}
