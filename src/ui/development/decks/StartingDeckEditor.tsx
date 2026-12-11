import { useEffect, useState } from 'react'
import { DECK_MODE } from '../../../constants/decks.ts'
import { ADVENTURE_STARTING_DECK_ENDPOINT, DEVELOPMENT_ERROR, DEVELOPMENT_HISTORY, DEVELOPMENT_HTTP, OFFICIAL_HERO_ID_PREFIX } from '../../../constants/development.ts'
import { cardsById } from '../../../game/cards/registry.ts'
import { officialHeroes } from '../../../catalog/heroes/index.ts'
import type { AdventureDeck, DeckCardEntry, DeckDefinition } from '../../../game/decks/definition.ts'
import { deckSize, MINIMUM_ADVENTURE_DECK_SIZE } from '../../../game/decks/rules.ts'
import type { GameText } from '../../../locales/types.ts'
import { DeckCardEditor } from '../../decks/editor/DeckCardEditor.tsx'
import { HeroPicker } from '../../heroes/HeroPicker.tsx'
import { factionOrder } from '../../shared/factionOrder.ts'
import './opponent-decks.css'

const HERO_OPTIONS = officialHeroes.filter(hero => hero.id.startsWith(OFFICIAL_HERO_ID_PREFIX)).sort(factionOrder)
const NO_WORKSHOP_CARDS = new Set<string>()

interface Workspace {
  decks: Pick<DeckDefinition, 'heroId' | 'cards'>[]
  revision: string
}

type DeckUpdate = { heroId: string; cards: DeckCardEntry[]; revision: string }

async function requestWorkspace(signal?: AbortSignal, update?: DeckUpdate): Promise<Workspace> {
  const response = await fetch(ADVENTURE_STARTING_DECK_ENDPOINT, {
    signal,
    ...(update && {
      method: DEVELOPMENT_HTTP.UPDATE, headers: { 'Content-Type': DEVELOPMENT_HTTP.CONTENT_TYPE }, body: JSON.stringify(update),
    }),
  })
  const payload = await response.json()

  if (!response.ok) throw new Error(payload.error)

  return payload
}

export default function StartingDeckEditor({ text, onBack }: { text: GameText; onBack: () => void }) {
  const [workspace, setWorkspace] = useState<Workspace>()
  const [heroId, setHeroId] = useState<string | undefined>(() => window.history.state?.[DEVELOPMENT_HISTORY.STARTING_DECK])
  const [notice, setNotice] = useState('')
  const labels = text.development
  const hero = HERO_OPTIONS.find(hero => hero.id === heroId)
  const preset = workspace?.decks.find(deck => deck.heroId === heroId)
  const deck: AdventureDeck | undefined = workspace && hero && {
    id: hero.id, heroId: hero.id, faction: hero.faction, cards: preset?.cards ?? [], mode: DECK_MODE.ADVENTURE,
  }

  useEffect(() => {
    const request = new AbortController()

    void requestWorkspace(request.signal).then(setWorkspace).catch(error => {
      if (request.signal.aborted) return

      console.error('Could not load adventure starting decks', error)
      setNotice(labels.catalogLoadError)
    })

    return () => request.abort()
  }, [labels.catalogLoadError])

  function selectHero(id?: string) {
    window.history.replaceState({ ...window.history.state, [DEVELOPMENT_HISTORY.STARTING_DECK]: id }, '')
    setHeroId(id)
    setNotice('')
  }

  async function save(cards: DeckCardEntry[]) {
    if (!workspace || !deck) return

    setNotice('')

    try {
      setWorkspace(await requestWorkspace(undefined, { heroId: deck.heroId, cards, revision: workspace.revision }))
      setNotice(labels.saved)
    } catch (error) {
      console.error('Could not save adventure starting deck', error)
      const failure = error instanceof Error ? error.message : undefined

      setNotice(failure === DEVELOPMENT_ERROR.CONFLICT ? labels.conflict
        : failure === DEVELOPMENT_ERROR.INVALID ? labels.invalid : labels.saveError)
    }
  }

  return <div className="opponent-decks">
    <header className="opponent-decks__heading">
      <h2 id="heading-development">{labels.editStartingDecks}</h2>
      <button type="button" className="menu-button menu-button--compact" onClick={() => {
        if (deck) selectHero()
        else onBack()
      }}>{text.title.previous}</button>
    </header>
    <div className="opponent-decks__toolbar">{notice && <span role="status">{notice}</span>}</div>
    {deck ? <DeckCardEditor key={deck.heroId} deck={deck} text={text} sideLabel={text.adventure.startingDeck}
      definitions={cardsById} workshopCardIds={NO_WORKSHOP_CARDS} mode={DECK_MODE.ADVENTURE}
      saveLabel={labels.save} onSave={save} onBack={() => selectHero()}
      saveConstraint={cards => deckSize(cards) >= MINIMUM_ADVENTURE_DECK_SIZE
        ? undefined : labels.startingDeckMinimumSize.replace('{count}', String(MINIMUM_ADVENTURE_DECK_SIZE))} />
      : workspace && <div className="opponent-decks__hero-picker">
        <h3>{text.freeBattle.chooseHero}</h3>
        <HeroPicker options={HERO_OPTIONS} text={text} previewPower onSelect={hero => selectHero(hero.id)} />
      </div>}
  </div>
}
