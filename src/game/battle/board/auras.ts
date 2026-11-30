import { EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { opponent } from '../players.ts'
import { boardPosition } from './board.ts'
import { COMBAT_TAGS, PLAYER_INDICES } from '../../../constants/battle/rules.ts'
import { HEART, MECHANICS } from '../../../constants/battle/mechanics.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { conditionsMet, matchesUnit } from '../resolution/conditions.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../types.ts'

const AURA_TYPE = {
  STAT: 'stat',
  GRANT_TAG: 'grantTag',
  SET_ATTACK_FROM_SOURCE: 'setAttackFromSource',
  STAT_FROM_SOLE_ENEMY_ATTACK: 'statFromSoleEnemyAttack',
} as const

export function designatedSlot(state: BattleState, owner: PlayerIndex, cardId: string) {
  const number = cardsById.get(cardId)?.engineerHeartSlot

  if (number === undefined) return undefined

  return owner === 0 ? number - 1 : state.players[owner].board.length - number
}

export function inFormation(state: BattleState, owner: PlayerIndex, unit: BattleUnit) {
  return designatedSlot(state, owner, unit.cardId) === state.players[owner].board.indexOf(unit)
}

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

export function refreshAuras(state: BattleState) {
  const bonuses = new Map<BattleUnit, { attack: number; health: number; tags: Set<string> }>()
  const copies = new Map<BattleUnit, BattleUnit>()
  const duels: { target: BattleUnit; enemy: BattleUnit; attack: number; health: number }[] = []

  for (const player of state.players) {
    for (const unit of player.board) {
      if (!unit) continue

      const bonus = { attack: 0, health: 0, tags: new Set<string>() }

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

    for (const source of friendly) {
      const card = cardsById.get(source.cardId)!

      for (const aura of source.suppressIntrinsicAuras ? [] : card.auras ?? []) {
        if (!conditionsMet(state, owner, aura.conditions)) continue

        const targets = aura.target === EFFECT_TARGET.SELF ? [source] : friendly.filter(unit =>
          unit !== source && !unit.tags.includes(COMBAT_TAGS.IMMUNE))

        for (const unit of targets.filter(target => matchesUnit(target, aura.filter))) {
          const bonus = bonuses.get(unit)!

          if (aura.type === AURA_TYPE.STAT) {
            bonus.attack += aura.attack ?? 0
            bonus.health += aura.health ?? 0
          }
          if (aura.type === AURA_TYPE.GRANT_TAG) bonus.tags.add(aura.tag!)
          if (aura.type === AURA_TYPE.SET_ATTACK_FROM_SOURCE) copies.set(unit, source)
          if (aura.type === AURA_TYPE.STAT_FROM_SOLE_ENEMY_ATTACK && enemies.length === 1) {
            duels.push({ target: unit, enemy: enemies[0], attack: aura.attackScale ?? 0, health: aura.healthScale ?? 0 })
          }
        }
      }
      if (!inFormation(state, owner, source)) continue

      for (const unit of friendly) {
        const bonus = bonuses.get(unit)!
        const number = cardsById.get(unit.cardId)?.engineerHeartSlot
        const position = player.board.indexOf(unit)
        const controllerNumber = boardPosition(owner, position, player.board.length)

        if (source.cardId === HEART.NEON && unit.tags.includes(HEART.TAG) && controllerNumber >= card.engineerHeartSlot!) {
          bonus.attack += MECHANICS.NEON_ATTACK
        }
        if (source.cardId === HEART.ROSE && number === controllerNumber) {
          bonus.attack += MECHANICS.ROSE_BUFF
          bonus.health += MECHANICS.ROSE_BUFF
        }
      }

      const own = bonuses.get(source)!

      if (card.id === HEART.SPARK) {
        own.attack += MECHANICS.SPARK_ATTACK
        own.tags.add(COMBAT_TAGS.RUSH)
      }
      if (card.id === HEART.ANCHOR) own.tags.add(COMBAT_TAGS.TAUNT)
    }
  }

  const attacks = new Map<BattleUnit, number>()
  function attackOf(unit: BattleUnit, path = new Set<BattleUnit>()): number {
    if (path.has(unit)) throw new Error(`Attack-copy aura cycle at ${unit.cardId}`)

    const from = copies.get(unit)
    const attack = from ? attackOf(from, path.add(unit)) : unit.attack - (unit.derivedAttack ?? 0) + bonuses.get(unit)!.attack

    return Math.max(0, attack)
  }

  for (const unit of bonuses.keys()) attacks.set(unit, attackOf(unit))
  for (const { target, enemy, attack, health } of duels) {
    const bonus = bonuses.get(target)!
    const enemyAttack = attacks.get(enemy)!

    bonus.health += enemyAttack * health
    bonus.attack += enemyAttack * attack
  }

  for (const [unit, bonus] of bonuses) {
    const baseAttack = unit.attack - (unit.derivedAttack ?? 0)
    const damage = unit.maxHealth - unit.health
    const baseHealth = unit.maxHealth - (unit.derivedHealth ?? 0)
    const totalAttack = copies.has(unit) ? attacks.get(unit)! : Math.max(0, baseAttack + bonus.attack)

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
