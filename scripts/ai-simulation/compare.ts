import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { AI_SETTINGS, BEAM_SETTINGS, EVALUATION_WEIGHTS, SEARCH_POLICY, type EvaluationWeights, type SearchPolicy } from '../../src/constants/battle/ai.ts'
import { isValidSeed, NONZERO_SEED } from '../../src/game/battle/random.ts'
import { decks as presets } from '../../src/catalog/decks/index.ts'
import { createRunDirectory, readRun, saveMatch, startLog } from './results/logs.ts'
import { registerSimulationHero } from './matches/catalog.ts'
import { simulateMatch } from './matches/match.ts'
import { FIRST } from './matches/seating.ts'
import { SUITE_DECKS, pairedGames } from './matches/fixtures.ts'

interface Variant {
  name: string
  search?: SearchPolicy
  weights: Partial<EvaluationWeights>
}

const BASELINE: Variant = { name: 'baseline', weights: {} }
export const PHASE = { SELECTION: 'selection', VALIDATION: 'validation' } as const
const DEFAULT_SCALE = 1.25
const DEFAULT_VARIANTS: Variant[] = [
  { name: 'face-pressure', weights: { FACE_DAMAGE: AI_SETTINGS.FACE_DAMAGE * DEFAULT_SCALE } },
  { name: 'board-control', weights: { ENEMY_BOARD: AI_SETTINGS.ENEMY_BOARD * DEFAULT_SCALE } },
  { name: 'project-progress', weights: { PROJECT_PROGRESS: AI_SETTINGS.PROJECT_PROGRESS * DEFAULT_SCALE } },
]
const REPORT_FILE = 'comparison.json'

export function parseVariants(input: unknown): Variant[] {
  if (!Array.isArray(input) || !input.length) throw new Error('Expected a nonempty array of { name, weights } candidates')

  const names = new Set([BASELINE.name])
  const allowed = new Set(Object.keys(EVALUATION_WEIGHTS))

  return input.map(candidate => {
    const name = candidate?.name
    const weights = candidate?.weights

    if (typeof name !== 'string' || !name.trim() || names.has(name)) throw new Error(`Invalid or duplicate candidate name: ${name}`)
    if (!weights || typeof weights !== 'object' || Array.isArray(weights) || !Object.keys(weights).length) {
      throw new Error(`Missing evaluation weights for ${name}`)
    }
    for (const [key, value] of Object.entries(weights)) {
      if (!allowed.has(key) || typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new Error(`Invalid evaluation weight ${key} for ${name}. Supported keys: ${[...allowed].join(', ')}`)
      }
    }
    names.add(name)

    return { name, weights }
  })
}

export function validationSeeds(seeds: number[]) {
  const used = new Set(seeds)

  if (used.has(0) && used.has(NONZERO_SEED)) throw new Error('Seeds 0 and NONZERO_SEED describe the same game')
  if (!seeds.length || used.size !== seeds.length || !seeds.every(isValidSeed)) throw new Error('Invalid selection seeds')

  return seeds.map(seed => {
    let next = (seed + 0x80000000) >>> 0

    // The battle RNG maps seed zero to NONZERO_SEED. Avoid both aliases in the holdout set.
    while (used.has(next) || next === 0 || next === NONZERO_SEED) next = (next + 1) >>> 0
    used.add(next)

    return next
  })
}

type Points = number | null

export function pairedResults(baseline: Points[], candidate: Points[]) {
  if (baseline.length !== candidate.length) throw new Error('Comparison schedules differ')

  let better = 0
  let worse = 0
  let equal = 0
  let failed = 0
  let delta = 0
  let baselinePoints = 0
  let candidatePoints = 0

  for (const [index, previous] of baseline.entries()) {
    const current = candidate[index]

    if (current === null || previous === null) failed++
    else {
      baselinePoints += previous
      candidatePoints += current
      delta += current - previous
      if (current > previous) better++
      else if (current < previous) worse++
      else equal++
    }
  }

  return { better, worse, equal, failed, delta, baselinePoints, candidatePoints }
}

export function compareWeights(source: string, candidateFile?: string) {
  const candidates = candidateFile ? parseVariants(JSON.parse(readFileSync(candidateFile, 'utf8'))) : DEFAULT_VARIANTS

  compareStoredRun(source, BASELINE, candidates)
}

export function compareSearch(source: string) {
  compareStoredRun(source, { ...BASELINE, search: SEARCH_POLICY.STANDARD }, [
    { name: SEARCH_POLICY.BEAM, search: SEARCH_POLICY.BEAM, weights: {} },
  ])
}

function compareStoredRun(source: string, reference: Variant, candidates: Variant[]) {
  const log = readRun(source)
  const removeHero = registerSimulationHero(log.catalog)

  try {
    compareVariants(log, reference, candidates, source)
  } finally {
    removeHero?.()
  }
}

const SUITE_SEED = 73
const SUITE_FILE = 'suite.json'

export function compareBeamExperiments(seeds: number[]) {
  return runSuite(seeds, ['deck-tower', 'deck-association', 'hellfire-hanna', 'hellfire-joshua'],
    SEARCH_POLICY.COMBINED, [SEARCH_POLICY.REPLY, SEARCH_POLICY.UNLOCK], SEARCH_POLICY.COMBINED)
}

export function compareDeckSuite(seeds = [SUITE_SEED], candidate?: SearchPolicy) {
  const baseline = candidate ? SEARCH_POLICY.STANDARD : SEARCH_POLICY.BEAM
  const policies = candidate ? [candidate] :
    [SEARCH_POLICY.STANDARD, SEARCH_POLICY.FOLLOWUPS, SEARCH_POLICY.SAMPLING, SEARCH_POLICY.COMBINED]

  return runSuite(seeds, SUITE_DECKS, baseline, policies, candidate ? SEARCH_POLICY.STANDARD : undefined)
}

function runSuite(seeds: number[], targets: string[], baseline: SearchPolicy, policies: SearchPolicy[], opponentSearch?: SearchPolicy) {
  validationSeeds(seeds)

  const decks = targets.map(id => {
    const deck = presets.find(entry => entry.id === id)

    if (!deck) throw new Error(`Missing suite deck: ${id}`)

    return deck
  })
  const directory = createRunDirectory()
  const runs = []
  const reference = { name: baseline, search: baseline, weights: {} }
  const variants = policies.map(search => ({ name: search, search, weights: {} }))

  for (const target of targets) {
    const opponents = targets.filter(id => id !== target)
    const schedule = { target, opponents, seeds, first: FIRST.BOTH }

    console.log(`측정 덱: ${target}`)
    runs.push(compareVariants({ decks, schedule }, reference, variants, undefined, directory, opponentSearch))
    writeFileSync(join(directory, SUITE_FILE), JSON.stringify({ reference, opponentSearch, runs }, null, 2) + '\n')
  }
  console.log(`네 덱 비교 결과: ${join(directory, SUITE_FILE)}`)
}

type Benchmark = Pick<ReturnType<typeof readRun>, 'decks' | 'schedule' | 'catalog'> & { commit?: string }

function compareVariants({ decks, schedule, commit, catalog }: Benchmark, reference: Variant, candidates: Variant[], source?: string, suiteDirectory?: string, opponentSearch?: SearchPolicy) {
  const selectionSeeds = schedule.seeds
  const holdout = validationSeeds(selectionSeeds)
  const lookup = (id: string) => {
    const deck = decks.find(entry => entry.id === id)

    if (!deck) throw new Error(`Missing deck snapshot: ${id}`)

    return deck
  }
  const target = lookup(schedule.target)
  const opponents = schedule.opponents.map(lookup)
  const directory = startLog(decks, { ...schedule, first: FIRST.BOTH, seeds: [...selectionSeeds, ...holdout] }, suiteDirectory, catalog)
  let matchId = 0

  function measure(phase: string, variant: Variant, seeds: number[]) {
    const outcomes: Points[] = []
    const durations: number[] = []
    let previews = 0
    let maxPreviews = 0
    const sample = (milliseconds: number, count: number) => {
      durations.push(milliseconds)
      previews += count
      maxPreviews = Math.max(maxPreviews, count)
    }

    for (const { owner, pair, seed, startingPlayer } of pairedGames(target, opponents, seeds)) {
      const { match, actions } = simulateMatch(pair, {
        matchId: ++matchId, deckIds: [pair[0].id, pair[1].id], seed, startingPlayer, customCards: catalog?.cards,
        trial: { phase, variant: variant.name, owner, weights: variant.weights, opponentSearch,
          ...(variant.search && { search: variant.search, previewLimit: AI_SETTINGS.MAX_PREVIEWS }) },
      }, undefined, variant.search ? sample : undefined)

      saveMatch(directory, match, actions)
      if (match.error) console.error(`경기 ${matchId} 실패: ${match.error}`)
      outcomes.push(!match.result ? null : match.result.winner === null ? 0.5 : Number(match.result.winner === owner))
    }

    durations.sort((a, b) => a - b)
    const timing = durations.length ? { decisions: durations.length, previews, maxPreviews,
      p95Ms: durations[Math.ceil(durations.length * 0.95) - 1], maxMs: durations[durations.length - 1] } : undefined

    return { outcomes, timing }
  }

  function compare(phase: string, seeds: number[], variants: Variant[]) {
    const baseline = measure(phase, reference, seeds)

    return variants.map(variant => {
      const outcomes = measure(phase, variant, seeds)
      const result = pairedResults(baseline.outcomes, outcomes.outcomes)

      console.log(`${phase} · ${variant.name} · 개선 ${result.better} / 동일 ${result.equal} / 악화 ${result.worse} / 비교 실패 ${result.failed} · 승점 차 ${result.delta}`)

      return { ...variant, ...result, ...(variant.search && { timing: { baseline: baseline.timing, candidate: outcomes.timing } }) }
    })
  }

  console.log(`로그: ${directory}`)

  const selection = compare(PHASE.SELECTION, selectionSeeds, candidates)
  const best = selection.filter(row => !row.failed).sort((a, b) => b.delta - a.delta)[0]
  const finalists = suiteDirectory ? candidates : best ? [best] : []
  const validated = finalists.length ? compare(PHASE.VALIDATION, holdout, finalists) : []
  const validation = validated.find(row => row.name === best?.name) ?? null
  const improvedInBoth = Boolean(best && best.delta > 0 && validation && !validation.failed && validation.delta > 0)
  const report = { source: source && resolve(source), sourceCommit: commit, target: target.id, selectionSeeds, validationSeeds: holdout,
    selection, validation, improvedInBoth, matches: matchId,
    ...(suiteDirectory && { reference: reference.name, validationByVariant: validated }),
    ...(reference.search && { previewLimit: AI_SETTINGS.MAX_PREVIEWS, beam: BEAM_SETTINGS }) }

  writeFileSync(join(directory, REPORT_FILE), JSON.stringify(report, null, 2) + '\n')
  const improved = validated.filter(row => !row.failed && row.delta > 0 &&
    selection.some(candidate => candidate.name === row.name && !candidate.failed && candidate.delta > 0))

  console.log(`전체 ${matchId}경기 · 양쪽 시드에서 승점 개선: ${improved.map(row => row.name).join(', ') || '없음'}`)
  if (selection.some(row => row.failed) || validated.some(row => row.failed)) process.exitCode = 1

  return { directory, ...report }
}
