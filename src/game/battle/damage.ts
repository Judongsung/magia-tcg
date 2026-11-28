import { COMBAT_TAGS, HERO_TARGET } from '../../constants/battle.ts'
import { HEART, MECHANICS, STATUS } from '../../constants/battleMechanics.ts'
import { STAT } from '../../constants/battleStats.ts'
import { EFFECT_TARGET, TRIGGER } from '../../constants/effects.ts'
import { inFormation } from './auras.ts'
import { addStat } from './conditions.ts'
import { boardUnit } from './effects/targets.ts'
import { opponent } from './setup.ts'
import { cardSubject, heroSubject, historySubject, recordBattleEvent } from './history.ts'
import type { BattleLogSubject, BattleState, BattleUnit, PlayerIndex } from './types.ts'

export function healHero(state: BattleState, owner: PlayerIndex, amount: number, source?: BattleLogSubject) {
  const player = state.players[owner]
  const healed = Math.min(player.maxHealth - player.health, amount)

  if (healed > 0) recordBattleEvent(state, owner, { kind: 'heroHeal', amount: healed }, { source, targets: [heroSubject(state, owner)] })
  player.health += healed
  addStat(player, STAT.HERO_HEALING, healed)

  return healed
}

export function loseTag(unit: BattleUnit, tag: string) {
  unit.tags = unit.tags.filter(candidate => candidate !== tag)
  if (unit.permanentTags) unit.permanentTags = unit.permanentTags.filter(candidate => candidate !== tag)
}

export function damageHero(state: BattleState, owner: PlayerIndex, amount: number, poison = false, source?: BattleLogSubject) {
  const player = state.players[owner]
  const actual = Math.min(amount, player.health)

  if (actual > 0) {
    player.health -= actual
    recordBattleEvent(state, owner, { kind: 'heroDamage', amount: actual, lethal: player.health === 0, poison },
      { source, targets: [heroSubject(state, owner)] })
  }

  return actual
}

export function dealDamage(state: BattleState, owner: PlayerIndex, sourceId: number, target: string | number,
  amount: number, kind: 'effect' | 'combat' | typeof STATUS.POISON = 'effect', spread = true): number {
  if (amount <= 0) return 0

  const source = historySubject(state, owner, sourceId)

  if (target === HERO_TARGET || target === EFFECT_TARGET.FRIENDLY_HERO) {
    const side = target === HERO_TARGET ? opponent(owner) : owner

    return damageHero(state, side, amount, kind === STATUS.POISON, source)
  }

  const unit = boardUnit(state, target)

  if (!unit || unit.health <= 0) return 0

  const side = state.players[owner].board.includes(unit) ? owner : opponent(owner)
  const board = state.players[side].board
  const details = { source, targets: [cardSubject(side, unit)] }

  if (spread && unit.links?.length && !unit.tags.includes(COMBAT_TAGS.SHIELD)) {
    const allies = board.filter(ally => ally && ally.health > 0 && unit.links!.includes(ally.instanceId)).slice(0, amount)
    const remaining = amount - allies.length

    if (allies.length && remaining < unit.health) {
      let dealt = 0

      recordBattleEvent(state, side, { kind: 'linkSpread' }, { source: cardSubject(side, unit), targets: allies.map(ally => cardSubject(side, ally!)) })
      for (const ally of allies) dealt += dealDamage(state, owner, sourceId, ally!.instanceId, 1, kind, false)

      return dealt + dealDamage(state, owner, sourceId, target, remaining, kind, false)
    }
  }
  if (kind !== 'combat' && unit.tags.includes(COMBAT_TAGS.IMMUNE)) return 0
  if (unit.tags.includes(COMBAT_TAGS.SHIELD)) {
    loseTag(unit, COMBAT_TAGS.SHIELD)
    recordBattleEvent(state, side, { kind: 'shield', amount }, details)

    return 0
  }

  const protectedByAnchor = board.some((ally, index) => ally?.cardId === HEART.ANCHOR
    && Math.abs(index - board.indexOf(unit)) === 1 && inFormation(state, side, ally))
  const reduction = protectedByAnchor ? MECHANICS.anchorReduction : 0
  const dealt = Math.min(unit.health, Math.max(0, amount - reduction))

  if (dealt === 0) return 0

  unit.health -= dealt
  recordBattleEvent(state, side, { kind: 'unitDamage', instanceId: unit.instanceId, cardId: unit.cardId, amount: dealt, poison: kind === STATUS.POISON }, details)
  unit.lastDamagedBy = { owner, instanceId: sourceId }
  state.events.push({ kind: 'trigger', owner: side, source: unit, trigger: TRIGGER.TAKE_DAMAGE, context: { eventSourceId: sourceId } })
  if (kind === STATUS.POISON && unit.statuses?.[STATUS.LIFESTEAL]) {
    const status = unit.statuses[STATUS.LIFESTEAL]

    healHero(state, status.applier, dealt, historySubject(state, status.applier, status.sourceId))
  }

  return dealt
}
