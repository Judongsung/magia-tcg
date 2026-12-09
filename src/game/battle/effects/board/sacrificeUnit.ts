import { EFFECT, EFFECT_TARGET } from '../../../../constants/cards/effects.ts'
import { RESOLUTION_STEP } from '../../../../constants/battle/events.ts'
import { markUnitForDeath } from '../../combat/deaths.ts'
import { calculateBoardAuras } from '../../board/calculateBoardAuras.ts'
import type { BattleState, BattleUnit, PendingSacrifice, ResolutionStep, SacrificeRequest } from '../../types.ts'
import { boardUnit, unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const sacrificeUnit: EffectHandler = {
  apply(context) {
    const { state, effect, path } = context
    const targets = unitTargets(context)
    const trackDeaths = Boolean(effect.gainSacrificedStats || effect.effects?.length)
    const stats = targets.length && trackDeaths ? calculateBoardAuras(state) : undefined
    const offerings: SacrificeRequest['offerings'] = []

    for (const unit of targets) {
      const attack = stats?.attacks.get(unit) ?? unit.attack
      const health = stats?.bonuses.get(unit)?.currentHealth ?? unit.health

      if (markUnitForDeath(unit) && trackDeaths) offerings.push({ attack, health, instanceId: unit.instanceId })
    }

    if (offerings.length) return { effects: effect.effects ?? [], path, sacrifice: { offerings, gainStats: Boolean(effect.gainSacrificedStats) } }
  },
}

export function finishSacrifice(state: BattleState, queue: ResolutionStep[], request: PendingSacrifice,
  deaths: readonly { unit: BattleUnit }[]) {
  const { next, offerings, gainStats } = request
  const sacrificed = offerings.filter(entry => deaths.some(({ unit }) => unit.instanceId === entry.instanceId))

  if (!sacrificed.length) return
  const attack = sacrificed.reduce((sum, unit) => sum + unit.attack, 0)
  const health = sacrificed.reduce((sum, unit) => sum + unit.health, 0)

  if (next.effects?.length) queue.unshift({ ...next, context: { ...next.context, sacrificedStats: { attack, health } } })
  if (!gainStats || !boardUnit(state, next.source.instanceId)) return

  // Grant the stats before death reactions and before selecting the follow-up target.
  state.events.unshift({ kind: RESOLUTION_STEP.EFFECT, owner: next.owner, source: next.source, trigger: next.trigger,
    path: next.path, context: next.context, choices: {}, targetIds: [next.source.instanceId],
    effect: { type: EFFECT.BUFF, target: EFFECT_TARGET.SELF, attack, health } })
}
