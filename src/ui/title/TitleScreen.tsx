import { TITLE_MENU } from '../../constants/title.ts'
import { lazy, Suspense, useRef, useState } from 'react'
import type { FreeBattleCards } from '../../data/workshop/freeBattleCards.ts'
import type { BattleDecks } from '../../game/decks/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { TitleMenu } from './TitleMenu.tsx'
import type { TitleMenuItem } from './types.ts'
import { Encyclopedia } from '../collection/Encyclopedia.tsx'
import { AssetImage } from '../shared/AssetImage.tsx'
import './title.css'

const FreeBattleSetup = lazy(() => import('../battle/FreeBattleSetup.tsx').then(module => ({ default: module.FreeBattleSetup })))
const MENU_ITEMS: readonly TitleMenuItem[] = [TITLE_MENU.START, TITLE_MENU.TUTORIAL, TITLE_MENU.ENCYCLOPEDIA, TITLE_MENU.SETTINGS]
const MODE_ITEMS: readonly TitleMenuItem[] = [TITLE_MENU.ROGUELIKE, TITLE_MENU.FREE_BATTLE, TITLE_MENU.PREVIOUS]
const PUBLIC_PATH_PREFIX = '/public/'
const BACKGROUND_PATHS = Object.keys(import.meta.glob('/public/assets/title-backgrounds/*.{webp,png,jpg,jpeg,avif}'))
  .map(path => path.slice(PUBLIC_PATH_PREFIX.length))

function pickBackground() {
  return BACKGROUND_PATHS[Math.floor(Math.random() * BACKGROUND_PATHS.length)]
}

interface TitleScreenProps {
  locale: GameText
  onStart: (decks: BattleDecks, cards: FreeBattleCards) => void
  onSample?: (decks: BattleDecks, cards: FreeBattleCards) => void
  onAdventure: () => void
  onTutorial: () => void
  onWorkshop?: () => void
}

export function TitleScreen({ locale, onAdventure, onTutorial, onStart, onSample, onWorkshop }: TitleScreenProps) {
  const text = locale.title
  const [background] = useState(pickBackground)
  const [choosingMode, setChoosingMode] = useState(false)
  const [battleOpen, setBattleOpen] = useState(false)
  const panels = useRef<Partial<Record<TitleMenuItem, HTMLDialogElement | null>>>({})
  const mainMenuItems = onWorkshop ? [...MENU_ITEMS, TITLE_MENU.WORKSHOP] : MENU_ITEMS

  function selectItem(item: TitleMenuItem) {
    if (item === TITLE_MENU.ROGUELIKE) {
      onAdventure()

      return
    }
    if (item === TITLE_MENU.TUTORIAL) {
      onTutorial()

      return
    }
    if (item === TITLE_MENU.WORKSHOP) {
      onWorkshop?.()

      return
    }
    if (item === TITLE_MENU.START || item === TITLE_MENU.PREVIOUS) {
      setChoosingMode(item === TITLE_MENU.START)

      return
    }
    if (item === TITLE_MENU.FREE_BATTLE) setBattleOpen(true)
    panels.current[item]?.showModal()
  }

  return (
    <main className="title-screen">
      <AssetImage className="title-background" assetPath={background} />
      <section className="title-content" aria-labelledby="game-title">
        <span className="card-mark" aria-hidden="true" />
        <h1 id="game-title">{text.name}</h1>
        <TitleMenu items={choosingMode ? MODE_ITEMS : mainMenuItems} labels={text} onSelect={selectItem} />
      </section>
      <dialog className="title-panel" aria-labelledby="heading-settings" ref={element => { panels.current.settings = element }}>
        <h2 id="heading-settings">{text.settings}</h2>
        <label className="size-setting">
          <input type="checkbox" onChange={event => {
            document.documentElement.classList.toggle('large-text', event.currentTarget.checked)
          }} />
          {text.largeText}
        </label>
        <form method="dialog"><button className="menu-button">{choosingMode ? text.previous : text.back}</button></form>
      </dialog>
      <Encyclopedia text={locale} ref={element => { panels.current.encyclopedia = element }} />
      <dialog className="title-panel free-battle-panel" aria-labelledby="heading-freeBattle"
        onClose={() => setBattleOpen(false)} ref={element => { panels.current.freeBattle = element }}>
        {battleOpen && <Suspense fallback={<h2 id="heading-freeBattle">{text.freeBattle}</h2>}>
          <FreeBattleSetup text={locale} onStart={onStart} onSample={onSample} onBack={() => panels.current.freeBattle?.close()} />
        </Suspense>}
      </dialog>
    </main>
  )
}
