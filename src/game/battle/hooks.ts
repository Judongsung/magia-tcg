import { findHero } from '../../data/heroes/index.ts'
import { heroPowerInstanceId, opponent } from './players.ts'
import { RESOLUTION_STEP } from '../../constants/battle/events.ts'
import { PLAYER_INDICES } from '../../constants/battle/rules.ts'
import { BATTLE_HOOK, BOARD_EVENTS, boardEventFor } from '../../constants/battle/hooks.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { CARD_ZONE, EFFECT_TARGET, TRIGGER } from '../../constants/cards/effects.ts'
import { battleCards } from './cardCatalog.ts'
import type { CardEffect } from '../cards/definition.ts'
import { inFormation, unitAtSlot } from './board/positions.ts'
import { conditionsMet, matchesUnit } from './resolution/conditions.ts'
import { queueTrigger } from './resolution/events.ts'
import type { BattleCard, BattleState, BattleUnit, PlayerIndex, TriggerStep } from './types.ts'

type Timing = typeof BATTLE_HOOK[keyof typeof BATTLE_HOOK]
interface Registration {
  owner: PlayerIndex
  slot: number
  source: BattleCard
}

export type BattleHooks = Partial<Record<Timing, Registration[]>>

function register(state: BattleState, hooks: BattleHooks, owner: PlayerIndex, slot: number, entry: BattleCard & Pick<BattleUnit, 'suppressIntrinsicAuras'>) {
  const card = battleCards(state).get(entry.cardId)!
  const timings: Timing[] = []

  if (card.valueModifiers?.length && !entry.suppressIntrinsicAuras) timings.push(BATTLE_HOOK.VALUE)
  if (card.costModifiers?.length) timings.push(BATTLE_HOOK.COST)
  if (card.type === CARD_TYPES.UNIT) {
    if (card.deathReplacement === CARD_ZONE.EXILE) timings.push(BATTLE_HOOK.DEATH_DESTINATION)
    for (const event of BOARD_EVENTS) {
      if (card.effects.some(effect => effect.activeZone !== CARD_ZONE.HAND && boardEventFor(effect.trigger) === event)) timings.push(event)
    }
  }
  subscribe(hooks, owner, slot, entry, timings)
}

function subscribe(hooks: BattleHooks, owner: PlayerIndex, slot: number, entry: BattleCard, timings: Timing[]) {
  for (const timing of timings) {
    const subscribers = hooks[timing] ??= []
    const registration = { owner, slot, source: { instanceId: entry.instanceId, cardId: entry.cardId } }
    const next = subscribers.findIndex(sub => sub.owner > owner || (sub.owner === owner && sub.slot > slot))

    if (next < 0) subscribers.push(registration)
    else subscribers.splice(next, 0, registration)
  }
}

const HERO_SLOT = -1

function heroPassive(heroId: string) {
  return findHero(heroId)?.power.passive
}

export function registerHeroPower(hooks: BattleHooks, owner: PlayerIndex, heroId: string) {
  const passive = heroPassive(heroId)

  if (!passive) return

  const timings: Timing[] = BOARD_EVENTS.filter(event => passive.effects.some(effect => boardEventFor(effect.trigger) === event))

  if (passive.valueModifiers?.length) timings.push(BATTLE_HOOK.VALUE)
  if (passive.costModifiers?.length) timings.push(BATTLE_HOOK.COST)
  if (passive.preventHeroAttackWhile) timings.push(BATTLE_HOOK.HERO_ATTACK_TARGET)
  if (passive.preventFirstDamageEachEnemyTurn) timings.push(BATTLE_HOOK.HERO_DAMAGE)
  subscribe(hooks, owner, HERO_SLOT, { cardId: heroId, instanceId: heroPowerInstanceId(owner) }, timings)
}

function sourceCostModifiers(state: BattleState, registration: Registration) {
  const { source, slot } = registration

  return slot === HERO_SLOT ? heroPassive(source.cardId)?.costModifiers : battleCards(state).get(source.cardId)?.costModifiers
}

// Older battle snapshots contain the active cards but no subscriptions.
function hooksFor(state: BattleState): BattleHooks {
  if (state.hooks && !Object.hasOwn(state.hooks, TRIGGER.FRIENDLY_SPELL_PLAYED)) return state.hooks

  const hooks: BattleHooks = {}

  for (const owner of PLAYER_INDICES) {
    const { board, project } = state.players[owner]

    registerHeroPower(hooks, owner, state.players[owner].heroId)
    board.forEach((unit, slot) => {
      if (!unit) return

      register(state, hooks, owner, slot, unit)
      for (const equipment of unit.equipment ?? []) register(state, hooks, owner, slot, equipment)
    })
    if (project) register(state, hooks, owner, board.length, project)
  }
  state.hooks = hooks

  return hooks
}

export function deactivateAbilities(state: BattleState, instanceId: number) {
  for (const subscribers of Object.values(hooksFor(state))) {
    const index = subscribers.findIndex(sub => sub.source.instanceId === instanceId)

    if (index >= 0) subscribers.splice(index, 1)
  }
}

export function updateBoardHookSlots(state: BattleState, owner: PlayerIndex) {
  const slots = new Map<number, number>()

  state.players[owner].board.forEach((unit, slot) => {
    if (!unit) return
    slots.set(unit.instanceId, slot)
    for (const item of unit.equipment ?? []) slots.set(item.instanceId, slot)
  })
  for (const subscribers of Object.values(hooksFor(state))) {
    for (const sub of subscribers) {
      if (sub.owner === owner) sub.slot = slots.get(sub.source.instanceId) ?? sub.slot
    }
    subscribers.sort((a, b) => a.owner - b.owner || a.slot - b.slot)
  }
}

export function activateAbilities(state: BattleState, owner: PlayerIndex, slot: number, source: BattleCard) {
  deactivateAbilities(state, source.instanceId)
  register(state, hooksFor(state), owner, slot, source)
}

export function valueSources(state: BattleState) {
  return hooksFor(state)[BATTLE_HOOK.VALUE]
}

export function sourceValueModifiers(state: BattleState, { source, slot }: Registration) {
  return slot === HERO_SLOT ? heroPassive(source.cardId)?.valueModifiers : battleCards(state).get(source.cardId)?.valueModifiers
}

export function* activeCostModifiers(state: BattleState) {
  yield* state.costModifiers ?? []

  for (const registration of hooksFor(state)[BATTLE_HOOK.COST] ?? []) {
    for (const modifier of sourceCostModifiers(state, registration) ?? []) {
      yield { owner: registration.owner, modifier }
    }
  }
}

export function heroCanBeAttacked(state: BattleState, owner: PlayerIndex) {
  const protections = hooksFor(state)[BATTLE_HOOK.HERO_ATTACK_TARGET] ?? []

  return !protections.some(({ owner: side, source }) => {
    if (side !== owner) return false

    const conditions = heroPassive(source.cardId)?.preventHeroAttackWhile

    return conditions !== undefined && conditionsMet(state, owner, conditions)
  })
}

export function heroCanPreventDamage(state: BattleState, owner: PlayerIndex) {
  if (state.active === owner || state.players[owner].damagePreventedTurn === state.turn) return false

  const protections = hooksFor(state)[BATTLE_HOOK.HERO_DAMAGE]

  return protections?.some(registration => registration.owner === owner) ?? false
}

export function deathDestination(state: BattleState, instanceId: number) {
  const replacements = hooksFor(state)[BATTLE_HOOK.DEATH_DESTINATION]

  return replacements?.some(sub => sub.source.instanceId === instanceId) ? CARD_ZONE.EXILE : CARD_ZONE.GRAVEYARD
}

export function publishCardPlayed(state: BattleState, owner: PlayerIndex, played: BattleCard) {
  const card = battleCards(state).get(played.cardId)!
  const context = { eventSourceId: played.instanceId }
  const trigger = BATTLE_HOOK.CARD_PLAYED

  state.events.push(...turnReactions(state, owner, trigger, context))
  for (const { owner: side, source, slot } of hooksFor(state)[trigger] ?? []) {
    if (side !== owner || source.instanceId === played.instanceId) continue

    const unit = state.players[owner].board[slot]

    if (slot !== HERO_SLOT && (unit?.instanceId !== source.instanceId || unit.health <= 0)) continue

    const rules = slot === HERO_SLOT ? heroPassive(source.cardId)?.effects : battleCards(state).get(source.cardId)?.effects
    const effects = rules?.filter(rule => {
      const type = rule.trigger === TRIGGER.FRIENDLY_SPELL_PLAYED ? CARD_TYPES.SPELL : rule.playedCardType

      return boardEventFor(rule.trigger) === trigger && (!type || type === card.type)
    }).map(({ trigger: _trigger, ...effect }) => effect)

    if (effects?.some(effect => conditionsMet(state, owner, effect.conditions))) {
      state.events.push({ kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger, context, effects })
    }
  }
}

function turnReactions(state: BattleState, owner: PlayerIndex, trigger: TriggerStep['trigger'], context: TriggerStep['context']) {
  return (state.players[owner].turnReactions ?? []).filter(reaction => reaction.trigger === trigger)
    .map(reaction => ({ ...reaction, context: { ...reaction.context, ...context } }))
}

export function friendlyDeathReactions(state: BattleState, deaths: readonly { owner: PlayerIndex; unit: BattleUnit }[]) {
  const reactions: TriggerStep[] = []
  const trigger = TRIGGER.FRIENDLY_UNIT_DEATH

  for (const owner of [state.active, opponent(state.active)]) {
    const fallen = deaths.filter(death => death.owner === owner)

    if (!fallen.length) continue

    const player = state.players[owner]
    const subscribers = hooksFor(state)[trigger] ?? []

    function collect(source: BattleCard, rules: readonly CardEffect[], zone: typeof CARD_ZONE.HAND | typeof CARD_ZONE.BOARD) {
      const effects = rules.filter(rule => rule.trigger === trigger && (rule.activeZone ?? CARD_ZONE.BOARD) === zone)
        .map(({ trigger: _trigger, ...effect }) => effect)

      if (!effects.length) return

      for (const { unit } of fallen) {
        reactions.push({ kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger, effects, context: { eventSourceId: unit.instanceId } })
      }
    }

    for (const entry of player.hand) collect(entry, battleCards(state).get(entry.cardId)!.effects, CARD_ZONE.HAND)
    for (const sub of subscribers) {
      if (sub.owner !== owner) continue
      if (sub.slot === HERO_SLOT) collect(sub.source, heroPassive(sub.source.cardId)!.effects, CARD_ZONE.BOARD)
      else if ((player.board[sub.slot]?.health ?? 0) > 0) collect(sub.source, battleCards(state).get(sub.source.cardId)!.effects, CARD_ZONE.BOARD)
    }
    if (player.turnReactions?.some(reaction => reaction.trigger === trigger)) {
      const handAtEvent = player.hand.map(entry => entry.instanceId)

      for (const { unit } of fallen) reactions.push(...turnReactions(state, owner, trigger, { handAtEvent, eventSourceId: unit.instanceId }))
    }
  }

  return reactions
}

export function publishFriendlyAttack(state: BattleState, owner: PlayerIndex, attacker: BattleUnit) {
  const trigger = TRIGGER.FRIENDLY_UNIT_ATTACK
  const subscribers = hooksFor(state)[trigger]
  if (!subscribers?.length) return

  const reactions: TriggerStep[] = []
  const player = state.players[owner]
  const board = player.board
  const facing = unitAtSlot(state.players[opponent(owner)].board, board.indexOf(attacker))

  for (const sub of subscribers) {
    if (sub.owner !== owner) continue
    const source = board[sub.slot]
    if (sub.slot !== HERO_SLOT && source?.instanceId !== sub.source.instanceId) continue
    const rules = source ? battleCards(state).get(source.cardId)!.effects : heroPassive(sub.source.cardId)!.effects
    const counter = source ?? player

    for (const [index, effect] of rules.entries()) {
      if (effect.trigger !== trigger || !matchesUnit(state, attacker, effect.eventFilter)) continue
      if (effect.sourceInFormation && (!source || !inFormation(state, owner, source))) continue
      if (effect.target === EFFECT_TARGET.ENEMY_FACING_ATTACKER && !facing) continue
      if (!conditionsMet(state, owner, effect.conditions)) continue
      if (effect.turnLimit) {
        const { count, upgrade } = effect.turnLimit
        const limit = upgrade && conditionsMet(state, owner, upgrade.conditions) ? upgrade.count : count
        const previous = counter.triggerUses?.[index]
        const used = previous?.turn === state.turn ? previous.count : 0

        if (used >= limit) continue
        counter.triggerUses ??= {}
        counter.triggerUses[index] = { turn: state.turn, count: used + 1 }
      }
      reactions.push({ kind: RESOLUTION_STEP.TRIGGER, owner, source: sub.source, trigger, effects: [effect],
        context: { eventSourceId: attacker.instanceId, facingId: facing?.instanceId } })
    }
  }
  state.events.unshift(...reactions)
}

export function publishBoardEvent(state: BattleState, owner: PlayerIndex, event: typeof TRIGGER.TURN_START | typeof TRIGGER.TURN_END) {
  for (const sub of hooksFor(state)[event] ?? []) {
    if (sub.owner !== owner) continue

    if (sub.slot === HERO_SLOT) {
      const effects = heroPassive(sub.source.cardId)?.effects.filter(effect => effect.trigger === event)
        .map(({ trigger: _trigger, ...effect }) => effect)

      if (effects?.length) state.events.push({ kind: RESOLUTION_STEP.TRIGGER, owner, source: sub.source, trigger: event, effects })
      continue
    }

    const unit = state.players[owner].board[sub.slot]
    if (unit?.instanceId !== sub.source.instanceId || unit.health <= 0) continue

    queueTrigger(state, owner, sub.source, event)
  }
}
