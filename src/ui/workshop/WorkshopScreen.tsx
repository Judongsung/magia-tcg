import { useState } from 'react'
import type { GameText } from '../../locales/types.ts'
import { HeroWorkshop } from './HeroWorkshop.tsx'
import { CardWorkshop } from './CardWorkshop.tsx'

const EDITOR = { CARD: 'createCard', HERO: 'createHero' } as const
type Editor = (typeof EDITOR)[keyof typeof EDITOR]

export default function WorkshopScreen({ text, onBack }: { text: GameText; onBack: () => void }) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const labels = text.workshop

  if (editor === EDITOR.CARD) {
    return <CardWorkshop text={text} onBack={() => setEditor(null)} onBackToTitle={onBack} />
  }

  if (editor === EDITOR.HERO) return <HeroWorkshop text={text} onBack={() => setEditor(null)} onBackToTitle={onBack} />

  return <main className="title-screen">
    <section className="title-content">
      <h1>{text.title.workshop}</h1>
      <div className="title-menu">
        {Object.values(EDITOR).map(option => (
          <button key={option} type="button" className="menu-button" onClick={() => setEditor(option)}>
            {labels[option]}
          </button>
        ))}
        <button type="button" className="menu-button" onClick={onBack}>
          {text.title.back}
        </button>
      </div>
    </section>
  </main>
}
