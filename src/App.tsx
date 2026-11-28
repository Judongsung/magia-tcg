import { lazy, Suspense, useState } from 'react'
import { cards } from './data/cards/index.ts'
import type { BattleDecks } from './game/decks/definition.ts'
import { getGameText } from './locales/index.ts'
import { CardFrame } from './ui/shared/CardFrame.tsx'
import { TitleScreen } from './ui/title/TitleScreen.tsx'

const BattlePreview = lazy(() => import('./samples/BattlePreview.tsx'))
const text = getGameText(document.documentElement.lang)
const example = cards.find(card => card.id === 'seria-knotclaw-spiderling')

export default function App() {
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

  return <TitleScreen locale={text} onPreview={(decks, fromOpening) => setPreview({ decks, fromOpening })}
    exampleCard={example && <CardFrame card={example} text={text} />} />
}
