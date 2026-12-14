import { setUnitHealth } from '../board/unitHealth.ts'
import { designatedSlot } from '../board/positions.ts'
import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { BATTLE_END_REASON, BATTLE_PHASE, BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { TRIGGER } from '../../../constants/cards/effects.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { effectSource } from '../board/statModifiers.ts'
import { refreshAuras } from '../board/auras.ts'
import { automaticSlot, automaticSelection, usesAutomaticChoices } from './autoChoice.ts'
import { pendingSummonSlots } from '../board/board.ts'
import { resolveRampageAttack } from '../effects/combat/randomAttackRampage.ts'
import { resolveRepeat } from '../effects/control/repeat.ts'
import { afterAttack, resolveCombatDamage } from '../combat/combat.ts'
import { resolveReferences } from './resultReferences.ts'
import { conditionsMet } from './conditions.ts'
import { collectDeaths } from '../combat/deaths.ts'
import { finishSacrifice } from '../effects/board/sacrificeUnit.ts'
import { damageHero } from '../combat/damage.ts'
import { effectSelections } from './effectPlan.ts'
import { selectionAt } from './choicePlan.ts'
import { prepareReaction, queueTrigger } from './events.ts'
import { getEffectHandler } from '../effects/registry.ts'
import { placeSummonedUnit } from '../effects/board/summon.ts'
import { advanceProject, refreshProjects } from '../projects/projects.ts'
import { randomIndex } from '../random.ts'
import { checkHeroDefeats } from '../result.ts'
import type { BattleState, CaptureBattleCheckpoint, EffectResult, EffectSelections, ResolutionStep, TriggerStep } from '../types.ts'
import { planSteps } from './planSteps.ts'
import { playAutomaticSpell } from './play.ts'
import { turnStep } from '../turn/turnEffects.ts'
import { resolveEffectTargets } from '../effects/targets.ts'
import { cardSubject, recordEffectTargets } from '../history.ts'

function finishPlacement(state: BattleState, slot: number) {
  const pending = state.pendingSummon!

  if (pending.replace) {
    const victim = state.players[pending.boardOwner].board[slot]!

    setUnitHealth(victim, 0)
    delete victim.lastDamagedBy
    state.pendingSummon = null
    state.actionSteps.unshift({ kind: RESOLUTION_STEP.DEATHS }, { kind: RESOLUTION_STEP.REPLACE, pending: { ...pending, replace: false }, slot })

    return
  }

  const batch = placeSummonedUnit(state, slot)

  refreshAuras(state)
  if (batch) {
    for (const unit of batch.units) queueTrigger(state, batch.owner, unit, TRIGGER.ENTER)
  }
  refreshProjects(state)
}

export function resolveSummonPlacement(state: BattleState, slot: number, capture?: CaptureBattleCheckpoint) {
  finishPlacement(state, slot)
  runEffects(state, capture)
}

export function resumeChoice(state: BattleState, choices: EffectSelections, capture?: CaptureBattleCheckpoint) {
  const pending = state.pendingChoice!

  state.pendingChoice = null
  if (pending.step.kind === RESOLUTION_STEP.TRIGGER) {
    const play = pending.committedPlay
    const steps = planSteps(state, pending.step, { ...play?.choices, ...choices }, play?.historyIndex ?? pending.step.historyIndex)
    const queue = play ? state.actionSteps : state.events

    queue.unshift(...steps)
  }
  if (pending.step.kind === RESOLUTION_STEP.EFFECT) state.events.unshift({ ...pending.step, choices: { ...pending.step.choices, ...choices } })
  runEffects(state, capture)
}

type StepByKind = { [Step in ResolutionStep as Step['kind']]: Step }
type StepHandlers = {
  [Kind in keyof StepByKind]: (state: BattleState, step: StepByKind[Kind], queue: ResolutionStep[], capture?: CaptureBattleCheckpoint) => void
}

const STEP_HANDLERS: StepHandlers = {
  [RESOLUTION_STEP.REPEAT]: resolveRepeat,
  [RESOLUTION_STEP.RAMPAGE_ATTACK]: (state, step, _queue, capture) => resolveRampageAttack(state, step, capture),
  [RESOLUTION_STEP.COMBAT_DAMAGE](state, step, queue) {
    const request = resolveCombatDamage(state, step)

    if (request) resolveStep(state, request, queue)
  },
  [RESOLUTION_STEP.AFTER_ATTACK]: afterAttack,
  [RESOLUTION_STEP.TURN]: (state, step, _queue, capture) => turnStep(state, step, capture),
  [RESOLUTION_STEP.ADVANCE_PROJECT](state, step, queue) {
    advanceProject(state, step.owner, step.instanceId, step.nextProjectId)
    refreshAuras(state)
    queue.unshift({ kind: RESOLUTION_STEP.DEATHS })
  },
  [RESOLUTION_STEP.BLAST]: (state, step) => damageHero(state, step.owner, step.amount, false, step.damageSource, step.applier),
  [RESOLUTION_STEP.VICTORY_REQUEST](state, { owner, cardId }) {
    const allowed = state.allowedVictorySources

    if (allowed && !allowed.some(source => source.owner === owner && source.cardId === cardId)) return

    const reason = battleCards(state).get(cardId)?.victoryReason ?? BATTLE_END_REASON.CARD_EFFECT

    state.phase = BATTLE_PHASE.FINISHED
    state.result = { winner: owner, reason }
  },
  [RESOLUTION_STEP.REPLACE](state, step) {
    const slots = pendingSummonSlots(state, state.players[step.pending.boardOwner], step.pending)

    if (slots.length) {
      state.pendingSummon = step.pending
      if (slots.includes(step.slot)) finishPlacement(state, step.slot)
    }
  },
  [RESOLUTION_STEP.DEATHS](state, step, queue) {
    const historyStart = state.history.length
    const deaths = collectDeaths(state)

    if (step.destroyed) {
      step.destroyed.destroyedUnits = deaths.flatMap(({ owner, unit }) => step.destroyed!.targets?.includes(unit.instanceId)
        ? [{ owner, instanceId: unit.instanceId, cardId: unit.cardId }] : [])
    }
    if (step.sacrifice) {
      for (const entry of state.history.slice(historyStart)) entry.source ??= step.sacrifice.logSource
      finishSacrifice(state, queue, step.sacrifice, deaths)
    } else if (!state.events.length) checkHeroDefeats(state)
  },
  [RESOLUTION_STEP.ROLL](state, step, queue) {
    if (step.count <= 0) return

    const options = step.effect.options!
    const option = options[randomIndex(state, options.length)]

    queue.unshift({ kind: RESOLUTION_STEP.TRIGGER, owner: step.owner, source: step.source, trigger: TRIGGER.PLAY, effects: option.effects, context: { ...step.context, results: [] } },
      { ...step, count: step.count - 1 })
  },
  [RESOLUTION_STEP.TRIGGER](state, queued, queue) {
    const step = prepareReaction(state, queued)
    if (!step?.effects) return

    const plans = effectSelections(state, step.owner, step.source.instanceId, step.effects, undefined, step.context, true, step.path)

    const automatic = usesAutomaticChoices(state, step.owner)
    const first = selectionAt(plans, 0n) ?? {}

    if (!automatic && Object.keys(first).length) {
      state.pendingChoice = { owner: step.owner, step, options: plans }

      return
    }

    const choices = automatic ? automaticSelection(state, plans) : first

    queue.unshift(...planSteps(state, step, choices, step.historyIndex))
  },
  [RESOLUTION_STEP.EFFECT](state, step, queue, capture) {
    const handler = getEffectHandler(step.effect.type)

    if (!handler) throw new Error(`Unsupported effect '${step.effect.type}' on ${step.source.cardId}`)

    const historyStart = state.history.length
    const unit = state.players[step.owner].board.find(unit => unit?.instanceId === step.source.instanceId)
    const source = cardSubject(step.context?.sourceOwner ?? step.owner, unit ?? step.source)
    const resultIndex = step.resultIndex ?? 0
    const results = step.context?.results ?? []
    const result: EffectResult = results[resultIndex] ?? { type: step.effect.type, path: step.path }
    const resolved = step.effect.resultRefs ? resolveReferences(state, step.owner, step.effect, results) : { effect: step.effect, ids: undefined }

    if (!resolved) return

    const context = resolveEffectTargets({ state, ...step, effect: resolved.effect, resultIndex, results, result, capture })
    const ids = resolved.ids
    if (ids) context.targetIds = context.targetIds.filter(id => ids.includes(id))

    if (context.targetIds.length) result.targets = context.targetIds
    if (step.historyIndex !== undefined) recordEffectTargets(state, step.historyIndex, [...context.targetIds, ...context.secondaryIds])

    const branch = handler.apply(context, playAutomaticSpell)

    // A choice reruns the handler with the selected value. Publish its outcome only once.
    if (!state.pendingChoice) results[resultIndex] = result

    for (const entry of state.history.slice(historyStart)) entry.source ??= source
    const pending = state.pendingSummon
    if (pending) {
      pending.source = source
      if (pending.transform?.statBonus) pending.statSource = effectSource(step.owner, step.source, step.path)
      pending.result = result
    }

    if (result.destroyedUnits && queue[0]?.kind === RESOLUTION_STEP.DEATHS) {
      queue[0].destroyed = result
    }
    if (Array.isArray(branch)) queue.unshift(...branch)
    else if (branch?.resume) {
      queue.unshift({ ...step, resultIndex, effect: branch.effects[0], context: branch.context })
    } else if (branch) {
      const trigger: TriggerStep & { path: string } = { kind: RESOLUTION_STEP.TRIGGER, owner: step.owner, source: step.source,
        trigger: step.trigger, effects: branch.effects, path: branch.path, context: { ...(branch.context ?? step.context), results: [] } }

      if (branch.sacrifice) {
        if (queue[0]?.kind === RESOLUTION_STEP.DEATHS && !queue[0].sacrifice && !queue[0].destroyed) queue.shift()
        queue.unshift({ kind: RESOLUTION_STEP.DEATHS, sacrifice: { ...branch.sacrifice, result, next: trigger, logSource: source } })
      } else if (branch.selectTargets) queue.unshift(trigger)
      else queue.unshift(...planSteps(state, trigger, step.choices))
    }
    if (handler.refreshAuras) refreshAuras(state)
  },
}

function resolveStep<Kind extends keyof StepByKind>(
  state: BattleState, step: StepByKind[Kind] & { kind: Kind }, queue: ResolutionStep[], capture?: CaptureBattleCheckpoint,
) {
  STEP_HANDLERS[step.kind](state, step, queue, capture)
}

export function runEffects(state: BattleState, capture?: CaptureBattleCheckpoint) {
  let processed = 0
  let lowestRampageHealth = Infinity

  while (!state.result && !state.pendingChoice) {
    if (++processed > BATTLE_RULES.EVENT_LIMIT) throw new Error('Battle resolution exceeded its event limit')
    if (state.pendingSummon) {
      const pending = state.pendingSummon
      const fixed = designatedSlot(state, pending.boardOwner, pending.cardId)

      if (fixed === undefined && !pending.autoPlace && !usesAutomaticChoices(state, pending.controller)) return

      finishPlacement(state, fixed ?? automaticSlot(state, pending))
      continue
    }

    const queue = state.events.length ? state.events : state.actionSteps
    const step = queue.shift()

    if (!step) break
    if (step.kind === RESOLUTION_STEP.RAMPAGE_ATTACK) {
      // A long combat with steadily falling health is making progress, even across many queued triggers.
      const units = state.players.flatMap(player => player.board)
      const health = units.reduce((sum, unit) => sum + (unit?.health ?? 0), 0)

      if (health < lowestRampageHealth) {
        lowestRampageHealth = health
        processed = 0
      }
    }
    if (step.kind === RESOLUTION_STEP.EFFECT && !conditionsMet(state, step.owner, step.effect.conditions)) continue

    resolveStep(state, step, queue, capture)
    if (step.kind === RESOLUTION_STEP.TRIGGER && state.pendingChoice) return

    refreshProjects(state)
  }
  if (state.result) {
    state.events = []
    state.actionSteps = []
    state.pendingSummon = null
    state.pendingChoice = null
  }
}
