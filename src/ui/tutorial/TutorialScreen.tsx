import { TUTORIAL_WIN_ACTION } from '../../constants/battle.ts'
import { useState } from 'react'
import { TUTORIAL_CHAPTERS, type TutorialChapter } from '../../data/tutorial/chapters.ts'
import { clearProgress, emptyProgress, finishChapter, readProgress, saveProgress, type TrainingProgress } from '../../data/tutorial/progress.ts'
import { createTrainingBattle, TRAINING_DECKS } from '../../game/tutorial/training.ts'
import type { BattleState } from '../../game/battle/types.ts'
import type { GameText } from '../../locales/types.ts'
import { BattleScreen } from '../battle/BattleScreen.tsx'
import './tutorial.css'

const STORAGE_ERROR = {
  READ_ERROR: 'readError',
  SAVE_ERROR: 'saveError',
} as const

function loadTraining() {
  try {
    return { progress: readProgress(), error: null }
  } catch (error) {
    console.error('Could not read tutorial progress', error)

    return { progress: emptyProgress(), error: STORAGE_ERROR.READ_ERROR }
  }
}

export default function TutorialScreen({ text, onBack }: { text: GameText; onBack: () => void }) {
  const copy = text.tutorial
  const [storage, setStorage] = useState<{ progress: TrainingProgress; error: typeof STORAGE_ERROR.READ_ERROR | typeof STORAGE_ERROR.SAVE_ERROR | null }>(loadTraining)
  const [chapter, setChapter] = useState<TutorialChapter | null>(null)
  const [index, setIndex] = useState(0)
  const { progress, error } = storage
  const warning = error && <p role="alert">{copy[error]}</p>

  function persist(next: TrainingProgress) {
    try {
      saveProgress(next)
      setStorage({ progress: next, error: null })
    } catch (cause) {
      console.error('Could not save tutorial progress', cause)
      setStorage({ progress: next, error: STORAGE_ERROR.SAVE_ERROR })
    }
  }

  function start(next: TutorialChapter) {
    setIndex(0)
    setChapter(next)
    persist({ ...progress, currentChapter: next.id })
  }

  function resetProgress() {
    if (!window.confirm(copy.confirmReset)) return

    try {
      clearProgress()
      setStorage({ progress: emptyProgress(), error: null })
    } catch (cause) {
      console.error('Could not clear tutorial progress', cause)
      setStorage({ progress, error: STORAGE_ERROR.SAVE_ERROR })
    }
  }

  if (!chapter) {
    return <main className="training-hub">
      <header><h1>{copy.title}</h1>
        <span>{copy.progress.replace('{count}', String(progress.completed.length)).replace('{total}', String(TUTORIAL_CHAPTERS.length))}</span>
      </header>
      {warning}
      <div className="training-chapters">{TUTORIAL_CHAPTERS.map(item => {
        const description = copy.chapters[item.id]
        const done = progress.completed.includes(item.id)

        return <section key={item.id} aria-label={description.title}>
          <small>{copy.chapter.replace('{number}', String(item.number))} · {done ? copy.completed : copy.unfinished}</small>
          <h2>{description.title}</h2><p>{description.subtitle}</p>
          <button className="menu-button" type="button" onClick={() => start(item)}>{done ? copy.replay : copy.start}</button>
        </section>
      })}</div>
      <footer><button type="button" onClick={onBack}>{text.title.back}</button>
        {progress.completed.length > 0 && <button type="button" onClick={resetProgress}>{copy.reset}</button>}
      </footer>
    </main>
  }

  const description = copy.chapters[chapter.id]
  const step = chapter.steps[index]
  const number = String(chapter.number)

  if (!step) {
    const next = TUTORIAL_CHAPTERS.find(item => !progress.completed.includes(item.id))

    return <main className="training-hub training-result">
      <h1>{copy.chapterComplete.replace('{number}', number)}</h1>
      <p>{description.title}</p>
      {warning}
      <footer>
        {next ? <button type="button" onClick={() => start(next)}>{copy.next}</button>
          : <button type="button" onClick={onBack}>{text.title.back}</button>}
        <button type="button" onClick={() => setChapter(null)}>{copy.list}</button>
      </footer>
    </main>
  }

  const instruction = description.steps[step.id]

  function resolved(state: BattleState) {
    if (step.action === TUTORIAL_WIN_ACTION && state.result?.winner !== 0) return

    const next = index + 1

    if (chapter && next === chapter.steps.length) persist(finishChapter(progress, chapter.id))
    setIndex(next)
  }

  return <BattleScreen key={chapter.id} decks={TRAINING_DECKS} createInitial={() => createTrainingBattle(chapter)}
    text={text} onBack={() => setChapter(null)} training={{
      step, onResolved: resolved, onRestart: () => setIndex(0),
      title: `${copy.chapter.replace('{number}', number)} · ${description.title}`,
      guide: <section className="training-guide" key={step.id}>
        <div aria-live="polite"><small>{index + 1} / {chapter.steps.length}</small>
          <strong>{instruction.title}</strong><p>{instruction.text}</p></div>
        <details><summary>{copy.hint}</summary><p>{instruction.hint}</p></details>
        {warning}
      </section>,
    }} />
}
