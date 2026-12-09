import { useState } from 'react'
import { FIRST, SIMULATION_OUTCOME } from '../../../constants/aiSimulation.ts'
import type { SimulationGame, SimulationRun } from '../../../game/ai/simulationRun.ts'
import type { GameText } from '../../../locales/types.ts'

type Labels = GameText['development']['simulation']

function summary(games: SimulationGame[], labels: Labels) {
  const counts = { win: 0, loss: 0, draw: 0, failure: 0 }

  for (const game of games) counts[game.outcome]++

  const completed = counts.win + counts.loss + counts.draw
  const rate = completed ? `${(counts.win * 100 / completed).toFixed(1)}%` : '—'

  return labels.summary.replace('{rate}', rate).replace('{win}', String(counts.win)).replace('{loss}', String(counts.loss))
    .replace('{draw}', String(counts.draw)).replace('{failure}', String(counts.failure))
}

function OpponentResults({ id, games, labels, nameOf }: {
  id: string; games: SimulationGame[]; labels: Labels; nameOf: (id: string) => string
}) {
  const [open, setOpen] = useState(false)

  return <details className="ai-simulation__matchup" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><strong>{nameOf(id)}</strong> · {summary(games, labels)}</summary>
    <dl className="ai-simulation__sides">
      <div><dt>{labels.starters.target}</dt><dd>{summary(games.filter(game => game.targetStarts), labels)}</dd></div>
      <div><dt>{labels.starters.opponent}</dt><dd>{summary(games.filter(game => !game.targetStarts), labels)}</dd></div>
    </dl>
    {open && games.length > 0 && <div className="ai-simulation__table">
      <table>
        <thead><tr><th scope="col">#</th><th scope="col">{labels.seed}</th><th scope="col">{labels.starter}</th>
          <th scope="col">{labels.turns}</th><th scope="col">{labels.outcome}</th></tr></thead>
        <tbody>{games.map(game => <tr key={game.matchId}>
          <td>{game.matchId}</td><td>{game.seed}</td><td>{game.targetStarts ? labels.starters.target : labels.starters.opponent}</td>
          <td>{game.turns}</td>
          <td>{labels.outcomes[game.outcome]}{game.outcome === SIMULATION_OUTCOME.FAILURE && game.error && <small>{game.error}</small>}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </details>
}

export function SimulationResults({ run, text, nameOf }: { run: SimulationRun | null; text: GameText; nameOf: (id: string) => string }) {
  const labels = text.development.simulation

  return <section className="ai-simulation__results" aria-label={labels.results}>
    <h3>{labels.results}</h3>
    {!run ? <p>{labels.noResults}</p> : <RunResults run={run} text={text} nameOf={nameOf} />}
  </section>
}

function RunResults({ run, text, nameOf }: { run: SimulationRun; text: GameText; nameOf: (id: string) => string }) {
  const labels = text.development.simulation
  const { schedule, games, status, directory, error } = run
  const total = schedule.opponents.length * schedule.seeds.length * (schedule.first === FIRST.BOTH ? 2 : 1)

  return <>
    <h4>{schedule.targetName ?? nameOf(schedule.target)}</h4>
    {schedule.targetDifficulty && <p>{labels.targetDifficulty} · {text.deckDifficulties[schedule.targetDifficulty]}</p>}
    <p role="status">{labels.statuses[status]} · {games.length} / {total}</p>
    <progress aria-label={labels.progress} value={games.length} max={total} />
    <p>{summary(games, labels)}</p>
    {error && <p role="alert">{error}</p>}
    {directory && <p className="ai-simulation__log">{labels.logs} <code>{directory}</code></p>}
    {schedule.opponents.map(id => <OpponentResults key={id} id={id} games={games.filter(game => game.opponent === id)}
      labels={labels} nameOf={nameOf} />)}
  </>
}
