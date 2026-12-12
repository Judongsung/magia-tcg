import { TITLE_MENU } from '../../constants/title.ts'
import { DEVELOPMENT_HISTORY } from '../../constants/development.ts'
import { WORKSHOP_EDITOR, type WorkshopEditor } from '../../constants/workshop.ts'
import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import type { IncludedWorkshopCards } from '../../workshop/includedCards.ts'
import type { TutorialChapter } from '../../game/tutorial/chapters.ts'
import type { BattleDecks } from '../../game/decks/definition.ts'
import type { prepareChallenge } from '../../game/challenges/battle.ts'
import type { GameText } from '../../locales/types.ts'
import { TitleMenu } from './TitleMenu.tsx'
import { TitlePanel } from './TitlePanel.tsx'
import { CreditsPanel } from './CreditsPanel.tsx'
import type { BattleSetupView, TitleMenuItem } from './types.ts'
import { Encyclopedia } from '../collection/Encyclopedia.tsx'
import { SettingsPanel } from '../settings/SettingsPanel.tsx'
import { AssetImage } from '../shared/artwork/AssetImage.tsx'
import { TutorialMenu } from '../tutorial/TutorialMenu.tsx'
import './title.css'

const BattleSetup = lazy(() => import('../decks/BattleSetup.tsx').then(module => ({ default: module.BattleSetup })))
const ChallengeSetup = import.meta.env.DEV ? lazy(() => import('../challenge/ChallengeSetup.tsx')) : null
const TutorialScreen = lazy(() => import('../tutorial/TutorialScreen.tsx'))
const OpponentDeckBrowser = import.meta.env.DEV ? lazy(() => import('../development/decks/OpponentDeckBrowser.tsx')) : null
const StartingDeckEditor = import.meta.env.DEV ? lazy(() => import('../development/decks/StartingDeckEditor.tsx')) : null
const DevelopmentMenu = import.meta.env.DEV ? lazy(() => import('../development/DevelopmentMenu.tsx')) : null
const CardStatistics = import.meta.env.DEV ? lazy(() => import('../development/statistics/CardStatistics.tsx')) : null
const AiSimulation = import.meta.env.DEV ? lazy(() => import('../development/simulation/AiSimulation.tsx')) : null
const BUILD_DATE: string = import.meta.env.VITE_BUILD_DATE
const MENU_ITEMS: readonly TitleMenuItem[] = [
  TITLE_MENU.START, TITLE_MENU.TUTORIAL, TITLE_MENU.ENCYCLOPEDIA, TITLE_MENU.WORKSHOP,
  ...(import.meta.env.DEV ? [TITLE_MENU.DEVELOPMENT] : []),
  TITLE_MENU.SETTINGS, TITLE_MENU.CREDITS,
]
const CHALLENGE_ITEMS = ChallengeSetup ? [TITLE_MENU.CHALLENGE] : []
const MODE_ITEMS: readonly TitleMenuItem[] = [TITLE_MENU.ROGUELIKE, ...CHALLENGE_ITEMS, TITLE_MENU.FREE_BATTLE, TITLE_MENU.PREVIOUS]
const SAVED_MODE_ITEMS: readonly TitleMenuItem[] = [
  TITLE_MENU.ADVENTURE_CONTINUE, TITLE_MENU.ADVENTURE_RESTART, ...CHALLENGE_ITEMS, TITLE_MENU.FREE_BATTLE, TITLE_MENU.PREVIOUS,
]
const PUBLIC_PATH_PREFIX = '/public/'
const DEVELOPMENT_VIEW = { MENU: 'menu', NPC: 'npc', STARTING_DECKS: 'startingDecks', SIMULATION: 'simulation', CARD_STATS: 'cardStats' } as const
type DevelopmentView = (typeof DEVELOPMENT_VIEW)[keyof typeof DEVELOPMENT_VIEW]
const BACKGROUND_PATHS = Object.keys(import.meta.glob('/public/assets/title-backgrounds/*.{webp,png,jpg,jpeg,avif}'))
  .map(path => path.slice(PUBLIC_PATH_PREFIX.length))

function pickBackground() {
  return BACKGROUND_PATHS[Math.floor(Math.random() * BACKGROUND_PATHS.length)]
}

interface TitleScreenProps {
  locale: GameText
  language: string
  onLanguageChange: (language: string) => void
  battleSetup: BattleSetupView | null
  onBattleSetupChange: (setup: BattleSetupView | null) => void
  onStart: (decks: BattleDecks, cards: IncludedWorkshopCards) => void
  onChallenge: (challenge: ReturnType<typeof prepareChallenge>, cards: IncludedWorkshopCards) => void
  onAdventure: () => void
  hasAdventureSave: boolean
  adventureNotice?: string
  onRestartAdventure: () => void
  openWorkshopMenu: boolean
  onWorkshop: (editor: WorkshopEditor) => void
  onCloseWorkshopMenu: () => void
  onDevelopment: (editor: WorkshopEditor) => void
}

type TutorialView =
  | { chapter: TutorialChapter; completed?: never }
  | { chapter?: never; completed?: TutorialChapter }

export function TitleScreen({
  locale, language, onLanguageChange, onAdventure, hasAdventureSave, adventureNotice, onRestartAdventure, onStart, onChallenge,
  battleSetup, onBattleSetupChange, openWorkshopMenu, onWorkshop, onCloseWorkshopMenu, onDevelopment,
}: TitleScreenProps) {
  const text = locale.title
  const [background] = useState(pickBackground)
  const [developmentView, setDevelopmentView] = useState<DevelopmentView | null>(() => {
    const saved = window.history.state?.[DEVELOPMENT_HISTORY.MENU]

    return import.meta.env.DEV ? Object.values(DEVELOPMENT_VIEW).find(view => view === saved) ?? null : null
  })
  const [tutorial, setTutorial] = useState<TutorialView | null>(null)
  const panels = useRef<Partial<Record<TitleMenuItem, HTMLDialogElement | null>>>({})

  useLayoutEffect(() => {
    if (!battleSetup) return

    const menu = panels.current.start
    const setup = panels.current.freeBattle

    if (menu && !menu.open) menu.showModal()
    if (setup && !setup.open) setup.showModal()
  }, [battleSetup])

  useLayoutEffect(() => {
    const dialog = panels.current.workshop

    if (openWorkshopMenu && dialog && !dialog.open) dialog.showModal()
  }, [openWorkshopMenu])

  useLayoutEffect(() => {
    const dialog = panels.current.tutorial

    if (tutorial && !tutorial.chapter && dialog && !dialog.open) dialog.showModal()
  }, [tutorial])

  useLayoutEffect(() => {
    const dialog = panels.current.development

    if (developmentView && dialog && !dialog.open) dialog.showModal()
  }, [developmentView])

  function openDevelopment(view: DevelopmentView | null) {
    window.history.replaceState({ ...window.history.state, [DEVELOPMENT_HISTORY.MENU]: view }, '')
    setDevelopmentView(view)
  }

  const menuActions: Partial<Record<TitleMenuItem, () => void>> = {
    [TITLE_MENU.ROGUELIKE]: onAdventure,
    [TITLE_MENU.ADVENTURE_CONTINUE]: onAdventure,
    [TITLE_MENU.TUTORIAL]: () => setTutorial({}),
    [TITLE_MENU.PREVIOUS]: () => panels.current.start?.close(),
    ...(ChallengeSetup && { [TITLE_MENU.CHALLENGE]: () => onBattleSetupChange({ mode: TITLE_MENU.CHALLENGE }) }),
    [TITLE_MENU.FREE_BATTLE]: () => onBattleSetupChange({ mode: TITLE_MENU.FREE_BATTLE }),
    [TITLE_MENU.DEVELOPMENT]: () => openDevelopment(DEVELOPMENT_VIEW.MENU),
  }

  function selectItem(item: TitleMenuItem) {
    const action = menuActions[item]

    if (action) action()
    else panels.current[item]?.showModal()
  }

  function returnToTitle() {
    panels.current.freeBattle?.close()
    panels.current.start?.close()
  }

  const chapter = tutorial?.chapter

  if (chapter) {
    return <Suspense fallback={<p role="status">{text.tutorial}</p>}>
      <TutorialScreen key={chapter.id} chapter={chapter} text={locale}
        onBack={() => setTutorial({})} onComplete={() => setTutorial({ completed: chapter })} />
    </Suspense>
  }

  return (
    <main className="title-screen">
      <AssetImage className="title-background" assetPath={background} />
      <section className="title-content" aria-labelledby="game-title">
        <span className="card-mark" aria-hidden="true" />
        <h1 id="game-title">{text.name}</h1>
        <TitleMenu items={MENU_ITEMS} labels={text} onSelect={selectItem} />
      </section>
      <p className="title-update-date">
        {text.updateDate} <time dateTime={BUILD_DATE}>{BUILD_DATE.replaceAll('-', '.')}</time>
      </p>
      <TitlePanel aria-labelledby="heading-start" ref={element => { panels.current.start = element }}>
        <h2 id="heading-start">{text.start}</h2>
        {adventureNotice && <p role="alert">{adventureNotice}</p>}
        <TitleMenu items={hasAdventureSave ? SAVED_MODE_ITEMS : MODE_ITEMS} labels={text} onSelect={selectItem} />
      </TitlePanel>
      <TitlePanel aria-labelledby="heading-adventure-restart" aria-describedby="description-adventure-restart"
        ref={element => { panels.current.adventureRestart = element }}>
        <h2 id="heading-adventure-restart">{text.adventureRestart}</h2>
        <p id="description-adventure-restart">{text.adventureRestartWarning}</p>
        <div className="title-panel__actions title-panel__actions--row">
          <button type="button" className="menu-button" onClick={() => {
            panels.current.adventureRestart?.close()
            onRestartAdventure()
          }}>{text.confirm}</button>
          <form method="dialog"><button className="menu-button" autoFocus>{text.cancel}</button></form>
        </div>
      </TitlePanel>
      <TitlePanel className="training-panel" aria-labelledby="heading-tutorial" onClose={() => setTutorial(null)}
        ref={element => { panels.current.tutorial = element }}>
        <TutorialMenu text={locale} completed={tutorial?.completed}
          onStart={chapter => setTutorial({ chapter })} onShowChapters={() => setTutorial({})} />
      </TitlePanel>
      <TitlePanel aria-labelledby="heading-workshop" ref={element => { panels.current.workshop = element }}
        onClose={onCloseWorkshopMenu}>
        <h2 id="heading-workshop">{text.workshop}</h2>
        <div className="title-panel__actions">
          {Object.values(WORKSHOP_EDITOR).map(editor => (
            <button key={editor} type="button" className="menu-button" onClick={() => onWorkshop(editor)}>
              {locale.workshop[editor]}
            </button>
          ))}
          <form method="dialog"><button className="menu-button">{text.back}</button></form>
        </div>
      </TitlePanel>
      <SettingsPanel text={text} language={language} onLanguageChange={onLanguageChange} ref={element => { panels.current.settings = element }} />
      <CreditsPanel text={locale} ref={element => { panels.current.credits = element }} />
      <Encyclopedia text={locale} ref={element => { panels.current.encyclopedia = element }} />
      {DevelopmentMenu && OpponentDeckBrowser && StartingDeckEditor && AiSimulation && <TitlePanel
        className={developmentView === DEVELOPMENT_VIEW.NPC || developmentView === DEVELOPMENT_VIEW.STARTING_DECKS ? 'opponent-decks-panel'
          : developmentView === DEVELOPMENT_VIEW.SIMULATION ? 'ai-simulation-panel'
          : developmentView === DEVELOPMENT_VIEW.CARD_STATS ? 'card-statistics-panel' : undefined}
        aria-labelledby="heading-development" onClose={() => openDevelopment(null)} ref={element => { panels.current.development = element }}>
        {developmentView && <Suspense fallback={<h2 id="heading-development">{text.development}</h2>}>
          {developmentView === DEVELOPMENT_VIEW.NPC && <OpponentDeckBrowser text={locale} onBack={() => openDevelopment(DEVELOPMENT_VIEW.MENU)} />}
          {developmentView === DEVELOPMENT_VIEW.STARTING_DECKS && <StartingDeckEditor text={locale} onBack={() => openDevelopment(DEVELOPMENT_VIEW.MENU)} />}
          {developmentView === DEVELOPMENT_VIEW.SIMULATION && <AiSimulation text={locale} onBack={() => openDevelopment(DEVELOPMENT_VIEW.MENU)} />}
          {developmentView === DEVELOPMENT_VIEW.CARD_STATS && CardStatistics && <CardStatistics text={locale} onBack={() => openDevelopment(DEVELOPMENT_VIEW.MENU)} />}
          {developmentView === DEVELOPMENT_VIEW.MENU && <DevelopmentMenu text={locale} onEdit={onDevelopment}
            onNpc={() => openDevelopment(DEVELOPMENT_VIEW.NPC)} onStartingDecks={() => openDevelopment(DEVELOPMENT_VIEW.STARTING_DECKS)}
            onCardStats={() => openDevelopment(DEVELOPMENT_VIEW.CARD_STATS)}
            onSimulation={() => openDevelopment(DEVELOPMENT_VIEW.SIMULATION)} />}
        </Suspense>}
      </TitlePanel>}
      <TitlePanel className="free-battle-panel" aria-labelledby="heading-freeBattle"
        onClose={() => onBattleSetupChange(null)} ref={element => { panels.current.freeBattle = element }}>
        {battleSetup && <Suspense fallback={<h2 id="heading-freeBattle">{text[battleSetup.mode]}</h2>}>
          {battleSetup.mode === TITLE_MENU.CHALLENGE && ChallengeSetup
            ? <ChallengeSetup text={locale} initialSelection={battleSetup.selection} onStart={onChallenge} onBackToTitle={returnToTitle} />
            : <BattleSetup heading={text.freeBattle} text={locale} initialSelection={battleSetup.selection} onStart={onStart} onBackToTitle={returnToTitle} />}
        </Suspense>}
      </TitlePanel>
    </main>
  )
}
