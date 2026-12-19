import { BATTLE_VALUE, STAT_MODIFIER_KIND as KIND } from '../../../constants/battle/values.ts'
import { valueAdjustment } from '../values.ts'
import { cardStatBonus, effectSource, permanentStats } from './statModifiers.ts'
import { unitDamageTaken } from './unitHealth.ts'
import { activePositionBonuses, inFormation, adjacentAllies, isAdjacentTarget } from './positions.ts'
import { AURA_ATTACK_SOURCE, AURA_TYPE, EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { heroPowerInstanceId, opponent } from '../players.ts'
import { PLAYER_INDICES } from '../../../constants/battle/rules.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { findHero } from '../../heroes/registry.ts'
import { equipmentBonus, type CardDefinition } from '../../cards/definition.ts'
import { conditionsMet, matchesUnit } from '../resolution/conditions.ts'
import type { BattleState, BattleUnit, EffectSource, PlayerIndex, StatModifier } from '../types.ts'

export function auraTargets(state: BattleState, owner: PlayerIndex, aura: NonNullable<CardDefinition['auras']>[number],
  friendly: BattleUnit[], source?: BattleUnit) {
  if (!conditionsMet(state, owner, aura.conditions)) return []
  if (aura.sourceInFormation && (!source || !inFormation(state, owner, source))) return []

  const matches = (unit: BattleUnit) => matchesUnit(state, unit, aura.filter)

  if (aura.target === EFFECT_TARGET.SELF) return source && matches(source) ? [source] : []
  if (isAdjacentTarget(aura.target)) {
    return source ? adjacentAllies(state, owner, source.instanceId, aura.target).filter(matches) : []
  }
  if (aura.target === EFFECT_TARGET.ALLIES_IN_FORMATION) return friendly.filter(unit => inFormation(state, owner, unit) && matches(unit))
  if (aura.target === EFFECT_TARGET.FRIENDLY_UNITS) return friendly.filter(matches)

  return friendly.filter(unit => unit !== source && matches(unit))
}

export type StatContribution = StatModifier & { kind: typeof KIND[keyof typeof KIND] }
type Inspector = { unit: BattleUnit; add: (kind: StatContribution['kind'], source: EffectSource | undefined, attack: number, health: number) => void }

export function calculateBoardAuras(state: BattleState, inspector?: Inspector) {
  const bonuses = new Map<BattleUnit, { baseAttack: number; baseHealth: number; attack: number; health: number; damageReduction: number; tags: Set<string>; maxHealth: number; currentHealth: number }>()
  const copies = new Map<BattleUnit, BattleUnit>()
  const attackSources = new Map<BattleUnit, BattleUnit[]>()
  const duels: { target: BattleUnit; enemy: BattleUnit; attack: number; health: number; source?: EffectSource }[] = []
  const catalog = battleCards(state)
  // Record dynamic auras only when inspecting a unit, after attack dependencies are resolved.
  const details: ((attacks: Map<BattleUnit, number>) => void)[] | undefined = inspector ? [] : undefined

  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    const friendly = player.board.filter(unit => unit !== null)
    const enemies = state.players[opponent(owner)].board.filter(unit => unit !== null)
    const projectTags = player.project ? catalog.get(player.project.cardId)?.project?.grantTagsToFriendlyUnits ?? [] : []

    for (const unit of friendly) {
      const tags = unit.intrinsicTags ?? catalog.get(unit.cardId)!.tags
      const positions = activePositionBonuses(state, owner, unit)
      const base = permanentStats(unit)
      const bonus = { baseAttack: base.attack, baseHealth: base.health, attack: 0, health: 0,
        damageReduction: 0, tags: new Set<string>(), maxHealth: base.health, currentHealth: base.health - unitDamageTaken(unit) }

      bonuses.set(unit, bonus)
      for (const buff of unit.statModifiers ?? []) {
        if (buff.remainingTurns === undefined) continue
        bonus.attack += buff.attack
        bonus.health += buff.health
      }

      const options = { tags, links: unit.links }
      const report = inspector?.unit === unit ? inspector.add : undefined
      bonus.attack += valueAdjustment(state, owner, BATTLE_VALUE.UNIT_ATTACK, report
        ? { ...options, trace: (amount, source) => report(KIND.BATTLE, source, amount, 0) } : options)
      bonus.health += valueAdjustment(state, owner, BATTLE_VALUE.UNIT_HEALTH, report
        ? { ...options, trace: (amount, source) => report(KIND.BATTLE, source, 0, amount) } : options)

      for (const entry of unit.equipment ?? []) {
        const equip = equipmentBonus(catalog.get(entry.cardId)!, cardStatBonus(entry))

        report?.(KIND.EQUIPMENT, effectSource(owner, entry, KIND.EQUIPMENT), equip.attack ?? 0, equip.health ?? 0)
        bonus.attack += equip.attack ?? 0
        bonus.health += equip.health ?? 0
        for (const tag of equip.grantTags ?? []) bonus.tags.add(tag)
      }
      for (const tag of projectTags) bonus.tags.add(tag)
      for (const position of positions) {
        report?.(KIND.POSITION, effectSource(owner, unit, KIND.POSITION), position.attack ?? 0, 0)
        bonus.attack += position.attack ?? 0
        if (position.tag) bonus.tags.add(position.tag)
      }
    }

    function applyAura(aura: NonNullable<CardDefinition['auras']>[number], index: number, source?: BattleUnit) {
      for (const unit of auraTargets(state, owner, aura, friendly, source)) {
        const bonus = bonuses.get(unit)!

        if (inspector?.unit === unit) {
          const origin = effectSource(owner, source ?? { cardId: player.heroId, instanceId: heroPowerInstanceId(owner) }, KIND.AURA + '/' + index)

          if (aura.type === AURA_TYPE.STAT) {
            details?.push(attacks => inspector.add(KIND.AURA, origin, (aura.attack ?? 0)
              + (source && aura.attackFrom === AURA_ATTACK_SOURCE ? attacks.get(source)! : 0), aura.health ?? 0))
          }
          if (source && aura.type === AURA_TYPE.SET_ATTACK_FROM_SOURCE) {
            details?.push(attacks => inspector.add(KIND.COPY, origin, attacks.get(source)!, 0))
          }
        }
        if (aura.type === AURA_TYPE.GRANT_TAG) bonus.tags.add(aura.tag!)
        if (aura.type === AURA_TYPE.DAMAGE_REDUCTION) bonus.damageReduction = Math.max(bonus.damageReduction, aura.reduction ?? 0)
        if (aura.type === AURA_TYPE.STAT) {
          bonus.attack += aura.attack ?? 0
          bonus.health += aura.health ?? 0
          if (source && aura.attackFrom === AURA_ATTACK_SOURCE) {
            const sources = attackSources.get(unit) ?? []

            sources.push(source)
            attackSources.set(unit, sources)
          }
        }
        if (source && aura.type === AURA_TYPE.SET_ATTACK_FROM_SOURCE) copies.set(unit, source)
        if (aura.type === AURA_TYPE.STAT_FROM_SOLE_ENEMY_ATTACK && enemies.length === 1) {
          duels.push({ target: unit, enemy: enemies[0], attack: aura.attackScale ?? 0, health: aura.healthScale ?? 0,
            source: inspector?.unit === unit && source ? effectSource(owner, source, KIND.AURA + '/' + index) : undefined })
        }
      }
    }

    const heroAuras = findHero(player.heroId)?.power.passive?.auras ?? []
    for (let index = 0; index < heroAuras.length; index++) applyAura(heroAuras[index], index)
    for (const unit of friendly) {
      if (unit.suppressIntrinsicAuras) continue
      const auras = catalog.get(unit.cardId)!.auras
      if (!auras) continue
      for (let index = 0; index < auras.length; index++) applyAura(auras[index], index, unit)
    }
  }

  const attacks = new Map<BattleUnit, number>()
  const resolvingAttack = new Set<BattleUnit>()

  function attackOf(unit: BattleUnit): number {
    const cached = attacks.get(unit)

    if (cached !== undefined) return cached
    if (resolvingAttack.has(unit)) throw new Error(`Attack aura cycle at ${unit.cardId}`)

    resolvingAttack.add(unit)
    const from = copies.get(unit)
    const bonus = bonuses.get(unit)!
    let attack = from ? attackOf(from) : bonus.baseAttack + bonus.attack

    for (const source of attackSources.get(unit) ?? []) attack += attackOf(source)
    attack = Math.max(0, attack)
    attacks.set(unit, attack)
    resolvingAttack.delete(unit)

    return attack
  }

  if (duels.length) {
    const enemyAttacks = duels.map(({ enemy }) => attackOf(enemy))

    duels.forEach(({ target, attack, health, source }, index) => {
      const bonus = bonuses.get(target)!
      const enemyAttack = enemyAttacks[index]!

      if (inspector?.unit === target) inspector.add(KIND.AURA, source, enemyAttack * attack, enemyAttack * health)
      bonus.health += enemyAttack * health
      bonus.attack += enemyAttack * attack
    })
    attacks.clear()
  }

  for (const [unit, bonus] of bonuses) {
    attackOf(unit)
    if (bonus.health || unit.derivedHealth) {
      // The aura floor must not undo a lethal permanent health reduction.
      const floor = bonus.baseHealth > 0 ? 1 : 0

      bonus.maxHealth = Math.max(floor, bonus.baseHealth + bonus.health)
      bonus.currentHealth = Math.max(0, bonus.maxHealth - unitDamageTaken(unit))
    }
  }

  details?.forEach(record => record(attacks))

  return { attacks, bonuses }
}
