import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { BattleAction, BattleState, PlayerIndex } from '../../../../../src/game/battle/types.ts'
import type { ActionRecord, MatchRecord } from '../../../../ai-simulation/matches/match.ts'
import { hash } from '../../planGeneration.ts'
import type { Comparison } from '../replicates.ts'
import type { describe } from './classify.ts'

export const FORMAT = 'preference-cases-v1'
export const FILE = {
  MANIFEST: 'manifest.json', SCHEDULE: 'schedule.json', POLICY: 'policy.json', SOURCE: 'source.json',
  COMPLETE: 'complete.json', POSITIONS: 'positions.jsonl', OUTCOMES: 'outcomes.jsonl', INDEX: 'index.jsonl',
  REPEATS: 'repeat', CONFIG: 'config.json', RESERVED: 'reserved.json',
} as const

export type Position = Pick<Comparison, 'seed' | 'split' | 'tier' | 'matchId' | 'step' | 'turn' | 'owner' |
  'actions' | 'original' | 'alternative'> & {
    id: string; startingPlayer: PlayerIndex; deckIds: [string, string]
    prefix: Pick<ActionRecord, 'owner' | 'action'>[]
    stateHash: string
  }
export type Outcome = Pick<Comparison, 'points' | 'result' | 'replay' | 'randomState' | 'probabilities' | 'check'> & {
  id: string; originalSuffix: BattleAction[]; finalHash: MatchRecord['stateHash']; inputHash: string
}
export type IndexRow = ReturnType<typeof describe> & Pick<Position, 'id' | 'split' | 'tier' | 'turn' | 'owner' | 'seed' | 'matchId' | 'step'>

export function fingerprint(state: BattleState) {
  // A pending choice graph contains bigint counts, so don't store a lossy JSON snapshot.
  return hash(JSON.stringify(state, (_, value) => typeof value === 'bigint' ? value.toString() : value))
}

export function caseId(catalog: string, position: Pick<Position, 'stateHash' | 'owner' | 'original' | 'alternative' | 'actions'>) {
  const { stateHash, owner, original, alternative, actions } = position
  const moves = [actions[original], actions[alternative]].map(action => JSON.stringify(action)).sort()
  assert.notEqual(moves[0], moves[1])

  return hash(JSON.stringify([catalog, stateHash, owner, moves]))
}

export function inputHash({ shared, arms, scores }: Pick<Comparison, 'shared' | 'arms' | 'scores'>) {
  return hash(JSON.stringify([shared, arms, scores]))
}

export function verified(folder: string, file: string, expected: string) {
  const bytes = readFileSync(join(folder, file))
  assert.equal(hash(bytes), expected, 'Checksum mismatch: ' + file)

  return bytes
}

export function newDirectory(path: string) {
  mkdirSync(dirname(path), { recursive: true })
  mkdirSync(path)
}

export function save(folder: string, name: string, data: string | Buffer) {
  writeFileSync(join(folder, name), data, { flag: 'wx' })

  return hash(data)
}
