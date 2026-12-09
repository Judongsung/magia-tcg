import { PLAYER_INDICES } from '../../../../constants/battle/rules.ts'
import { STAT } from '../../../../constants/battle/stats.ts'
import { RESOLUTION_STEP } from '../../../../constants/battle/events.ts'
import { canAttackMinion, resolveAttack } from '../../combat/combat.ts'
import { cloneBattleState } from '../../copyPreviewState.ts'
import { randomIndex } from '../../random.ts'
import type { BattleState, CaptureBattleCheckpoint, ResolutionStep } from '../../types.ts'
import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

type RampageAttack = Extract<ResolutionStep, { kind: typeof RESOLUTION_STEP.RAMPAGE_ATTACK }>

function combatPosition(state: BattleState) {
  // Each forced attack increments these counters even when nobody can affect the battle.
  const players = state.players.map(player => ({
    ...player, stats: { ...player.stats, [STAT.ATTACKS]: undefined, [STAT.TURN_ATTACKS]: undefined },
  }))

  return JSON.stringify(players)
}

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

  if (!attacker || !canAttackMinion(state, attacker)) return

  const targets = PLAYER_INDICES.flatMap(side => state.players[side].board.flatMap(unit =>
    unit && unit.health > 0 && unit !== attacker ? [{ owner: side, id: unit.instanceId }] : []))

  if (!targets.length) return

  const position = combatPosition(state)
  const previous = step.lastAttack
  const unchangedTargets = previous?.position === position
    ? [...new Set([...previous.unchangedTargets, previous.targetId])] : []

  // Compare only after retaliation, deaths and all on-attack effects have resolved.
  if (targets.every(target => unchangedTargets.includes(target.id))) return

  capture?.(cloneBattleState(state))

  const target = targets[randomIndex(state, targets.length)]

  state.actionSteps.unshift({ ...step, lastAttack: { position, targetId: target.id, unchangedTargets } })
  resolveAttack(state, owner, attackerId, target.id, target.owner)
}
