import type { StatBonus, SummonTransform } from '../../cards/definition.ts'
import type { BattleCard, BattleUnit, EffectSource, PlayerIndex, StatModifier } from '../types.ts'
import { unitDamageTaken, setUnitHealth } from './unitHealth.ts'

export function effectSource(owner: PlayerIndex, source: BattleCard, effectPath: string): EffectSource {
  return { owner, cardId: source.cardId, instanceId: source.instanceId, effectPath,
    ...(source.concealedCost !== undefined && { concealed: true }) }
}

export function addCardStatBonus(card: BattleCard, gain: StatBonus, source?: EffectSource, remainingTurns?: number) {
  if (!gain.attack && !gain.health) return

  card.statModifiers ??= []
  card.statModifiers.push({ ...gain, ...(source && { source }), ...(remainingTurns !== undefined && { remainingTurns }) })
}

function sumPermanent(modifiers: readonly StatModifier[], attack: number, health: number) {
  for (const modifier of modifiers) {
    if (modifier.remainingTurns !== undefined) continue
    attack += modifier.attack
    health += modifier.health
  }

  return { attack, health }
}

export function cardStatBonus(card?: BattleCard) {
  return card?.statModifiers?.length ? sumPermanent(card.statModifiers, 0, 0) : undefined
}

// Units without permanent modifiers need no separate snapshot of their starting stats.
export function permanentStats(unit: BattleUnit) {
  const base = unit.baseStats
  if (!base) return { attack: unit.attack - (unit.derivedAttack ?? 0), health: unit.maxHealth - (unit.derivedHealth ?? 0) }

  return sumPermanent(unit.statModifiers ?? [], base.attack, base.health)
}

export function buffUnit(unit: BattleUnit, attack: number, health: number, source?: EffectSource) {
  if (!attack && !health) return

  const damage = unitDamageTaken(unit)
  unit.baseStats ??= permanentStats(unit)
  addCardStatBonus(unit, { attack, health }, source)

  // Keep the immediate result available to the next effect, before the next aura refresh.
  const stats = permanentStats(unit)
  unit.attack = stats.attack + (unit.derivedAttack ?? 0)
  unit.maxHealth = stats.health + (unit.derivedHealth ?? 0)
  setUnitHealth(unit, unit.maxHealth - damage)
}

// Carry only the axes not overridden by a summon transform. The initial stats already include
// both bonuses and the summon caps, so keep the residual as the unit's unmodified base.
export function inheritStatModifiers(unit: BattleUnit, entry: BattleCard, transform?: SummonTransform, source?: EffectSource) {
  for (const modifier of entry.statModifiers ?? []) {
    addCardStatBonus(unit, {
      attack: transform?.baseAttack === undefined ? modifier.attack : 0,
      health: transform?.baseHealth === undefined ? modifier.health : 0,
    }, modifier.source)
  }
  if (transform?.statBonus) addCardStatBonus(unit, transform.statBonus, source)
  const total = cardStatBonus(unit)

  if (total) unit.baseStats = { attack: unit.attack - total.attack, health: unit.maxHealth - total.health }
}

export function expireStatModifiers(unit: BattleUnit) {
  const modifiers = unit.statModifiers
  if (!modifiers?.some(modifier => modifier.remainingTurns !== undefined)) return false

  const active = modifiers.filter(modifier => modifier.remainingTurns === undefined || --modifier.remainingTurns > 0)
  if (active.length === modifiers.length) return false

  if (active.length) unit.statModifiers = active
  else delete unit.statModifiers

  return true
}
