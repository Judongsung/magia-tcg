import { lazy, Suspense, useRef, useState } from 'react'
import type { BattleDecks } from '../../game/decks/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { TitleMenu } from './TitleMenu.tsx'
import type { TitleMenuItem } from './types.ts'
import { Encyclopedia } from '../collection/Encyclopedia.tsx'
import './title.css'

const FreeBattleSetup = lazy(() => import('../battle/FreeBattleSetup.tsx').then(module => ({ default: module.FreeBattleSetup })))
const menuItems: readonly TitleMenuItem[] = ['start', 'tutorial', 'encyclopedia', 'settings']
const modeItems: readonly TitleMenuItem[] = ['roguelike', 'freeBattle', 'previous']
const panelItems = ['settings', 'roguelike'] as const
const backgroundUrls = Object.keys(import.meta.glob('/public/assets/title-backgrounds/*.{webp,png,jpg,jpeg,avif}'))
  .map(path => import.meta.env.BASE_URL + path.slice('/public/'.length))

function pickBackground() {
  return backgroundUrls[Math.floor(Math.random() * backgroundUrls.length)]
}

interface TitleScreenProps {
  locale: GameText
  onPreview: (decks: BattleDecks, fromOpening: boolean) => void
  onTutorial: () => void
}

export function TitleScreen({ locale, onTutorial, onPreview }: TitleScreenProps) {
  const text = locale.title
  const [background] = useState(pickBackground)
  const [choosingMode, setChoosingMode] = useState(false)
  const [battleOpen, setBattleOpen] = useState(false)
  const panels = useRef<Partial<Record<TitleMenuItem, HTMLDialogElement | null>>>({})

  function selectItem(item: TitleMenuItem) {
    if (item === 'tutorial') {
      onTutorial()
      return
    }
    if (item === 'start' || item === 'previous') {
      setChoosingMode(item === 'start')
      return
    }
    if (item === 'freeBattle') setBattleOpen(true)
    panels.current[item]?.showModal()
  }

  return (
    <main className="title-screen">
      {background && <img className="title-background" src={background} alt="" />}
      <section className="title-content" aria-labelledby="game-title">
        <span className="card-mark" aria-hidden="true" />
        <h1 id="game-title">{text.name}</h1>
        <TitleMenu items={choosingMode ? modeItems : menuItems} labels={text} onSelect={selectItem} />
      </section>
      {panelItems.map(item => (
        <dialog key={item} className="title-panel" aria-labelledby={`heading-${item}`}
          ref={element => { panels.current[item] = element }}>
          <h2 id={`heading-${item}`}>{text[item]}</h2>
          {item === 'roguelike' && <p>{text.startNotice}</p>}
          {item === 'settings' && (
            <label className="size-setting">
              <input type="checkbox" onChange={event => {
                document.documentElement.classList.toggle('large-text', event.currentTarget.checked)
              }} />
              {text.largeText}
            </label>
          )}
          <form method="dialog"><button className="menu-button">{choosingMode ? text.previous : text.back}</button></form>
        </dialog>
      ))}
      <Encyclopedia text={locale} ref={element => { panels.current.encyclopedia = element }} />
      <dialog className="title-panel free-battle-panel" aria-labelledby="heading-freeBattle"
        onClose={() => setBattleOpen(false)} ref={element => { panels.current.freeBattle = element }}>
        {battleOpen && <Suspense fallback={<h2 id="heading-freeBattle">{text.freeBattle}</h2>}>
          <FreeBattleSetup text={locale} onPreview={onPreview} onBack={() => panels.current.freeBattle?.close()} />
        </Suspense>}
      </dialog>
    </main>
  )
}
