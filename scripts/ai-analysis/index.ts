import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { setPriority, constants } from 'node:os'
import { BATTLE_PHASE } from '../../src/constants/battle/rules.ts'
import { chooseDefaultAction } from '../../src/game/ai/gameplay.ts'
import { VARIANT } from '../ai-training/inference.ts'
import { finishTurn } from '../ai-training/audit.ts'
import { checkpoint } from '../ai-training/selfplay/game.ts'
import { benchmarks, league } from './input.ts'
import { inspect } from './compare.ts'
import { loadPolicy, TEMPERATURE } from './policy.ts'
import { createCritic } from './critic.ts'
import { counterfactual, sampleBranches } from './rollouts.ts'
import { markdown, summarize, type Detail } from './report.ts'
import type { BattleState } from '../../src/game/battle/types.ts'

const DEFAULT_OUTPUT = 'temp/ai-analysis'
const DEFAULT_PLAN = 'validation.json'
const PROGRESS = 100
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  out: { type: 'string' }, plan: { type: 'string' }, league: { type: 'string' },
  'before-model': { type: 'string' }, 'after-model': { type: 'string' }, reference: { type: 'string' },
  critic: { type: 'string' }, python: { type: 'string' }, rollouts: { type: 'string' }, limit: { type: 'string' },
} })
const [before, after] = positionals
if (positionals.length !== 2 || !before || !after || (values.league && values.plan)) {
  throw new Error('Expected <before> <after> [--plan file | --league directory]')
}
const count = Number(values.rollouts ?? 0)
const limit = Number(values.limit ?? Number.MAX_SAFE_INTEGER)
assert.ok(Number.isSafeInteger(count) && count >= 0 && Number.isSafeInteger(limit) && limit > 0)
assert.ok(!values.limit || count, '--limit requires --rollouts')
assert.ok(!values.python || values.critic, '--python requires --critic')
assert.ok(!(values.critic || count) || values.reference, 'Provide --reference for critic or rollouts')
setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL)
const source = values.league ? league(values.league, before, after)
  : await benchmarks(before, after, values.plan ?? resolve(before, '../..', DEFAULT_PLAN))

function policy(file?: string, hash?: string) {
  if (!file) return
  assert.ok(hash, 'Cannot attach a neural policy to a non-neural variant')

  return loadPolicy(file, hash)
}

const a = policy(values['before-model'], source.before.actor)
const b = policy(values['after-model'], source.after.actor)
const strategyA = values.league && before === VARIANT.BASELINE ? chooseDefaultAction : a?.policy
const strategyB = values.league && after === VARIANT.BASELINE ? chooseDefaultAction : b?.policy
const reference = values.reference ? checkpoint(values.reference) : undefined
if (reference && 'base' in source.before) assert.equal(reference.hash, source.before.base, 'Wrong reference policy')
const critic = values.critic && reference ? createCritic(reference, values.critic, values.python ?? 'python') : undefined
const rows: Detail[] = []
const samples: { state: BattleState; row: Detail }[] = []

for await (const pair of source.pairs) {
  const { row: data, position, previousWin } = inspect(pair)
  const row: Detail = data
  const { branch } = row
  if (branch && position) {
    if (a || b) row.policy = { before: a?.evaluate(position, branch, false), after: b?.evaluate(position, branch, true) }
    if (critic) row.value = critic.branchValues(position, branch)
    if (count && row.before !== row.after && position.phase === BATTLE_PHASE.PLAYING) {
      samples.push({ state: position, row })
    }
  }
  if (strategyA && strategyB && previousWin && finishTurn(previousWin.state, strategyA, pair.decks).won) {
    row.tactic = { step: previousWin.firstStep, turn: previousWin.state.turn,
      retained: finishTurn(previousWin.state, strategyB, pair.decks).won }
  }
  rows.push(row)
  if (!(rows.length % PROGRESS)) console.log('Replayed pairs', rows.length)
}
critic?.finish()
const unique = sampleBranches(samples)
if (reference && count) {
  const selected = unique.slice(0, limit)
  for (const [i, sample] of selected.entries()) {
    sample.row.rollout = counterfactual(sample.state, sample.row.branch!, sample.rank, count, reference.policy)
    console.log('Paired rollouts', i + 1, '/', selected.length)
  }
}
const summary = summarize(rows)
const settings = { before: source.before, after: source.after, temperature: TEMPERATURE,
  reference: reference?.hash, critic: critic?.hash, rollouts: count, eligible: samples.length, unique: unique.length,
  limit: values.limit ? limit : undefined }
mkdirSync(values.out ?? DEFAULT_OUTPUT, { recursive: true })
const directory = mkdtempSync(join(values.out ?? DEFAULT_OUTPUT, 'comparison-'))
writeFileSync(join(directory, 'games.jsonl'), rows.map(row => JSON.stringify(row)).join('\n') + '\n')
writeFileSync(join(directory, 'summary.json'), JSON.stringify({ settings, ...summary }, null, 2))
writeFileSync(join(directory, 'report.md'), markdown(summary))
console.log(directory, summary.total, summary.screen)
