// Stream complete self-play games to the offline encoder. Never branch or choose a new action.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { join } from 'node:path'
import { entityInputs, entityOptions } from '../../policy/entities.ts'
import { checkpoint } from '../../selfplay/game.ts'
import { FILE } from '../preference/dataset/format.ts'
import { openSource } from '../preference/extraction/source.ts'
import { frozenFeatures } from '../preference/features.ts'
import { trainedEntities } from '../sampling.ts'
import { VARIANT } from '../trajectory.ts'

const [skip, limit, ...folders] = process.argv.slice(2)
const offset = Number(skip)
const end = Number(limit)
assert.ok(Number.isSafeInteger(end) && end >= 0 && end % 2 === 0)
assert.ok(folders.length && Number.isSafeInteger(offset) && offset >= 0 && offset % 2 === 0)
const actor = checkpoint(join(folders[0], FILE.POLICY))
const spec = actor.model.context?.entities
assert.ok(spec?.observation)
const width = spec.observation.columns.length
const options = entityOptions(spec)
const sources = await Promise.all(folders.map(folder => openSource(folder, { featureVersion: actor.model.featureVersion })))
const { catalog, temperature, directmlBatch } = sources[0].plan
for (const { plan } of sources) {
  assert.equal(plan.policy, actor.hash)
  assert.equal(plan.catalog, catalog)
  assert.equal(plan.temperature, temperature)
}
const order = sources.flatMap(source => source.order.map(game => ({ source, game })))
  .sort((a, b) => a.game.rank - b.game.rank)
const seeds = new Set(order.map(e => e.game.fixture.seed))
assert.ok(seeds.size * 2 === order.length && offset <= order.length)

async function send(value: unknown) {
  if (!process.stdout.write(JSON.stringify(value) + '\n')) await once(process.stdout, 'drain')
}

await send({ policy: actor.hash, catalog, temperature, directmlBatch, count: order.length,
  rawWidth: frozenFeatures(actor.model).rawWidth, sources: sources.map(s => s.identity) })
for (const { source, game } of order.slice(offset, end || undefined)) {
  const unknown = new Set<string>()
  const decisions: unknown[] = []
  const { match } = source.replay(game, (state, entry, _next, row, candidates) => {
    if (!row) return
    assert.ok(candidates)
    const { rows, entities } = entityInputs(state, entry.owner, candidates, ...options)
    decisions.push({ ...row, rows: Array.from(rows), entities: trainedEntities(entities, width, unknown),
      types: candidates.map(c => c.action.type) })
  })
  assert.ok(match.trial?.directPolicy && match.trial.directOpponent && match.trial.variant === VARIANT.SAMPLE)
  await send({ match, split: game.split, decisions, unknown: [...unknown].sort() })
}
