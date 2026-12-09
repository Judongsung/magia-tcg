import { BEAM_SETTINGS } from '../../../../constants/battle/ai.ts'
import { CONDITION, TRIGGER } from '../../../../constants/cards/effects.ts'
import { battleCards } from '../../../battle/cards/cardCatalog.ts'
import { conditionsMet } from '../../../battle/resolution/conditions.ts'
import type { BattleState, PlayerIndex } from '../../../battle/types.ts'

export function handUnlockValue(root: BattleState, owner: PlayerIndex) {
  const locked = root.players[owner].hand.flatMap(entry => {
    const card = battleCards(root).get(entry.cardId)!
    const gates = [...card.conditions ?? [], ...card.admissionConditions ?? []]
    const groups = [gates, ...card.effects.filter(effect => effect.trigger === TRIGGER.PLAY && effect.conditions?.length)
      .map(effect => [...gates, ...effect.conditions!])]
    const thresholds = groups.filter(group => group.some(condition =>
      condition.type === CONDITION.GAME_STAT && !conditionsMet(root, owner, [condition])))

    return thresholds.length ? [{ entry, thresholds }] : []
  })

  return (state: BattleState) => {
    let bonus = 0

    for (const { entry, thresholds } of locked) {
      if (state.players[owner].hand.some(card => card.instanceId === entry.instanceId && card.cardId === entry.cardId)
        && thresholds.some(group => conditionsMet(state, owner, group))) bonus += BEAM_SETTINGS.UNLOCK_VALUE
    }

    return bonus
  }
}
