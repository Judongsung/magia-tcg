import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { entityInputs, entityOptions } from '../../../policy/entities.ts'
import { checkpoint } from '../../../selfplay/game.ts'
import { COMPARE_PREFERENCE, directml, MODEL } from '../../inference.ts'
import { hash } from '../../planGeneration.ts'
import { trainedEntities } from '../../sampling.ts'
import { FILE, verified } from '../dataset/format.ts'
import { frozenFeatures } from '../features.ts'
import { correction } from '../policy.ts'
import type { Source } from '../selection.ts'
import { GROUP_SIZE, rank, type RankedGame } from './ranking.ts'
import { openSource } from './source.ts'

const VERSION = 1
const PIPELINE_GAMES = 4
const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  before: { type: 'string' }, after: { type: 'string' }, directml: { type: 'string' }, smoke: { type: 'boolean' },
} })
const [folder, output] = positionals
if (positionals.length !== 2 || !values.before || !values.after || !values.directml) {
  throw new Error('Expected source, cache, --before head.json --after head.json --directml python [--smoke]')
}
const { plan, identity, order, replay } = await openSource(folder)
const actor = checkpoint(join(folder, FILE.POLICY))
assert.equal(actor.hash, identity.policy)
const spec = actor.model.context?.entities
assert.ok(spec?.observation)
const width = spec.observation.columns.length
const options = entityOptions(spec)
const encoder = frozenFeatures(actor.model)
function head(file: string) {
  const bytes = readFileSync(file)
  const config = JSON.parse(bytes.toString())
  assert.ok(config.policy === actor.hash && config.rawWidth === encoder.rawWidth)

  return { digest: hash(bytes), adjust: correction(config) }
}
const before = head(values.before), after = head(values.after)
assert.notEqual(before.digest, after.digest)
const meta = { version: VERSION, ...identity, before: before.digest, after: after.digest,
  producers: ['rank.ts', 'ranking.ts', 'source.ts', '../selection.ts', '../../inference.py']
    .map(file => hash(readFileSync(join(import.meta.dirname, file)))) }
const digest = hash(JSON.stringify(meta))
mkdirSync(output, { recursive: true })
if (!existsSync(join(output, FILE.CONFIG))) writeFileSync(join(output, FILE.CONFIG), JSON.stringify(meta), { flag: 'wx' })
verified(output, FILE.CONFIG, digest)
const server = directml(values.directml, folder, plan.directmlBatch,
  ['--preference', values.before, COMPARE_PREFERENCE, values.after])
const predict = server.scorer(MODEL.CURRENT)

async function scoreGame(source: Source, audit: boolean): Promise<RankedGame> {
  const pending: Promise<ReturnType<typeof rank>>[] = []
  const unknown = new Set<string>()
  let checks = 0
  replay(source, (state, entry, _next, row, candidates) => {
    if (!row || !candidates) return
    const { owner, step } = entry
    const { rows, entities } = entityInputs(state, owner, candidates, ...options)
    const input = { rows: Array.from(rows), entities: trainedEntities(entities, width, unknown) }
    pending.push(predict(input, step, owner).then(packed => rank(step, row.selected, row.scores, packed, () => {
      checks++
      const { scores, arms, shared } = encoder.extract(state, owner, candidates)

      return { scores: [scores, before.adjust(scores, arms, shared), after.adjust(scores, arms, shared)], arms }
    }, audit)))
  })
  const choices = (await Promise.all(pending)).filter(c => c !== undefined)

  return { matchId: source.matchId, seed: source.fixture.seed, choices, skipped: pending.length - choices.length, checks }
}

const markers = []
try {
  for (let offset = 0; offset < order.length; offset += GROUP_SIZE) {
    const file = 'ranks-' + offset + '.jsonl'
    const path = join(output, file)
    const done = path + '.json'
    const size = Math.min(GROUP_SIZE, order.length - offset)
    if (existsSync(done)) {
      const saved = JSON.parse(readFileSync(done, 'utf8'))
      assert.ok(saved.digest === digest && saved.offset === offset && saved.size === size)
      verified(output, file, saved.checksum)
      markers.push(saved)
    } else {
      const games: RankedGame[] = []
      for (let i = offset; i < offset + size; i += PIPELINE_GAMES) {
        const slice = order.slice(i, Math.min(i + PIPELINE_GAMES, offset + size))
        games.push(...await Promise.all(slice.map((s, j) => scoreGame(s, i + j === 0))))
      }
      const lines = games.map(g => JSON.stringify(g)).join('\n') + '\n'
      const marker = { offset, size, file, digest, checksum: hash(lines) }
      writeFileSync(path + '.part', lines)
      renameSync(path + '.part', path)
      writeFileSync(done, JSON.stringify(marker), { flag: 'wx' })
      markers.push(marker)
      console.log(new Date(), offset + size, '/', order.length, 'decisions', games.reduce((n, g) => n + g.choices.length, 0),
        'checks', games.reduce((n, g) => n + g.checks, 0))
    }
    if (values.smoke) break
  }
  const stats = await server.finish()
  if (!values.smoke) {
    const path = join(output, FILE.COMPLETE)
    const complete = JSON.stringify({ digest, markers })
    if (!existsSync(path)) writeFileSync(path, complete, { flag: 'wx' })
    assert.equal(readFileSync(path, 'utf8'), complete)
  }
  console.log(new Date(), stats)
} catch (error) {
  server.abort(error instanceof Error ? error : new Error(String(error)))
  throw error
}
