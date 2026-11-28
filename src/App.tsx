import { lazy, Suspense, useState } from 'react'
import type { BattleDecks } from './game/decks/definition.ts'
import { getGameText } from './locales/index.ts'
import { TitleScreen } from './ui/title/TitleScreen.tsx'

const BattlePreview = lazy(() => import('./samples/BattlePreview.tsx'))
const TutorialScreen = lazy(() => import('./ui/tutorial/TutorialScreen.tsx'))
const text = getGameText(document.documentElement.lang)

export default function App() {
  const [training, setTraining] = useState(false)
  const [preview, setPreview] = useState<{ decks?: BattleDecks; fromOpening: boolean } | null>(() => {
    const sample = new URLSearchParams(window.location.search).get('sample')

    return sample === 'battle' || sample === 'opening' ? { fromOpening: sample === 'opening' } : null
  })

  function leaveBoard() {
    const url = new URL(window.location.href)

    url.searchParams.delete('sample')
    window.history.replaceState(null, '', url)
    setPreview(null)
  }

  if (preview) {
    return <Suspense fallback={<p role="status">{text.battle.preview}</p>}>
      <BattlePreview {...preview} text={text} onBack={leaveBoard} />
    </Suspense>
  }

  if (training) {
    return <Suspense fallback={<p role="status">{text.title.tutorial}</p>}>
      <TutorialScreen text={text} onBack={() => setTraining(false)} />
    </Suspense>
  }

  return <TitleScreen locale={text} onTutorial={() => setTraining(true)} onPreview={(decks, fromOpening) => setPreview({ decks, fromOpening })} />
}
