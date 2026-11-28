import { useState } from 'react'
import { cards } from '../../data/cards/index.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from '../shared/CardFrame.tsx'
import './card-catalog.css'

export function CardCatalog({ text, onBack }: { text: GameText; onBack: () => void }) {
  const labels = text.catalog
  const [faction, setFaction] = useState('empire')
  const [showEffects, setShowEffects] = useState(false)
  const entries = cards.filter(card => card.faction === faction).sort((a, b) => a.cost - b.cost)

  return (
    <section className="card-catalog">
      <header className="catalog-heading">
        <h2 id="heading-encyclopedia">{labels.name}</h2>
        <label className="catalog-effects">
          <input type="checkbox" checked={showEffects} onChange={event => setShowEffects(event.currentTarget.checked)} />
          {labels.showEffects}
        </label>
        <button className="menu-button" type="button" onClick={onBack}>{text.title.previous}</button>
      </header>
      <div className="catalog-tabs" role="group" aria-label={labels.faction}>
        {Object.entries(labels.factions).map(([id, name]) => (
          <button type="button" key={id} aria-pressed={faction === id} onClick={() => setFaction(id)}>
            {name}
          </button>
        ))}
      </div>
      <div className="catalog-scroll" key={faction}>
        <div className="catalog-grid">
          {entries.map(card => (
            <CardFrame key={card.id} card={card} text={text} variant={showEffects ? 'detailed' : 'compact'} />
          ))}
        </div>
      </div>
    </section>
  )
}
