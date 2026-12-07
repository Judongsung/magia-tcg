import { BATTLE_VALUE } from '../../../constants/battle/values.ts'
import { statBuffGain, valueAdjustment } from '../values.ts'
import { activePositionBonuses, FORMATION_TARGET_MATCH, inFormation } from './positions.ts'
import { AURA_ATTACK_SOURCE, AURA_TYPE, EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { opponent } from '../players.ts'
import { COMBAT_TAGS, PLAYER_INDICES } from '../../../constants/battle/rules.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { findHero } from '../../../data/heroes/index.ts'
import type { CardDefinition } from '../../cards/definition.ts'
import { conditionsMet, matchesUnit } from '../resolution/conditions.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../types.ts'

export function grantTag(unit: BattleUnit, tag: string) {
  unit.permanentTags ??= []
  if (!unit.permanentTags.includes(tag)) unit.permanentTags.push(tag)
  if (!unit.tags.includes(tag)) unit.tags.push(tag)
}

export function buffUnit(unit: BattleUnit, attack: number, health: number) {
  unit.attack += attack
  unit.maxHealth += health
  unit.health += health
}

export function applyStatBuff(state: BattleState, owner: PlayerIndex, unit: BattleUnit, attack: number, health: number, duration?: number | null) {
  const gain = statBuffGain(state, owner, attack, health)

  if (duration == null) {
    buffUnit(unit, gain.attack, gain.health)
  } else {
    if (!Number.isSafeInteger(duration) || duration <= 0) throw new Error('Invalid stat buff duration')
    unit.temporaryBuffs ??= []
    unit.temporaryBuffs.push({ ...gain, remainingTurns: duration })
  }
}

function auraTargets(state: BattleState, owner: PlayerIndex, aura: NonNullable<CardDefinition['auras']>[number],
  friendly: BattleUnit[], source?: BattleUnit) {
  if (!conditionsMet(state, owner, aura.conditions)) return []
  if (aura.target === EFFECT_TARGET.SELF) return source && matchesUnit(source, aura.filter) ? [source] : []

  return friendly.filter(unit => unit !== source && !unit.tags.includes(COMBAT_TAGS.IMMUNE) && matchesUnit(unit, aura.filter))
}

export function refreshAuras(state: BattleState) {
  const bonuses = new Map<BattleUnit, { attack: number; health: number; tags: Set<string> }>()
  const copies = new Map<BattleUnit, BattleUnit>()
  const attackSources = new Map<BattleUnit, BattleUnit[]>()
  const duels: { target: BattleUnit; enemy: BattleUnit; attack: number; health: number }[] = []

  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]

    for (const unit of player.board) {
      if (!unit) continue

      const options = { tags: unit.intrinsicTags ?? cardsById.get(unit.cardId)!.tags }
      const attack = valueAdjustment(state, owner, BATTLE_VALUE.UNIT_ATTACK, options)
      const health = valueAdjustment(state, owner, BATTLE_VALUE.UNIT_HEALTH, options)
      const bonus = { attack, health, tags: new Set<string>() }

      for (const buff of unit.temporaryBuffs ?? []) {
        bonus.attack += buff.attack
        bonus.health += buff.health
      }
      for (const entry of unit.equipment ?? []) {
        const equip = cardsById.get(entry.cardId)!.equip!

        bonus.attack += equip.attack ?? 0
        bonus.health += equip.health ?? 0
        for (const tag of equip.grantTags ?? []) bonus.tags.add(tag)
      }
      if (player.project) {
        for (const tag of cardsById.get(player.project.cardId)?.project?.grantTagsToFriendlyUnits ?? []) bonus.tags.add(tag)
      }
      bonuses.set(unit, bonus)
    }
  }

  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    const friendly = player.board.filter(unit => unit !== null)
    const enemies = state.players[opponent(owner)].board.filter(unit => unit !== null)

    for (const aura of findHero(player.heroId)?.power.passive?.auras ?? []) {
      for (const unit of auraTargets(state, owner, aura, friendly)) bonuses.get(unit)!.tags.add(aura.tag)
    }
    for (const source of friendly) {
      const card = cardsById.get(source.cardId)!

      for (const aura of source.suppressIntrinsicAuras ? [] : card.auras ?? []) {
        for (const unit of auraTargets(state, owner, aura, friendly, source)) {
          const bonus = bonuses.get(unit)!

          if (aura.type === AURA_TYPE.STAT) {
            bonus.attack += aura.attack ?? 0
            bonus.health += aura.health ?? 0
            if (aura.attackFrom === AURA_ATTACK_SOURCE) {
              const sources = attackSources.get(unit) ?? []

              sources.push(source)
              attackSources.set(unit, sources)
            }
          }
          if (aura.type === AURA_TYPE.GRANT_TAG) bonus.tags.add(aura.tag!)
          if (aura.type === AURA_TYPE.SET_ATTACK_FROM_SOURCE) copies.set(unit, source)
          if (aura.type === AURA_TYPE.STAT_FROM_SOLE_ENEMY_ATTACK && enemies.length === 1) {
            duels.push({ target: unit, enemy: enemies[0], attack: aura.attackScale ?? 0, health: aura.healthScale ?? 0 })
          }
        }
      }
      const own = bonuses.get(source)!

      for (const bonus of activePositionBonuses(state, owner, source)) {
        own.attack += bonus.attack ?? 0
        if (bonus.tag) own.tags.add(bonus.tag)
      }
      if (!card.formationBonuses?.length || !inFormation(state, owner, source)) continue

      for (const formationBonus of card.formationBonuses) {
        const matchesTarget = FORMATION_TARGET_MATCH[formationBonus.target]

        for (const unit of friendly) {
          if (!matchesTarget(state, owner, unit, source) || !matchesUnit(unit, formationBonus.filter)) continue

          const bonus = bonuses.get(unit)!

          bonus.attack += formationBonus.attack ?? 0
          bonus.health += formationBonus.health ?? 0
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
    const baseAttack = unit.attack - (unit.derivedAttack ?? 0)
    const damage = unit.maxHealth - unit.health
    const baseHealth = unit.maxHealth - (unit.derivedHealth ?? 0)
    const totalAttack = attackOf(unit)

    if (bonus.tags.size || unit.auraTags?.length) {
      const native = unit.intrinsicTags ?? cardsById.get(unit.cardId)!.tags

      unit.tags = unit.tags.filter(tag => !unit.auraTags?.includes(tag) || native.includes(tag) || unit.permanentTags?.includes(tag))
      unit.auraTags = [...bonus.tags]
      for (const tag of bonus.tags) if (!unit.tags.includes(tag)) unit.tags.push(tag)
    }
    if (bonus.health || unit.derivedHealth) {
      unit.maxHealth = Math.max(1, baseHealth + bonus.health)
      unit.health = Math.max(0, unit.maxHealth - damage)
      unit.derivedHealth = unit.maxHealth - baseHealth
    }
    if (totalAttack !== unit.attack || unit.derivedAttack) {
      unit.attack = totalAttack
      unit.derivedAttack = totalAttack - baseAttack
    }
  }
}
