import { useEffect, useState } from 'react'
import { AI_SIMULATION_HISTORY_ENDPOINT, SIMULATION_HISTORY_ID_PARAM } from '../../../constants/aiSimulation.ts'
import type { ArchivedSimulationRun, SimulationHistoryEntry } from '../../../game/ai/simulationRun.ts'
import type { GameText } from '../../../locales/types.ts'
import { SimulationResults } from './SimulationResults.tsx'

const RUN_DATE = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'medium' })

async function readHistory<T>(signal: AbortSignal, id?: string): Promise<T> {
  const query = id ? '?' + new URLSearchParams({ [SIMULATION_HISTORY_ID_PARAM]: id }) : ''
  const response = await fetch(AI_SIMULATION_HISTORY_ENDPOINT + query, { signal })

  if (!response.ok) throw new Error(`Simulation history request failed (${response.status})`)

  return response.json()
}

export function SimulationHistory({ text, nameOf, onReuseSeeds }: {
  text: GameText; nameOf: (id: string) => string; onReuseSeeds: (seeds: number[]) => void
}) {
  const labels = text.development.simulation
  const [entries, setEntries] = useState<SimulationHistoryEntry[] | null>(null)
  const [selected, setSelected] = useState('')
  const [archive, setArchive] = useState<ArchivedSimulationRun | null>(null)
  const [listFailed, setListFailed] = useState(false)
  const [detailFailed, setDetailFailed] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    void readHistory<SimulationHistoryEntry[]>(controller.signal).then(history => {
      if (!controller.signal.aborted) {
        setEntries(history)
        setListFailed(false)
        setSelected(previous => history.some(entry => entry.id === previous) ? previous : history[0]?.id ?? '')
      }
    }).catch(error => {
      if (!controller.signal.aborted) {
        console.error('Could not list simulation history', error)
        setListFailed(true)
      }
    })

    return () => controller.abort()
  }, [revision])

  useEffect(() => {
    if (!selected) return

    const controller = new AbortController()

    void readHistory<ArchivedSimulationRun>(controller.signal, selected).then(result => {
      if (!controller.signal.aborted) {
        setArchive(result)
        setDetailFailed(false)
      }
    }).catch(error => {
      if (!controller.signal.aborted) {
        console.error('Could not load the simulation run', error)
        setDetailFailed(true)
      }
    })

    return () => controller.abort()
  }, [revision, selected])

  const run = archive?.id === selected ? archive : null

  return <section aria-label={labels.history}>
    <div className="ai-simulation__actions ai-simulation__history">
      {entries && entries.length > 0 && <label>{labels.pastRun}
        <select value={selected} onChange={event => {
          setSelected(event.currentTarget.value)
          setDetailFailed(false)
        }}>
          {entries.map(entry => <option key={entry.id} value={entry.id}>
            {RUN_DATE.format(new Date(entry.startedAt))} · {entry.schedule.targetName ?? nameOf(entry.schedule.target)} · {entry.schedule.opponents.length}{labels.decksSuffix}
          </option>)}
        </select>
      </label>}
      <button type="button" onClick={() => {
        setArchive(null)
        setDetailFailed(false)
        setRevision(previous => previous + 1)
      }}>{labels.refreshHistory}</button>
    </div>
    {listFailed && <p role="alert">{labels.historyError}</p>}
    {detailFailed && <p role="alert">{labels.pastRunError}</p>}
    {!listFailed && (!entries || (selected && !run && !detailFailed)) && <p role="status">{labels.historyLoading}</p>}
    {entries?.length === 0 && <p>{labels.emptyHistory}</p>}
    {run && <>
      <p>{RUN_DATE.format(new Date(run.startedAt))} · <code title={run.commit}>{run.commit.slice(0, 8)}</code></p>
      <button type="button" onClick={() => onReuseSeeds(run.schedule.seeds)}>{labels.reuseSeeds}</button>
      <SimulationResults key={run.id} run={run} text={text} nameOf={nameOf} />
    </>}
  </section>
}
