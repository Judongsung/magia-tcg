import { useEffect, useState } from 'react'
import { DialogCloseButton } from '../../shared/overlays/DialogCloseButton.tsx'
import {
  AI_SIMULATION_ENDPOINT, DEFAULT_SIMULATION_SEEDS, FIRST, MAX_SIMULATION_SEEDS, QUICK_SIMULATION_SEEDS,
  SIMULATION_COMMAND, SIMULATION_STATUS,
} from '../../../constants/aiSimulation.ts'
import { DECK_DIFFICULTY, type DeckDifficulty } from '../../../constants/decks.ts'
import { DEVELOPMENT_HTTP } from '../../../constants/development.ts'
import { cardsById } from '../../../game/cards/registry.ts'
import { loadDeckLibrary } from '../../../storage/decks/edits.ts'
import { decks } from '../../../catalog/decks/index.ts'
import { findHero } from '../../../game/heroes/registry.ts'
import { officialHeroes } from '../../../catalog/heroes/index.ts'
import { loadHeroDrafts } from '../../../storage/workshop/savedHeroes.ts'
import { loadIncludedWorkshopCards } from '../../../workshop/includedCards.ts'
import { loadWorkshopCards } from '../../../storage/workshop/savedCards.ts'
import { isValidSeed } from '../../../game/battle/random.ts'
import type { LocalSimulationTarget, SimulationRun, SimulationSchedule } from '../../../game/ai/simulationRun.ts'
import type { DeckDefinition } from '../../../game/decks/definition.ts'
import { isBattleDeckReady } from '../../../game/decks/rules.ts'
import { isUserDeck } from '../../../game/decks/userDeck.ts'
import type { GameText } from '../../../locales/types.ts'
import { deckName } from '../../decks/deckName.ts'
import { OpponentDifficultySelect } from '../decks/OpponentDifficultySelect.tsx'
import { SimulationResults } from './SimulationResults.tsx'
import { SimulationHistory } from './SimulationHistory.tsx'
import './ai-simulation.css'

const DECK_GROUP = { ALL: 'all', OFFICIAL: 'official', NPC: 'npc', HELLFIRE: 'hellfire' } as const
const POLL_DELAY_MS = 750
const SEED_SEPARATOR = /[,\s]+/
const SEED_FORMAT = /^\d+$/
const DECKS_BY_ID = new Map(decks.map(deck => [deck.id, deck]))

function deckGroup(deck: DeckDefinition) {
  if (deck.official) return DECK_GROUP.OFFICIAL

  return deck.difficulty === DECK_DIFFICULTY.HELLFIRE ? DECK_GROUP.HELLFIRE : DECK_GROUP.NPC
}

function loadTargets(text: GameText) {
  const { library, loadFailed } = loadDeckLibrary(deck => text.freeBattle.editedDeckName.replace('{name}', deckName(deck, text)))
  const local = library.filter(isUserDeck)
  const { customCards } = loadIncludedWorkshopCards(text)
  const customIds = new Set(customCards.map(card => card.id))
  const definitions = new Map(cardsById)

  for (const card of customCards) definitions.set(card.id, card)

  const ready = new Set(local.filter(deck => findHero(deck.heroId) && isBattleDeckReady(deck, definitions)).map(deck => deck.id))

  return { local, ready, customIds, loadFailed }
}

function localSnapshot({ heroId, userName, cards }: LocalSimulationTarget['deck'], customIds: Set<string>): LocalSimulationTarget {
  const customHero = !officialHeroes.some(hero => hero.id === heroId)
  const workshopHero = customHero ? loadHeroDrafts().entries.find(hero => hero.id === heroId) : undefined
  const usesWorkshop = customHero || cards.some(row => customIds.has(row.cardId))

  if (customHero && !workshopHero) throw new Error(`Missing workshop hero: ${heroId}`)

  const workshopCards = usesWorkshop ? loadWorkshopCards().entries.filter(card => customIds.has(card.id))
    .map(({ artwork: _artwork, ...card }) => card) : undefined

  return {
    deck: { heroId, userName, cards },
    workshopCards,
    workshopHero: workshopHero && { ...workshopHero, artwork: undefined },
  }
}

async function requestRun(payload?: object, signal?: AbortSignal): Promise<SimulationRun | null> {
  const request = payload
    ? { method: DEVELOPMENT_HTTP.UPDATE, headers: { 'Content-Type': DEVELOPMENT_HTTP.CONTENT_TYPE }, body: JSON.stringify(payload) }
    : { signal }
  const response = await fetch(AI_SIMULATION_ENDPOINT, request)

  if (!response.ok) throw new Error(`Simulation request failed (${response.status})`)

  return response.json()
}

export default function AiSimulation({ text, onBack }: { text: GameText; onBack: () => void }) {
  const labels = text.development.simulation
  const [{ local, ready, customIds, loadFailed }] = useState(() => loadTargets(text))
  const [target, setTarget] = useState(decks[0].id)
  const [targetDifficulty, setTargetDifficulty] = useState<DeckDifficulty>(decks[0].difficulty)
  const [opponents, setOpponents] = useState<string[]>([])
  const [seedText, setSeedText] = useState(DEFAULT_SIMULATION_SEEDS.join(', '))
  const [first, setFirst] = useState<SimulationSchedule['first']>(FIRST.BOTH)
  const [filter, setFilter] = useState<string>(DECK_GROUP.ALL)
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState(false)
  const [run, setRun] = useState<SimulationRun | null>(null)
  const [error, setError] = useState('')
  const [connected, setConnected] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const running = run?.status === SIMULATION_STATUS.RUNNING || run?.status === SIMULATION_STATUS.STOPPING
  const localTarget = local.find(deck => deck.id === target)
  const seedParts = seedText.trim().split(SEED_SEPARATOR).filter(Boolean)
  const seeds = seedParts.map(Number)
  const validSeeds = seeds.length > 0 && seeds.length <= MAX_SIMULATION_SEEDS && new Set(seeds).size === seeds.length
    && seedParts.every((part, index) => SEED_FORMAT.test(part) && isValidSeed(seeds[index]))
  const total = opponents.length * (validSeeds ? seeds.length : 0) * (first === FIRST.BOTH ? 2 : 1)
  const nameOf = (id: string) => {
    const deck = DECKS_BY_ID.get(id)

    if (!deck) return id

    const group = deckGroup(deck)

    return group === DECK_GROUP.OFFICIAL ? deckName(deck, text) : `${labels.groups[group]} · ${deckName(deck, text)}`
  }
  const query = search.trim().toLowerCase()
  const visible = decks.filter(deck => deck.id !== target && (filter === DECK_GROUP.ALL || filter === deckGroup(deck))
    && (nameOf(deck.id).toLowerCase().includes(query) || deck.id.includes(query)))

  useEffect(() => {
    if (pending) return

    const controller = new AbortController()
    let timer: number | undefined

    async function refresh() {
      try {
        const latest = await requestRun(undefined, controller.signal)

        if (!controller.signal.aborted) {
          setRun(latest)
          setConnected(true)
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          console.error('Could not read the simulation', cause)
          setConnected(false)
        }
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, POLL_DELAY_MS)
      }
    }
    void refresh()

    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [pending])

  async function submit(payload: object) {
    setPending(true)
    setError('')

    try {
      setRun(await requestRun(payload))
    } catch (cause) {
      console.error('Could not update the simulation', cause)
      setError(labels.requestError)
    } finally {
      setPending(false)
    }
  }

  function start() {
    try {
      const snapshot = localTarget && localSnapshot(localTarget, customIds)

      setShowHistory(false)
      void submit({ command: SIMULATION_COMMAND.START, target, targetDifficulty, opponents, seeds, first, localTarget: snapshot })
    } catch (cause) {
      console.error('Could not read the local simulation deck', cause)
      setError(labels.requestError)
    }
  }

  return <div className="ai-simulation">
    <header className="ai-simulation__header">
      <h2 id="heading-development">{labels.title}</h2>
      <DialogCloseButton label={text.title.previous} onClick={onBack} />
    </header>
    <div className="ai-simulation__layout">
      <form onSubmit={event => {
        event.preventDefault()
        if (total && connected && !running && !pending) start()
      }}>
        <fieldset className="ai-simulation__settings" disabled={running || pending}>
          <label>{labels.target}
            <select value={target} onChange={event => {
              const id = event.currentTarget.value
              const selected = DECKS_BY_ID.get(id) ?? local.find(deck => deck.id === id)

              if (!selected) return
              setTarget(id)
              setTargetDifficulty(selected.difficulty)
              setOpponents(previous => previous.filter(opponent => opponent !== id))
            }}>
              {decks.map(deck => <option key={deck.id} value={deck.id}>{nameOf(deck.id)}</option>)}
              {local.length > 0 && <optgroup label={text.freeBattle.userDecks}>
                {local.map(deck => <option key={deck.id} value={deck.id} disabled={!ready.has(deck.id)}>
                  {deck.userName}{!ready.has(deck.id) && ` · ${labels.incompleteTarget}`}
                </option>)}
              </optgroup>}
            </select>
          </label>
          {loadFailed && <p role="status">{text.freeBattle.loadError}</p>}
          <OpponentDifficultySelect label={labels.targetDifficulty} difficulty={targetDifficulty} text={text} onChange={setTargetDifficulty} />
          <label>{labels.search}<input type="search" value={search} onChange={event => setSearch(event.currentTarget.value)} /></label>
          <label>{labels.group}
            <select value={filter} onChange={event => setFilter(event.currentTarget.value)}>
              {Object.values(DECK_GROUP).map(group => <option key={group} value={group}>{labels.groups[group]}</option>)}
            </select>
          </label>
          <div className="ai-simulation__actions">
            <button type="button" onClick={() => setOpponents(previous => [...new Set([...previous, ...visible.map(deck => deck.id)])])}>{labels.selectVisible}</button>
            <button type="button" onClick={() => setOpponents([])}>{labels.clear}</button>
          </div>
          <fieldset className="ai-simulation__opponents">
            <legend>{labels.opponents} ({opponents.length})</legend>
            {visible.map(deck => <label key={deck.id}>
              <input type="checkbox" checked={opponents.includes(deck.id)} onChange={event => {
                const checked = event.currentTarget.checked

                setOpponents(previous => checked ? [...previous, deck.id] : previous.filter(id => id !== deck.id))
              }} />
              {nameOf(deck.id)}
            </label>)}
            {!visible.length && <p>{labels.noOpponents}</p>}
          </fieldset>
          <label>{labels.seeds}
            <textarea rows={2} value={seedText} onChange={event => setSeedText(event.currentTarget.value)} aria-invalid={!validSeeds} />
          </label>
          {!validSeeds && <p role="alert">{labels.invalidSeeds.replace('{max}', String(MAX_SIMULATION_SEEDS))}</p>}
          <div className="ai-simulation__actions">
            <button type="button" onClick={() => setSeedText(QUICK_SIMULATION_SEEDS.join(', '))}>{labels.quick}</button>
            <button type="button" onClick={() => setSeedText(DEFAULT_SIMULATION_SEEDS.join(', '))}>{labels.defaults}</button>
            {run && <button type="button" onClick={() => setSeedText(run.schedule.seeds.join(', '))}>{labels.reuseSeeds}</button>}
          </div>
          <label>{labels.first}
            <select value={first} onChange={event => {
              const starter = Object.values(FIRST).find(option => option === event.currentTarget.value)

              if (starter) setFirst(starter)
            }}>
              {Object.values(FIRST).map(option => <option key={option} value={option}>{labels.starters[option]}</option>)}
            </select>
          </label>
        </fieldset>
        <p>{labels.plan.replace('{opponents}', String(opponents.length))
          .replace('{seeds}', String(validSeeds ? seeds.length : 0))
          .replace('{orders}', first === FIRST.BOTH ? '2' : '1').replace('{total}', String(total))}</p>
        <button className="menu-button" disabled={!total || !connected || pending || running}>{labels.start}</button>
        {running && run && <button type="button" className="menu-button" disabled={pending || run.status === SIMULATION_STATUS.STOPPING}
          onClick={() => void submit({ command: SIMULATION_COMMAND.STOP, id: run.id })}>{labels.stop}</button>}
        {!connected && <p role="status">{labels.connection}</p>}
        {error && <p role="alert">{error}</p>}
      </form>
      <div>
        <div className="ai-simulation__actions ai-simulation__result-switch">
          <button type="button" aria-pressed={!showHistory} onClick={() => setShowHistory(false)}>{labels.currentRun}</button>
          <button type="button" aria-pressed={showHistory} onClick={() => setShowHistory(true)}>{labels.history}</button>
        </div>
        {showHistory
          ? <SimulationHistory text={text} nameOf={nameOf} onReuseSeeds={seeds => {
            setSeedText(seeds.join(', '))
            setShowHistory(false)
          }} />
          : <SimulationResults run={run} text={text} nameOf={nameOf} />}
      </div>
    </div>
  </div>
}
