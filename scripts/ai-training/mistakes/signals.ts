import { BATTLE_EVENT } from '../../../src/constants/battle/events.ts'
import { BATTLE_ACTION as A, BATTLE_FIELD, HERO_TARGET } from '../../../src/constants/battle/rules.ts'
import { EFFECT, TRIGGER } from '../../../src/constants/cards/effects.ts'
import { summonCapacity } from '../../../src/game/battle/board/board.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { findHero } from '../../../src/game/heroes/registry.ts'
import { conditionsMet } from '../../../src/game/battle/resolution/conditions.ts'
import type { BattleAction, BattleState, BattleUnit } from '../../../src/game/battle/types.ts'
import type { ActionRecord, MatchRecord } from '../../ai-simulation/matches/match.ts'
import { ANALYZED } from './source.ts'

export const CATEGORY = {
  LETHAL: 'lethal', SURVIVAL: 'survival', TRADE: 'trade', ORDER: 'order', MANA: 'mana',
  HAND: 'hand', BOARD: 'board', COMBO: 'combo', TARGET: 'target',
} as const
export type Category = typeof CATEGORY[keyof typeof CATEGORY]
export type Decision = { before: BattleState; entry: ActionRecord; after: BattleState }
export type Signal = { category: Category; severity: number; later?: number }
const FINISH_BUFFER = 5
const THREAT_BUFFER = 4
const TARGET_WASTE = 2

export function unit(state: BattleState, id: number) {
  return state.players.flatMap(p => p.board).find((u): u is BattleUnit => u?.instanceId === id)
}

export function playedEffects(state: BattleState, action: BattleAction) {
  const player = state.players[ANALYZED]
  const source = BATTLE_FIELD.INSTANCE_ID in action && player.hand.find(c => c.instanceId === action.instanceId)
  const effects = action.type === A.POWER ? findHero(player.heroId)?.power.effects
    : source ? battleCards(state).get(source.cardId)?.effects : undefined

  return effects?.filter(effect => effect.trigger === TRIGGER.PLAY || effect.trigger === TRIGGER.ENTER) ?? []
}

export function unmet(state: BattleState, action: BattleAction) {
  return playedEffects(state, action).filter(e => e.conditions?.length && !conditionsMet(state, ANALYZED, e.conditions)).length
}

export function blockedSummons(state: BattleState, action: BattleAction) {
  const requested = playedEffects(state, action).reduce((sum, e) =>
    e.type === EFFECT.SUMMON && !e.resultRefs && conditionsMet(state, ANALYZED, e.conditions) ? sum + (e.amount ?? 1) : sum, 0)
  const capacity = summonCapacity(state, state.players[ANALYZED]) - Number(action.type === A.SUMMON)

  return Math.max(0, requested - Math.max(0, capacity))
}

export function wasted(state: BattleState, action: BattleAction) {
  if (action.type === A.ATTACK && action.target !== HERO_TARGET) {
    const defender = unit(state, action.target)
    const attacker = unit(state, action.attackerId)

    return attacker && defender ? Math.max(0, attacker.attack - defender.health) : 0
  }
  if (!(BATTLE_FIELD.CHOICES in action) || !action.choices) return 0
  const ids = Object.values(action.choices).filter((x): x is number => typeof x === 'number')
  const target = ids.length === 1 && unit(state, ids[0])
  if (!target) return 0

  let excess = 0
  for (const effect of playedEffects(state, action)) {
    if (!effect.amount || effect.resultRefs || !conditionsMet(state, ANALYZED, effect.conditions)) continue
    if (effect.type === EFFECT.DAMAGE) excess = Math.max(excess, effect.amount - target.health)
    if (effect.type === EFFECT.REPAIR || effect.type === EFFECT.HEAL) {
      excess = Math.max(excess, effect.amount - (target.maxHealth - target.health))
    }
  }

  return excess
}

export function signals(turn: Decision[], index: number, match: MatchRecord): Signal[] {
  const { before, entry, after } = turn[index]
  const { action } = entry
  const [own, enemy] = before.players
  const last = turn.at(-1)!
  const result: Signal[] = []
  const risk = (category: Category, severity: number, later?: number) => {
    if (severity > 0) result.push({ category, severity, later })
  }
  const ready = own.board.reduce((n, u) => n + (u && !u.attacked ? u.attack : 0), 0)
  const pressure = enemy.board.reduce((n, u) => n + (u?.attack ?? 0), 0)
  if (last.after.result?.winner === ANALYZED) return result
  if (enemy.health <= ready + FINISH_BUFFER) risk(CATEGORY.LETHAL, 1 + Math.max(0, ready - enemy.health))
  if (match.result?.winner === 1 && match.turns === before.turn + 1 && own.health <= pressure + THREAT_BUFFER) {
    risk(CATEGORY.SURVIVAL, 1 + Math.max(0, pressure - own.health))
  }
  if (action.type === A.ATTACK) {
    const attacker = unit(before, action.attackerId)
    if (attacker && !unit(after, action.attackerId)) risk(CATEGORY.TRADE, 1 + attacker.attack)
    const buff = turn.slice(index + 1).find(step => {
      const prev = unit(step.before, action.attackerId)
      const next = unit(step.after, action.attackerId)

      return prev && next && next.attack > prev.attack
    })
    if (buff) risk(CATEGORY.ORDER, 1, buff.entry.step)
  }
  if (action.type === A.MANA_TOKEN && last.entry.action.type === A.END_TURN) risk(CATEGORY.MANA, last.before.players[ANALYZED].mana)
  const burns = after.history.slice(before.history.length).filter(e => e.kind === BATTLE_EVENT.BURN && e.owner === ANALYZED)
  risk(CATEGORY.HAND, burns.length)
  risk(CATEGORY.BOARD, blockedSummons(before, action))
  risk(CATEGORY.COMBO, unmet(before, action))
  const excess = wasted(before, action)
  if (excess >= TARGET_WASTE) risk(CATEGORY.TARGET, excess)

  return result
}
