import { KeywordText } from '../shared/KeywordText.tsx'
import { useRef } from 'react'
import { decks } from '../../data/decks/index.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from '../shared/CardFrame.tsx'
import { cardGroupNames, deckTagIds } from '../shared/cardTagNames.ts'

export function CardDetails({ card, text }: { card: CardDefinition; text: GameText }) {
  const viewer = useRef<HTMLDialogElement>(null)
  const copy = text.cards[card.id]
  const labels = text.catalog
  const groups = cardGroupNames(card, text)
  const deckTags = deckTagIds(card)
  const recommendations = decks.filter(deck => deck.official && !deck.retiredOfficial).flatMap(deck => {
    const row = deck.cards.find(entry => entry.cardId === card.id)

    return row ? [{ id: deck.id, count: row.count }] : []
  })

  return (
    <aside className="catalog-detail" aria-label={copy.name}>
      <CardFrame card={card} text={text} />
      {card.artUrl && <>
        <button type="button" className="menu-button" onClick={() => viewer.current?.showModal()}>
          {labels.enlargeArt}
        </button>
        <dialog className="catalog-art-viewer" ref={viewer} aria-label={copy.name}
          onClose={event => event.stopPropagation()} onCancel={event => event.stopPropagation()}>
          <img loading="lazy" src={`${import.meta.env.BASE_URL}${card.artUrl}`} alt={copy.name} />
          <form method="dialog"><button className="menu-button">{labels.closeArt}</button></form>
        </dialog>
      </>}
      <h3>{copy.name}</h3>
      <ul className="catalog-badges">
        <li>{text.cardFrame.types[card.type]}</li>
        <li>{labels.factions[card.faction]}</li>
        <li>{labels.mana.replace('{cost}', String(card.cost))}</li>
        {deckTags.map(id => <li key={id}>{text.keywords[id].name}</li>)}
        {groups.map(name => <li key={name}>{name}</li>)}
        <li>{card.collectible === false ? labels.generated : labels.collectible}</li>
      </ul>
      <p className="catalog-full-effect">{copy.text ? <KeywordText {...copy} /> : labels.noEffect}</p>
      <h4>{labels.recipes}</h4>
      {recommendations.length > 0 ? (
        <ul className="catalog-badges">
          {recommendations.map(({ id, count }) => <li key={id}>{text.decks[id].name} ×{count}</li>)}
        </ul>
      ) : <p>{labels.noRecipes}</p>}
    </aside>
  )
}
