import { ROOT_EFFECT_PATH, TRIGGER } from '../../constants/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import type { CardEffect } from '../cards/definition.ts'
import { placeUnit } from './board.ts'
import { getEffectHandler } from './effects/registry.ts'
import { placeSummonedUnit } from './effects/summon.ts'
import { opponent } from './setup.ts'
import { checkHeroDefeats } from './result.ts'
import type { BattleCard, BattleState, EffectSelections, EffectTrigger, PlannedUnit, PlayerIndex, ResolutionStep } from './types.ts'

function effectSteps(
  owner: PlayerIndex, source: BattleCard, trigger: EffectTrigger, choices: EffectSelections,
  effects: CardEffect[], prefix: string, plannedUnits?: PlannedUnit[],
): ResolutionStep[] {
  const steps: ResolutionStep[] = []

  for (const [index, effect] of effects.entries()) {
    if (prefix === ROOT_EFFECT_PATH && effect.trigger !== trigger) continue

    steps.push({ kind: 'effect', owner, source, trigger, choices, effect, plannedUnits, path: `${prefix}/${index}` })
    if (trigger !== TRIGGER.ENTER) steps.push({ kind: 'deaths' })
  }

  return steps
}

function triggerSteps(
  owner: PlayerIndex, source: BattleCard, trigger: EffectTrigger, choices: EffectSelections = {}, plannedUnits?: PlannedUnit[],
) {
  const card = cardsById.get(source.cardId)!
  const steps = effectSteps(owner, source, trigger, choices, card.effects, ROOT_EFFECT_PATH, plannedUnits)

  if (trigger === TRIGGER.ENTER) steps.push({ kind: 'deaths' })

  return steps
}

function collectDeaths(state: BattleState) {
  for (const owner of [state.active, opponent(state.active)]) {
    const player = state.players[owner]

    player.board.forEach((unit, slot) => {
      if (!unit || unit.health > 0) return

      const card = { instanceId: unit.instanceId, cardId: unit.cardId }

      player.board[slot] = null
      player.graveyard.push(card)
      state.events.push(...triggerSteps(owner, card, TRIGGER.DEATH))
    })
  }
}

function resolvePendingEffects(state: BattleState) {
  while (!state.result && !state.pendingSummon) {
    // Triggered events finish before the played card continues with its next effect.
    const queue = state.events.length ? state.events : state.actionSteps
    const step = queue.shift()

    if (!step) return
    if (step.kind === 'deaths') {
      collectDeaths(state)
      if (!state.events.length) checkHeroDefeats(state)

      continue
    }

    const { owner, source, effect, trigger, choices } = step
    const handler = getEffectHandler(effect.type)

    if (!handler) throw new Error(`Unsupported effect '${effect.type}' on ${source.cardId}`)

    const branch = handler.apply({ state, ...step })

    if (branch) {
      queue.unshift(...effectSteps(owner, source, trigger, choices, branch.effects, branch.path, step.plannedUnits))
    }
  }

  if (state.result) {
    state.events = []
    state.actionSteps = []
  }
}

export function resolvePlayedCard(
  state: BattleState, owner: PlayerIndex, source: BattleCard, choices: EffectSelections = {}, slot?: number,
) {
  const plannedUnits = state.players.flatMap(player => player.board
    .filter(unit => unit !== null)
    .map(unit => ({ instanceId: unit.instanceId, damaged: unit.health < unit.maxHealth })))

  state.actionSteps.push(...triggerSteps(owner, source, TRIGGER.PLAY, choices, plannedUnits))

  if (slot !== undefined) {
    placeUnit(state, owner, slot, source)
    queueEntry(state, owner, source)
  }
  resolvePendingEffects(state)
}

function queueEntry(state: BattleState, owner: PlayerIndex, unit: BattleCard) {
  state.events.push(...triggerSteps(owner, unit, TRIGGER.ENTER))
}

export function resolveSummonPlacement(state: BattleState, slot: number) {
  const batch = placeSummonedUnit(state, slot)

  if (!batch) return

  for (const unit of batch.units) queueEntry(state, batch.owner, unit)
  resolvePendingEffects(state)
}

export function resolveCombatDeaths(state: BattleState) {
  state.actionSteps.push({ kind: 'deaths' })
  resolvePendingEffects(state)
}
