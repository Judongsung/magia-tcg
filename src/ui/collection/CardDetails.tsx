import { KeywordText } from '../shared/KeywordText.tsx'
import { ArtViewer } from './ArtViewer.tsx'
import { decks } from '../../data/decks/index.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from '../shared/cards/CardFrame.tsx'
import { cardGroupNames, deckTagIds } from '../shared/cards/cardTagNames.ts'

export function CardDetails({ card, text }: { card: CardDefinition; text: GameText }) {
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
      <ArtViewer src={card.artUrl} name={copy.name} labels={labels} />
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
