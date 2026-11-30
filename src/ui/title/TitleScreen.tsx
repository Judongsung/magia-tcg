import { TITLE_MENU } from '../../constants/title.ts'
import { WORKSHOP_EDITOR, type WorkshopEditor } from '../../constants/workshop.ts'
import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import type { IncludedWorkshopCards } from '../../data/workshop/includedCards.ts'
import type { BattleDecks } from '../../game/decks/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { TitleMenu } from './TitleMenu.tsx'
import { TitlePanel } from './TitlePanel.tsx'
import type { TitleMenuItem } from './types.ts'
import { Encyclopedia } from '../collection/Encyclopedia.tsx'
import { AssetImage } from '../shared/artwork/AssetImage.tsx'
import './title.css'

const FreeBattleSetup = lazy(() => import('../free-battle/FreeBattleSetup.tsx').then(module => ({ default: module.FreeBattleSetup })))
const MENU_ITEMS: readonly TitleMenuItem[] = [TITLE_MENU.START, TITLE_MENU.TUTORIAL, TITLE_MENU.ENCYCLOPEDIA, TITLE_MENU.WORKSHOP, TITLE_MENU.SETTINGS]
const MODE_ITEMS: readonly TitleMenuItem[] = [TITLE_MENU.ROGUELIKE, TITLE_MENU.FREE_BATTLE, TITLE_MENU.PREVIOUS]
const SAVED_MODE_ITEMS: readonly TitleMenuItem[] = [
  TITLE_MENU.ADVENTURE_CONTINUE, TITLE_MENU.ADVENTURE_RESTART, TITLE_MENU.FREE_BATTLE, TITLE_MENU.PREVIOUS,
]
const PUBLIC_PATH_PREFIX = '/public/'
const BACKGROUND_PATHS = Object.keys(import.meta.glob('/public/assets/title-backgrounds/*.{webp,png,jpg,jpeg,avif}'))
  .map(path => path.slice(PUBLIC_PATH_PREFIX.length))

function pickBackground() {
  return BACKGROUND_PATHS[Math.floor(Math.random() * BACKGROUND_PATHS.length)]
}

interface TitleScreenProps {
  locale: GameText
  onStart: (decks: BattleDecks, cards: IncludedWorkshopCards) => void
  onSample?: (decks: BattleDecks, cards: IncludedWorkshopCards) => void
  onAdventure: () => void
  hasAdventureSave: boolean
  adventureNotice?: string
  onRestartAdventure: () => void
  onTutorial: () => void
  openWorkshopMenu: boolean
  onWorkshop: (editor: WorkshopEditor) => void
  onCloseWorkshopMenu: () => void
}

export function TitleScreen({
  locale, onAdventure, hasAdventureSave, adventureNotice, onRestartAdventure, onTutorial, onStart, onSample,
  openWorkshopMenu, onWorkshop, onCloseWorkshopMenu,
}: TitleScreenProps) {
  const text = locale.title
  const [background] = useState(pickBackground)
  const [battleOpen, setBattleOpen] = useState(false)
  const panels = useRef<Partial<Record<TitleMenuItem, HTMLDialogElement | null>>>({})

  useLayoutEffect(() => {
    const dialog = panels.current.workshop

    if (openWorkshopMenu && dialog && !dialog.open) dialog.showModal()
  }, [openWorkshopMenu])

  const menuActions: Partial<Record<TitleMenuItem, () => void>> = {
    [TITLE_MENU.ROGUELIKE]: onAdventure,
    [TITLE_MENU.ADVENTURE_CONTINUE]: onAdventure,
    [TITLE_MENU.TUTORIAL]: onTutorial,
    [TITLE_MENU.PREVIOUS]: () => panels.current.start?.close(),
    [TITLE_MENU.FREE_BATTLE]: () => {
      setBattleOpen(true)
      panels.current.freeBattle?.showModal()
    },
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

  return (
    <main className="title-screen">
      <AssetImage className="title-background" assetPath={background} />
      <section className="title-content" aria-labelledby="game-title">
        <span className="card-mark" aria-hidden="true" />
        <h1 id="game-title">{text.name}</h1>
        <TitleMenu items={MENU_ITEMS} labels={text} onSelect={selectItem} />
      </section>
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
      <TitlePanel aria-labelledby="heading-settings" ref={element => { panels.current.settings = element }}>
        <h2 id="heading-settings">{text.settings}</h2>
        <label className="size-setting">
          <input type="checkbox" onChange={event => {
            document.documentElement.classList.toggle('large-text', event.currentTarget.checked)
          }} />
          {text.largeText}
        </label>
        <form method="dialog"><button className="menu-button">{text.back}</button></form>
      </TitlePanel>
      <Encyclopedia text={locale} ref={element => { panels.current.encyclopedia = element }} />
      <TitlePanel className="free-battle-panel" aria-labelledby="heading-freeBattle"
        onClose={() => setBattleOpen(false)} ref={element => { panels.current.freeBattle = element }}>
        {battleOpen && <Suspense fallback={<h2 id="heading-freeBattle">{text.freeBattle}</h2>}>
          <FreeBattleSetup text={locale} onStart={onStart} onSample={onSample} onBackToTitle={returnToTitle} />
        </Suspense>}
      </TitlePanel>
    </main>
  )
}
