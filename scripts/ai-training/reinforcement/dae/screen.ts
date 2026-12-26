// Score archived decisions without opening the continuation results.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import type { DeckDefinition } from '../../../../src/game/decks/definition.ts'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import { checkpoint } from '../../selfplay/game.ts'
import { hash } from '../planGeneration.ts'
import { START } from '../preference/balance/strata.ts'
import { turnStage } from '../preference/dataset/classify.ts'
import { FILE, verified, type Position } from '../preference/dataset/format.ts'
import { restorePosition } from '../preference/dataset/position.ts'
import { frozenFeatures } from '../preference/features.ts'
import { correction } from '../preference/policy.ts'

const ITEMS = 'items.jsonl'
const ROSTER = 'roster.json'
const REPORT = 'report.json'
const EPOCH = 1
const HEADS = ['A', 'B', 'C', 'D'] as const
const SHA256 = /^[a-f0-9]{64}$/
type Provenance = { digest: string; report: string; archive: string; games: number; seed: number; residual: boolean }
type RecordItem = {
  position: Position
  proposal: { id: string; picks: Record<string, number>; margins: number[]; phase: string; start: string; arch: string }
  draws: number[]
}

// The archive calls the E16 pick "original". E12-C can be on either side, or neither.
export function orientPair(original: number, alternative: number, pick: number) {
  assert.notEqual(original, alternative)
  if (pick === original) return { pick, other: alternative }
  if (pick === alternative) return { pick, other: original }

  return null
}

function loadHead(folder: string, policy: string, catalog: string, rawWidth: number) {
  const raw = readFileSync(join(folder, REPORT))
  const report = JSON.parse(raw.toString())
  assert.equal(report.policy, policy)
  assert.equal(report.catalog, catalog)
  assert.ok(SHA256.test(report.source))
  assert.equal(report.history[EPOCH].epoch, EPOCH)
  const digest = report.history[EPOCH].model
  const head = JSON.parse(verified(folder, `epoch-${EPOCH}.json`, digest).toString())
  assert.equal(head.policy, policy)
  assert.equal(head.rawWidth, rawWidth)
  const info: Provenance = { digest, report: hash(raw), archive: report.source, games: report.train.games,
    seed: report.settings.seed, residual: report.settings.residual ?? false }

  return { adjust: correction(head), info }
}

export function checkHeads(heads: Provenance[]) {
  const [a, b, c, d] = heads
  assert.equal(new Set(heads.map(h => h.digest)).size, HEADS.length)
  assert.ok(heads.every(h => h.seed === a.seed && Number.isSafeInteger(h.seed) && Number.isSafeInteger(h.games)))
  assert.deepEqual(heads.map(h => h.residual), [false, false, true, true], 'Expected raw A/B and residual C/D')
  assert.ok(a.games > 0 && a.games < b.games && a.games === c.games && b.games === d.games)
  assert.ok(a.archive !== b.archive && a.archive === c.archive && b.archive === d.archive)
}

export function correctionGap(adjust: ReturnType<typeof correction>, chosen: number[], other: number[], shared: number[]) {
  // The collection-policy mean cancels between actions. Zero logits keep the original policy margin out.
  const [left, right] = adjust([0, 0], [chosen, other], shared)

  return right - left
}

async function screen([folder, policy, output, ...dirs]: string[]) {
  assert.equal(dirs.length, HEADS.length, 'Expected <positions> <policy> <scores.json> <A> <B> <C> <D>')
  const raw = readFileSync(join(folder, FILE.MANIFEST))
  const { catalog, models, follow, uniform, hashes } = JSON.parse(raw.toString())
  const actor = checkpoint(policy)
  assert.equal(catalog, await catalogHash())
  assert.equal(models[follow], actor.hash)
  const encoder = frozenFeatures(actor.model)
  const heads = dirs.map(dir => loadHead(dir, actor.hash, catalog, encoder.rawWidth))
  checkHeads(heads.map(h => h.info))
  const provenance = Object.fromEntries(heads.map(({ info }, i) => [HEADS[i], info]))
  const read = (name: string) => verified(folder, name, hashes[name]).toString()
  const roster: DeckDefinition[] = JSON.parse(read(ROSTER))
  const decks = new Map(roster.map(deck => [deck.id, deck]))
  const wanted = new Set<string>(uniform)
  const seen = new Set<number>()
  const rows = [], excluded = []
  assert.ok(wanted.size > 0 && wanted.size === uniform.length)
  const missing = new Set(wanted)
  for (const line of read(ITEMS).trim().split('\n')) {
    const { position: p, proposal: q, draws }: RecordItem = JSON.parse(line)
    if (!wanted.has(p.id)) continue
    const { id, owner, seed, original, alternative, split } = p
    assert.ok(missing.delete(id) && id === q.id && !seen.has(seed) && split === TRAINING_SPLIT.TRAIN)
    seen.add(seed)
    const { state, candidates, index } = restorePosition(p, decks, catalog)
    const start = owner === p.startingPlayer ? START.FIRST : START.SECOND
    assert.equal(q.start, start)
    assert.equal(q.phase, turnStage(p.turn))
    const { scores, arms, shared } = encoder.extract(state, owner, candidates)
    const pick = scores.indexOf(Math.max(...scores))
    assert.equal(pick, q.picks[follow])
    assert.equal(scores[original] - scores[alternative], q.margins[Object.keys(q.picks).indexOf(follow)])
    const pair = orientPair(original, alternative, pick)
    if (!pair) {
      excluded.push(id)
      continue
    }
    const deltas = heads.map(({ adjust }) => correctionGap(adjust, arms[pick], arms[pair.other], shared))
    rows.push({ id, seed, split, start, phase: q.phase, strategy: index.strategy, arch: q.arch, owner,
      original, alternative, pick, draws, gap: scores[pick] - scores[pair.other], deltas })
  }
  assert.equal(missing.size, 0, 'Missing decisions from the uniform split')
  const result = { manifest: hash(raw), policy: actor.hash, heads: provenance, epoch: EPOCH, excluded, rows }
  writeFileSync(output, JSON.stringify(result, null, 2), { flag: 'wx' })
  console.log({ total: seen.size, eligible: rows.length, excluded: excluded.length })
}

if (import.meta.main) await screen(process.argv.slice(2))
