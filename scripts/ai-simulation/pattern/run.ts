import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AI_SETTINGS, EVALUATION_WEIGHTS, SEARCH_POLICY, type SearchPolicy } from '../../../src/constants/battle/ai.ts'
import { decks } from '../../../src/data/decks/index.ts'
import { NONZERO_SEED } from '../../../src/game/battle/random.ts'
import { pairedResults, parseVariants, validationSeeds } from '../compare.ts'
import { pairedGames, SUITE_DECKS } from '../fixtures.ts'
import { createRunDirectory, saveMatch, startLog } from '../logs.ts'
import { simulateMatch } from '../match.ts'
import { FIRST } from '../seating.ts'
import { PATTERN_METHOD, searchPattern, type Key, type PatternMethod, type Weights } from './search.ts'

const DEFAULTS = {
  strategy: SEARCH_POLICY.STANDARD as SearchPolicy, weights: ['FACE_DAMAGE', 'ENEMY_BOARD'] as Key[],
  rounds: 3, seeds: [313, 1061, 2017, 3253, 4519, 5821],
  opponentStrategy: undefined as SearchPolicy | undefined,
  fixedCandidate: undefined as Weights | undefined,
  method: PATTERN_METHOD.COORDINATE as PatternMethod,
  compareMethods: false,
}
const HOLDOUT_OPPONENT = 'deck-niels-detective'
const PHASE = { SEARCH: 'pattern-search', HOLDOUT: 'pattern-holdout' } as const
const REPORT_FILE = 'pattern.json'

export function patternOptions(input: unknown = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected a pattern configuration object')

  const options = { ...DEFAULTS, ...input }
  const opponentStrategy = options.opponentStrategy === undefined ? options.strategy : options.opponentStrategy

  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(DEFAULTS, key)) throw new Error(`Unknown pattern option: ${key}`)
  }
  if (!Object.values(SEARCH_POLICY).includes(options.strategy)) throw new Error('Unknown search strategy')
  if (!Object.values(SEARCH_POLICY).includes(opponentStrategy)) throw new Error('Unknown opponent strategy')
  if (!Object.values(PATTERN_METHOD).includes(options.method)) throw new Error('Unknown pattern search method')
  if (typeof options.compareMethods !== 'boolean') throw new Error('compareMethods must be a boolean')
  if (options.fixedCandidate !== undefined) {
    if (!Object.hasOwn(input, 'seeds')) throw new Error('Specify validation seeds for the fixed candidate')
    parseVariants([{ name: PHASE.HOLDOUT, weights: options.fixedCandidate }])
    if (['weights', 'rounds', 'method', 'compareMethods'].some(key => Object.hasOwn(input, key))) {
      throw new Error('A fixed candidate uses its own weight keys and skips search rounds')
    }
    options.weights = Object.keys(options.fixedCandidate) as Key[]
  }
  if (!Number.isSafeInteger(options.rounds) || options.rounds < 1) throw new Error('rounds must be a positive integer')
  if (!Array.isArray(options.weights) || !options.weights.length || new Set(options.weights).size !== options.weights.length ||
    !options.weights.every(key => typeof key === 'string' && Object.hasOwn(EVALUATION_WEIGHTS, key))) {
    throw new Error(`Choose distinct weights from: ${Object.keys(EVALUATION_WEIGHTS).join(', ')}`)
  }
  if (!Array.isArray(options.seeds) || options.seeds.length < 2) throw new Error('At least two distinct seeds are required')

  const holdout = validationSeeds(options.seeds)
  const reserved = new Set([...options.seeds, ...holdout, 0, NONZERO_SEED])
  let extra = (options.seeds.at(-1)! + 1) >>> 0

  while (reserved.has(extra)) extra = (extra + 1) >>> 0

  return { ...options, opponentStrategy, holdout: options.fixedCandidate ? options.seeds : holdout, extra }
}

interface Outcome {
  points: number
  actionsHash: string
}

export function runPattern(file?: string) {
  const config = patternOptions(file ? JSON.parse(readFileSync(file, 'utf8')) : {})
  const lookup = (id: string) => {
    const deck = decks.find(entry => entry.id === id)

    if (!deck) throw new Error(`Unknown benchmark deck: ${id}`)

    return deck
  }
  const targets = SUITE_DECKS.map(lookup)
  const unseen = lookup(HOLDOUT_OPPONENT)
  const directory = createRunDirectory()
  const caches = targets.map(() => new Map<string, Outcome>())
  const initial: Weights = Object.fromEntries(config.weights.map(key => [key, EVALUATION_WEIGHTS[key]]))
  const seeds = config.fixedCandidate ? config.holdout : [...config.seeds, config.extra, ...config.holdout]
  const logs = targets.map(target => startLog([...targets, unseen], {
    target: target.id, opponents: [...targets, unseen].filter(deck => deck !== target).map(deck => deck.id),
    seeds, first: FIRST.BOTH,
  }, directory))
  const matchIds = targets.map(() => 0)
  let matches = 0

  function measure(weights: Weights, seeds: number[], phase: string, unseenOnly = false) {
    const variant = JSON.stringify(weights)
    const outcomes = []

    for (const [index, target] of targets.entries()) {
      const opponents = unseenOnly ? [unseen] : targets.filter(other => other !== target)

      for (const game of pairedGames(target, opponents, seeds)) {
        const { owner, pair, seed, startingPlayer, opponent } = game
        const cacheKey = JSON.stringify([variant, opponent.id, seed, owner, startingPlayer])
        let outcome = caches[index].get(cacheKey)

        if (!outcome) {
          const { match, actions } = simulateMatch(pair, {
            matchId: ++matchIds[index], deckIds: [pair[0].id, pair[1].id], seed, startingPlayer,
            trial: { phase, owner, variant, weights, search: config.strategy, opponentSearch: config.opponentStrategy,
              previewLimit: AI_SETTINGS.MAX_PREVIEWS },
          })

          saveMatch(logs[index], match, actions)
          if (!match.result) throw new Error(`Failed experiment at ${logs[index]}, match ${match.matchId}: ${match.error}`)

          const actionsHash = createHash('sha256').update(JSON.stringify(actions.map(row => [row.owner, row.action]))).digest('hex')

          outcome = { points: match.result.winner === null ? 0.5 : Number(match.result.winner === owner), actionsHash }
          caches[index].set(cacheKey, outcome)
          matches++
        }
        outcomes.push({ seed, target: target.id, opponent: opponent.id, owner, startingPlayer, ...outcome })
      }
    }

    return outcomes
  }

  function compare(center: Weights, candidate: Weights, seeds: number[], phase: string, unseenOnly = false) {
    const baseline = measure(center, seeds, phase, unseenOnly)
    const after = measure(candidate, seeds, phase, unseenOnly)
    const bySeed = new Map(seeds.map(seed => [seed, 0]))
    const byDeck = Object.fromEntries(targets.map(deck => [deck.id, 0]))
    const paired = pairedResults(baseline.map(row => row.points), after.map(row => row.points))
    const flips = []
    let changed = 0

    for (const [index, row] of after.entries()) {
      const previous = baseline[index]
      const gain = row.points - previous.points

      bySeed.set(row.seed, bySeed.get(row.seed)! + gain)
      byDeck[row.target] += gain
      if (row.actionsHash !== previous.actionsHash) changed++
      if (gain) {
        const { target, opponent, seed, owner, startingPlayer } = row

        flips.push({ target, opponent, seed, owner, startingPlayer, before: previous.points, after: row.points })
      }
    }

    return { ...paired, bySeed: [...bySeed.values()], byDeck, changed, games: after.length, flips }
  }

  const path = join(directory, REPORT_FILE)
  const experiment = { config, initial, targets: SUITE_DECKS, logs, heldOutDeck: unseen.id }

  writeFileSync(path, JSON.stringify(experiment, null, 2) + '\n')
  console.log(`패턴 탐색 · ${config.strategy} · ${directory}`)

  function train(method: PatternMethod) {
    const gamesByWeights = new Map<string, number>()
    const result = searchPattern(initial, config.weights, config.rounds, (center, candidate, extraSeeds) => {
      const seeds = extraSeeds ? [...config.seeds, config.extra] : config.seeds
      const evidence = compare(center, candidate, seeds, PHASE.SEARCH)

      // The extra-seed schedule contains the entire original schedule. Count shared trials only once per method.
      for (const weights of [center, candidate]) {
        const key = JSON.stringify(weights)

        gamesByWeights.set(key, Math.max(gamesByWeights.get(key) ?? 0, evidence.games))
      }
      console.log(`${method} · ${JSON.stringify(candidate)} · ${evidence.games}쌍 · 행동 변화 ${evidence.changed} · 승점 차 ${evidence.delta}`)

      return evidence
    }, method)
    const trainingGames = [...gamesByWeights.values()].reduce((total, games) => total + games, 0)

    return { ...result, trainingGames }
  }

  const search = config.fixedCandidate
    ? { selected: config.fixedCandidate, history: [] }
    : train(config.method)
  const alternateMethod = config.method === PATTERN_METHOD.PAIRWISE ? PATTERN_METHOD.COORDINATE : PATTERN_METHOD.PAIRWISE
  const alternative = config.compareMethods ? train(alternateMethod) : undefined
  const knownOpponents = compare(initial, search.selected, config.holdout, PHASE.HOLDOUT)
  const unseenOpponent = compare(initial, search.selected, config.holdout, PHASE.HOLDOUT, true)
  const changedFromDefault = config.weights.some(key => search.selected[key] !== initial[key])
  const methodComparison = alternative && {
    alternative,
    // Paired gains are measured from the alternative's winner to the requested method's winner.
    knownOpponents: compare(alternative.selected, search.selected, config.holdout, PHASE.HOLDOUT),
    unseenOpponent: compare(alternative.selected, search.selected, config.holdout, PHASE.HOLDOUT, true),
  }
  const report = { ...experiment, ...search, changedFromDefault, knownOpponents, unseenOpponent, methodComparison, matches }

  writeFileSync(path, JSON.stringify(report, null, 2) + '\n')
  console.log(`총 ${matches}경기 · 선택 ${changedFromDefault ? JSON.stringify(search.selected) : '기본 가중치'} · 최종 검증 승점 차 ${knownOpponents.delta} · 신규 상대 ${unseenOpponent.delta} · ${path}`)
}
