import { AURA_TYPE, CONDITION, DEFAULT_CONDITION_MINIMUM, EFFECT_TARGET } from '../../../src/constants/cards/effects.ts'
import { effectOwner, opponent } from '../../../src/game/battle/players.ts'
import { conditionsMet, matchesCard } from '../../../src/game/battle/resolution/conditions.ts'
import type { BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { CardDefinition } from '../../../src/game/cards/definition.ts'

// A played unit counts on the board and no longer counts in the hand.
// Shift thresholds so the shared condition reader can use the unchanged view.
export function selfAura(state: BattleState, owner: PlayerIndex, card: CardDefinition) {
  let attack = 0
  let health = 0
  const tags: string[] = []

  for (const aura of card.auras ?? []) {
    if (aura.target !== EFFECT_TARGET.SELF || aura.sourceInFormation || aura.filter || aura.attackFrom) continue
    if (aura.conditions?.some(c => c.type === CONDITION.UNIT_COUNT && c.filter)) continue
    const conditions = aura.conditions?.map(c => {
      if (effectOwner(owner, c.side) !== owner) return c
      const inHand = c.type === CONDITION.HAND_CARD && matchesCard(card, c.filter)
      if (!inHand && c.type !== CONDITION.UNIT_COUNT) return c
      const shift = inHand ? 1 : -1

      return { ...c, min: (c.min ?? DEFAULT_CONDITION_MINIMUM) + shift, max: c.max === undefined ? undefined : c.max + shift }
    })
    if (!conditionsMet(state, owner, conditions)) continue
    if (aura.type === AURA_TYPE.STAT) {
      attack += aura.attack ?? 0
      health += aura.health ?? 0
    }
    if (aura.type === AURA_TYPE.GRANT_TAG && aura.tag) tags.push(aura.tag)
    if (aura.type === AURA_TYPE.STAT_FROM_SOLE_ENEMY_ATTACK) {
      const enemies = state.players[opponent(owner)].board.filter(u => u !== null)
      if (enemies.length !== 1) continue
      attack += enemies[0].attack * (aura.attackScale ?? 0)
      health += enemies[0].attack * (aura.healthScale ?? 0)
    }
  }

  return { attack, health, tags }
}
