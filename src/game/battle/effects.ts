import { BATTLE_RULES } from '../../constants/battle.ts'
import { TRIGGER } from '../../constants/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { designatedSlot, refreshAuras } from './auras.ts'
import { automaticSlot, automaticSelection, usesAutomaticChoices } from './autoChoice.ts'
import { emptySlots } from './board.ts'
import { afterAttack } from './combat.ts'
import { conditionsMet } from './conditions.ts'
import { collectDeaths } from './deaths.ts'
import { damageHero } from './damage.ts'
import { effectSelections } from './effectPlan.ts'
import { queueTrigger } from './events.ts'
import { getEffectHandler } from './effects/registry.ts'
import { placeSummonedUnit } from './effects/summon.ts'
import { refreshProjects } from './projects.ts'
import { randomIndex } from './random.ts'
import { checkHeroDefeats } from './result.ts'
import type { BattleState, EffectSelections } from './types.ts'
import { planSteps } from './planSteps.ts'
import { turnStep } from './turnEffects.ts'
import { cardSubject, plannedTargets } from './history.ts'

function finishPlacement(state: BattleState, slot: number) {
  const pending = state.pendingSummon!

  if (pending.replace) {
    const victim = state.players[pending.boardOwner].board[slot]!

    victim.health = 0
    delete victim.lastDamagedBy
    state.pendingSummon = null
    state.actionSteps.unshift({ kind: 'deaths' }, { kind: 'replace', pending: { ...pending, replace: false }, slot })
    return
  }

  const batch = placeSummonedUnit(state, slot)

  refreshAuras(state)
  if (batch) {
    for (const unit of batch.units) queueTrigger(state, batch.owner, unit, TRIGGER.ENTER)
  }
  refreshProjects(state)
}

export function resolveSummonPlacement(state: BattleState, slot: number) {
  finishPlacement(state, slot)
  runEffects(state)
}

export function resumeChoice(state: BattleState, choices: EffectSelections) {
  const pending = state.pendingChoice!

  state.pendingChoice = null
  if (pending.step.kind === 'trigger') {
    const play = pending.committedPlay
    const steps = planSteps(state, pending.step, { ...play?.choices, ...choices })

    if (play) {
      const entry = state.history[play.historyIndex]
      const { targets } = plannedTargets(state, pending.owner, steps)

      // AI previews omit earlier history entries.
      if (entry && targets) entry.targets = [...entry.targets ?? [], ...targets]
      state.actionSteps.unshift(...steps)
    } else {
      state.events.unshift(...steps)
    }
  }
  if (pending.step.kind === 'effect') state.events.unshift({ ...pending.step, choices: { ...pending.step.choices, ...choices } })
  runEffects(state)
}

export function runEffects(state: BattleState) {
  let processed = 0

  while (!state.result && !state.pendingChoice) {
    if (++processed > BATTLE_RULES.eventLimit) throw new Error('Battle resolution exceeded its event limit')
    if (state.pendingSummon) {
      const pending = state.pendingSummon
      const fixed = designatedSlot(state, pending.boardOwner, pending.cardId)

      if (fixed === undefined && !usesAutomaticChoices(state, pending.controller)) return

      finishPlacement(state, fixed ?? automaticSlot(state, pending))
      continue
    }

    const queue = state.events.length ? state.events : state.actionSteps
    const step = queue.shift()

    if (!step) break
    if (step.kind === 'after-attack') afterAttack(state, step.owner, step.attackerId, step.killed)
    if (step.kind === 'turn') turnStep(state, step)
    if (step.kind === 'blast') damageHero(state, step.owner, step.amount, false, step.damageSource)
    if (step.kind === 'replace') {
      const slots = emptySlots(state.players[step.pending.boardOwner])

      if (slots.length) {
        state.pendingSummon = step.pending
        if (slots.includes(step.slot)) finishPlacement(state, step.slot)
      }
    }
    if (step.kind === 'deaths') {
      collectDeaths(state)
      if (!state.events.length) checkHeroDefeats(state)
    }
    if (step.kind === 'roll' && step.count > 0) {
      const options = step.effect.options!
      const option = options[randomIndex(state, options.length)]

      queue.unshift({ kind: 'trigger', owner: step.owner, source: step.source, trigger: TRIGGER.PLAY, effects: option.effects },
        { ...step, count: step.count - 1 })
    }
    if (step.kind === 'trigger') {
      const effects = step.effects ?? cardsById.get(step.source.cardId)!.effects
      const plans = effectSelections(state, step.owner, step.source.instanceId, effects,
        step.effects ? undefined : step.trigger, step.context, true, {}, step.path)

      if (!usesAutomaticChoices(state, step.owner) && plans[0] && Object.keys(plans[0]).length) {
        state.pendingChoice = { owner: step.owner, step, options: plans }
        return
      }

      const choices = usesAutomaticChoices(state, step.owner) ? automaticSelection(state, plans) : plans[0] ?? {}

      queue.unshift(...planSteps(state, step, choices))
    }
    if (step.kind === 'effect') {
      if (!conditionsMet(state, step.owner, step.effect.conditions)) continue

      const handler = getEffectHandler(step.effect.type)

      if (!handler) throw new Error(`Unsupported effect '${step.effect.type}' on ${step.source.cardId}`)

      const historyStart = state.history.length
      const branch = handler.apply({ state, ...step })
      const source = cardSubject(step.owner, step.source)

      for (const entry of state.history.slice(historyStart)) entry.source ??= source
      if (state.pendingSummon) state.pendingSummon.source = source

      if (branch) {
        queue.unshift(...planSteps(state, { kind: 'trigger', owner: step.owner, source: step.source,
          trigger: step.trigger, effects: branch.effects, path: branch.path, context: branch.context ?? step.context }, step.choices))
      }
      if (handler.refreshAuras) refreshAuras(state)
    }
    refreshProjects(state)
  }
  if (state.result) {
    state.events = []
    state.actionSteps = []
    state.pendingSummon = null
    state.pendingChoice = null
  }
}
