import { BATTLE_ACTION, PLAYER_INDICES } from '../../../../../src/constants/battle/rules.ts'
import { directAttackPressure } from '../../../../../src/game/ai/directAttackPressure.ts'
import { planningPosition } from '../../../../../src/game/ai/planning.ts'
import type { BattleState, PlayerIndex } from '../../../../../src/game/battle/types.ts'
import type { ActionRecord } from '../../../../ai-simulation/matches/match.ts'
import { sourceKey, type Candidate } from '../../../policy/actions.ts'
import { turnStage } from '../dataset/classify.ts'
import { boardMargin, trackLead, type Swing } from './board.ts'
import type { Ranking } from './ranking.ts'

export const REASON = {
  ENDING: 'ending', GAIN: 'board-gain', LOSS: 'board-loss', DANGER: 'hero-danger',
  LOW_HAND: 'low-hand', LOW_DECK: 'low-deck', DISAGREEMENT: 'disagreement', RANDOM: 'random',
} as const
export type Reason = ReturnType<typeof turnStage> | typeof REASON[keyof typeof REASON]
const ENDING_TURNS = 2
const LOW_HAND = 2
const LOW_DECK = 3
export type Decision = Ranking & {
  turn: number; owner: PlayerIndex; signature: string; reasons: Set<Reason>; swings: Swing[]
}

export function tagEnding(choices: Decision[], lastTurn: number) {
  for (const choice of choices) {
    if (lastTurn - choice.turn < ENDING_TURNS) choice.reasons.add(REASON.ENDING)
  }
}

export function situation(state: BattleState, owner: PlayerIndex, pair: Ranking) {
  const reasons = new Set<Reason>([turnStage(state.turn)])
  const player = state.players[owner]
  if (pair.before !== pair.after) reasons.add(REASON.DISAGREEMENT)
  if (player.hand.length <= LOW_HAND) reasons.add(REASON.LOW_HAND)
  if (player.deck.length <= LOW_DECK) reasons.add(REASON.LOW_DECK)
  const projected = directAttackPressure(planningPosition(state, owner).view, owner)
  if (projected >= player.health) reasons.add(REASON.DANGER)

  return reasons
}

export function decision(state: BattleState, owner: PlayerIndex, pair: Ranking, candidates: Candidate[]): Decision {
  const moves = [pair.original, pair.alternative].map(i => sourceKey(candidates[i].action)).sort()
  const signature = JSON.stringify([state.turn, owner, moves])

  return { ...pair, owner, turn: state.turn, signature, reasons: situation(state, owner, pair), swings: [] }
}

// Observe forced actions too. They can finish a spell or a summon even though
// they are not eligible training decisions on their own.
export function trackSwings() {
  const check = trackLead()
  const latest = new Map<PlayerIndex, Decision>()
  const deployed = new Map<PlayerIndex, Decision>()

  return (state: BattleState, entry: ActionRecord, next: BattleState, choice?: Decision) => {
    if (choice) latest.set(entry.owner, choice)
    const after = boardMargin(next)
    const actor = latest.get(state.active)
    if (actor?.turn === entry.turn && entry.action.type !== BATTLE_ACTION.END_TURN) {
      const before = boardMargin(state)
      if (before.units !== after.units || before.attack !== after.attack || before.health !== after.health) {
        deployed.set(state.active, actor)
      }
    }
    const swing = check(entry.step, entry.turn, after)
    if (!swing) return
    for (const owner of PLAYER_INDICES) {
      const recent = latest.get(owner)
      if (!recent || entry.turn - recent.turn > 1) continue
      const setup = deployed.get(owner)
      const anchor = owner !== state.active && setup?.turn === recent.turn ? setup : recent
      anchor.reasons.add(owner === swing.to ? REASON.GAIN : REASON.LOSS)
      anchor.swings.push(swing)
    }
  }
}
