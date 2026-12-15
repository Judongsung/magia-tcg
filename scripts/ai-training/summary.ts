import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { auditRun } from './audit.ts'
import { VARIANT } from './inference.ts'

type Pairs = Awaited<ReturnType<typeof auditRun>>
const GROUP = { ALL: 'all', KNOWN: 'known', NEW_TARGET: 'newTarget', NEW_OPPONENT: 'newOpponent' } as const

function timing(samples: number[][]) {
  if (!samples.length) return null
  const times = samples.map(([ms]) => ms).sort((a, b) => a - b)
  const percentile = (q: number) => times[Math.ceil(times.length * q) - 1]

  return {
    decisions: times.length, medianMs: percentile(.5), p95Ms: percentile(.95),
    averageMs: times.reduce((sum, ms) => sum + ms, 0) / times.length,
    meanPreviews: samples.reduce((sum, [, count]) => sum + count, 0) / times.length,
  }
}

export function summarize(root: string, pairs: Pairs) {
  const { heldOut, variants }: { heldOut: string[]; variants: string[] } = JSON.parse(readFileSync(join(root, 'comparison.json'), 'utf8'))
  const groups = {
    [GROUP.ALL]: pairs,
    [GROUP.KNOWN]: pairs.filter(pair => !heldOut.includes(pair.target) && !heldOut.includes(pair.opponent)),
    [GROUP.NEW_TARGET]: pairs.filter(pair => heldOut.includes(pair.target)),
    [GROUP.NEW_OPPONENT]: pairs.filter(pair => heldOut.includes(pair.opponent)),
  }
  const targets = [...new Set(pairs.map(pair => pair.target))]
  const timings = new Map(pairs.map(pair => {
    const lines = readFileSync(join(root, pair.directory, 'timings.jsonl'), 'utf8').trim().split('\n')
    const entries = lines.map(line => JSON.parse(line) as { matchId: number; samples: number[][] })

    return [pair.directory, new Map(entries.map(entry => [entry.matchId, entry.samples]))]
  }))

  function scores(selected: Pairs) {
    const tactics = selected.flatMap(pair => pair.tactics)

    return Object.fromEntries(variants.map(variant => {
      let better = 0
      let worse = 0
      const games = selected.flatMap(pair => {
        const baseline = pair.rows.filter(row => row.variant === VARIANT.BASELINE)

        return pair.rows.filter(row => row.variant === variant).map(row => {
          const original = baseline.find(b => b.seed === row.seed && b.owner === row.owner && b.startingPlayer === row.startingPlayer)!
          if (row.points > original.points) better++
          if (row.points < original.points) worse++

          return row
        })
      })
      const wins = games.filter(game => game.points === 1).length
      const losses = games.filter(game => game.points === 0).length

      return [variant, {
        games: games.length, wins, losses, draws: games.length - wins - losses,
        winRate: wins / games.length, better, worse,
        winningTurns: tactics.length, missed: tactics.filter(t => !t.outcomes[variant].won).length,
      }]
    }))
  }

  const performance = Object.fromEntries(variants.map(variant => {
    const samples = pairs.flatMap(pair => pair.rows.filter(row => row.variant === variant)
      .flatMap(row => timings.get(pair.directory)!.get(row.matchId)!))

    return [variant, { all: timing(samples), withPreviews: timing(samples.filter(([, count]) => count > 0)) }]
  }))

  return {
    groups: Object.fromEntries(Object.entries(groups).map(([name, matches]) => [name, scores(matches)])),
    byTarget: Object.fromEntries(targets.map(target => [target, scores(pairs.filter(pair => pair.target === target))])),
    performance,
  }
}
