import { PLAYER_INDICES } from '../../../constants/battle/rules.ts'
import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { resolveAttack } from '../combat/combat.ts'
import { unitHasAttackProtection } from '../hooks.ts'
import { randomIndex } from '../random.ts'
import type { BattleState, CaptureBattleCheckpoint, ResolutionStep } from '../types.ts'
import { unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

type RampageAttack = Extract<ResolutionStep, { kind: typeof RESOLUTION_STEP.RAMPAGE_ATTACK }>

export const randomAttackRampage: EffectHandler = {
  apply(context) {
    const { state } = context

    for (const attacker of unitTargets(context)) {
      const attackerId = attacker.instanceId
      const pending = state.actionSteps.some(step => step.kind === RESOLUTION_STEP.RAMPAGE_ATTACK && step.attackerId === attackerId)

      if (pending || attacker.health <= 0) continue

      const owner = state.players[0].board.includes(attacker) ? 0 : 1
      const afterAttack = state.actionSteps.findIndex(step => step.kind === RESOLUTION_STEP.AFTER_ATTACK && step.attackerId === attackerId)

      state.actionSteps.splice(afterAttack + 1, 0, { kind: RESOLUTION_STEP.RAMPAGE_ATTACK, owner, attackerId })
    }
  },
}

export function resolveRampageAttack(state: BattleState, step: RampageAttack, capture?: CaptureBattleCheckpoint) {
  const { owner, attackerId } = step
  const attacker = state.players[owner].board.find(unit => unit?.instanceId === attackerId)

  if (!attacker || attacker.health <= 0) return

  const targets = PLAYER_INDICES.flatMap(side => state.players[side].board.flatMap(unit =>
    unit && unit.health > 0 && unit !== attacker && !unitHasAttackProtection(state, side, unit.instanceId)
      ? [{ owner: side, id: unit.instanceId }] : []))

  if (!targets.length) return

  capture?.(structuredClone(state))

  const target = targets[randomIndex(state, targets.length)]

  state.actionSteps.unshift(step)
  resolveAttack(state, owner, attackerId, target.id, target.owner)
}
