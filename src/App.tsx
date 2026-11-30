import { lazy, Suspense, useRef, useState } from 'react'
import type { WorkshopEditor } from './constants/workshop.ts'
import { loadAdventureSave, writeAdventureSave, type AdventureCheckpoint } from './data/adventure/save.ts'
import { withWorkshopHeroes } from './data/workshop/heroDraft.ts'
import { registerBattleCards } from './data/cards/index.ts'
import type { FreeBattleCards } from './data/workshop/freeBattleCards.ts'
import type { BattleDecks } from './game/decks/definition.ts'
import { getGameText } from './locales/index.ts'
import type { GameText } from './locales/types.ts'
import { TitleScreen } from './ui/title/TitleScreen.tsx'

const SAMPLE_SCENE = {
  BATTLE: 'battle',
  OPENING: 'opening',
} as const

const SESSION_MODE = {
  SAMPLE: 'sample',
  MATCH: 'match',
} as const

const BattlePreview = import.meta.env.DEV ? lazy(() => import('./samples/BattlePreview.tsx')) : null
const WorkshopScreen = lazy(() => import('./ui/workshop/WorkshopScreen.tsx'))
const BattleScreen = lazy(() => import('./ui/battle/BattleScreen.tsx').then(module => ({ default: module.BattleScreen })))
const AdventureScreen = lazy(() => import('./ui/adventure/AdventureScreen.tsx'))
const TutorialScreen = lazy(() => import('./ui/tutorial/TutorialScreen.tsx'))
const baseText = getGameText(document.documentElement.lang)
const initialText = withWorkshopHeroes(baseText)

const SAMPLE_QUERY_KEY = 'sample'
const WORKSHOP_MENU = 'menu'

type BattleSession = (
  { mode: typeof SESSION_MODE.MATCH; decks: BattleDecks }
  | { mode: typeof SESSION_MODE.SAMPLE; decks?: BattleDecks; fromOpening: boolean }
) & { text?: GameText; unregisterCards?: () => void }

export default function App() {
  const [text, setText] = useState(initialText)
  const [adventuring, setAdventuring] = useState(false)
  const [adventureSave, setAdventureSave] = useState(() => ({ ...loadAdventureSave(), saveFailed: false }))
  const adventureToken = useRef(adventureSave.token)
  const [training, setTraining] = useState(false)
  const [workshop, setWorkshop] = useState<WorkshopEditor | typeof WORKSHOP_MENU | null>(null)
  const [battle, setBattle] = useState<BattleSession | null>(() => {
    if (!import.meta.env.DEV) return null

    const sample = new URLSearchParams(window.location.search).get(SAMPLE_QUERY_KEY)

    return sample === SAMPLE_SCENE.BATTLE || sample === SAMPLE_SCENE.OPENING ? { mode: SESSION_MODE.SAMPLE, fromOpening: sample === SAMPLE_SCENE.OPENING } : null
  })
  const adventureNotice = adventureSave.saveFailed ? text.adventure.saveError
    : adventureSave.loadFailed ? text.adventure.loadError : undefined

  function saveAdventure(checkpoint: AdventureCheckpoint | null) {
    try {
      const token = writeAdventureSave(checkpoint, adventureToken.current)

      adventureToken.current = token
      setAdventureSave({ token, checkpoint, loadFailed: false, saveFailed: false })

      return true
    } catch (error) {
      console.error('Could not update adventure save', error)
      setAdventureSave(previous => ({ ...previous, saveFailed: true }))

      return false
    }
  }

  function restartAdventure() {
    if (saveAdventure(null)) setAdventuring(true)
  }

  function startFreeBattle(decks: BattleDecks, cards: FreeBattleCards, sample = false) {
    const match = { decks, text: cards.text, unregisterCards: registerBattleCards(cards.customCards) }

    setBattle(sample ? { ...match, mode: SESSION_MODE.SAMPLE, fromOpening: false } : { ...match, mode: SESSION_MODE.MATCH })
  }

  function leaveBoard() {
    if (battle?.mode === SESSION_MODE.SAMPLE) {
      const url = new URL(window.location.href)

      url.searchParams.delete(SAMPLE_QUERY_KEY)
      window.history.replaceState(null, '', url)
    }

    battle?.unregisterCards?.()
    setBattle(null)
  }

  function leaveWorkshop(next: typeof WORKSHOP_MENU | null) {
    setText(withWorkshopHeroes(baseText))
    setWorkshop(next)
  }

  if (battle?.mode === SESSION_MODE.SAMPLE && BattlePreview) {
    return <Suspense fallback={<p role="status">{text.battle.preview}</p>}>
      <BattlePreview decks={battle.decks} fromOpening={battle.fromOpening} text={battle.text ?? text} onBack={leaveBoard} />
    </Suspense>
  }

  if (battle?.mode === SESSION_MODE.MATCH) {
    return <Suspense fallback={<p role="status">{text.title.freeBattle}</p>}>
      <BattleScreen decks={battle.decks} text={battle.text ?? text} onBack={leaveBoard} />
    </Suspense>
  }

  if (training) {
    return <Suspense fallback={<p role="status">{text.title.tutorial}</p>}>
      <TutorialScreen text={text} onBack={() => setTraining(false)} />
    </Suspense>
  }

  if (adventuring) {
    return <Suspense fallback={<p role="status">{text.title.roguelike}</p>}>
      <AdventureScreen text={text} initialCheckpoint={adventureSave.checkpoint} notice={adventureNotice}
        onCheckpoint={saveAdventure} onBack={() => setAdventuring(false)} />
    </Suspense>
  }

  if (workshop && workshop !== WORKSHOP_MENU) {
    return <Suspense fallback={<p role="status">{text.title.workshop}</p>}>
      <WorkshopScreen text={text} editor={workshop} onBack={() => leaveWorkshop(WORKSHOP_MENU)}
        onBackToTitle={() => leaveWorkshop(null)} />
    </Suspense>
  }

  return <TitleScreen locale={text} onAdventure={() => setAdventuring(true)} onTutorial={() => setTraining(true)} onStart={startFreeBattle}
    hasAdventureSave={Boolean(adventureSave.checkpoint)} adventureNotice={adventureNotice} onRestartAdventure={restartAdventure}
    openWorkshopMenu={workshop === WORKSHOP_MENU} onWorkshop={setWorkshop}
    onCloseWorkshopMenu={() => setWorkshop(current => current === WORKSHOP_MENU ? null : current)}
    onSample={import.meta.env.DEV ? (decks, cards) => startFreeBattle(decks, cards, true) : undefined} />
}
