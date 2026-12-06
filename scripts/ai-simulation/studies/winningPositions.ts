import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { BATTLE_ACTION, HERO_TARGET, COMBAT_TAGS } from '../../../src/constants/battle/rules.ts'
import { placeUnit } from '../../../src/game/battle/board/board.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import { verifyWitness, type TacticalCase } from '../pattern/tactics.ts'

const FIXTURES = new URL('../pattern/cases/', import.meta.url)
const RECRUIT = 'emp-recruit'
const GUARD = 'emp-guard'

// Keep the real hand and deck. Vary shield, attack order and available attacks while preserving a verified win.
function tauntPositions(example: TacticalCase) {
  const variants: TacticalCase[] = []
  for (const small of [1, 2]) for (const strong of [1, 2, 3, 4]) for (const shield of small === 2 ? [false, true] : [false]) {
    const state = structuredClone(example.state)
    const owner = state.active
    const other = opponent(owner)
    const line: TacticalCase['winningLine'] = []

    for (const player of state.players) player.board.fill(null)
    state.hooks = undefined
    state.players[other].health = 5 * strong
    const blocker = state.nextInstanceId++
    placeUnit(state, other, 0, { cardId: GUARD, instanceId: blocker }, { baseHealth: small - Number(shield),
      grantTags: shield ? [COMBAT_TAGS.SHIELD] : [] })
    for (let slot = 0; slot < small + strong; slot++) {
      const id = state.nextInstanceId++
      const clears = slot < small
      placeUnit(state, owner, slot, { cardId: RECRUIT, instanceId: id }, { baseAttack: clears ? 1 : 5 })
      state.players[owner].board[slot]!.summonedTurn--
      line.push({ type: BATTLE_ACTION.ATTACK, attackerId: id, target: clears ? blocker : HERO_TARGET })
    }
    variants.push({ firstStep: 1, state, winningLine: line })
  }

  return variants
}

export function winningPositions(logs: string[]) {
  const positions = new Map<string, TacticalCase>()
  function add(example: TacticalCase) {
    const key = createHash('sha256').update(JSON.stringify(example.state)).digest('hex')
    if (positions.has(key)) return

    verifyWitness(example)
    positions.set(key, example)
  }

  for (const name of readdirSync(FIXTURES).sort()) {
    const fixture = JSON.parse(readFileSync(new URL(name, FIXTURES), 'utf8'))
    add(fixture)
    for (const example of tauntPositions(fixture)) add(example)
  }
  for (const path of logs) {
    for (const line of readFileSync(join(path), 'utf8').split(/\r?\n/).filter(Boolean)) add(JSON.parse(line).example)
  }

  return [...positions.values()]
}
