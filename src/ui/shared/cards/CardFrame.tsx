import { useContext, useState } from 'react'
import { BattleCardViewContext } from './battleCardViewContext.ts'
import type { PlayerIndex } from '../../../game/battle/types.ts'
import type { Ref } from 'react'
import { KeywordText } from '../KeywordText.tsx'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { AbilityText, GameText } from '../../../locales/types.ts'
import { UNIDENTIFIED_ART_PATH } from '../../../constants/assets.ts'
import { CARD_TYPES, CARD_VARIANT, HIDDEN_CARD_STAT } from '../../../constants/cards/definition.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { cardGroupNames, deckTagIds } from './cardTagNames.ts'
import { AssetImage } from '../artwork/AssetImage.tsx'
import { artImageStyle } from '../artwork/artImageStyle.ts'
import './card-frame.css'

const BREASTPLATE_URL = import.meta.env.BASE_URL + 'assets/icons/breastplate.png'
const EQUIPMENT_SIGIL_FALLBACK = '◆'

function EquipmentSigil() {
  const [unavailable, setUnavailable] = useState(false)

  return unavailable ? EQUIPMENT_SIGIL_FALLBACK
    : <img src={BREASTPLATE_URL} alt="" onError={() => setUnavailable(true)} />
}

const CARD_SIGILS = {
  [CARD_TYPES.UNIT]: '⚔',
  [CARD_TYPES.SPELL]: '✦',
  [CARD_TYPES.EQUIPMENT]: <EquipmentSigil />,
  [CARD_TYPES.PROJECT]: '▣',
}

type CardVariant = (typeof CARD_VARIANT)[keyof typeof CARD_VARIANT]

type CardFrameProps = {
  text: GameText
  stats?: Pick<CardDefinition, 'attack' | 'health'>
  currentCost?: number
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

export function CardFrame({ card: definition, owner, stats, currentCost, hideHealth, activeTags, text, copy, concealedCost,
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
  const tags = card ? [text.catalog.factions[card.faction], ...deckTagIds(card).map(id => text.keywords[id].name), ...cardGroupNames(card, text)] : []

  const content = <>
    <span className="game-card__header">
      {cost !== undefined && <span className="game-card__cost" aria-label={`${labels.cost} ${cost}`}>{cost}</span>}
      <strong className="game-card__name" title={contentText.name}>{contentText.name}</strong>
      {type && <span className="game-card__sigil" role="img" aria-label={labels.types[type]} title={labels.types[type]}>
        {CARD_SIGILS[type]}
      </span>}
    </span>
    <span className="game-card__crop" ref={artworkRef}>
      <AssetImage assetPath={artPath} loading="lazy" style={artImageStyle(card?.artCrop)} />
    </span>
    {variant === CARD_VARIANT.DETAILED && <span className="game-card__rules"><KeywordText {...contentText} /></span>}
    <span className="game-card__stats">
      {card && <span className="game-card__tags">{tags.join(' · ')}</span>}
      {type === CARD_TYPES.UNIT && <span className="game-card__attributes">
        <span aria-label={`${labels.attack} ${attack}`}>{attack}</span>
        {' / '}
        <span aria-label={`${labels.health} ${health}`}>{health}</span>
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
