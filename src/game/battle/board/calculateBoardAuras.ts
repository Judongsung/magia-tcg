import { BATTLE_VALUE } from '../../../constants/battle/values.ts'
import { valueAdjustment } from '../values.ts'
import { unitDamageTaken } from './unitHealth.ts'
import { activePositionBonuses, inFormation, adjacentAllies, isAdjacentTarget } from './positions.ts'
import { AURA_ATTACK_SOURCE, AURA_TYPE, EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { opponent } from '../players.ts'
import { COMBAT_TAGS, PLAYER_INDICES } from '../../../constants/battle/rules.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { findHero } from '../../../data/heroes/index.ts'
import type { CardDefinition } from '../../cards/definition.ts'
import { conditionsMet, matchesUnit } from '../resolution/conditions.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../types.ts'

function auraTargets(state: BattleState, owner: PlayerIndex, aura: NonNullable<CardDefinition['auras']>[number],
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

export function calculateBoardAuras(state: BattleState) {
  const bonuses = new Map<BattleUnit, { attack: number; health: number; damageReduction: number; tags: Set<string>; maxHealth: number; currentHealth: number }>()
  const copies = new Map<BattleUnit, BattleUnit>()
  const attackSources = new Map<BattleUnit, BattleUnit[]>()
  const duels: { target: BattleUnit; enemy: BattleUnit; attack: number; health: number }[] = []
  const catalog = battleCards(state)

  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    const friendly = player.board.filter(unit => unit !== null)
    const enemies = state.players[opponent(owner)].board.filter(unit => unit !== null)
    const projectTags = player.project ? catalog.get(player.project.cardId)?.project?.grantTagsToFriendlyUnits ?? [] : []
    const immune = new Set<BattleUnit>()
    const active: { aura: NonNullable<CardDefinition['auras']>[number]; targets: BattleUnit[]; source?: BattleUnit }[] = []

    // Resolve immunity first so the result is independent of aura order and the previous refresh.
    function collect(auras: CardDefinition['auras'], source?: BattleUnit) {
      for (const aura of auras ?? []) {
        const targets = auraTargets(state, owner, aura, friendly, source)

        if (aura.type === AURA_TYPE.GRANT_TAG && aura.tag === COMBAT_TAGS.IMMUNE) {
          for (const unit of targets) immune.add(unit)
        } else active.push({ aura, targets, source })
      }
    }

    collect(findHero(player.heroId)?.power.passive?.auras)
    for (const unit of friendly) {
      if (!unit.suppressIntrinsicAuras) collect(catalog.get(unit.cardId)!.auras, unit)
    }

    for (const unit of friendly) {
      const tags = unit.intrinsicTags ?? catalog.get(unit.cardId)!.tags
      const nativeImmune = unit.tags.includes(COMBAT_TAGS.IMMUNE) && (!unit.auraTags?.includes(COMBAT_TAGS.IMMUNE)
        || tags.includes(COMBAT_TAGS.IMMUNE) || unit.permanentTags?.includes(COMBAT_TAGS.IMMUNE))
      const equipment = (unit.equipment ?? []).map(entry => catalog.get(entry.cardId)!.equip!)
      const positions = activePositionBonuses(state, owner, unit)
      const grantsImmunity = immune.has(unit) || projectTags.includes(COMBAT_TAGS.IMMUNE)
        || equipment.some(equip => equip.grantTags?.includes(COMBAT_TAGS.IMMUNE)) || positions.some(bonus => bonus.tag === COMBAT_TAGS.IMMUNE)
      const bonus = { attack: 0, health: 0, damageReduction: 0, tags: new Set<string>(), maxHealth: unit.maxHealth, currentHealth: unit.maxHealth - unitDamageTaken(unit) }

      bonuses.set(unit, bonus)
      for (const buff of unit.temporaryBuffs ?? []) {
        bonus.attack += buff.attack
        bonus.health += buff.health
      }
      if (grantsImmunity) bonus.tags.add(COMBAT_TAGS.IMMUNE)
      if (nativeImmune || grantsImmunity) immune.add(unit)

      const options = { tags, immune: immune.has(unit) }

      bonus.attack += valueAdjustment(state, owner, BATTLE_VALUE.UNIT_ATTACK, options)
      bonus.health += valueAdjustment(state, owner, BATTLE_VALUE.UNIT_HEALTH, options)
      if (options.immune) continue

      for (const equip of equipment) {
        bonus.attack += equip.attack ?? 0
        bonus.health += equip.health ?? 0
        for (const tag of equip.grantTags ?? []) bonus.tags.add(tag)
      }
      for (const tag of projectTags) bonus.tags.add(tag)
      for (const position of positions) {
        bonus.attack += position.attack ?? 0
        if (position.tag) bonus.tags.add(position.tag)
      }
    }

    for (const { aura, targets, source } of active) {
      for (const unit of targets) {
        if (immune.has(unit) && aura.includeImmune !== true) continue
        const bonus = bonuses.get(unit)!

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
          duels.push({ target: unit, enemy: enemies[0], attack: aura.attackScale ?? 0, health: aura.healthScale ?? 0 })
        }
      }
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
    let attack = from ? attackOf(from) : unit.attack - (unit.derivedAttack ?? 0) + bonuses.get(unit)!.attack

    for (const source of attackSources.get(unit) ?? []) attack += attackOf(source)
    attack = Math.max(0, attack)
    attacks.set(unit, attack)
    resolvingAttack.delete(unit)

    return attack
  }

  if (duels.length) {
    const enemyAttacks = duels.map(({ enemy }) => attackOf(enemy))

    duels.forEach(({ target, attack, health }, index) => {
      const bonus = bonuses.get(target)!
      const enemyAttack = enemyAttacks[index]!

      bonus.health += enemyAttack * health
      bonus.attack += enemyAttack * attack
    })
    attacks.clear()
  }

  for (const [unit, bonus] of bonuses) {
    attackOf(unit)
    if (bonus.health || unit.derivedHealth) {
      const baseHealth = unit.maxHealth - (unit.derivedHealth ?? 0)

      bonus.maxHealth = Math.max(1, baseHealth + bonus.health)
      bonus.currentHealth = Math.max(0, bonus.maxHealth - unitDamageTaken(unit))
    }
  }

  return { attacks, bonuses }
}
