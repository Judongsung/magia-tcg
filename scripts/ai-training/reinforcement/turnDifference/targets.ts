import assert from 'node:assert/strict'
import { COMBAT_TAGS as TAG } from '../../../../src/constants/battle/rules.ts'
import { STATUS } from '../../../../src/constants/battle/mechanics.ts'
import { planningPosition } from '../../../../src/game/ai/planning.ts'
import { hasActiveTaunt } from '../../../../src/game/battle/board/concealment.ts'
import { opponent } from '../../../../src/game/battle/players.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../../../../src/game/battle/types.ts'

export const TURN_RESULT = {
  CONTINUE: 'continue', WIN: 'win', LOSS: 'loss', DRAW: 'draw',
} as const

// Null means unobservable. A real zero, including an empty board, remains a target.
function side(state: BattleState, side: PlayerIndex, enemy: boolean) {
  const player = state.players[side]
  const board = player.board.filter((unit): unit is BattleUnit => !!unit && unit.health > 0)
  const concealed = board.filter(unit => unit.concealedCost !== undefined).length
  const hidden = enemy && concealed > 0
  const total = (value: (unit: BattleUnit) => number | boolean) =>
    hidden ? null : board.reduce((sum, unit) => sum + Number(value(unit)), 0)
  const tagged = (tag: string) => total(unit => unit.tags.includes(tag))

  return {
    heroHealth: player.health,
    heroPoison: player.statuses[STATUS.POISON]?.stacks ?? 0,
    units: board.length,
    attack: total(unit => unit.attack),
    health: board.some(unit => unit.tags.includes(TAG.INSCRUTABLE)) ? null : total(unit => unit.health),
    shield: tagged(TAG.SHIELD),
    taunt: board.filter(hasActiveTaunt).length,
    stealth: tagged(TAG.STEALTH),
    immune: tagged(TAG.IMMUNE),
    cooling: total(unit => !!unit.statuses?.[STATUS.COOLING]),
    poison: total(unit => unit.statuses?.[STATUS.POISON]?.stacks ?? 0),
    concealed,
  }
}

export function boardTargets(state: BattleState, owner: PlayerIndex) {
  const { view } = planningPosition(state, owner)
  const own = side(view, owner, false)
  const enemy = side(view, opponent(owner), true)
  const fields = Object.keys(own)
  const values = [...Object.values(own), ...Object.values(enemy)]
  assert.ok(values.every(v => v === null || Number.isFinite(v)))

  return { fields: [...fields.map(k => 'own.' + k), ...fields.map(k => 'enemy.' + k)], values }
}

export function outcome(winner: PlayerIndex | null, owner: PlayerIndex) {
  if (winner === null) return TURN_RESULT.DRAW

  return winner === owner ? TURN_RESULT.WIN : TURN_RESULT.LOSS
}
