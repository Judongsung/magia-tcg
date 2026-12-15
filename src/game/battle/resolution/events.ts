import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { LIVE_SOURCE_TRIGGERS, TURN_EVENTS } from '../../../constants/battle/hooks.ts'
import { CARD_ZONE, TRIGGER } from '../../../constants/cards/effects.ts'
import { targetCandidates } from '../effects/targets.ts'
import type { CardEffect } from '../../cards/definition.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { inFormation } from '../board/positions.ts'
import { heroPowerInstanceId } from '../players.ts'
import { conditionsMet } from './conditions.ts'
import type { BattleCard, BattleState, EffectTrigger, PlayerIndex, TriggerContext, TriggerStep } from '../types.ts'

function triggerCandidates(state: BattleState, source: BattleCard, trigger: EffectTrigger) {
  const rules = battleCards(state).get(source.cardId)?.effects

  return rules?.flatMap((rule, index) => rule.trigger === trigger ? [{ rule, index }] : []) ?? []
}

export function queueTrigger(state: BattleState, owner: PlayerIndex, source: BattleCard, trigger: EffectTrigger, context?: TriggerContext) {
  const candidates = triggerCandidates(state, source, trigger)
  if (!candidates.length) return

  state.events.push({ kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger, context, candidates })
}

export function prepareReaction(state: BattleState, step: TriggerStep): TriggerStep | undefined {
  // Scheduled and nested effects already belong to an activated ability.
  if (step.effects) return step

  const { owner, source, trigger } = step
  const candidates = step.candidates ?? triggerCandidates(state, source, trigger)
  if (!candidates.length) return

  const player = state.players[owner]
  const held = trigger === TRIGGER.DISCARD_WHILE_HELD

  if (held && !player.hand.some(entry => entry.instanceId === source.instanceId && entry.cardId === source.cardId)) return

  const hero = source.instanceId === heroPowerInstanceId(owner)
  const hostId = TURN_EVENTS.some(event => event === trigger) ? step.context?.hostId : undefined
  const unit = hostId === undefined
    ? player.board.find(entry => entry?.instanceId === source.instanceId && entry.cardId === source.cardId)
    : player.board.find(entry => entry?.instanceId === hostId)
  const card = hostId === undefined ? unit
    : unit?.equipment?.find(item => item.instanceId === source.instanceId && item.cardId === source.cardId)
  const subscriber = hero ? player : card

  if (!hero && LIVE_SOURCE_TRIGGERS.some(event => event === trigger) && (!unit || unit.health <= 0 || !card)) return

  const effects = []

  for (const { rule, index } of candidates) {
    if (rule.sourceInFormation && (!unit || !inFormation(state, owner, unit))) continue
    if (!conditionsMet(state, owner, rule.conditions)) continue

    if (rule.turnLimit) {
      if (rule.target && !rule.optionalTarget
        && !targetCandidates(state, owner, source.instanceId, rule.target, rule, step.context).length) continue

      const counter = rule.activeZone === CARD_ZONE.HAND || held
        ? player.hand.find(entry => entry.instanceId === source.instanceId)
        : subscriber

      if (!counter || !consumeTriggerUse(state, owner, counter, rule.turnLimit, index)) continue
    }

    const { trigger: _trigger, ...effect } = rule

    effects.push({ ...effect, definitionIndex: index })
  }

  if (effects.length) return { kind: step.kind, owner, source, trigger, effects, context: step.context, path: step.path }
}

function consumeTriggerUse(state: BattleState, owner: PlayerIndex, counter: Pick<BattleCard, 'triggerUses'>,
  { count, upgrade }: NonNullable<CardEffect['turnLimit']>, index: number) {
  const limit = upgrade && conditionsMet(state, owner, upgrade.conditions) ? upgrade.count : count
  const previous = counter.triggerUses?.[index]
  const used = previous?.turn === state.turn ? previous.count : 0

  if (used >= limit) return false

  counter.triggerUses ??= {}
  counter.triggerUses[index] = { turn: state.turn, count: used + 1 }

  return true
}
