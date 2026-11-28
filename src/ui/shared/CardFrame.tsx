import { KeywordText } from './KeywordText.tsx'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { cardTagNames } from './cardTagNames.ts'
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
  const tags = cardTagNames(card.tags, text)

  return (
    <article className="game-card" data-variant={variant} aria-label={copy.name}>
      <header className="game-card__header">
        <span className="game-card__cost" aria-label={`${labels.cost} ${card.cost}`}>{card.cost}</span>
        <strong className="game-card__name" title={copy.name}>{copy.name}</strong>
        <span className="game-card__sigil" role="img" aria-label={labels.types[card.type]}>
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
      <div className="game-card__rules">
        {variant === 'detailed' && <div><KeywordText {...copy} /></div>}
        {tags.length > 0 && <div className="game-card__tags">{tags.join(' · ')}</div>}
      </div>
      <footer className="game-card__stats" aria-hidden={card.type !== 'unit'}>
        {card.type === 'unit' && <>
          <span aria-label={`${labels.attack} ${card.attack}`}>{card.attack}</span>
          {' / '}
          <span aria-label={`${labels.health} ${card.health}`}>{card.health}</span>
        </>}
      </footer>
    </article>
  )
}
