import { useRef } from 'react'
import type { GameText } from '../../locales/types.ts'
import './title.css'

const menuItems = ['start', 'help', 'settings'] as const
type MenuItem = typeof menuItems[number]

export function TitleScreen({ text }: { text: GameText['title'] }) {
  const panels = useRef<Partial<Record<MenuItem, HTMLDialogElement | null>>>({})

  return (
    <main className="title-screen">
      <section className="title-content" aria-labelledby="game-title">
        <span className="card-mark" aria-hidden="true" />
        <h1 id="game-title">{text.name}</h1>
        <div className="title-menu">
          {menuItems.map(item => (
            <button key={item} type="button" className="menu-button" aria-haspopup="dialog"
              onClick={() => panels.current[item]?.showModal()}>
              {text[item]}
            </button>
          ))}
        </div>
      </section>
      {menuItems.map(item => (
        <dialog key={item} className="title-panel" aria-labelledby={`heading-${item}`}
          ref={element => { panels.current[item] = element }}>
          <h2 id={`heading-${item}`}>{text[item]}</h2>
          {item === 'start' && <p>{text.startNotice}</p>}
          {item === 'help' && <p>{text.helpText}</p>}
          {item === 'settings' && (
            <label className="size-setting">
              <input type="checkbox" onChange={event => {
                document.documentElement.classList.toggle('large-text', event.currentTarget.checked)
              }} />
              {text.largeText}
            </label>
          )}
          <form method="dialog"><button className="menu-button">{text.back}</button></form>
        </dialog>
      ))}
    </main>
  )
}
