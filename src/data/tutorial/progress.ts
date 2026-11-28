import { TUTORIAL_CHAPTERS } from './chapters.ts'

const STORAGE_KEY = 'magia-tcg-tutorial-progress-v1'
const STORAGE_VERSION = 1
const TUTORIAL_VERSION = 2

export interface TrainingProgress {
  completed: string[]
  currentChapter: string
  completedAt: string | null
}

export function emptyProgress(): TrainingProgress {
  return { completed: [], currentChapter: TUTORIAL_CHAPTERS[0].id, completedAt: null }
}

export function readProgress(): TrainingProgress {
  const raw = localStorage.getItem(STORAGE_KEY)

  if (!raw) return emptyProgress()

  const stored = JSON.parse(raw)

  if (!Array.isArray(stored?.completed)) throw new Error('Invalid tutorial progress')

  const ids = TUTORIAL_CHAPTERS.map(chapter => chapter.id)
  const completed = ids.filter(id => stored.completed.includes(id))
  const currentChapter = ids.includes(stored.currentChapter) ? stored.currentChapter : ids.find(id => !completed.includes(id)) ?? ids[0]

  return { completed, currentChapter, completedAt: typeof stored.completedAt === 'string' ? stored.completedAt : null }
}

export function finishChapter(progress: TrainingProgress, id: string): TrainingProgress {
  const completed = [...new Set([...progress.completed, id])]
  const next = TUTORIAL_CHAPTERS.find(chapter => !completed.includes(chapter.id))

  return { completed, currentChapter: next?.id ?? id, completedAt: next ? null : progress.completedAt ?? new Date().toISOString() }
}

export function saveProgress(progress: TrainingProgress) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, tutorialVersion: TUTORIAL_VERSION, ...progress }))
}

export function clearProgress() {
  localStorage.removeItem(STORAGE_KEY)
}
