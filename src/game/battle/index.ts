import { opponent } from './players.ts'
import { RESOLUTION_STEP, TURN_STEP, BATTLE_EVENT } from '../../constants/battle/events.ts'
import { BATTLE_ACTION, BATTLE_END_REASON, BATTLE_PHASE, BATTLE_FIELD } from '../../constants/battle/rules.ts'
import { TRIGGER } from '../../constants/cards/effects.ts'
import { battleCards } from './cards/cardCatalog.ts'
import { actionIndex, matchingActionGroup, powerSelections, type BattleActionGroup } from './actions.ts'
import { resolveAttack } from './combat/combat.ts'
import { cloneBattleState, copyPreviewState } from './copyPreviewState.ts'
import { automaticSelection, usesAutomaticChoices } from './resolution/autoChoice.ts'
import { remainingChoices } from './resolution/choicePlan.ts'
import { planCardPlay, type CardPlayPlan } from './resolution/effectPlan.ts'
import { resolveSummonPlacement, resumeChoice, runEffects } from './resolution/runEffects.ts'
import { activateHeroPower, playEntry } from './resolution/play.ts'
import { publishBoardEvent } from './hooks.ts'
import { resolveMulligan } from './setup/setup.ts'
import { recordBattleEvent } from './history.ts'
import type { BattleAction, BattleState, CaptureBattleCheckpoint, PlayerIndex } from './types.ts'

export { legalBattleActions } from './actions.ts'
export { createBattle } from './setup/setup.ts'
export type { BattleAction, BattleState, PlayerIndex } from './types.ts'

export function applyBattleAction(state: BattleState, owner: PlayerIndex, action: BattleAction, capture?: CaptureBattleCheckpoint): BattleState {
  const group = matchingActionGroup(state, owner, action)

  if (!group) throw new Error(`Illegal battle action '${action.type}' for player ${owner} in ${state.phase}, turn ${state.turn}`)

  return resolveLegalAction(cloneBattleState(state), owner, action, capture, group.cardPlan)
}

export function previewBattleAction(state: BattleState, owner: PlayerIndex, simulationSeed: number, action: BattleAction,
  group = matchingActionGroup(state, owner, action)) {
  if (!group) return

  const next = copyPreviewState(state)
  next.randomState = simulationSeed

  return resolveLegalAction(next, owner, action, undefined, group.cardPlan)
}

export function* previewBattleActions(state: BattleState, owner: PlayerIndex, simulationSeed: number, candidates: BattleAction[],
  groups: BattleActionGroup[], preserveOrder = false) {
  const ranked = candidates.flatMap(action => {
    for (const [order, group] of groups.entries()) {
      const index = actionIndex(group, action)

      if (index !== undefined) return [{ action, group, order, index }]
    }

    return []
  })

  if (!preserveOrder) ranked.sort((left, right) => left.order - right.order || Number(left.index - right.index))
  for (const { action, group } of ranked) yield { action, next: previewBattleAction(state, owner, simulationSeed, action, group)! }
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
  const card = battleCards(next).get(entry.cardId)!
  const committed = BATTLE_FIELD.CHOICES in action ? action.choices ?? {} : {}
  const automatic = usesAutomaticChoices(next, owner)
  const plan = cardPlan ?? planCardPlay(next, owner, card, entry.instanceId, automatic)
  const choices = automatic ? automaticSelection(next, plan.plans) : committed
  const options = plan.hasDeferredChoices ? remainingChoices(plan.plans, committed) : null

  playEntry(next, owner, entry, choices, BATTLE_FIELD.SLOT in action ? action.slot : undefined, options)
}

const ACTION_HANDLERS: ActionHandlers = {
  [BATTLE_ACTION.MULLIGAN]: (state, owner, action, capture) => resolveMulligan(state, owner, action.replace, capture),
  [BATTLE_ACTION.SELECT_EFFECT]: (state, _owner, action, capture) => resumeChoice(state, action.choices, capture),
  [BATTLE_ACTION.PLACE_SUMMON]: (state, _owner, action, capture) => resolveSummonPlacement(state, action.slot, capture),
  [BATTLE_ACTION.ATTACK]: (state, owner, action) => resolveAttack(state, owner, action.attackerId, action.target),
  [BATTLE_ACTION.END_TURN](state, owner) {
    publishBoardEvent(state, owner, TRIGGER.TURN_END)
    state.actionSteps.push({ kind: RESOLUTION_STEP.TURN, owner, phase: TURN_STEP.EXPIRE_BUFFS })
    state.actionSteps.push({ kind: RESOLUTION_STEP.TURN, owner, phase: TURN_STEP.DISCARD })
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
  next: BattleState, owner: PlayerIndex, action: ActionByType[Kind] & { type: Kind },
  capture?: CaptureBattleCheckpoint, cardPlan?: CardPlayPlan,
): BattleState {
  ACTION_HANDLERS[action.type](next, owner, action, capture, cardPlan)

  if (next.phase === BATTLE_PHASE.PLAYING && !next.pendingChoice && !next.pendingSummon) {
    next.actionSteps.push({ kind: RESOLUTION_STEP.TURN, phase: TURN_STEP.FORCED, owner: next.active })
    runEffects(next, capture)
  }

  if (next.result) recordBattleEvent(next, owner, { kind: BATTLE_EVENT.RESULT, winner: next.result.winner })

  return next
}
