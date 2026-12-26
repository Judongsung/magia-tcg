import assert from 'node:assert/strict'
import { BATTLE_ACTION as ACTION, PLAYER_INDEX } from '../../../../../src/constants/battle/rules.ts'
import { ACTIONS, MAX_VALUE, POLICY_COLUMNS } from '../../../policy/features.ts'
import { turnStage } from '../dataset/classify.ts'
import { BOARD, boardStanding } from '../extraction/board.ts'

export const START = { FIRST: 'first', SECOND: 'second' } as const
export const ROLE = {
  DEVELOP: 'develop', TRADE: 'trade', FACE: 'face', RESOURCE: 'resource', OTHER: 'other',
} as const

const COLUMN = Object.fromEntries(POLICY_COLUMNS.map((key, index) => [key, index]))
const ACTION_COLUMNS = ACTIONS.map(a => COLUMN['action.' + a])

function actionAt(row: Int8Array) {
  const index = ACTION_COLUMNS.findIndex(column => row[column] === 1)
  assert.ok(index >= 0 && ACTION_COLUMNS.every((column, i) => row[column] === Number(index === i)),
    'Expected one encoded action')

  return ACTIONS[index]
}

// This describes the selected action, not its eventual result. A unit that
// draws cards still counts as development. A trade need not kill either unit.
function actionRole(action: typeof ACTIONS[number], row: Int8Array) {
  if (action === ACTION.ATTACK) return row[COLUMN.hero] ? ROLE.FACE : ROLE.TRADE
  if (action === ACTION.MANA_TOKEN) return ROLE.RESOURCE
  if (action === ACTION.SUMMON || action === ACTION.PLACE_SUMMON || action === ACTION.EQUIP ||
      action === ACTION.PROJECT || row[COLUMN.chosenSummon] > 0) return ROLE.DEVELOP
  if (row[COLUMN.chosenDraw] > 0 || row[COLUMN.chosenMana] > 0 ||
      row[COLUMN['active.createCard']] || row[COLUMN['active.searchCard']]) return ROLE.RESOURCE

  return ROLE.OTHER
}

export function decisionStratum(row: Int8Array, turn: number, first: boolean) {
  assert.equal(row.length, POLICY_COLUMNS.length)
  assert.ok(Number.isSafeInteger(turn) && turn > 0)
  assert.equal(row[COLUMN.turn], Math.min(MAX_VALUE, turn), 'Turn mismatch in policy input')
  const difference = (field: string) => row[COLUMN['own.' + field]] - row[COLUMN['enemy.' + field]]
  // The policy pack is already relative to the decision maker, including on opponent turns.
  const margin = { units: difference('units'), attack: difference('attack'), health: difference('unitHealth') }
  const board = boardStanding(margin, PLAYER_INDEX.PLAYER)
  const hp = difference('health')
  const health = hp === 0 ? BOARD.EVEN : hp > 0 ? BOARD.AHEAD : BOARD.BEHIND
  const start = first ? START.FIRST : START.SECOND
  const action = actionAt(row)
  const role = actionRole(action, row)
  const ownTurn = first === (turn % 2 === 1)
  const primary = ownTurn && action !== ACTION.SELECT_EFFECT && action !== ACTION.PLACE_SUMMON

  return { start, board, health, hp, phase: turnStage(turn), action, role, ownTurn, primary }
}

type Decision = ReturnType<typeof decisionStratum> & { atLimit: boolean }
type Histogram = Record<string, number>

function group() {
  return { count: 0, phase: {} as Histogram, health: {} as Histogram, role: {} as Histogram,
    action: {} as Histogram, archetype: {} as Histogram }
}

export function distribution() {
  const all: Record<string, ReturnType<typeof group>> = {}
  const pool: typeof all = {}
  const excluded = { offTurn: 0, followUp: 0, atLimit: 0 }

  function add(row: Decision, archetype: string) {
    const key = row.start + '-' + row.board
    function count(groups: typeof all) {
      const bin = groups[key] ??= group()
      bin.count++
      for (const name of ['phase', 'health', 'role', 'action'] as const) {
        const value = row[name]
        bin[name][value] = (bin[name][value] ?? 0) + 1
      }
      bin.archetype[archetype] = (bin.archetype[archetype] ?? 0) + 1
    }

    count(all)
    if (!row.ownTurn) excluded.offTurn++
    else if (!row.primary) excluded.followUp++
    else if (row.atLimit) excluded.atLimit++
    else count(pool)
  }

  return { all, pool, excluded, add }
}
