import { BATTLE_ACTION, HERO_TARGET, MANA_TOKEN_ID } from '../../src/constants/battle/rules.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../src/game/battle/types.ts'
import { boardMargin, boardStanding } from '../ai-training/reinforcement/preference/extraction/board.ts'

export { BOARD } from '../ai-training/reinforcement/preference/extraction/board.ts'

const ATTACK = { FACE: 'attack-hero', UNIT: 'attack-unit' } as const

export function actionKind(action: BattleAction) {
  if (action.type !== BATTLE_ACTION.ATTACK) return action.type

  return action.target === HERO_TARGET ? ATTACK.FACE : ATTACK.UNIT
}

// Use the same public estimate as the policy for an unidentified enemy.
export function decisionContext(state: BattleState, owner: PlayerIndex) {
  const own = state.players[owner]
  const enemy = state.players[1 - owner]
  const margin = boardMargin(enemy.board.some(u => u?.concealedCost !== undefined)
    ? planningPosition(state, owner).view : state)
  const sign = owner === 0 ? 1 : -1

  return {
    board: boardStanding(margin, owner),
    units: sign * margin.units, attack: sign * margin.attack, unitHealth: sign * margin.health,
    heroHealth: own.health - enemy.health, mana: own.mana,
    token: own.hand.some(card => card.cardId === MANA_TOKEN_ID),
    ownTurn: state.active === owner, round: Math.ceil(state.turn / 2),
  }
}
