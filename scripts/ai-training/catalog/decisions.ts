import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import { BATTLE_ACTION, BATTLE_FIELD } from '../../../src/constants/battle/rules.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import type { BattleState } from '../../../src/game/battle/types.ts'
import type { Candidate } from '../policy/actions.ts'
import type { Trajectory } from '../reinforcement/trajectory.ts'
import { insert } from './database.ts'
import { positionWriter } from './positions.ts'

type Saved = Trajectory['decisions'][number]
type Decision = Pick<Saved, 'owner' | 'step' | 'turn' | 'outOfTurn' | 'sampled' | 'selected' | 'groups'> &
  Partial<Pick<Saved, 'scores' | 'greedy' | 'entropy'>>

export function decisionWriter(db: DatabaseSync) {
  const addDecision = insert(db, 'INSERT INTO decisions VALUES (NULL,?,?,?,?,?,?,?,?,?,?)')
  const addCandidate = db.prepare('INSERT INTO candidates VALUES (?,?,?,?,?,?)')
  const addMove = insert(db, 'INSERT INTO moves VALUES (NULL,?,?,?,?,?,?)')
  const addChoice = db.prepare('INSERT INTO move_choices VALUES (?,?,?,?)')
  const positions = positionWriter(db)

  return function startGame(match: number) {
    const moves = new Map<string, number>()
    const writePosition = positions()
    let number = 0

    function move(state: BattleState, row: Decision, { action, displays }: Candidate) {
      const player = state.players[row.owner]
      const pending = state.pendingChoice?.step
      const source = action.type === BATTLE_ACTION.ATTACK
        ? player.board.find(c => c?.instanceId === action.attackerId)
        : BATTLE_FIELD.INSTANCE_ID in action ? player.hand.find(c => c.instanceId === action.instanceId)
          : action.type === BATTLE_ACTION.SELECT_EFFECT && pending && BATTLE_FIELD.SOURCE in pending ? pending.source
            : undefined
      const summon = action.type === BATTLE_ACTION.PLACE_SUMMON ? state.pendingSummon : null
      const target = action.type === BATTLE_ACTION.ATTACK ? action.target : null
      const targetCard = typeof target === 'number'
        ? state.players[opponent(row.owner)].board.find(c => c?.instanceId === target)?.cardId : null
      const fields = [action.type, source?.instanceId ?? summon?.entry?.instanceId ?? null,
        source?.cardId ?? summon?.cardId ?? null, BATTLE_FIELD.SLOT in action ? action.slot : null, target, targetCard ?? null]
      const choices = BATTLE_FIELD.CHOICES in action && action.choices
        ? Object.entries(action.choices).map(([path, value]) => [path, displays?.get(path)?.kind ?? null, value])
        : []
      const key = JSON.stringify([fields, choices])
      const saved = moves.get(key)
      if (saved !== undefined) return saved

      const id = addMove(...fields)
      moves.set(key, id)
      for (const choice of choices) addChoice.run(id, ...choice)

      return id
    }

    return (state: BattleState, row: Decision, candidates: Candidate[], probabilities?: number[]) => {
      if (probabilities) assert.equal(probabilities.length, candidates.length)
      if (row.scores) {
        assert.equal(row.scores.length, candidates.length)
        assert.equal(row.scores.indexOf(Math.max(...row.scores)), row.greedy)
      }
      const id = addDecision(match, row.step, number++, row.turn, row.owner, Number(row.outOfTurn),
        Number(row.sampled), row.selected, row.greedy ?? null, row.entropy ?? null)

      for (const [i, candidate] of candidates.entries()) {
        addCandidate.run(id, i, move(state, row, candidate), row.groups[i], row.scores?.[i] ?? null, probabilities?.[i] ?? null)
      }
      writePosition(id, state)
    }
  }
}
