import { lazy, Suspense, useState } from 'react'
import type { BattleDecks } from './game/decks/definition.ts'
import { getGameText } from './locales/index.ts'
import { TitleScreen } from './ui/title/TitleScreen.tsx'

const BattlePreview = import.meta.env.DEV ? lazy(() => import('./samples/BattlePreview.tsx')) : null
const BattleScreen = lazy(() => import('./ui/battle/BattleScreen.tsx').then(module => ({ default: module.BattleScreen })))
const AdventureScreen = lazy(() => import('./ui/adventure/AdventureScreen.tsx'))
const TutorialScreen = lazy(() => import('./ui/tutorial/TutorialScreen.tsx'))
const text = getGameText(document.documentElement.lang)

type BattleSession = { mode: 'match'; decks: BattleDecks }
  | { mode: 'sample'; decks?: BattleDecks; fromOpening: boolean }

export default function App() {
  const [adventuring, setAdventuring] = useState(false)
  const [training, setTraining] = useState(false)
  const [battle, setBattle] = useState<BattleSession | null>(() => {
    if (!import.meta.env.DEV) return null

    const sample = new URLSearchParams(window.location.search).get('sample')

    return sample === 'battle' || sample === 'opening' ? { mode: 'sample', fromOpening: sample === 'opening' } : null
  })

  function leaveBoard() {
    if (battle?.mode === 'sample') {
      const url = new URL(window.location.href)

      url.searchParams.delete('sample')
      window.history.replaceState(null, '', url)
    }

    setBattle(null)
  }

  if (battle?.mode === 'sample' && BattlePreview) {
    return <Suspense fallback={<p role="status">{text.battle.preview}</p>}>
      <BattlePreview decks={battle.decks} fromOpening={battle.fromOpening} text={text} onBack={leaveBoard} />
    </Suspense>
  }

  if (battle?.mode === 'match') {
    return <Suspense fallback={<p role="status">{text.title.freeBattle}</p>}>
      <BattleScreen decks={battle.decks} text={text} onBack={leaveBoard} />
    </Suspense>
  }

  if (training) {
    return <Suspense fallback={<p role="status">{text.title.tutorial}</p>}>
      <TutorialScreen text={text} onBack={() => setTraining(false)} />
    </Suspense>
  }

  if (adventuring) {
    return <Suspense fallback={<p role="status">{text.title.roguelike}</p>}>
      <AdventureScreen text={text} onBack={() => setAdventuring(false)} />
    </Suspense>
  }

  return <TitleScreen locale={text} onAdventure={() => setAdventuring(true)} onTutorial={() => setTraining(true)} onStart={decks => setBattle({ mode: 'match', decks })}
    onSample={import.meta.env.DEV ? decks => setBattle({ mode: 'sample', decks, fromOpening: false }) : undefined} />
}
