import { KeywordText } from './KeywordText.tsx'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { AbilityText, GameText } from '../../locales/types.ts'
import { CARD_TYPES, CARD_VARIANT } from '../../constants/cards.ts'
import { cardGroupNames, deckTagIds } from './cardTagNames.ts'
import { AssetImage } from './AssetImage.tsx'
import './card-frame.css'

const CARD_SIGILS = {
  [CARD_TYPES.UNIT]: '⚔',
  [CARD_TYPES.SPELL]: '✦',
  [CARD_TYPES.EQUIPMENT]: '◆',
  [CARD_TYPES.PROJECT]: '▣',
}

type CardVariant = (typeof CARD_VARIANT)[keyof typeof CARD_VARIANT]

type CardFrameProps = {
  text: GameText
  variant?: CardVariant
  onPick?: () => void
  disabled?: boolean
  selected?: boolean
} & ({ card: CardDefinition; copy?: never } | { card?: never; copy: AbilityText })

export function CardFrame({ card, text, copy, variant = CARD_VARIANT.DETAILED, onPick, disabled, selected }: CardFrameProps) {
  const contentText = card ? text.cards[card.id] : copy
  const labels = text.cardFrame
  const crop = card?.artCrop
  const tags = card ? [text.catalog.factions[card.faction], ...deckTagIds(card).map(id => text.keywords[id].name), ...cardGroupNames(card, text)] : []

  const content = <>
    <span className="game-card__header">
      {card && <span className="game-card__cost" aria-label={`${labels.cost} ${card.cost}`}>{card.cost}</span>}
      <strong className="game-card__name" title={contentText.name}>{contentText.name}</strong>
      {card && <span className="game-card__sigil" role="img" aria-label={labels.types[card.type]} title={labels.types[card.type]}>
        {CARD_SIGILS[card.type]}
      </span>}
    </span>
    <span className="game-card__crop">
      <AssetImage assetPath={card?.artUrl} loading="lazy" style={crop && {
        objectPosition: `${crop.x * 100}% ${crop.y * 100}%`,
        transform: `scale(${crop.zoom})`,
      }} />
    </span>
    {variant === CARD_VARIANT.DETAILED && <span className="game-card__rules"><KeywordText {...contentText} /></span>}
    <span className="game-card__stats">
      {card && <span className="game-card__tags">{tags.join(' · ')}</span>}
      {card?.type === CARD_TYPES.UNIT && <span className="game-card__attributes">
        <span aria-label={`${labels.attack} ${card.attack}`}>{card.attack}</span>
        {' / '}
        <span aria-label={`${labels.health} ${card.health}`}>{card.health}</span>
      </span>}
    </span>
  </>

  if (onPick) {
    return <button className="game-card" data-variant={variant} type="button" disabled={disabled} aria-pressed={selected} onClick={onPick}>
      {content}
    </button>
  }

  return <article className="game-card" data-variant={variant} aria-label={contentText.name}>{content}</article>
}
