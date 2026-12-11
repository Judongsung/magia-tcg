import { TUTORIAL_WIN_ACTION } from '../../constants/tutorial.ts'
import { useState } from 'react'
import type { TutorialChapter } from '../../game/tutorial/chapters.ts'
import { createTrainingBattle, TRAINING_DECKS } from '../../game/tutorial/training.ts'
import type { BattleState } from '../../game/battle/types.ts'
import type { GameText } from '../../locales/types.ts'
import { BattleScreen } from '../battle/BattleScreen.tsx'

export default function TutorialScreen({ chapter, text, onBack, onComplete }: {
  chapter: TutorialChapter; text: GameText; onBack: () => void; onComplete: () => void
}) {
  const copy = text.tutorial
  const [index, setIndex] = useState(0)
  const step = chapter.steps[index]
  const description = copy.chapters[chapter.id]
  const number = String(chapter.number)
  const instruction = description.steps[step.id]
  const requiresVictory = step.action === TUTORIAL_WIN_ACTION

  function resolved(state: BattleState) {
    if (requiresVictory && state.result?.winner !== 0) return

    if (index === chapter.steps.length - 1) onComplete()
    else setIndex(index + 1)
  }

  return <BattleScreen decks={TRAINING_DECKS} createInitial={() => createTrainingBattle(chapter)}
    text={text} onBack={onBack} training={{
      step, onResolved: resolved, onRestart: () => setIndex(0),
      title: `${copy.chapter.replace('{number}', number)} · ${description.title}`,
      guide: <section className="training-guide" key={step.id}>
        <div aria-live="polite"><small>{index + 1} / {chapter.steps.length}</small>
          <strong>{instruction.title}</strong><p>{instruction.text}</p></div>
        <details><summary>{copy.hint}</summary><p>{instruction.hint}</p></details>
      </section>,
    }} />
}
