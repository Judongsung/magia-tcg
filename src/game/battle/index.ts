import { BATTLE_ACTION, BATTLE_END_REASON, BATTLE_PHASE, MANA_TOKEN_ID } from '../../constants/battle.ts'
import { TRIGGER } from '../../constants/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { heroes } from '../../data/heroes/index.ts'
import { automaticSelection, usesAutomaticChoices } from './autoChoice.ts'
import { emptySlots } from './board.ts'
import { effectiveCardCost } from './cardCost.ts'
import { attackActions, resolveAttack } from './combat.ts'
import { conditionsMet } from './conditions.ts'
import { effectSelections, playCommitments, playSelections, supportsCard } from './effectPlan.ts'
import { resolveSummonPlacement, resumeChoice, runEffects } from './effects.ts'
import { activateHeroPower, playEntry } from './play.ts'
import { summonPlacementActions } from './effects/summon.ts'
import { queueTrigger } from './events.ts'
import { opponent, resolveMulligan } from './setup.ts'
import { recordBattleEvent } from './history.ts'
import type { BattleAction, BattleCard, BattleState, EffectSelections, PlayerIndex } from './types.ts'

export { createBattle } from './setup.ts'
export type { BattleAction, BattleState, PlayerIndex } from './types.ts'

function mulliganActions(hand: BattleCard[]): BattleAction[] {
  const selections: number[][] = [[]]

  for (const card of hand) selections.push(...selections.map(ids => [...ids, card.instanceId]))

  return selections.map(replace => ({ type: BATTLE_ACTION.MULLIGAN, replace }))
}

function powerSelections(state: BattleState, owner: PlayerIndex) {
  const player = state.players[owner]
  const power = heroes.find(hero => hero.id === player.heroId)!.power

  if (player.powerUsed || player.mana < power.cost || !conditionsMet(state, owner, power.conditions)) return []

  return effectSelections(state, owner, -1 - owner, power.effects)
}

function visiblePlans(state: BattleState, owner: PlayerIndex, plans: EffectSelections[]) {
  return usesAutomaticChoices(state, owner) && plans.length ? [{}] : plans
}

export function legalBattleActions(state: BattleState, owner: PlayerIndex): BattleAction[] {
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
    for (const choices of visiblePlans(state, owner, playCommitments(state, owner, card, entry.instanceId))) {
      const selection = Object.keys(choices).length ? { choices } : {}

      if (card.type === 'unit') {
        for (const slot of emptySlots(player)) actions.push({ type: BATTLE_ACTION.SUMMON, instanceId: entry.instanceId, slot, ...selection })
      } else {
        const type = card.type === 'spell' ? BATTLE_ACTION.CAST : card.type === 'equipment' ? BATTLE_ACTION.EQUIP : BATTLE_ACTION.PROJECT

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
  if ('replace' in candidate && 'replace' in action) {
    return candidate.replace.length === action.replace.length && candidate.replace.every(id => action.replace.includes(id))
  }
  if ('attackerId' in candidate && 'attackerId' in action) return candidate.attackerId === action.attackerId && candidate.target === action.target
  if ('instanceId' in candidate && 'instanceId' in action && candidate.instanceId !== action.instanceId) return false
  if ('slot' in candidate && 'slot' in action && candidate.slot !== action.slot) return false

  return sameSelections('choices' in candidate ? candidate.choices : {}, 'choices' in action ? action.choices : {})
}

export function applyBattleAction(state: BattleState, owner: PlayerIndex, action: BattleAction): BattleState {
  if (!legalBattleActions(state, owner).some(candidate => matchesAction(candidate, action))) {
    throw new Error(`Illegal battle action '${action.type}' for player ${owner} in ${state.phase}, turn ${state.turn}`)
  }

  return resolveLegalAction(state, owner, action)
}

// Enumerate and validate candidates once, then resolve independent copies with a planning-only RNG.
export function* previewBattleActions(state: BattleState, owner: PlayerIndex, simulationSeed: number, include: (action: BattleAction) => boolean) {
  const simulation = { ...state, randomState: simulationSeed }

  for (const action of legalBattleActions(state, owner)) {
    if (include(action)) yield { action, next: resolveLegalAction(simulation, owner, action) }
  }
}

function resolveLegalAction(state: BattleState, owner: PlayerIndex, action: BattleAction): BattleState {
  const next = structuredClone(state)
  const player = next.players[owner]

  switch (action.type) {
    case BATTLE_ACTION.MULLIGAN:
      resolveMulligan(next, owner, action.replace)
      break
    case BATTLE_ACTION.SELECT_EFFECT:
      resumeChoice(next, action.choices)
      break
    case BATTLE_ACTION.PLACE_SUMMON:
      resolveSummonPlacement(next, action.slot)
      break
    case BATTLE_ACTION.ATTACK:
      resolveAttack(next, owner, action.attackerId, action.target)
      break
    case BATTLE_ACTION.END_TURN:
      for (const unit of player.board) if (unit) queueTrigger(next, owner, unit, TRIGGER.TURN_END)
      next.actionSteps.push({ kind: 'turn', owner, phase: 'end' })
      break
    case BATTLE_ACTION.POWER:
      activateHeroPower(next, owner, usesAutomaticChoices(next, owner) ? automaticSelection(next, powerSelections(next, owner)) : action.choices ?? {})
      break
    case BATTLE_ACTION.SURRENDER:
      next.phase = BATTLE_PHASE.FINISHED
      next.result = { winner: opponent(owner), reason: BATTLE_END_REASON.SURRENDER }
      break
    default: {
      const entry = player.hand.find(card => card.instanceId === action.instanceId)!
      const card = cardsById.get(entry.cardId)!
      const committed = 'choices' in action ? action.choices ?? {} : {}
      const plans = playSelections(next, owner, card, entry.instanceId)
      const automatic = usesAutomaticChoices(next, owner)
      const choices = automatic ? automaticSelection(next, plans) : committed
      const options = automatic ? [] : plans
        .filter(plan => Object.entries(committed).every(([key, value]) => plan[key] === value))
        .map(plan => Object.fromEntries(Object.entries(plan).filter(([key]) => !Object.hasOwn(committed, key))))

      playEntry(next, owner, entry, choices, 'slot' in action ? action.slot : undefined, options)
      break
    }
  }
  if (next.phase === BATTLE_PHASE.PLAYING && !next.pendingChoice && !next.pendingSummon) {
    next.actionSteps.push({ kind: 'turn', phase: 'forced', owner: next.active })
    runEffects(next)
  }

  if (next.result) recordBattleEvent(next, owner, { kind: 'result', winner: next.result.winner })

  return next
}
