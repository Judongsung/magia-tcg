import { lazy, Suspense, useRef, useState, type ReactNode } from 'react'
import type { BattleDecks } from '../../game/decks/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { TitleMenu } from './TitleMenu.tsx'
import type { TitleMenuItem } from './types.ts'
import { Encyclopedia } from '../collection/Encyclopedia.tsx'
import './title.css'

const FreeBattleSetup = lazy(() => import('../battle/FreeBattleSetup.tsx').then(module => ({ default: module.FreeBattleSetup })))
const menuItems: readonly TitleMenuItem[] = ['start', 'help', 'encyclopedia', 'settings']
const modeItems: readonly TitleMenuItem[] = ['roguelike', 'freeBattle', 'previous']
const panelItems = ['help', 'settings', 'roguelike'] as const

interface TitleScreenProps {
  locale: GameText
  onPreview: (decks: BattleDecks, fromOpening: boolean) => void
  exampleCard: ReactNode
}

export function TitleScreen({ locale, exampleCard, onPreview }: TitleScreenProps) {
  const text = locale.title
  const [choosingMode, setChoosingMode] = useState(false)
  const [battleOpen, setBattleOpen] = useState(false)
  const panels = useRef<Partial<Record<TitleMenuItem, HTMLDialogElement | null>>>({})

  function selectItem(item: TitleMenuItem) {
    if (item === 'start' || item === 'previous') {
      setChoosingMode(item === 'start')
      return
    }
    if (item === 'freeBattle') setBattleOpen(true)
    panels.current[item]?.showModal()
  }

  return (
    <main className="title-screen">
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
          {item === 'help' && <>
            <p>{text.helpText}</p>
            <div className="help-card-example">{exampleCard}</div>
          </>}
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
