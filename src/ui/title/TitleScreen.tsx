import { useRef, useState } from 'react'
import type { GameText } from '../../locales/types.ts'
import { TitleMenu, type TitleMenuItem } from './TitleMenu.tsx'
import './title.css'

const menuItems: readonly TitleMenuItem[] = ['start', 'help', 'settings']
const modeItems: readonly TitleMenuItem[] = ['roguelike', 'freeBattle', 'previous']
const panelItems = ['help', 'settings', 'roguelike', 'freeBattle'] as const

export function TitleScreen({ text }: { text: GameText['title'] }) {
  const [choosingMode, setChoosingMode] = useState(false)
  const panels = useRef<Partial<Record<typeof panelItems[number], HTMLDialogElement | null>>>({})

  function selectItem(item: TitleMenuItem) {
    if (item === 'start' || item === 'previous') {
      setChoosingMode(item === 'start')
      return
    }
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
          {(item === 'roguelike' || item === 'freeBattle') && <p>{text.startNotice}</p>}
          {item === 'help' && <p>{text.helpText}</p>}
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
    </main>
  )
}
