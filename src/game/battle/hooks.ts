import { findHero } from '../heroes/registry.ts'
import { heroPowerInstanceId, opponent } from './players.ts'
import { RESOLUTION_STEP } from '../../constants/battle/events.ts'
import { PLAYER_INDICES } from '../../constants/battle/rules.ts'
import { BATTLE_HOOK, BOARD_EVENTS, TURN_EVENTS } from '../../constants/battle/hooks.ts'
import { boardEventFor, boardEventsFor } from './boardEvents.ts'
import { CARD_TAG, CARD_TYPES } from '../../constants/cards/definition.ts'
import { CARD_ZONE, TRIGGER } from '../../constants/cards/effects.ts'
import { battleCards } from './cards/cardCatalog.ts'
import type { CardDefinition, CardEffect } from '../cards/definition.ts'
import { boardUnit, unitAtSlot } from './board/positions.ts'
import { conditionsMet, matchesCard, matchesUnit } from './resolution/conditions.ts'
import type { BattleCard, BattleState, BattleUnit, PlayerIndex, TriggerContext, TriggerStep } from './types.ts'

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
    if (card.blocksEnemyExileReturn && !entry.suppressIntrinsicAuras) timings.push(BATTLE_HOOK.EXILE_RETURN)
  }
  for (const event of boardEventsFor(card.type)) {
    if (card.effects.some(effect => effect.activeZone !== CARD_ZONE.HAND && boardEventFor(effect.trigger) === event)) timings.push(event)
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

export function exileReturnBlocked(state: BattleState, owner: PlayerIndex) {
  const blockers = hooksFor(state)[BATTLE_HOOK.EXILE_RETURN]

  return blockers?.some(source => source.owner !== owner) ?? false
}

export function deathDestination(state: BattleState, instanceId: number) {
  if (boardUnit(state, instanceId)?.tags.includes(CARD_TAG.EXILE_ON_DEATH)) return CARD_ZONE.EXILE
  const replacements = hooksFor(state)[BATTLE_HOOK.DEATH_DESTINATION]

  return replacements?.some(sub => sub.source.instanceId === instanceId) ? CARD_ZONE.EXILE : CARD_ZONE.GRAVEYARD
}

type BoardTrigger = typeof BOARD_EVENTS[number]

interface BoardEvent {
  context?: TriggerContext
  playedCard?: CardDefinition
  unit?: BattleUnit
}

function matchesEvent(state: BattleState, rule: CardEffect, trigger: BoardTrigger, event: BoardEvent) {
  if (boardEventFor(rule.trigger) !== trigger) return false
  if (event.playedCard) {
    const type = rule.trigger === TRIGGER.FRIENDLY_SPELL_PLAYED ? CARD_TYPES.SPELL : rule.playedCardType

    return (!type || type === event.playedCard.type) && matchesCard(event.playedCard, rule.eventFilter)
  }

  return !rule.eventFilter || Boolean(event.unit && matchesUnit(state, event.unit, rule.eventFilter))
}

// Capture event facts before the board changes. Resolve live conditions when the queued reaction runs.
function boardReactions(state: BattleState, owner: PlayerIndex, trigger: BoardTrigger, events: BoardEvent[]) {
  const player = state.players[owner]
  const reactions: TriggerStep[] = []
  const catalog = battleCards(state)

  function collect(source: BattleCard, rules: readonly CardEffect[], zone: typeof CARD_ZONE.BOARD | typeof CARD_ZONE.HAND, hostId?: number) {
    for (const event of events) {
      if (trigger === TRIGGER.FRIENDLY_CARD_PLAYED && event.context?.eventSourceId === source.instanceId) continue

      const candidates = rules.flatMap((rule, index) =>
        (rule.activeZone ?? CARD_ZONE.BOARD) === zone && matchesEvent(state, rule, trigger, event) ? [{ rule, index }] : [])

      if (candidates.length) {
        const context = hostId === undefined ? event.context : { ...event.context, hostId }

        reactions.push({ kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger, context, candidates })
      }
    }
  }

  if (trigger === TRIGGER.FRIENDLY_UNIT_DEATH) {
    for (const entry of player.hand) collect(entry, catalog.get(entry.cardId)!.effects, CARD_ZONE.HAND)
  }
  for (const sub of hooksFor(state)[trigger] ?? []) {
    if (sub.owner !== owner) continue
    if (sub.slot === HERO_SLOT) {
      collect(sub.source, heroPassive(sub.source.cardId)!.effects, CARD_ZONE.BOARD)
      continue
    }

    const unit = player.board[sub.slot]

    // Attack reactions happen after retaliation and before simultaneous deaths.
    if (!unit || (unit.health <= 0 && trigger !== TRIGGER.FRIENDLY_UNIT_ATTACK)) continue
    const attached = unit.instanceId !== sub.source.instanceId

    if (attached && !unit.equipment?.some(item => item.instanceId === sub.source.instanceId)) continue
    collect(sub.source, catalog.get(sub.source.cardId)!.effects, CARD_ZONE.BOARD, attached ? unit.instanceId : undefined)
  }

  return reactions
}

function turnReactions(state: BattleState, owner: PlayerIndex, trigger: TriggerStep['trigger'], context: TriggerContext) {
  return (state.players[owner].turnReactions ?? []).filter(reaction => reaction.trigger === trigger)
    .map(reaction => ({ ...reaction, context: { ...reaction.context, ...context } }))
}

export function publishCardPlayed(state: BattleState, owner: PlayerIndex, played: BattleCard) {
  const playedCard = battleCards(state).get(played.cardId)!
  const context = { eventSourceId: played.instanceId }
  const trigger = BATTLE_HOOK.CARD_PLAYED

  state.events.push(...turnReactions(state, owner, trigger, context),
    ...boardReactions(state, owner, trigger, [{ context, playedCard }]))
}

export function friendlyDeathReactions(state: BattleState, deaths: readonly { owner: PlayerIndex; unit: BattleUnit }[]) {
  const reactions: TriggerStep[] = []
  const trigger = TRIGGER.FRIENDLY_UNIT_DEATH

  for (const owner of [state.active, opponent(state.active)]) {
    const fallen = deaths.filter(death => death.owner === owner)
      .map(({ unit }) => ({ unit, context: { eventSourceId: unit.instanceId } }))

    if (!fallen.length) continue

    reactions.push(...boardReactions(state, owner, trigger, fallen))
    const player = state.players[owner]

    if (player.turnReactions?.some(reaction => reaction.trigger === trigger)) {
      const handAtEvent = player.hand.map(entry => entry.instanceId)

      for (const { context } of fallen) reactions.push(...turnReactions(state, owner, trigger, { handAtEvent, ...context }))
    }
  }

  return reactions
}

export function publishFriendlyAttack(state: BattleState, owner: PlayerIndex, attacker: BattleUnit) {
  const trigger = TRIGGER.FRIENDLY_UNIT_ATTACK
  if (!hooksFor(state)[trigger]?.length) return

  const slot = state.players[owner].board.indexOf(attacker)
  const facing = unitAtSlot(state.players[opponent(owner)].board, slot)
  const context = { eventSourceId: attacker.instanceId, facingId: facing?.instanceId }

  state.events.unshift(...boardReactions(state, owner, trigger, [{ unit: attacker, context }]))
}

export function publishBoardEvent(state: BattleState, owner: PlayerIndex, event: typeof TURN_EVENTS[number]) {
  state.events.push(...boardReactions(state, owner, event, [{}]))
}
