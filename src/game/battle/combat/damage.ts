import { setUnitHealth } from '../board/unitHealth.ts'
import { effectDamage } from '../values.ts'
import { boardUnit, activePositionBonuses } from '../board/positions.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { heroPowerInstanceId, opponent } from '../players.ts'
import { BATTLE_EVENT, RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { COMBAT_TAGS, HERO_TARGET } from '../../../constants/battle/rules.ts'
import { STATUS, DAMAGE_KIND } from '../../../constants/battle/mechanics.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { EFFECT_TARGET, TARGET_PREFIX, TRIGGER } from '../../../constants/cards/effects.ts'
import { addStat } from '../resolution/conditions.ts'
import type { EffectContext } from '../effects/types.ts'
import { cardSubject, heroSubject, historySubject, recordBattleEvent } from '../history.ts'
import { heroCanPreventDamage } from '../hooks.ts'
import type { BattleLogSubject, BattlePlayer, BattleState, BattleUnit, PlayerIndex } from '../types.ts'

export function healHero(state: BattleState, owner: PlayerIndex, amount: number, source?: BattleLogSubject) {
  const player = state.players[owner]
  const healed = Math.min(player.maxHealth - player.health, amount)

  if (healed > 0) recordBattleEvent(state, owner, { kind: BATTLE_EVENT.HERO_HEAL, amount: healed }, { source, targets: [heroSubject(state, owner)] })
  player.health += healed
  addStat(player, STAT.HERO_HEALING, healed)

  return healed
}

export function loseTag(unit: BattleUnit, tag: string, { keepAura = false } = {}) {
  if (!keepAura || !unit.auraTags?.includes(tag)) unit.tags = unit.tags.filter(candidate => candidate !== tag)
  if (unit.permanentTags) unit.permanentTags = unit.permanentTags.filter(candidate => candidate !== tag)
}

export function preventHeroDamage(state: BattleState, owner: PlayerIndex, amount: number) {
  const player = state.players[owner]

  if (amount <= 0 || player.health <= 0 || !heroCanPreventDamage(state, owner)) return false

  player.damagePreventedTurn = state.turn
  recordBattleEvent(state, owner, { kind: BATTLE_EVENT.HERO_DAMAGE_PREVENTED, amount }, {
    source: historySubject(state, owner, heroPowerInstanceId(owner)),
    targets: [heroSubject(state, owner)],
  })

  return true
}

export function loseHeroHealth(player: BattlePlayer, amount: number) {
  const actual = Math.min(amount, player.health)

  if (actual <= 0) return actual

  player.health -= actual
  addStat(player, STAT.HERO_DAMAGE_TAKEN, actual)

  return actual
}

export function damageHero(state: BattleState, owner: PlayerIndex, amount: number, poison = false,
  source?: BattleLogSubject, applier = source?.owner) {
  const player = state.players[owner]

  if (preventHeroDamage(state, owner, amount)) return 0

  const actual = loseHeroHealth(player, amount)

  if (actual > 0) {
    if (applier === owner) addStat(player, STAT.HERO_SELF_DAMAGE_TAKEN, actual)
    else if (applier !== undefined) addStat(state.players[applier], STAT.ENEMY_DAMAGE_DEALT, actual)
    recordBattleEvent(state, owner, { kind: BATTLE_EVENT.HERO_DAMAGE, amount: actual, lethal: player.health === 0, poison },
      { source, targets: [heroSubject(state, owner)] })
  }

  return actual
}

function sourceTags(state: BattleState, sourceId: number, cardId = boardUnit(state, sourceId)?.cardId) {
  return sourceId > 0 && cardId ? battleCards(state).get(cardId)?.tags : undefined
}

export function dealDamage(state: BattleState, owner: PlayerIndex, sourceId: number, target: string | number,
  amount: number, kind: (typeof DAMAGE_KIND)[keyof typeof DAMAGE_KIND] = DAMAGE_KIND.EFFECT, spread = true): number {
  const resolved = kind === DAMAGE_KIND.EFFECT ? effectDamage(state, owner, amount, sourceTags(state, sourceId)) : amount

  return applyDamage(state, owner, sourceId, target, resolved, kind, spread)
}

export function dealCardDamage({ state, owner, source, effect, result }: EffectContext, target: string | number, amount: number) {
  const area = effect.target?.startsWith(TARGET_PREFIX.ALL) ?? false
  const resolved = effectDamage(state, owner, amount, sourceTags(state, source.instanceId, source.cardId))
  const dealt = applyDamage(state, owner, source.instanceId, target, resolved, DAMAGE_KIND.EFFECT, !area, { area })

  if (result) result.damageDealt = (result.damageDealt ?? 0) + dealt

  return dealt
}

export function dealAreaDamage(state: BattleState, owner: PlayerIndex, sourceId: number, target: string | number, amount: number) {
  const resolved = effectDamage(state, owner, amount, sourceTags(state, sourceId))

  return applyDamage(state, owner, sourceId, target, resolved, DAMAGE_KIND.EFFECT, false, { area: true })
}

function damageReduction(state: BattleState, side: PlayerIndex, unit: BattleUnit) {
  const board = state.players[side].board
  const slot = board.indexOf(unit)
  const protections = [board[slot - 1], board[slot + 1]].flatMap(ally =>
    ally ? activePositionBonuses(state, side, ally).map(bonus => bonus.adjacentReduction ?? 0) : [])

  return Math.max(unit.damageReduction ?? 0, ...protections)
}

function splitLinkedDamage(state: BattleState, side: PlayerIndex, recipients: BattleUnit[], amount: number) {
  // Plan the entire hit before applying shields, damage reduction and damage triggers once per unit.
  const shares = recipients.map(unit => ({
    unit, amount: 0, health: unit.health,
    reduction: unit.tags.includes(COMBAT_TAGS.SHIELD) ? Infinity : damageReduction(state, side, unit),
  }))
  let survivors = shares
  let remaining = amount

  while (remaining > 0 && survivors.length) {
    const share = Math.floor(remaining / survivors.length)
    const remainder = remaining % survivors.length
    // Stable sorting preserves board order on ties, including after redistribution.
    const ordered = survivors.toSorted((left, right) => right.health - left.health)

    remaining = 0
    for (const [index, entry] of ordered.entries()) {
      const assigned = entry.amount + share + Number(index < remainder)

      entry.amount = Math.min(assigned, entry.unit.health + entry.reduction)
      entry.health = entry.unit.health - Math.max(0, entry.amount - entry.reduction)
      remaining += assigned - entry.amount
    }
    if (remaining > 0) survivors = survivors.filter(entry => entry.health > 0)
  }

  return shares
}

function applyDamage(state: BattleState, owner: PlayerIndex, sourceId: number, target: string | number,
  amount: number, kind: (typeof DAMAGE_KIND)[keyof typeof DAMAGE_KIND], spread: boolean, options?: { area?: boolean }): number {
  if (amount <= 0) return 0

  const source = historySubject(state, owner, sourceId)

  if (target === HERO_TARGET || target === EFFECT_TARGET.FRIENDLY_HERO) {
    const side = target === HERO_TARGET ? opponent(owner) : owner

    return damageHero(state, side, amount, kind === DAMAGE_KIND.POISON, source, owner)
  }

  const unit = boardUnit(state, target)

  if (!unit || unit.health <= 0) return 0

  const side = state.players[owner].board.includes(unit) ? owner : opponent(owner)
  const board = state.players[side].board
  const details = { source, targets: [cardSubject(side, unit)] }

  if (spread && unit.links?.length && !unit.tags.includes(COMBAT_TAGS.SHIELD)) {
    const linked = unit.links
    const recipients = board.filter((ally): ally is BattleUnit => ally !== null && ally.health > 0
      && (ally === unit || linked.includes(ally.instanceId)))
    const shares = splitLinkedDamage(state, side, recipients, amount)
    const allies = shares.filter(entry => entry.unit !== unit && entry.amount > 0)

    if (allies.length) {
      let dealt = 0

      recordBattleEvent(state, side, { kind: BATTLE_EVENT.LINK_SPREAD }, {
        source: cardSubject(side, unit), targets: allies.map(ally => cardSubject(side, ally.unit)),
      })
      for (const ally of allies) dealt += applyDamage(state, owner, sourceId, ally.unit.instanceId, ally.amount, kind, false, options)

      const targetShare = shares.find(entry => entry.unit === unit)!

      return dealt + applyDamage(state, owner, sourceId, target, targetShare.amount, kind, false, options)
    }
  }

  const impact = options?.area && unit.occupiesWholeBoard ? amount * board.length : amount

  if (unit.tags.includes(COMBAT_TAGS.SHIELD)) {
    loseTag(unit, COMBAT_TAGS.SHIELD)
    recordBattleEvent(state, side, { kind: BATTLE_EVENT.SHIELD, amount: impact }, details)

    return 0
  }

  const reduction = damageReduction(state, side, unit)
  const dealt = Math.min(unit.health, Math.max(0, impact - reduction))

  if (dealt === 0) return 0

  setUnitHealth(unit, unit.health - dealt)
  if (owner !== side) addStat(state.players[owner], STAT.ENEMY_DAMAGE_DEALT, dealt)
  recordBattleEvent(state, side, { kind: BATTLE_EVENT.UNIT_DAMAGE, instanceId: unit.instanceId, cardId: unit.cardId, amount: dealt, poison: kind === DAMAGE_KIND.POISON },
    { ...details, ...(unit.concealedCost !== undefined && { concealedCost: unit.concealedCost }) })
  unit.lastDamagedBy = { owner, instanceId: sourceId, ...(kind === DAMAGE_KIND.COMBAT && unit.health <= 0 && { lethalCombat: true }) }
  state.events.push({ kind: RESOLUTION_STEP.TRIGGER, owner: side, source: unit, trigger: TRIGGER.TAKE_DAMAGE, context: { eventSourceId: sourceId } })
  if (kind === DAMAGE_KIND.POISON && unit.statuses?.[STATUS.LIFESTEAL]) {
    const status = unit.statuses[STATUS.LIFESTEAL]

    healHero(state, status.applier, dealt, historySubject(state, status.applier, status.sourceId))
  }

  return dealt
}
