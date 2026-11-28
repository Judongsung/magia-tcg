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
  const [preview, setPreview] = useState<BattleDecks | 'sample' | null>(() =>
    new URLSearchParams(window.location.search).get('sample') === 'battle' ? 'sample' : null)

  function leaveBoard() {
    const url = new URL(window.location.href)

    url.searchParams.delete('sample')
    window.history.replaceState(null, '', url)
    setPreview(null)
  }

  if (preview) {
    return <Suspense fallback={<p role="status">{text.battle.preview}</p>}>
      <BattlePreview decks={preview === 'sample' ? undefined : preview} text={text} onBack={leaveBoard} />
    </Suspense>
  }

  return <TitleScreen locale={text} onPreview={setPreview}
    exampleCard={example && <CardFrame card={example} text={text} />} />
}
