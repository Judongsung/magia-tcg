import assert from 'node:assert/strict'
import { BATTLE_EVENT } from '../../../../src/constants/battle/events.ts'
import { BATTLE_ACTION, HERO_TARGET } from '../../../../src/constants/battle/rules.ts'
import { CARD_ZONE } from '../../../../src/constants/cards/effects.ts'
import { opponent } from '../../../../src/game/battle/players.ts'
import type { BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import type { ActionRecord } from '../../../ai-simulation/matches/match.ts'
import { OBJECT_COLUMNS, RESOURCE_COLUMNS, objectChange, snapshot } from '../../policy/consequences.ts'
import type { Entities } from '../../policy/entities.ts'
import { reward, turnBoundary } from '../../selfplay/turn.ts'

const { ATTACK, SUMMON, CAST, POWER, EQUIP, PROJECT, MANA_TOKEN, END_TURN } = BATTLE_ACTION
const REPLIES: string[] = [ATTACK, SUMMON, CAST, POWER, EQUIP, PROJECT, MANA_TOKEN, END_TURN]
const EXTRA = ['health', 'units', 'fatigueDamage', 'returned']
const ARRIVALS = OBJECT_COLUMNS.indexOf('newBoardCards')
export const TARGETS = {
  replies: REPLIES,
  events: ['attackHero', 'attackUnit', 'cast'],
  resources: [...RESOURCE_COLUMNS, ...EXTRA, ...EXTRA.map(k => 'enemy.' + k)],
  units: ['onBoard', ...OBJECT_COLUMNS.slice(0, ARRIVALS)],
}

type Position = ReturnType<typeof snapshot>
type Target = {
  terminal: number | null
  first?: number
  events?: number[]
  resources?: number[]
  units?: number[][]
}
type Origin = { before: Position; played?: number; history: number; target: Target }
type Window = { owner: PlayerIndex; origins: Origin[]; first?: number; events: number[] }

function changes(origin: Origin, after: Position, state: BattleState, owner: PlayerIndex) {
  const { before, played } = origin
  const resources = after.resources.map((n, i) => n - before.resources[i])
  const units: number[][] = []
  const returned = [0, 0]
  for (const [id, unit] of before.visible) {
    const current = after.visible.get(id)
    const onBoard = current?.zone === CARD_ZONE.BOARD
    if (unit.zone === CARD_ZONE.EXILE && onBoard) returned[unit.side]++
    if (unit.zone === CARD_ZONE.BOARD || id === played) {
      assert.ok(unit.index !== undefined)
      units.push([unit.index, Number(onBoard), ...objectChange(unit, current)])
    }
  }
  const since = state.history.slice(origin.history)
  for (const [side, seat] of [owner, opponent(owner)].entries()) {
    const prev = before.view.players[seat]
    const now = after.view.players[seat]
    let fatigue = 0
    for (const event of since) {
      if (event.owner === seat && event.kind === BATTLE_EVENT.FATIGUE) fatigue += event.amount
    }
    resources.push(now.health - prev.health, now.board.filter(Boolean).length - prev.board.filter(Boolean).length,
      fatigue, returned[side])
  }

  return { resources, units }
}

// Observe every action, including steps with no policy row. A change in decision
// owner alone is not a new turn. Resolve each window before the next normal move.
export function futureLabels() {
  const windows = new Map<number, Window>()
  const labels = new Map<number, Target>()

  function observe(state: BattleState, entry: ActionRecord, zones?: Entities['zones']) {
    const { action, owner, turn, step } = entry
    const ordinary = state.active === owner && turnBoundary(state)
    if (ordinary) {
      for (const [start, window] of windows) {
        if (turn <= start) continue
        if (window.owner === owner) {
          const after = snapshot(state, owner)
          for (const origin of window.origins) {
            Object.assign(origin.target, changes(origin, after, state, owner),
              { first: window.first, events: window.events })
          }
          windows.delete(start)
        } else {
          const index = REPLIES.indexOf(action.type)
          assert.ok(index >= 0, 'Unexpected ordinary opponent action')
          window.first ??= index
          if (action.type === ATTACK) window.events[action.target === HERO_TARGET ? 0 : 1] = 1
          if (action.type === CAST) window.events[2] = 1
        }
      }
    }
    if (!zones) return
    assert.ok(state.active === owner && !labels.has(step))
    const window: Window = windows.get(turn) ?? { owner, origins: [], events: TARGETS.events.map(() => 0) }
    const target = { terminal: null }
    const played = action.type === SUMMON ? action.instanceId : undefined
    window.origins.push({ before: snapshot(state, owner, zones), played, history: state.history.length, target })
    windows.set(turn, window)
    labels.set(step, target)
  }

  function finish(winner: PlayerIndex | null) {
    // If play ended during either turn, there is no next-turn state or full reply.
    for (const { owner, origins } of windows.values()) {
      for (const { target } of origins) target.terminal = reward(winner, owner)
    }

    return labels
  }

  return { observe, finish }
}
