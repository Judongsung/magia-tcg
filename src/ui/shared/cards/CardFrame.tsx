import { useContext } from 'react'
import { BattleCardViewContext } from './battleCardViewContext.ts'
import type { PlayerIndex } from '../../../game/battle/types.ts'
import type { Ref } from 'react'
import { CardCostBadge } from './CardSigil.tsx'
import { CardText } from './CardText.tsx'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { AbilityText, GameText } from '../../../locales/types.ts'
import { UNIDENTIFIED_ART_PATH } from '../../../constants/assets.ts'
import { CARD_TYPES, CARD_VARIANT, HIDDEN_CARD_STAT } from '../../../constants/cards/definition.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { cardGroupNames, deckTagIds } from './cardTagNames.ts'
import { AssetImage } from '../artwork/AssetImage.tsx'
import { artImageStyle } from '../artwork/artImageStyle.ts'
import './card-frame.css'

export type CardVariant = (typeof CARD_VARIANT)[keyof typeof CARD_VARIANT]

type CardFrameProps = {
  text: GameText
  stats?: Pick<CardDefinition, 'attack' | 'health'>
  currentCost?: number
  discardAtTurnEnd?: boolean
  hideHealth?: boolean
  activeTags?: readonly string[]
  owner?: PlayerIndex
  variant?: CardVariant
  onPick?: () => void
  disabled?: boolean
  selected?: boolean
  artworkRef?: Ref<HTMLSpanElement>
} & (
  { card: CardDefinition; copy?: AbilityText; concealedCost?: never }
  | { card?: never; copy: AbilityText; concealedCost?: number }
)

export function CardFrame({ card: definition, owner, stats, currentCost, discardAtTurnEnd, hideHealth, activeTags, text, copy, concealedCost,
  variant = CARD_VARIANT.DETAILED, onPick, disabled, selected, artworkRef }: CardFrameProps) {
  const presentation = useContext(BattleCardViewContext)
  const view = definition && owner !== undefined ? presentation?.viewCard(definition, owner) : undefined
  const card = view?.card ?? definition
  const contentText = definition ? copy ?? view?.copy ?? text.cards[definition.id] : copy
  const labels = text.cardFrame
  const cost = currentCost ?? card?.cost ?? concealedCost
  const artPath = concealedCost === undefined ? card?.artUrl : UNIDENTIFIED_ART_PATH
  const type = concealedCost === undefined ? card?.type : CARD_TYPES.UNIT
  const attack = concealedCost === undefined ? stats?.attack ?? card?.attack : HIDDEN_CARD_STAT
  const healthHidden = hideHealth || concealedCost !== undefined || (owner !== undefined && owner === presentation?.hiddenHealthOwner)
    || (activeTags ?? card?.tags)?.includes(COMBAT_TAGS.INSCRUTABLE)
  const health = healthHidden ? HIDDEN_CARD_STAT : stats?.health ?? card?.health
  const detailed = variant === CARD_VARIANT.DETAILED
  const unit = type === CARD_TYPES.UNIT
  const tags = detailed && card ? [text.catalog.factions[card.faction], ...deckTagIds(card).map(id => text.keywords[id].name), ...cardGroupNames(card, text)] : []

  const content = <>
    {type && cost !== undefined && <CardCostBadge type={type} discardAtTurnEnd={discardAtTurnEnd} labels={labels} cost={cost} />}
    {detailed && <CardText copy={contentText} />}
    <span className="game-card__crop" ref={artworkRef}>
      <AssetImage assetPath={artPath} loading="lazy" style={artImageStyle(card?.artCrop)} />
      <span className="game-card__shade" />
    </span>
    <span className="game-card__stats" data-unit={unit || undefined}>
      {!detailed && <strong className="game-card__name" title={contentText.name}>{contentText.name}</strong>}
      {unit && <span className="game-card__attack" aria-label={`${labels.attack} ${attack}`}>
        <i aria-hidden="true">⚔</i>{attack}
      </span>}
      {tags.length > 0 && <span className="game-card__tags">{tags.join(' · ')}</span>}
      {unit && <span className="game-card__health" aria-label={`${labels.health} ${health}`}>
        <i aria-hidden="true">♥</i>{health}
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
