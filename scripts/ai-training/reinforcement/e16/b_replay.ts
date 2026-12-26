import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { BATTLE_PHASE } from '../../../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../../../src/game/ai/search.ts'
import { applyBattleAction } from '../../../../src/game/battle/index.ts'
import { createSimulationBattle } from '../../../../src/game/battle/setup/setup.ts'
import type { BattleAction, BattleState } from '../../../../src/game/battle/types.ts'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import { dense, type Model } from '../../model.ts'
import { contextEncoder } from '../../policy/pool.ts'
import { hash } from '../planGeneration.ts'
import { inputHash, type Position, type Outcome } from '../preference/dataset/format.ts'
import { inspectPosition } from '../preference/dataset/position.ts'
import { deriveSeed, rolloutSeeds } from '../../policy/seeds.ts'
import { sources } from '../preference/selection.ts'
import { frozenEncoder } from './score.ts'

type Pair = { pos: Position; recorded: number; initial: number; vote: number; inputHash: string
  differences: number[]; randomState: number; seeds: { battle: number; policy: number }[] }
type Game = Pick<Outcome, 'result' | 'finalHash'> & { reference: Position; positions: Pair[]; suffix: BattleAction[] }
const REPEAT_SEED = 62033
const [folder, base, run, shard] = process.argv.slice(2)
const manifest = JSON.parse(readFileSync(join(run, 'source.json'), 'utf8'))
const file = 'source-' + shard + '.jsonl'
const bytes = readFileSync(join(run, file))
const schedule = readFileSync(join(folder, 'schedule.json'))
const policy = readFileSync(base)
assert.equal(hash(bytes), manifest.files[file])
assert.equal(hash(policy), manifest.source.policy)
assert.equal(hash(schedule), manifest.source.schedule)
const plan = JSON.parse(schedule.toString())
const fixtures = new Map(sources(plan.fixtures).map(item => [item.fixture.seed, item]))
assert.equal(await catalogHash(), plan.catalog)
const model: Model = JSON.parse(policy.toString())
const encode = frozenEncoder(model)
const { projection, normalize, last, second } = contextEncoder(model)
const start = model.columns.findIndex(x => x.startsWith('action.'))
assert.equal(model.columns.length - start, manifest.source.rawWidth)
const out = join(run, 'replay-' + shard + '.jsonl.gz')
const temp = out + '.part'
const began = performance.now()
let positions = 0
let games = 0
writeFileSync(temp, '', { flag: 'wx' })

function position(state: BattleState, pairs: Pair[], line: Position['prefix'], move: BattleAction) {
  const p = pairs[0].pos
  const { candidates } = inspectPosition(p, state, plan.catalog)
  const features = encode(state, p.owner, candidates)
  const { rows, entities, actions, scores, context, regions } = features
  // Rebuild E13's archived input hash independently of its outcomes.
  const shared = [...context, ...regions[0], ...regions[1], ...regions[3]]
  const offset = dense(projection, context)
  const width = model.columns.length
  const arms = actions.map((row, i) => {
    const z = dense(second, row, offset)
    assert.equal(dense(last, z)[0], scores[i])

    return [...normalize(rows.subarray(i * width, (i + 1) * width)).subarray(start), ...z]
  })
  const fingerprint = inputHash({ shared, arms, scores })
  const records = pairs.map(({ pos, recorded, seeds, randomState, initial, vote, differences, inputHash: expected }) => {
    if (pos !== p) inspectPosition(pos, state, plan.catalog)
    assert.deepEqual(line, pos.prefix)
    assert.equal(pos.owner, p.owner)
    assert.deepEqual(pos.actions[recorded], move)
    assert.equal(fingerprint, expected)
    assert.notDeepEqual(arms[pos.original], arms[pos.alternative])
    if (seeds.length) {
      // The archive allocated independent battle and policy streams per round.
      const rng = { randomState: deriveSeed(REPEAT_SEED, pos.seed, pos.matchId, pos.step) }
      const streams = rolloutSeeds(rng, 4, new Set([state.randomState, randomState]))
      assert.deepEqual(streams, seeds.flatMap(s => [s.battle, s.policy]))
    }

    return { id: pos.id, original: pos.original, alternative: pos.alternative, recorded, initial, vote, differences }
  })
  positions++
  const { seed, matchId, startingPlayer, step, owner, split, stateHash } = p

  return { seed, matchId, startingPlayer, step, owner, split, stateHash, records, moves: p.actions,
    rows: [...rows], entities, scores, context: [...context], actions: actions.map(a => [...a]), regions: regions.flatMap(r => [...r]) }
}

function replay(game: Game) {
  const p = game.reference
  const spec = fixtures.get(p.seed)!
  assert.ok(spec && p.matchId === spec.matchId && spec.start === p.startingPlayer && spec.split === p.split)
  const a = plan.roster[spec.fixture.a], b = plan.roster[spec.fixture.b]
  assert.deepEqual([a.id, b.id], p.deckIds)
  let state = createSimulationBattle([a, b], p.seed, p.startingPlayer)
  const line: Position['prefix'] = []
  const decisions = new Map<number, Pair[]>()
  for (const pair of game.positions) {
    const step = pair.pos.step
    if (!decisions.has(step)) decisions.set(step, [])
    decisions.get(step)!.push(pair)
  }
  const moves = [...p.prefix.map(x => x.action), p.actions[p.original], ...game.suffix]
  const encoded = []
  for (const [i, move] of moves.entries()) {
    assert.ok(!state.result)
    const owner = state.phase === BATTLE_PHASE.MULLIGAN ? (state.players[0].mulliganDone ? 1 : 0) : decisionOwner(state)
    if (i < p.prefix.length) assert.equal(p.prefix[i].owner, owner)
    const group = decisions.get(i + 1)
    if (group) {
      encoded.push(JSON.stringify(position(state, group, line, move)))
      decisions.delete(i + 1)
    }
    line.push({ owner, action: move })
    state = applyBattleAction(state, owner, move)
  }
  assert.equal(decisions.size, 0)
  const { customCards: _customCards, ...final } = state
  assert.equal(hash(JSON.stringify(final)), game.finalHash)
  assert.deepEqual(state.result, game.result)
  appendFileSync(temp, gzipSync(encoded.join('\n') + '\n', { level: 1 }))
}

for (const line of bytes.toString().trim().split('\n')) {
  replay(JSON.parse(line))
  if (++games % 50 === 0 || games === 1) console.log(shard, games, positions, Math.round(performance.now() - began))
}
renameSync(temp, out)
console.log('done', shard, games, positions, hash(readFileSync(out)), Math.round(performance.now() - began))
