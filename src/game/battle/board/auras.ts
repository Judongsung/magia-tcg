import { battleCards } from '../cards/cardCatalog.ts'
import { statBuffGain } from '../values.ts'
import type { BattleState, BattleUnit, EffectSource, PlayerIndex } from '../types.ts'
import { calculateBoardAuras } from './calculateBoardAuras.ts'
import { addCardStatBonus, buffUnit } from './statModifiers.ts'
import { setUnitHealth } from './unitHealth.ts'

export function grantTag(unit: BattleUnit, tag: string) {
  unit.permanentTags ??= []
  if (!unit.permanentTags.includes(tag)) unit.permanentTags.push(tag)
  if (!unit.tags.includes(tag)) unit.tags.push(tag)
}

export function applyStatBuff(state: BattleState, owner: PlayerIndex, unit: BattleUnit, attack: number, health: number, duration?: number | null, source?: EffectSource) {
  const gain = statBuffGain(state, owner, attack, health)

  if (duration == null) {
    buffUnit(unit, gain.attack, gain.health, source)
  } else {
    if (!Number.isSafeInteger(duration) || duration <= 0) throw new Error('Invalid stat buff duration')
    addCardStatBonus(unit, gain, source, duration)
  }
}

export function refreshAuras(state: BattleState) {
  const { attacks, bonuses } = calculateBoardAuras(state)

  for (const [unit, bonus] of bonuses) {
    const { baseAttack, baseHealth } = bonus
    const totalAttack = attacks.get(unit)!

    if (bonus.damageReduction) unit.damageReduction = bonus.damageReduction
    else if (unit.damageReduction) delete unit.damageReduction
    if (bonus.tags.size || unit.auraTags?.length) {
      const native = unit.intrinsicTags ?? battleCards(state).get(unit.cardId)!.tags

      unit.tags = unit.tags.filter(tag => !unit.auraTags?.includes(tag) || native.includes(tag) || unit.permanentTags?.includes(tag))
      unit.auraTags = [...bonus.tags]
      for (const tag of bonus.tags) if (!unit.tags.includes(tag)) unit.tags.push(tag)
    }
    if (bonus.maxHealth !== unit.maxHealth || unit.derivedHealth) {
      unit.maxHealth = bonus.maxHealth
      setUnitHealth(unit, bonus.currentHealth)
      unit.derivedHealth = unit.maxHealth - baseHealth
    }
    if (totalAttack !== unit.attack || unit.derivedAttack) {
      unit.attack = totalAttack
      unit.derivedAttack = totalAttack - baseAttack
    }
  }
}
