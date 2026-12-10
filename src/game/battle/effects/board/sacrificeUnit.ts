import { RESOLUTION_STEP } from '../../../../constants/battle/events.ts'
import { EFFECT, EFFECT_TARGET } from '../../../../constants/cards/effects.ts'
import { markUnitForDeath } from '../../combat/deaths.ts'
import { calculateBoardAuras } from '../../board/calculateBoardAuras.ts'
import type { BattleState, BattleUnit, PendingSacrifice, ResolutionStep, SacrificeRequest } from '../../types.ts'
import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

export const sacrificeUnit: EffectHandler = {
  apply(context) {
    const { state, effect, path } = context
    const targets = unitTargets(context)
    const stats = targets.length ? calculateBoardAuras(state) : undefined
    const offerings: SacrificeRequest['offerings'] = []

    for (const unit of targets) {
      const attack = stats?.attacks.get(unit) ?? unit.attack
      const health = stats?.bonuses.get(unit)?.currentHealth ?? unit.health

      if (markUnitForDeath(unit)) offerings.push({ attack, health, instanceId: unit.instanceId })
    }

    if (offerings.length) return { effects: effect.effects ?? [], path, sacrifice: { offerings } }
  },
}

export function finishSacrifice(state: BattleState, queue: ResolutionStep[], request: PendingSacrifice,
  deaths: readonly { unit: BattleUnit }[]) {
  const { next, offerings } = request
  const sacrificed = offerings.filter(entry => deaths.some(({ unit }) => unit.instanceId === entry.instanceId))

  if (!sacrificed.length) return
  const attack = sacrificed.reduce((sum, unit) => sum + unit.attack, 0)
  const health = sacrificed.reduce((sum, unit) => sum + unit.health, 0)

  Object.assign(request.result, { sacrificedCount: sacrificed.length, sacrificedAttack: attack, sacrificedHealth: health })
  if (next.effects?.length) queue.unshift(next)

  // A self buff inheriting the sacrifice resolves before the victims' death reactions.
  const follow = queue[0]
  if (queue === state.events || follow?.kind !== RESOLUTION_STEP.EFFECT
    || follow.effect.type !== EFFECT.BUFF || follow.effect.target !== EFFECT_TARGET.SELF) return

  const refs = follow.effect.resultRefs
  if ([refs?.attack, refs?.health].some(ref => ref && follow.context?.results?.[ref.resultIndex] === request.result)) {
    queue.shift()
    state.events.unshift(follow)
  }
}
