import { TUTORIAL_WIN_ACTION } from '../../constants/tutorial.ts'
import { useState } from 'react'
import { TUTORIAL_CHAPTERS, type TutorialChapter } from '../../data/tutorial/chapters.ts'
import { createTrainingBattle, TRAINING_DECKS } from '../../game/tutorial/training.ts'
import type { BattleState } from '../../game/battle/types.ts'
import type { GameText } from '../../locales/types.ts'
import { BattleScreen } from '../battle/BattleScreen.tsx'
import './tutorial.css'

export default function TutorialScreen({ text, onBack }: { text: GameText; onBack: () => void }) {
  const copy = text.tutorial
  const [chapter, setChapter] = useState<TutorialChapter | null>(null)
  const [index, setIndex] = useState(0)
  const step = chapter?.steps[index]

  function start(next: TutorialChapter) {
    setIndex(0)
    setChapter(next)
  }

  if (!chapter || !step) {
    const next = chapter ? TUTORIAL_CHAPTERS[TUTORIAL_CHAPTERS.indexOf(chapter) + 1] : undefined
    const title = chapter ? copy.chapterComplete.replace('{number}', String(chapter.number)) : copy.title

    return <main className="training-hub">
      <header className="training-header">
        <h1>{title}</h1>
        <button className="menu-button menu-button--compact" type="button" onClick={onBack}>{text.title.back}</button>
      </header>
      {chapter ? <div className="training-result">
        <p>{copy.chapters[chapter.id].title}</p>
        <footer>
          {next && <button type="button" onClick={() => start(next)}>{copy.next}</button>}
          <button type="button" onClick={() => setChapter(null)}>{copy.list}</button>
        </footer>
      </div> : <div className="training-chapters">{TUTORIAL_CHAPTERS.map(item => {
        const description = copy.chapters[item.id]

        return <section key={item.id} aria-label={description.title}>
          <small>{copy.chapter.replace('{number}', String(item.number))}</small>
          <h2>{description.title}</h2><p>{description.subtitle}</p>
          <button className="menu-button" type="button" onClick={() => start(item)}>{copy.start}</button>
        </section>
      })}</div>}
    </main>
  }

  const description = copy.chapters[chapter.id]
  const number = String(chapter.number)
  const instruction = description.steps[step.id]
  const requiresVictory = step.action === TUTORIAL_WIN_ACTION

  function resolved(state: BattleState) {
    if (requiresVictory && state.result?.winner !== 0) return

    setIndex(index + 1)
  }

  return <BattleScreen key={chapter.id} decks={TRAINING_DECKS} createInitial={() => createTrainingBattle(chapter)}
    text={text} onBack={() => setChapter(null)} training={{
      step, onResolved: resolved, onRestart: () => setIndex(0),
      title: `${copy.chapter.replace('{number}', number)} · ${description.title}`,
      guide: <section className="training-guide" key={step.id}>
        <div aria-live="polite"><small>{index + 1} / {chapter.steps.length}</small>
          <strong>{instruction.title}</strong><p>{instruction.text}</p></div>
        <details><summary>{copy.hint}</summary><p>{instruction.hint}</p></details>
      </section>,
    }} />
}
