import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLE_EVENT } from '../../src/constants/battle/events.ts'
import { PLAYER_INDICES } from '../../src/constants/battle/rules.ts'
import { chooseDefaultAction, decisionBudget } from '../../src/game/ai/gameplay.ts'
import { decisionOwner } from '../../src/game/ai/search.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import type { BattleAction, BattleState } from '../../src/game/battle/types.ts'
import type { BattleDecks } from '../../src/game/decks/definition.ts'
import { MAX_ACTIONS, replayMatch } from '../ai-simulation/matches/match.ts'
import { observeWinningTurn, type TacticalCase } from '../ai-simulation/pattern/tactics.ts'
import { readRun, recordedGames } from '../ai-simulation/results/logs.ts'
import { comparisonPolicies, studyPolicies, STUDY_VARIANT, VARIANT, type Policies } from './inference.ts'
import { leaguePolicies } from './policy/league.ts'
import { GUIDED_LIMIT } from './policy/guided.ts'

type Pairing = { target: string; opponent: string; seeds: number[] }
type Timing = { matchId: number; samples: [number, number][] }
type Outcome = { won: boolean; missedLine?: BattleAction[] }
type TacticalResult = { matchId: number; turn: number; firstStep: number; outcomes: Record<string, Outcome> }

export function finishTurn(start: BattleState, choose: typeof chooseDefaultAction, pair?: BattleDecks) {
  let state = start
  const actions = []

  while (!state.result && state.active === start.active && state.turn === start.turn) {
    const owner = decisionOwner(state)
    const policy = owner === start.active ? choose : chooseDefaultAction
    const action = policy(state, owner, undefined, decisionBudget(pair?.[owner].difficulty))

    if (!action || actions.length >= MAX_ACTIONS) throw new Error('Incomplete tactical replay')
    actions.push(action)
    state = applyBattleAction(state, owner, action)
  }

  return { won: state.result?.winner === start.active, actions }
}

export async function auditPair(directory: string, policies: Policies) {
  const variants = Object.keys(policies)
  const { decks, schedule } = readRun(directory)
  const target = schedule.target
  const opponent = schedule.opponents[0]
  const timings: Timing[] = readFileSync(join(directory, 'timings.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  const pending = new Set<string>()
  for (const seed of schedule.seeds) for (const owner of PLAYER_INDICES) {
    for (const first of PLAYER_INDICES) for (const variant of variants) pending.add([seed, owner, first, variant].join('/'))
  }

  const rows = []
  const tactics: TacticalResult[] = []
  for await (const { match, actions } of recordedGames(directory)) {
    assert.ok(match.result && match.trial && !match.error)
    const { seed, startingPlayer, matchId } = match
    const { owner } = match.trial
    const variant = match.trial.variant
    assert.ok(pending.delete([seed, owner, startingPlayer, variant].join('/')))
    assert.equal(match.deckIds[owner], target)
    assert.equal(match.deckIds[1 - owner], opponent)
    const [left, right] = match.deckIds.map(id => decks.find(d => d.id === id))
    assert.ok(left && right)
    const pair: BattleDecks = [left, right]
    const played: string[] = []
    const discarded: string[] = []
    const collect = (example: TacticalCase) => {
      const results = variants.map((name): [string, Outcome] => {
        const { won, actions } = finishTurn(example.state, policies[name], pair)

        return [name, { won, missedLine: won ? undefined : actions }]
      })
      const outcomes = Object.fromEntries(results)
      assert.ok(outcomes[VARIANT.BASELINE].won)
      tactics.push({ matchId, turn: example.state.turn, firstStep: example.firstStep, outcomes })
    }
    const observe = variant === VARIANT.BASELINE ? observeWinningTurn(owner, collect) : undefined

    replayMatch(pair, match, actions, false, (before, entry, after) => {
      observe?.(before, entry, after)
      for (let i = before.history.length; i < after.history.length; i++) {
        const event = after.history[i]
        if (event.owner !== owner) continue
        if (event.kind === BATTLE_EVENT.PLAY) played.push(event.cardId)
        if (event.kind === BATTLE_EVENT.DISCARD) discarded.push(event.cardId)
      }
    })
    const { samples, matchId: timingId }: Timing = timings[rows.length]
    const { limit } = decisionBudget(pair[owner].difficulty)
    assert.equal(matchId, timingId)
    assert.equal(samples.length, actions.filter(action => action.owner === owner).length)
    assert.ok(samples.every(([ms, previews]) => ms >= 0 && previews >= 0 && previews <= limit))
    if (match.trial.directPolicy) assert.ok(samples.every(([, previews]) => previews === 0))
    if (variant === STUDY_VARIANT.GUIDED) assert.ok(samples.every(([, previews]) => previews <= GUIDED_LIMIT))
    const points = match.result.winner === null ? 0.5 : Number(match.result.winner === owner)

    rows.push({ matchId, variant, owner, seed, startingPlayer, points, turns: match.turns, played, discarded })
  }
  assert.equal(pending.size, 0)
  assert.equal(rows.length, timings.length)

  return { target, opponent, seeds: schedule.seeds, rows, tactics }
}

function verifiedModel(path: string, hash: string) {
  const model = readFileSync(path, 'utf8')
  assert.equal(createHash('sha256').update(model).digest('hex'), hash)

  return JSON.parse(model)
}

export async function auditRun(root: string) {
  const settings = JSON.parse(readFileSync(join(root, 'comparison.json'), 'utf8'))
  const policies = settings.league ? leaguePolicies(settings.league) : previousPolicies(settings)
  assert.deepEqual(Object.keys(policies), settings.variants)
  const pending = new Map((settings.schedule as Pairing[]).map(entry => [[entry.target, entry.opponent].join('/'), entry.seeds]))
  const pairs = []

  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !existsSync(join(root, entry.name, 'run.json'))) continue
    const pair = await auditPair(join(root, entry.name), policies)
    const key = [pair.target, pair.opponent].join('/')
    assert.deepEqual(pair.seeds, pending.get(key))
    pending.delete(key)
    pairs.push({ directory: entry.name, ...pair })
  }
  assert.equal(pending.size, 0)
  writeFileSync(join(root, 'audit.json'), JSON.stringify(pairs))

  return pairs
}

function previousPolicies(settings: { modelPath: string; hash: string; residualPath?: string; residualHash: string;
  refinedPath?: string; refinedHash: string; mixedStudy?: boolean; limit?: number; conservative?: {limit: number; temperature: number} }) {
  const model = verifiedModel(settings.modelPath, settings.hash)
  const residual = settings.residualPath ? verifiedModel(settings.residualPath, settings.residualHash) : undefined
  return settings.refinedPath
    ? studyPolicies(model, residual, verifiedModel(settings.refinedPath, settings.refinedHash), settings.mixedStudy)
    : comparisonPolicies(model, residual, settings.limit, settings.conservative)
}
