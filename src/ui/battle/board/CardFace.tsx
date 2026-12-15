import { UNIDENTIFIED_ART_PATH } from '../../../constants/assets.ts'
import { CARD_TAG, CARD_TYPES, HIDDEN_CARD_STAT } from '../../../constants/cards/definition.ts'
import { AssetImage } from '../../shared/artwork/AssetImage.tsx'
import { artImageStyle } from '../../shared/artwork/artImageStyle.ts'
import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import { CardCostBadge } from '../../shared/cards/CardSigil.tsx'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import type { BattleCard, BattleUnit } from '../../../game/battle/types.ts'
import type { GameText } from '../../../locales/types.ts'
import { useContext } from 'react'
import { DebuffBadges } from './DebuffBadges.tsx'

function UnitStats({ attack, health, text }: { attack: number | typeof HIDDEN_CARD_STAT; health: number | typeof HIDDEN_CARD_STAT; text: GameText }) {
  return <span className="arena-stats">
    <span aria-label={text.cardFrame.attack + ' ' + attack}>⚔ {attack}</span>
    <span aria-label={text.cardFrame.health + ' ' + health}>♥ {health}</span>
  </span>
}

export function UnidentifiedFace({ cost, text }: { cost?: number; text: GameText }) {
  return <span className="arena-face arena-face--unidentified">
    <AssetImage assetPath={UNIDENTIFIED_ART_PATH} draggable={false} />
    {cost !== undefined && <b className="arena-cost" aria-label={text.cardFrame.cost + ' ' + cost}>{cost}</b>}
    <span className="arena-face__foot">
      <strong>{text.keywords[CARD_TAG.UNIDENTIFIED].name}</strong>
      <UnitStats attack={HIDDEN_CARD_STAT} health={HIDDEN_CARD_STAT} text={text} />
    </span>
  </span>
}

export function CardFace({ entry, text, battlefield, cost, expected, hideHealth }: {
  entry: BattleCard; text: GameText; battlefield?: BattleUnit; cost?: number; expected?: { attack?: number; health?: number }; hideHealth?: boolean
}) {
  const card = useContext(BattleCardViewContext)!.cards.get(entry.cardId)!
  const name = text.cards[card.id].name
  const artStyle = battlefield?.occupiesWholeBoard ? artImageStyle(card.artCrop)
    : { objectPosition: `${(card.artCrop?.x ?? .5) * 100}% ${(card.artCrop?.y ?? .5) * 100}%` }
  const healthHidden = hideHealth || (battlefield?.tags ?? card.tags).includes(COMBAT_TAGS.INSCRUTABLE)
  const health = healthHidden ? HIDDEN_CARD_STAT : battlefield?.health ?? expected?.health ?? card.health!

  return <span className="arena-face">
    <AssetImage draggable={false} assetPath={card.artUrl} style={artStyle} />
    {cost !== undefined && <CardCostBadge cost={cost} discardAtTurnEnd={entry.discardAtTurnEnd} type={card.type} labels={text.cardFrame} />}
    <span className="arena-face__foot">
      {battlefield && <DebuffBadges statuses={battlefield.statuses} text={text} />}
      <strong>{name}</strong>
      {card.type === CARD_TYPES.UNIT && <UnitStats attack={battlefield?.attack ?? expected?.attack ?? card.attack!} health={health} text={text} />}
    </span>
  </span>
}
