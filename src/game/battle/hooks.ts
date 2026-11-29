import { PLAYER_INDICES } from '../../constants/battle.ts'
import { BATTLE_HOOK, BOARD_EVENTS } from '../../constants/battleHooks.ts'
import { CARD_TYPES } from '../../constants/cards.ts'
import { CARD_ZONE } from '../../constants/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { queueTrigger } from './events.ts'
import type { BattleCard, BattleState, PlayerIndex } from './types.ts'

type Timing = typeof BATTLE_HOOK[keyof typeof BATTLE_HOOK]
type BoardEvent = typeof BOARD_EVENTS[number]
interface Registration {
  owner: PlayerIndex
  slot: number
  source: BattleCard
}

export type BattleHooks = Partial<Record<Timing, Registration[]>>

function register(hooks: BattleHooks, owner: PlayerIndex, slot: number, entry: BattleCard) {
  const card = cardsById.get(entry.cardId)!
  const timings: Timing[] = []

  if (card.costModifiers?.length) timings.push(BATTLE_HOOK.COST)
  if (card.type === CARD_TYPES.UNIT) {
    if (card.deathReplacement === CARD_ZONE.EXILE) timings.push(BATTLE_HOOK.DEATH_DESTINATION)
    for (const event of BOARD_EVENTS) {
      if (card.effects.some(effect => effect.trigger === event)) timings.push(event)
    }
  }
  for (const timing of timings) {
    const subscribers = hooks[timing] ??= []
    const registration = { owner, slot, source: { instanceId: entry.instanceId, cardId: entry.cardId } }
    const next = subscribers.findIndex(sub => sub.owner > owner || (sub.owner === owner && sub.slot > slot))

    if (next < 0) subscribers.push(registration)
    else subscribers.splice(next, 0, registration)
  }
}

// Older battle snapshots contain the active cards but no subscriptions.
function hooksFor(state: BattleState): BattleHooks {
  if (state.hooks) return state.hooks

  const hooks: BattleHooks = {}

  for (const owner of PLAYER_INDICES) {
    const { board, project } = state.players[owner]

    board.forEach((unit, slot) => {
      if (!unit) return

      register(hooks, owner, slot, unit)
      for (const equipment of unit.equipment ?? []) register(hooks, owner, slot, equipment)
    })
    if (project) register(hooks, owner, board.length, project)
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

export function activateAbilities(state: BattleState, owner: PlayerIndex, slot: number, source: BattleCard) {
  deactivateAbilities(state, source.instanceId)
  register(hooksFor(state), owner, slot, source)
}

export function costSources(state: BattleState) {
  return hooksFor(state)[BATTLE_HOOK.COST] ?? []
}

export function deathDestination(state: BattleState, instanceId: number) {
  const replacements = hooksFor(state)[BATTLE_HOOK.DEATH_DESTINATION]

  return replacements?.some(sub => sub.source.instanceId === instanceId) ? CARD_ZONE.EXILE : CARD_ZONE.GRAVEYARD
}

export function publishBoardEvent(state: BattleState, owner: PlayerIndex, event: BoardEvent) {
  for (const sub of hooksFor(state)[event] ?? []) {
    if (sub.owner !== owner) continue

    const unit = state.players[owner].board[sub.slot]
    if (unit?.instanceId !== sub.source.instanceId || unit.health <= 0) continue

    queueTrigger(state, owner, sub.source, event)
  }
}
