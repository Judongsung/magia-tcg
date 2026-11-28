import { cards } from '../../data/cards/index.ts'
import type { GameText } from '../../locales/types.ts'
import { CardDetails } from './CardDetails.tsx'
import { CardLibrary } from './CardLibrary.tsx'

export function CardCatalog({ text, onBack }: { text: GameText; onBack: () => void }) {
  return (
    <section className="card-catalog">
      <header className="catalog-heading">
        <h2 id="heading-encyclopedia">{text.catalog.name}</h2>
        <button className="menu-button" type="button" onClick={onBack}>{text.title.previous}</button>
      </header>
      <CardLibrary cards={cards} text={text} renderDetails={card => <CardDetails key={card.id} card={card} text={text} />} />
    </section>
  )
}
