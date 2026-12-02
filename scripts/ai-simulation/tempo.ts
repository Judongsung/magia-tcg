import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AI_SETTINGS, SEARCH_POLICY } from '../../src/constants/battle/ai.ts'
import { decks } from '../../src/data/decks/index.ts'
import { strategyFor, type Strategy } from '../../src/game/ai/strategy.ts'
import { chooseStandardAction } from '../../src/game/ai/strategies/standard.ts'
import { pairedResults, validationSeeds } from './compare.ts'
import { pairedGames, SUITE_DECKS } from './fixtures.ts'
import { createRunDirectory, saveMatch, startLog } from './logs.ts'
import { simulateMatch, replayMatch } from './match.ts'
import { FIRST } from './seating.ts'

const ARM = { BASELINE: 'baseline', EXISTING: 'swarm-resource', TEMPO: 'tempo' } as const
const PHASE = { DEVELOPMENT: 'development', VALIDATION: 'validation' } as const
const STRENGTHS = [0.25, 0.75]
const SEEDS = [17581, 31957, 58049, 86491, 102547, 138157, 154877, 198479]
const HELD_OUT = ['deck-seria', 'deck-niels-detective', 'deck-tower', 'deck-bloodline']
const REPORT = 'tempo.json'

interface Variant {
  arm: typeof ARM[keyof typeof ARM]
  strength: number
}

function overrides(profile: Strategy, variant: Variant) {
  if (variant.arm === ARM.TEMPO) return { tempo: variant.strength }
  if (variant.arm === ARM.EXISTING) return {
    swarm: profile.swarm + variant.strength * (1 - profile.swarm),
    resource: profile.resource * (1 - variant.strength),
  }
}

function measure(directory: string, phase: string, ids: string[], seeds: number[], variants: Variant[]) {
  const pool = ids.map(id => {
    const deck = decks.find(entry => entry.id === id)
    if (!deck) throw new Error(`Missing tempo fixture: ${id}`)

    return deck
  })
  const rows = variants.map(variant => ({ variant, points: [] as number[], times: [] as number[],
    byDeck: {} as Record<string, number>, changed: 0, compared: 0 }))
  const logs = []
  let finalistDisagreements = 0

  for (const target of pool) {
    const opponents = pool.filter(deck => deck !== target)
    const log = startLog(pool, { target: target.id, opponents: opponents.map(deck => deck.id), seeds, first: FIRST.BOTH }, directory)
    const profile = strategyFor(target.strategyId ?? target.id)
    let matchId = 0

    logs.push(log)
    for (const { owner, pair, seed, startingPlayer } of pairedGames(target, opponents, seeds)) {
      for (const row of rows) {
        const { variant } = row
        const trial = { phase, variant: variant.arm, weights: {}, owner, search: SEARCH_POLICY.STANDARD,
          opponentSearch: SEARCH_POLICY.STANDARD, previewLimit: AI_SETTINGS.MAX_PREVIEWS, profile: overrides(profile, variant) }
        const { match, actions } = simulateMatch(pair, { matchId: ++matchId, deckIds: [pair[0].id, pair[1].id],
          seed, startingPlayer, trial }, undefined, time => row.times.push(time))

        saveMatch(log, match, actions)
        if (!match.result) throw new Error(`Failed match ${matchId} in ${log}: ${match.error}`)

        const points = match.result.winner === null ? 0.5 : Number(match.result.winner === owner)
        row.points.push(points)
        row.byDeck[target.id] = (row.byDeck[target.id] ?? 0) + points

        // Compare choices on exactly the same baseline positions, even after trajectories would diverge.
        if (phase === PHASE.VALIDATION && variant.arm === ARM.BASELINE) {
          replayMatch(pair, match, actions, false, (state, entry) => {
            if (entry.owner !== owner) return

            const choices = rows.slice(1).map(alternate => {
              const budget = { limit: AI_SETTINGS.MAX_PREVIEWS, used: 0 }
              const decision = chooseStandardAction(state, owner, undefined, budget, undefined,
                { ...profile, ...overrides(profile, alternate.variant) })

              const choice = JSON.stringify(decision)

              alternate.compared++
              if (choice !== JSON.stringify(entry.action)) alternate.changed++

              return choice
            })
            if (choices[0] !== choices[1]) finalistDisagreements++
          })
        }
      }
    }
    console.log(`${phase} · ${target.id} · ${matchId}경기`)
  }

  const results = rows.map(row => {
    row.times.sort((a, b) => a - b)

    return { variant: row.variant, ...pairedResults(rows[0].points, row.points), byDeck: row.byDeck,
      changed: row.changed, compared: row.compared, decisions: row.times.length,
      p95Ms: row.times[Math.ceil(row.times.length * 0.95) - 1], maxMs: row.times.at(-1) }
  })

  const betweenCandidates = phase === PHASE.VALIDATION
    ? { ...pairedResults(rows[1].points, rows[2].points), changed: finalistDisagreements, compared: rows[1].compared }
    : undefined

  return { ids, seeds, results, logs, betweenCandidates }
}

export function compareTempo(seeds = SEEDS) {
  const holdout = validationSeeds(seeds)
  const directory = createRunDirectory()
  const baseline = { arm: ARM.BASELINE, strength: 0 }
  const arms = [ARM.EXISTING, ARM.TEMPO]
  const variants = arms.flatMap(arm => STRENGTHS.map(strength => ({ arm, strength })))
  const report = join(directory, REPORT)

  console.log(report)
  const development = measure(directory, PHASE.DEVELOPMENT, SUITE_DECKS, seeds, [baseline, ...variants])
  const finalists = arms.map(arm => development.results.filter(row => row.variant.arm === arm)
    .sort((a, b) => b.delta - a.delta || a.variant.strength - b.variant.strength)[0].variant)

  writeFileSync(report, JSON.stringify({ development, finalists }, null, 2))
  const validation = measure(directory, PHASE.VALIDATION, HELD_OUT, holdout, [baseline, ...finalists])

  writeFileSync(report, JSON.stringify({ development, finalists, validation }, null, 2) + '\n')
  console.log(report)
}
