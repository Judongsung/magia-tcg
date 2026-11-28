import { KeywordText } from './KeywordText.tsx'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { CARD_TYPES } from '../../constants/cards.ts'
import { cardGroupNames, deckTagIds } from './cardTagNames.ts'
import './card-frame.css'

const sigils = { unit: '⚔', spell: '✦', equipment: '◆', project: '▣' }

interface CardFrameProps {
  card: CardDefinition
  text: GameText
  variant?: 'detailed' | 'compact'
}

export function CardFrame({ card, text, variant = 'detailed' }: CardFrameProps) {
  const copy = text.cards[card.id]
  const labels = text.cardFrame
  const crop = card.artCrop
  const tags = [...deckTagIds(card).map(id => text.keywords[id].name), ...cardGroupNames(card, text)]

  return (
    <article className="game-card" data-variant={variant} aria-label={copy.name}>
      <header className="game-card__header">
        <span className="game-card__cost" aria-label={`${labels.cost} ${card.cost}`}>{card.cost}</span>
        <strong className="game-card__name" title={copy.name}>{copy.name}</strong>
        <span className="game-card__sigil" role="img" aria-label={labels.types[card.type]} title={labels.types[card.type]}>
          {sigils[card.type]}
        </span>
      </header>
      <div className="game-card__crop">
        {card.artUrl && (
          <img src={`${import.meta.env.BASE_URL}${card.artUrl}`} loading="lazy" alt="" style={crop && {
            objectPosition: `${crop.x * 100}% ${crop.y * 100}%`,
            transform: `scale(${crop.zoom})`,
          }} />
        )}
      </div>
      {variant === 'detailed' && <div className="game-card__rules"><KeywordText {...copy} /></div>}
      <footer className="game-card__stats">
        {tags.length > 0 && <span className="game-card__tags">{tags.join(' · ')}</span>}
        {card.type === CARD_TYPES.UNIT && <span className="game-card__attributes">
          <span aria-label={`${labels.attack} ${card.attack}`}>{card.attack}</span>
          {' / '}
          <span aria-label={`${labels.health} ${card.health}`}>{card.health}</span>
        </span>}
      </footer>
    </article>
  )
}
