import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SEARCH_POLICY } from '../../../src/constants/battle/ai.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { criticSchedule, policySchedule, PPO_PHASE } from './policySchedule.ts'
import { assertSameSettings, assertSchedule, settings, STRATEGY, trainingSchedule } from './strategies/schedule.ts'

const read = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
export const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

type Options = {
  model?: string; strategy?: string; decks?: string; pairs?: string; exclude?: string; temperature?: string
  reverse?: boolean; train?: string; directml?: string; refit?: boolean; 'gae-lambda'?: string
}

export async function planGeneration(root: string, generation: number, evaluation: string | undefined, options: Options) {
  if (!root || !Number.isSafeInteger(generation) || generation < 1) throw new Error('Expected output root and positive generation')
  const folder = (i: number) => i === 1 ? root : join(root, 'generation-' + i)
  const directory = evaluation ?? folder(generation)
  const initial = generation === 1
  if (initial && (!options.model || evaluation)) throw new Error('First generation requires --model and cannot be evaluation')
  if (options.exclude === '') throw new Error('Expected a seed file after --exclude')
  const firstOnly = [options.model, options.strategy, options.decks, options.pairs, options.exclude, options.temperature]
  if (!initial && firstOnly.some(v => v !== undefined)) throw new Error('Model and schedule are fixed by the first generation')
  const catalog = await catalogHash()
  const base = initial ? {
    ...settings(options.strategy, options.decks, options.pairs === undefined ? undefined : Number(options.pairs),
      options.temperature === undefined ? undefined : Number(options.temperature),
      options.exclude !== undefined ? JSON.parse(readFileSync(options.exclude, 'utf8')) : []),
    phase: PPO_PHASE, search: DEFAULT_SEARCH_POLICY, catalog, rotate: true, policy: hash(readFileSync(options.model!)),
  } : read(root, 'schedule.json')
  const group = base.strategy === STRATEGY.GROUP
  if (base.strategy && options.refit) throw new Error('--refit requires a legacy full-trajectory PPO run')
  if (base.strategy && evaluation) throw new Error('Use an independent fixed evaluation schedule for this experiment')
  if (group && (options.train !== undefined || options.refit || options['gae-lambda'] !== undefined)) {
    throw new Error('Group-relative training does not use a critic, refit or GAE')
  }
  const training = group || options.train !== undefined
  if (base.strategy && !training) throw new Error('PPO training requires --train <critic directory>')
  if (training && (!options.directml || evaluation || (!group && !options.train))) {
    throw new Error('In-memory updates require --directml <Python> on a training generation')
  }
  if (initial && options.refit) throw new Error('First generation requires a fresh optimizer')
  assert.equal(base.phase, PPO_PHASE)
  assert.equal(base.search, DEFAULT_SEARCH_POLICY)
  assert.equal(base.catalog, catalog)
  const previous = initial ? undefined : folder(generation - 1)
  const update = previous && join(previous, generation === 2 && !base.strategy ? 'update-01' : 'update')
  const report = update ? read(update, 'actor-report.json') : { sha256: base.policy }
  const plan = previous ? read(previous, 'schedule.json') : base
  if (previous && update) {
    assert.equal(plan.generation ?? 1, generation - 1)
    assert.equal(report.actor, plan.policy)
    assert.equal(report.reference ?? report.actor, base.policy)
    assert.equal(report.stable, true)
    assert.equal(report.trajectories, read(previous, 'complete.json').sha256)
    if (base.strategy || plan.strategy) {
      assertSameSettings(base, plan)
      assert.equal(plan.catalog, catalog)
      assert.equal(report.schedule, hash(readFileSync(join(previous, 'schedule.json'))))
      assert.equal(report.strategy, base.strategy)
      assertSchedule(plan)
    } else assert.deepEqual(plan.fixtures, policySchedule(base.roster.length, base.excluded, generation - 1, base.rotate))
    if (training) assert.equal(hash(readFileSync(join(update, 'adam.npz'))), report.optimizer.sha256, 'Invalid previous optimizer')
  }
  if (options.train) {
    const critic = read(options.train, 'report.json')
    assert.ok(critic.passed && critic.actor === base.policy && critic.temperature === base.temperature, 'Invalid critic')
    assert.equal(hash(readFileSync(join(options.train, 'critic.npz'))), critic.critic)
    if (options.refit) {
      assert.equal(critic.checkpoint, report.sha256, 'Refit belongs to another actor')
      assert.equal(critic.previousCritic, report.critic, 'Refit does not match previous critic')
    } else if (previous) assert.equal(critic.critic, report.critic, 'Critic changed without --refit')
  }
  const schedule = base.strategy ? trainingSchedule(base, generation) : {
    roster: base.roster,
    fixtures: evaluation ? criticSchedule(base.roster.length, base.excluded, generation, options.reverse)
      : policySchedule(base.roster.length, base.excluded, generation, base.rotate),
  }
  const files = [
    [options.model ?? join(update!, 'actor.json'), 'policy.json', report.sha256],
    [options.model ?? join(root, 'policy.json'), 'reference.json', base.policy],
    [options.model ?? join(previous!, 'policy.json'), 'prior.json', plan.policy],
  ] as const

  return { ...schedule, directory, base, report, plan, update, training, files }
}
