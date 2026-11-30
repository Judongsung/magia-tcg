import { opponent, heroPowerInstanceId } from './players.ts'
import { RESOLUTION_STEP, TURN_STEP, BATTLE_EVENT } from '../../constants/battle/events.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { BATTLE_ACTION, BATTLE_END_REASON, BATTLE_PHASE, MANA_TOKEN_ID, BATTLE_FIELD } from '../../constants/battle/rules.ts'
import { TRIGGER } from '../../constants/cards/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { heroes } from '../../data/heroes/index.ts'
import { automaticSelection, usesAutomaticChoices } from './resolution/autoChoice.ts'
import { emptySlots } from './board/board.ts'
import { effectiveCardCost } from './cardCost.ts'
import { attackActions, resolveAttack } from './combat/combat.ts'
import { conditionsMet } from './resolution/conditions.ts'
import { effectSelections, planCardPlay, supportsCard, type CardPlayPlan } from './resolution/effectPlan.ts'
import { resolveSummonPlacement, resumeChoice, runEffects } from './resolution/runEffects.ts'
import { activateHeroPower, playEntry } from './resolution/play.ts'
import { summonPlacementActions } from './effects/summon.ts'
import { publishBoardEvent } from './hooks.ts'
import { resolveMulligan } from './setup.ts'
import { recordBattleEvent } from './history.ts'
import type { BattleAction, BattleCard, BattleState, CaptureBattleCheckpoint, EffectSelections, PlayerIndex } from './types.ts'

export { createBattle } from './setup.ts'
export type { BattleAction, BattleState, PlayerIndex } from './types.ts'

const PLAY_ACTION = {
  [CARD_TYPES.SPELL]: BATTLE_ACTION.CAST,
  [CARD_TYPES.EQUIPMENT]: BATTLE_ACTION.EQUIP,
  [CARD_TYPES.PROJECT]: BATTLE_ACTION.PROJECT,
} as const

function mulliganActions(hand: BattleCard[]): BattleAction[] {
  const selections: number[][] = [[]]

  for (const card of hand) selections.push(...selections.map(ids => [...ids, card.instanceId]))

  return selections.map(replace => ({ type: BATTLE_ACTION.MULLIGAN, replace }))
}

function powerSelections(state: BattleState, owner: PlayerIndex) {
  const player = state.players[owner]
  const power = heroes.find(hero => hero.id === player.heroId)!.power

  if (!power.effects.length || player.powerUsed || player.mana < power.cost || !conditionsMet(state, owner, power.conditions)) return []

  return effectSelections(state, owner, heroPowerInstanceId(owner), power.effects)
}

function visiblePlans(state: BattleState, owner: PlayerIndex, plans: EffectSelections[]) {
  return usesAutomaticChoices(state, owner) && plans.length ? [{}] : plans
}

export function legalBattleActions(state: BattleState, owner: PlayerIndex): BattleAction[] {
  return collectLegalActions(state, owner)
}

function collectLegalActions(state: BattleState, owner: PlayerIndex, cardPlans?: Map<number, CardPlayPlan>): BattleAction[] {
  if (state.phase === BATTLE_PHASE.FINISHED) return []
  if (state.pendingSummon) return summonPlacementActions(state, owner)
  if (state.pendingChoice) {
    return state.pendingChoice.owner === owner
      ? state.pendingChoice.options.map(choices => ({ type: BATTLE_ACTION.SELECT_EFFECT, choices })) : []
  }

  const player = state.players[owner]
  const actions: BattleAction[] = [{ type: BATTLE_ACTION.SURRENDER }]

  if (state.phase === BATTLE_PHASE.MULLIGAN) {
    if (!player.mulliganDone) actions.push(...mulliganActions(player.hand))

    return actions
  }
  if (owner !== state.active) return actions

  for (const entry of player.hand) {
    const card = cardsById.get(entry.cardId)!

    if (effectiveCardCost(entry, card, state, owner) > player.mana || !supportsCard(card)) continue
    if (card.project && (player.project || player.board.filter(Boolean).length > (card.project.boardUnitLimit ?? Infinity))) continue
    if (card.id === MANA_TOKEN_ID) {
      actions.push({ type: BATTLE_ACTION.MANA_TOKEN, instanceId: entry.instanceId })
      continue
    }
    const plan = planCardPlay(state, owner, card, entry.instanceId)

    cardPlans?.set(entry.instanceId, plan)
    for (const choices of visiblePlans(state, owner, plan.commitments)) {
      const selection = Object.keys(choices).length ? { choices } : {}

      if (card.type === CARD_TYPES.UNIT) {
        for (const slot of emptySlots(player)) actions.push({ type: BATTLE_ACTION.SUMMON, instanceId: entry.instanceId, slot, ...selection })
      } else {
        const type = PLAY_ACTION[card.type]

        actions.push({ type, instanceId: entry.instanceId, ...selection })
      }
    }
  }

  for (const choices of visiblePlans(state, owner, powerSelections(state, owner))) {
    actions.push(Object.keys(choices).length ? { type: BATTLE_ACTION.POWER, choices } : { type: BATTLE_ACTION.POWER })
  }

  return [...actions, ...attackActions(state, owner), { type: BATTLE_ACTION.END_TURN }]
}

function sameSelections(left: EffectSelections = {}, right: EffectSelections = {}) {
  const keys = Object.keys(left)

  return keys.length === Object.keys(right).length && keys.every(key => left[key] === right[key])
}

function matchesAction(candidate: BattleAction, action: BattleAction) {
  if (candidate.type !== action.type) return false
  if (BATTLE_FIELD.REPLACE in candidate && BATTLE_FIELD.REPLACE in action) {
    return candidate.replace.length === action.replace.length && candidate.replace.every(id => action.replace.includes(id))
  }
  if (BATTLE_FIELD.ATTACKER_ID in candidate && BATTLE_FIELD.ATTACKER_ID in action) return candidate.attackerId === action.attackerId && candidate.target === action.target
  if (BATTLE_FIELD.INSTANCE_ID in candidate && BATTLE_FIELD.INSTANCE_ID in action && candidate.instanceId !== action.instanceId) return false
  if (BATTLE_FIELD.SLOT in candidate && BATTLE_FIELD.SLOT in action && candidate.slot !== action.slot) return false

  return sameSelections(BATTLE_FIELD.CHOICES in candidate ? candidate.choices : {}, BATTLE_FIELD.CHOICES in action ? action.choices : {})
}

export function applyBattleAction(state: BattleState, owner: PlayerIndex, action: BattleAction, capture?: CaptureBattleCheckpoint): BattleState {
  const cardPlans = new Map<number, CardPlayPlan>()

  if (!collectLegalActions(state, owner, cardPlans).some(candidate => matchesAction(candidate, action))) {
    throw new Error(`Illegal battle action '${action.type}' for player ${owner} in ${state.phase}, turn ${state.turn}`)
  }

  const plan = BATTLE_FIELD.INSTANCE_ID in action ? cardPlans.get(action.instanceId) : undefined

  return resolveLegalAction(state, owner, action, capture, plan)
}

// Enumerate and validate candidates once, then resolve independent copies with a planning-only RNG.
export function* previewBattleActions(state: BattleState, owner: PlayerIndex, simulationSeed: number, include: (action: BattleAction) => boolean) {
  const simulation = { ...state, randomState: simulationSeed }
  const cardPlans = new Map<number, CardPlayPlan>()

  for (const action of collectLegalActions(state, owner, cardPlans)) {
    if (!include(action)) continue

    const plan = BATTLE_FIELD.INSTANCE_ID in action ? cardPlans.get(action.instanceId) : undefined

    yield { action, next: resolveLegalAction(simulation, owner, action, undefined, plan) }
  }
}

type ActionByType = { [Action in BattleAction as Action['type']]: Action }
type ActionHandlers = {
  [Kind in keyof ActionByType]: (state: BattleState, owner: PlayerIndex, action: ActionByType[Kind],
    capture?: CaptureBattleCheckpoint, cardPlan?: CardPlayPlan) => void
}

function resolveCardPlay(next: BattleState, owner: PlayerIndex, action: Extract<BattleAction, { instanceId: number }>,
  _capture?: CaptureBattleCheckpoint, cardPlan?: CardPlayPlan) {
  const player = next.players[owner]
  const entry = player.hand.find(card => card.instanceId === action.instanceId)!
  const card = cardsById.get(entry.cardId)!
  const committed = BATTLE_FIELD.CHOICES in action ? action.choices ?? {} : {}
  const plan = cardPlan ?? planCardPlay(next, owner, card, entry.instanceId)
  const automatic = usesAutomaticChoices(next, owner)
  const choices = automatic ? automaticSelection(next, plan.plans) : committed
  const options = automatic || !plan.hasDeferredChoices ? [] : plan.plans
    .filter(selection => Object.entries(committed).every(([key, value]) => selection[key] === value))
    .map(selection => Object.fromEntries(Object.entries(selection).filter(([key]) => !Object.hasOwn(committed, key))))

  playEntry(next, owner, entry, choices, BATTLE_FIELD.SLOT in action ? action.slot : undefined, options)
}

const ACTION_HANDLERS: ActionHandlers = {
  [BATTLE_ACTION.MULLIGAN]: (state, owner, action) => resolveMulligan(state, owner, action.replace),
  [BATTLE_ACTION.SELECT_EFFECT]: (state, _owner, action, capture) => resumeChoice(state, action.choices, capture),
  [BATTLE_ACTION.PLACE_SUMMON]: (state, _owner, action, capture) => resolveSummonPlacement(state, action.slot, capture),
  [BATTLE_ACTION.ATTACK]: (state, owner, action) => resolveAttack(state, owner, action.attackerId, action.target),
  [BATTLE_ACTION.END_TURN](state, owner) {
    publishBoardEvent(state, owner, TRIGGER.TURN_END)
    state.actionSteps.push({ kind: RESOLUTION_STEP.TURN, owner, phase: TURN_STEP.END })
  },
  [BATTLE_ACTION.POWER](state, owner, action) {
    const choices = usesAutomaticChoices(state, owner)
      ? automaticSelection(state, powerSelections(state, owner))
      : action.choices ?? {}

    activateHeroPower(state, owner, choices)
  },
  [BATTLE_ACTION.SURRENDER](state, owner) {
    state.phase = BATTLE_PHASE.FINISHED
    state.result = { winner: opponent(owner), reason: BATTLE_END_REASON.SURRENDER }
  },
  [BATTLE_ACTION.CAST]: resolveCardPlay,
  [BATTLE_ACTION.SUMMON]: resolveCardPlay,
  [BATTLE_ACTION.EQUIP]: resolveCardPlay,
  [BATTLE_ACTION.PROJECT]: resolveCardPlay,
  [BATTLE_ACTION.MANA_TOKEN]: resolveCardPlay,
}

function resolveLegalAction<Kind extends keyof ActionByType>(
  state: BattleState, owner: PlayerIndex, action: ActionByType[Kind] & { type: Kind },
  capture?: CaptureBattleCheckpoint, cardPlan?: CardPlayPlan,
): BattleState {
  const next = structuredClone(state)

  ACTION_HANDLERS[action.type](next, owner, action, capture, cardPlan)

  if (next.phase === BATTLE_PHASE.PLAYING && !next.pendingChoice && !next.pendingSummon) {
    next.actionSteps.push({ kind: RESOLUTION_STEP.TURN, phase: TURN_STEP.FORCED, owner: next.active })
    runEffects(next, capture)
  }

  if (next.result) recordBattleEvent(next, owner, { kind: BATTLE_EVENT.RESULT, winner: next.result.winner })

  return next
}
