import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { DECK_MODE } from './constants/decks.ts'
import { CHALLENGE_MODE, PLAYER_INDEX } from './constants/battle/rules.ts'
import { SAMPLE_SCENE, type SampleScene } from './constants/battle/samples.ts'
import { WORKSHOP_EDITOR, type WorkshopEditor } from './constants/workshop.ts'
import { DEVELOPMENT_HISTORY } from './constants/development.ts'
import { TITLE_MENU } from './constants/title.ts'
import { loadAdventureSave, writeAdventureSave, type AdventureCheckpoint } from './storage/adventure/save.ts'
import { loadLanguage, saveLanguage } from './storage/settings/language.ts'
import { loadIncludedHeroes } from './storage/workshop/savedHeroes.ts'
import { withWorkshopHeroes } from './workshop/includedHeroes.ts'
import type { IncludedWorkshopCards } from './workshop/includedCards.ts'
import type { BattleDecks } from './game/decks/definition.ts'
import type { prepareChallenge } from './game/challenges/battle.ts'
import { getGameText } from './locales/index.ts'
import { TitleScreen } from './ui/title/TitleScreen.tsx'
import type { BattleSetupView } from './ui/title/types.ts'

const SESSION_MODE = {
  SAMPLE: 'sample',
  MATCH: 'match',
} as const

const BattlePreview = import.meta.env.DEV ? lazy(() => import('./samples/BattlePreview.tsx')) : null
const WorkshopScreen = lazy(() => import('./ui/workshop/WorkshopScreen.tsx'))
const DevelopmentCatalog = import.meta.env.DEV ? lazy(() => import('./ui/development/catalog/DevelopmentCatalog.tsx')) : null
const BattleScreen = lazy(() => import('./ui/battle/BattleScreen.tsx').then(module => ({ default: module.BattleScreen })))
const AdventureScreen = lazy(() => import('./ui/adventure/AdventureScreen.tsx'))
const initialLanguage = loadLanguage()
const initialText = getGameText(initialLanguage)

const SAMPLE_QUERY_KEY = 'sample'
const WORKSHOP_MENU = 'menu'

type BattleSession =
  | { mode: typeof SESSION_MODE.MATCH; decks: BattleDecks; library: IncludedWorkshopCards }
  | { mode: typeof CHALLENGE_MODE; challenge: ReturnType<typeof prepareChallenge>; library: IncludedWorkshopCards }
  | { mode: typeof SESSION_MODE.SAMPLE; scene: SampleScene }

document.documentElement.lang = initialLanguage
document.title = initialText.title.name

export default function App() {
  const [language, setLanguage] = useState(initialLanguage)
  const [adventuring, setAdventuring] = useState(false)
  const [battleSetup, setBattleSetup] = useState<BattleSetupView | null>(null)
  const [adventureSave, setAdventureSave] = useState(() => ({ ...loadAdventureSave(), saveFailed: false }))
  const adventureToken = useRef(adventureSave.token)
  const [workshop, setWorkshop] = useState<WorkshopEditor | typeof WORKSHOP_MENU | null>(null)

  const [includedHeroes, setIncludedHeroes] = useState(loadIncludedHeroes)

  // React refresh preserves state. Derive the descriptions again when Vite replaces the catalog.
  const text = useMemo(() => withWorkshopHeroes(language === initialLanguage ? initialText : getGameText(language), includedHeroes),
    [language, includedHeroes])

  const [development, setDevelopment] = useState<WorkshopEditor | null>(() => {
    const saved = window.history.state?.[DEVELOPMENT_HISTORY.EDITOR]

    return import.meta.env.DEV ? Object.values(WORKSHOP_EDITOR).find(editor => editor === saved) ?? null : null
  })
  const [battle, setBattle] = useState<BattleSession | null>(() => {
    if (!import.meta.env.DEV) return null

    const sample = new URLSearchParams(window.location.search).get(SAMPLE_QUERY_KEY)
    const scene = Object.values(SAMPLE_SCENE).find(scene => scene === sample)

    return scene ? { mode: SESSION_MODE.SAMPLE, scene } : null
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

  function startFreeBattle(decks: BattleDecks, cards: IncludedWorkshopCards) {
    setBattleSetup({ mode: TITLE_MENU.FREE_BATTLE, selection: { player: decks[PLAYER_INDEX.PLAYER].id, opponent: decks[PLAYER_INDEX.OPPONENT].id } })
    setBattle({ mode: SESSION_MODE.MATCH, decks, library: cards })
  }

  function leaveBoard() {
    if (battle?.mode === SESSION_MODE.SAMPLE) {
      const url = new URL(window.location.href)

      url.searchParams.delete(SAMPLE_QUERY_KEY)
      window.history.replaceState(null, '', url)
    }

    setBattle(null)
  }

  function startChallenge(challenge: ReturnType<typeof prepareChallenge>, cards: IncludedWorkshopCards) {
    const { decks } = challenge

    setBattleSetup({ mode: TITLE_MENU.CHALLENGE, selection: { player: decks[PLAYER_INDEX.PLAYER].id, opponent: decks[PLAYER_INDEX.OPPONENT].id } })
    setBattle({ mode: CHALLENGE_MODE, challenge, library: cards })
  }

  function leaveWorkshop(next: typeof WORKSHOP_MENU | null) {
    if (workshop === WORKSHOP_EDITOR.HERO) setIncludedHeroes(loadIncludedHeroes())
    setWorkshop(next)
  }

  function changeLanguage(next: string) {
    const base = getGameText(next)

    saveLanguage(next)
    document.documentElement.lang = next
    document.title = base.title.name
    setLanguage(next)
  }

  function openDevelopment(editor: WorkshopEditor | null, closeMenu = false) {
    const state = { ...window.history.state, [DEVELOPMENT_HISTORY.EDITOR]: editor }

    if (closeMenu) delete state[DEVELOPMENT_HISTORY.MENU]
    delete state[DEVELOPMENT_HISTORY.ENTRY]
    window.history.replaceState(state, '')
    setDevelopment(editor)
  }

  if (battle?.mode === SESSION_MODE.SAMPLE && BattlePreview) {
    return <Suspense fallback={<p role="status">{text.battle.preview}</p>}>
      <BattlePreview scene={battle.scene} text={text} onBack={leaveBoard} />
    </Suspense>
  }

  if (battle?.mode === SESSION_MODE.MATCH) {
    return <Suspense fallback={<p role="status">{text.title.freeBattle}</p>}>
      <BattleScreen decks={battle.decks} customCards={battle.library.customCards} text={battle.library.text}
        onBack={leaveBoard} historyContext={{ mode: DECK_MODE.STANDARD }} />
    </Suspense>
  }

  if (battle?.mode === CHALLENGE_MODE) {
    const { decks, createInitial, hiddenHealthOwner } = battle.challenge
    const challengeId = decks[PLAYER_INDEX.OPPONENT].id

    return <Suspense fallback={<p role="status">{text.title.challenge}</p>}>
      <BattleScreen decks={decks} createInitial={() => createInitial({ customCards: battle.library.customCards })}
        hiddenHealthOwner={hiddenHealthOwner} text={battle.library.text}
        heading={text.title.challenge} subtitle={text.decks[challengeId].name} onBack={leaveBoard}
        historyContext={{ mode: CHALLENGE_MODE, challengeId }} />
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

  if (development && DevelopmentCatalog) {
    return <Suspense fallback={<p role="status">{text.title.development}</p>}>
      <DevelopmentCatalog text={text} editor={development} onBack={() => openDevelopment(null)}
        onBackToTitle={() => openDevelopment(null, true)} />
    </Suspense>
  }

  return <TitleScreen locale={text} language={language} onLanguageChange={changeLanguage}
    battleSetup={battleSetup} onBattleSetupChange={setBattleSetup}
    onAdventure={() => setAdventuring(true)} onStart={startFreeBattle} onChallenge={startChallenge}
    hasAdventureSave={Boolean(adventureSave.checkpoint)} adventureNotice={adventureNotice} onRestartAdventure={restartAdventure}
    openWorkshopMenu={workshop === WORKSHOP_MENU} onWorkshop={setWorkshop}
    onDevelopment={openDevelopment}
    onCloseWorkshopMenu={() => setWorkshop(current => current === WORKSHOP_MENU ? null : current)} />
}
