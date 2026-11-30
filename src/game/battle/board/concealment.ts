import { BATTLE_EVENT } from '../../../constants/battle/events.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { CARD_TAG, CARD_TYPES } from '../../../constants/cards/definition.ts'
import type { CardDefinition } from '../../cards/definition.ts'
import { cardSubject, recordBattleEvent } from '../history.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../types.ts'

export function initialConcealment(card: CardDefinition) {
  return card.type === CARD_TYPES.UNIT && card.tags.includes(CARD_TAG.UNIDENTIFIED) ? { concealedCost: card.cost } : {}
}

export function hasActiveTaunt(unit: BattleUnit) {
  return unit.concealedCost === undefined && unit.tags.includes(COMBAT_TAGS.TAUNT)
}

export function revealUnit(state: BattleState, owner: PlayerIndex, unit: BattleUnit) {
  if (unit.concealedCost === undefined) return

  delete unit.concealedCost
  recordBattleEvent(state, owner, { kind: BATTLE_EVENT.REVEAL, instanceId: unit.instanceId, cardId: unit.cardId },
    { source: cardSubject(owner, unit) })
}
