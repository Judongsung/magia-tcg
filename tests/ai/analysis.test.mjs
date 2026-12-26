import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { benchmarks, league, points } from '../../scripts/ai-analysis/input.ts'
import { divergence, inspect } from '../../scripts/ai-analysis/compare.ts'
import { markdown, summarize } from '../../scripts/ai-analysis/report.ts'
import { counterfactual, priority, sampleBranches } from '../../scripts/ai-analysis/rollouts.ts'
import { valueBoundary } from '../../scripts/ai-analysis/critic.ts'
import { POLICY_VERSION } from '../../scripts/ai-training/policy/features.ts'
import { choiceOptions } from '../../src/game/battle/resolution/choicePlan.ts'
import { simulateMatch } from '../../scripts/ai-simulation/matches/match.ts'
import { saveMatch } from '../../scripts/ai-simulation/results/logs.ts'
import { DEFAULT_SEARCH_POLICY } from '../../src/constants/battle/ai.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { catalogHash } from '../../src/storage/battle/human.ts'

const pair = decks.slice(0, 2)
const seed = 44
const ids = pair.map(deck => deck.id)
const pass = { type: 'end-turn' }
const quit = { type: 'surrender' }

function game(variant, start = 0, owner = 0, seatDecks = pair) {
  const trial = { phase: 'test', variant, owner, weights: {}, directPolicy: true, directOpponent: true }
  const setup = { matchId: 1, seed, startingPlayer: start, deckIds: seatDecks.map(d => d.id), trial }
  const result = simulateMatch(seatDecks, setup, undefined, undefined, undefined, (state, side) => {
    if (state.phase === 'mulligan') return { type: 'mulligan', replace: [] }

    return side === owner && variant === 'b' ? pass : quit
  })
  assert.ifError(result.match.error)

  return result
}

const sample = () => ({ opponent: 'C', tier: 'small', decks: pair, before: game('a'), after: game('b') })

test('analysis reconstructs the first shared decision, checks both endings and handles draws', () => {
  const input = sample()
  const { row, position } = inspect(input)
  assert.equal(row.before, 0)
  assert.equal(row.after, 1)
  assert.equal(row.b.ends, 1)
  assert.equal(row.branch.step, 3)
  assert.equal(row.branch.rejoined, false)
  assert.equal(row.branch.context.round, 1)
  assert.equal(position.turn, 1)
  const same = inspect({ ...input, after: input.before }).row
  assert.equal(same.branch, null)
  const summary = summarize([row, same])
  assert.equal(summary.total.gain, 1)
  assert.equal(summary.total.changed, 1)
  assert.equal(summary.total.delta, .5)
  assert.equal(summary.boardAtSplit[0].first.games, 1)
  assert.equal(summary.boardAtSplit[0].second, null)
  assert.equal(summary.starts, null)
  assert.match(markdown(summary), /판정을 보류/)
  assert.deepEqual(summary.opponents[0].interval, [.5, .5])
  assert.doesNotMatch(markdown(summary), /NaN|undefined/)
  input.after.match.stateHash = 'wrong'
  assert.throws(() => inspect(input), /Final state/)
  input.after.match.result.winner = null
  assert.equal(points(input.after), .5)
})

test('comparison rejects different conditions and opponent-first branches', () => {
  const { before, after } = sample()
  for (const change of [{ seed: seed + 1 }, { startingPlayer: 1 }, { deckIds: ids.toReversed() }]) {
    assert.throws(() => divergence(before, { ...after, match: { ...after.match, ...change } }))
  }
  after.actions[1].action.replace.push(1)
  assert.throws(() => divergence(before, after), /Opponent diverged/)
})

test('paired continuation is reproducible, symmetric and leaves the initial state intact', () => {
  const { row, position } = inspect(sample())
  const original = JSON.stringify(position)
  const run = b => counterfactual(position, b, priority(row), 3, () => quit)
  const out = run(row.branch)
  assert.deepEqual(run(row.branch), out)
  assert.deepEqual([out.a, out.b], [0, 1])
  assert.equal(new Set(out.seeds).size, 3)
  const swapped = run({ a: pass, b: quit })
  assert.deepEqual(swapped.seeds, out.seeds)
  assert.deepEqual([swapped.a, swapped.b], [1, 0])
  assert.equal(JSON.stringify(position), original)
})

test('opponents have independent priorities and identical rollout positions are sampled only once', () => {
  const { row, position: state } = inspect(sample())
  const other = { ...row, opponent: 'beam' }
  assert.notEqual(priority(row), priority(other))
  const entries = [{ row, state }, { row: other, state }]
  const cases = sampleBranches(entries)
  assert.equal(cases.length, 1)
  assert.deepEqual(sampleBranches(entries.reverse()), cases)
  state.pendingChoice = { owner: 0, plan: choiceOptions('target', [1, 2]) }
  const pending = structuredClone(state)
  assert.equal(sampleBranches([{ row, state }, { row: other, state: pending }]).length, 1)
  pending.pendingChoice.plan = choiceOptions('target', [1, 2, 3])
  assert.equal(sampleBranches([{ row, state }, { row: other, state: pending }]).length, 2)
})

test('critic advances forced end-turn, keeps the decision side and stops on terminal fatigue', () => {
  const { position } = inspect(sample())
  position.players[0].hand = []
  position.players[0].mana = 0
  position.players[1].hand = [{ cardId: 'emp-recruit', instanceId: position.nextInstanceId++ }]
  position.players[1].maxMana = 5
  const next = valueBoundary(position, POLICY_VERSION)
  assert.equal(next.side, 1)
  assert.equal(next.forcedSteps, 1)
  assert.ok(next.candidates.length > 1)
  assert.equal(position.active, 0)
  position.players[1].deck = []
  position.players[1].health = 1
  assert.equal(valueBoundary(position, POLICY_VERSION).result.winner, 0)
})

function write(file, value) {
  const json = JSON.stringify(value)
  writeFileSync(file, json)

  return createHash('sha256').update(json).digest('hex')
}

test('benchmarks pair by role and start, reject incomplete blocks and validate provenance', async t => {
  const temp = mkdtempDisposableSync(join(tmpdir(), 'analysis-'))
  t.after(() => temp.remove())
  const dir = temp.path
  const plan = join(dir, 'validation.json')
  const search = DEFAULT_SEARCH_POLICY
  const tier = 'small'
  const hash = write(plan, { catalog: await catalogHash(), search, pool: pair.map(deck => ({ deck })),
    schedule: [{ seed, deckIds: ids, tier }] })
  const dirs = ['a', 'b'].map(variant => {
    const d = join(dir, variant)
    mkdirSync(d)
    write(join(d, 'config.json'), { id: variant, actor: variant.repeat(64), base: 'c'.repeat(64), plan: hash, search })
    const rows = [0, 1].flatMap(owner => [0, 1].map(startingPlayer => {
      const g = game(variant, startingPlayer, owner)

      return { ...g, owner, startingPlayer, seed, deckIds: ids, i: 0, points: points(g), tier }
    }))
    write(join(d, 'C-0.json'), variant === 'b' ? rows.reverse() : rows)

    return d
  })
  const read = async () => Array.fromAsync((await benchmarks(...dirs, plan)).pairs)
  const matches = await read()
  assert.equal(matches.length, 4)
  const report = summarize(matches.map(p => inspect(p).row))
  assert.equal(report.total.gain, 2)
  assert.equal(report.starts.first.gain, 2)
  assert.equal(report.starts.second.gain, 0)
  assert.match(markdown(report), /다음 검증 후보/)
  assert.doesNotMatch(markdown(report), /NaN|undefined/)
  write(join(dirs[1], 'C-0.json'), [])
  await assert.rejects(read)
  write(plan, {})
  await assert.rejects(read, /catalog/)
})

test('league reads interleaved variants without matching by match ID', async t => {
  const temp = mkdtempDisposableSync(join(tmpdir(), 'league-'))
  t.after(() => temp.remove())
  const dir = temp.path
  const d = join(dir, 'run')
  mkdirSync(d)
  mkdirSync(join(dir, 'analysis'))
  const variants = ['a', 'b']
  const manifest = { catalog: await catalogHash(), variants, league: variants.map(name => ({ name, hash: name.repeat(64) })),
    schedule: [{ target: ids[0], opponent: ids[1], seeds: [seed] }] }
  write(join(dir, 'comparison.json'), manifest)
  write(join(d, 'run.json'), { version: 1, decks: pair })
  let id = 0
  for (const owner of [0, 1]) for (const start of [0, 1]) for (const variant of variants) {
    const { match, actions } = game(variant, start, owner, owner ? pair.toReversed() : pair)
    delete match.trial.directOpponent
    match.matchId = ++id
    saveMatch(d, match, actions.map(a => ({ ...a, matchId: id })))
  }
  const matches = await Array.fromAsync(league(dir, ...variants).pairs)
  assert.equal(matches.length, 4)
  assert.equal(summarize(matches.map(p => inspect(p).row)).total.gain, 2)
  write(join(dir, 'comparison.json'), { ...manifest, catalog: 'invalid' })
  await assert.rejects(Array.fromAsync(league(dir, ...variants).pairs), /catalog/)
})
