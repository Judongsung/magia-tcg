import { useEffect, useState } from 'react'
import { DialogCloseButton } from '../../shared/overlays/DialogCloseButton.tsx'
import { ADVENTURE_FIRST_ACT, ENCOUNTER_STAGE } from '../../../constants/adventure.ts'
import { DECK_DIFFICULTY, DECK_ISSUES, DECK_LIMITS, DECK_MODE, type DeckDifficulty } from '../../../constants/decks.ts'
import { OPPONENT_DECK_ENDPOINT, OPPONENT_DECK_ID_PREFIX, DEVELOPMENT_ERROR, DEVELOPMENT_HISTORY, DEVELOPMENT_HTTP, OPPONENT_UPDATE } from '../../../constants/development.ts'
import { ACT_ONE_HEALTH } from '../../../game/adventure/encounters.ts'
import { cardsById } from '../../../game/cards/registry.ts'
import { findHero } from '../../../game/heroes/registry.ts'
import { officialHeroes } from '../../../catalog/heroes/index.ts'
import { battleHeroHealth, type AdventureDeck, type BattleDeck, type DeckCardEntry, type OpponentDeckSource } from '../../../game/decks/definition.ts'
import { encounterDifficulty, opponentDeckMode, type EncounterStage } from '../../../game/decks/opponentRoles.ts'
import type { OpponentUpdate, OpponentWorkspace } from '../../../game/decks/opponentWorkspace.ts'
import { deckSize, minimumChallengeDeckSize, MINIMUM_ADVENTURE_DECK_SIZE } from '../../../game/decks/rules.ts'
import type { HeroDefinition } from '../../../game/heroes/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { DeckCardEditor } from '../../decks/editor/DeckCardEditor.tsx'
import { DeckHeroArt } from '../../decks/portrait/DeckHeroArt.tsx'
import { DeckPicker } from '../../decks/picker/DeckPicker.tsx'
import { DeckSidebar } from '../../decks/sidebar/DeckSidebar.tsx'
import { HeroPicker } from '../../heroes/HeroPicker.tsx'
import { FilterTabs } from '../../shared/FilterTabs.tsx'
import { factionOrder } from '../../shared/factionOrder.ts'
import { OpponentRoleEditor } from './OpponentRoleEditor.tsx'
import { OpponentDifficultySelect } from './OpponentDifficultySelect.tsx'
import './opponent-decks.css'

const GROUP = { ADVENTURE: DECK_MODE.ADVENTURE, CHALLENGE: DECK_MODE.CHALLENGE, ALL: 'all' } as const
const VIEW = { BROWSE: 'browse', HERO: 'hero', CARDS: 'cards', ROLES: 'roles' } as const
const NO_WORKSHOP_CARDS = new Set<string>()
const HERO_OPTIONS = officialHeroes.toSorted(factionOrder)
type Group = (typeof GROUP)[keyof typeof GROUP] | DeckDifficulty
type View = (typeof VIEW)[keyof typeof VIEW]

interface OpponentEntry {
  key: string
  deck: BattleDeck
  stage?: EncounterStage
}

async function fetchWorkspace(update?: OpponentUpdate, signal?: AbortSignal): Promise<OpponentWorkspace> {
  const response = await fetch(OPPONENT_DECK_ENDPOINT, {
    signal,
    ...(update && {
      method: DEVELOPMENT_HTTP.UPDATE, headers: { 'Content-Type': DEVELOPMENT_HTTP.CONTENT_TYPE }, body: JSON.stringify(update),
    }),
  })
  const payload = await response.json()

  if (!response.ok) throw new Error(payload.error)

  return payload
}

function entriesFor({ decks, challengeDecks, roles }: OpponentWorkspace, group: Group): OpponentEntry[] {
  if (group === GROUP.CHALLENGE) return challengeDecks.map(deck => ({ key: deck.id, deck }))

  const entries = new Map<string, AdventureDeck>(decks.map(deck => [deck.id, { ...deck, mode: DECK_MODE.ADVENTURE }]))

  if (group === GROUP.ADVENTURE) return Object.values(ENCOUNTER_STAGE).map(stage => ({
    key: stage, stage, deck: { ...entries.get(roles.adventure[stage])!, maxHealth: ACT_ONE_HEALTH[stage] },
  }))

  const visible = group === GROUP.ALL ? [...entries.values()] : roles.freeBattle.map(id => entries.get(id)!)
    .filter(deck => (deck.difficulty ?? DECK_DIFFICULTY.NORMAL) === group)

  return visible.map(deck => ({ key: deck.id, deck }))
}

export default function OpponentDeckBrowser({ text, onBack }: { text: GameText; onBack: () => void }) {
  const [workspace, setWorkspace] = useState<OpponentWorkspace>()
  const [selectedKey, setSelectedKey] = useState<string | undefined>(() => window.history.state?.[DEVELOPMENT_HISTORY.OPPONENT_DECK])
  const [group, setGroup] = useState<Group>(() => {
    if (window.history.state?.[DEVELOPMENT_HISTORY.OPPONENT_GROUP] === GROUP.CHALLENGE) return GROUP.CHALLENGE

    return selectedKey ? GROUP.ALL : GROUP.ADVENTURE
  })
  const [view, setView] = useState<View>(VIEW.BROWSE)
  const [draft, setDraft] = useState<AdventureDeck>()
  const [name, setName] = useState('')
  const [difficulty, setDifficulty] = useState<DeckDifficulty>(DECK_DIFFICULTY.NORMAL)
  const [notice, setNotice] = useState('')
  const labels = text.development
  const act = text.adventure.routeAct.replace('{act}', String(ADVENTURE_FIRST_ACT))
  const tabs = [
    { id: GROUP.ADVENTURE, name: text.title.roguelike },
    { id: GROUP.CHALLENGE, name: text.title.challenge },
    ...Object.values(DECK_DIFFICULTY).map(id => ({ id, name: text.deckDifficulties[id] })),
    { id: GROUP.ALL, name: labels.allOpponentDecks },
  ]

  useEffect(() => {
    const request = new AbortController()

    void fetchWorkspace(undefined, request.signal).then(setWorkspace).catch(error => {
      if (!request.signal.aborted) {
        console.error('Could not read opponent decks', error)
        setNotice(labels.loadError)
      }
    })

    return () => request.abort()
  }, [labels.loadError])

  const entries = workspace ? entriesFor(workspace, group) : []
  const selected = entries.find(entry => entry.key === selectedKey) ?? entries[0]
  const editing = draft ?? selected?.deck
  const hero = selected && findHero(selected.deck.heroId)
  const editingChallenge = group === GROUP.CHALLENGE
  const sideLabel = editingChallenge ? text.title.challenge
    : selected?.stage ? act + ' · ' + text.adventure[selected.stage] : text.freeBattle.opponent
  const nameOf = (deck: OpponentDeckSource) => workspace?.deckNames?.[deck.id] ?? text.decks[deck.id]?.name ?? text.heroes[deck.heroId].name
  const options = entries.map(({ key, deck, stage }) => {
    const heroName = text.decks[deck.id]?.heroName ?? text.heroes[deck.heroId].name
    const name = stage ? text.adventure[stage] + ' · ' + heroName : nameOf(deck)

    return { id: key, name, art: <DeckHeroArt deck={deck} />, select: () => setSelectedKey(key) }
  })
  const currentRoles = editingChallenge && selected ? [text.deckDifficulties[selected.deck.difficulty ?? DECK_DIFFICULTY.NORMAL]]
    : selected && workspace ? [
    ...Object.values(ENCOUNTER_STAGE).filter(stage => workspace.roles.adventure[stage] === selected.deck.id)
      .map(stage => act + ' · ' + text.adventure[stage] + ' · ' + text.deckDifficulties[encounterDifficulty(workspace.roles, stage)]),
    ...(workspace.roles.freeBattle.includes(selected.deck.id) ? [text.title.freeBattle + ' · ' + text.deckDifficulties[selected.deck.difficulty ?? DECK_DIFFICULTY.NORMAL]] : []),
  ] : []

  function open(next: View) {
    if (next === VIEW.CARDS && selected) {
      setName(nameOf(selected.deck))
      setDifficulty(selected.deck.difficulty ?? DECK_DIFFICULTY.NORMAL)
    }

    setDraft(undefined)
    setNotice('')
    setView(next)
  }

  function startDraft(hero: HeroDefinition) {
    setDraft({
      id: OPPONENT_DECK_ID_PREFIX + crypto.randomUUID(),
      mode: DECK_MODE.ADVENTURE,
      heroId: hero.id,
      faction: hero.faction,
      cards: [],
    })
    setName(text.freeBattle.newDeckName.replace('{hero}', text.heroes[hero.id].name))
    setDifficulty(DECK_DIFFICULTY.NORMAL)
    setView(VIEW.CARDS)
  }

  async function save(update: OpponentUpdate) {
    const creating = update.type === OPPONENT_UPDATE.CREATE
    const savingChallenge = update.type === OPPONENT_UPDATE.CHALLENGE
    const rememberingSelection = creating || savingChallenge
    const previousHistory = window.history.state

    setNotice('')
    if (rememberingSelection) window.history.replaceState({
      ...previousHistory, [DEVELOPMENT_HISTORY.OPPONENT_DECK]: update.deckId,
      [DEVELOPMENT_HISTORY.OPPONENT_GROUP]: savingChallenge ? GROUP.CHALLENGE : GROUP.ALL,
    }, '')

    try {
      setWorkspace(await fetchWorkspace(update))
      if (creating) {
        setGroup(GROUP.ALL)
        setSelectedKey(update.deckId)
        setDraft(undefined)
      } else if (update.type === OPPONENT_UPDATE.CARDS && update.difficulty && group !== GROUP.ALL && group !== GROUP.ADVENTURE) {
        setGroup(update.difficulty)
        setSelectedKey(update.deckId)
      }
      setView(VIEW.BROWSE)
      setNotice(labels.saved)
    } catch (error) {
      if (rememberingSelection) window.history.replaceState(previousHistory, '')
      console.error('Could not save opponent deck workspace', error)
      const failure = error instanceof Error ? error.message : undefined

      setNotice(failure === DEVELOPMENT_ERROR.CONFLICT ? labels.conflict
        : failure === DEVELOPMENT_ERROR.INVALID ? labels.invalid : labels.saveError)
    }
  }

  function saveCards(cards: DeckCardEntry[]) {
    if (!workspace || !editing) return

    const shared = { revision: workspace.revision, deckId: editing.id, name, cards, difficulty }

    return draft
      ? save({ ...shared, type: OPPONENT_UPDATE.CREATE, heroId: draft.heroId })
      : save({ ...shared, type: editingChallenge ? OPPONENT_UPDATE.CHALLENGE : OPPONENT_UPDATE.CARDS })
  }

  const openingHandSize = editingChallenge && editing && 'openingHandSize' in editing ? editing.openingHandSize : undefined
  const opponentMode = editing && workspace ? opponentDeckMode(editing, workspace.roles.freeBattle.includes(editing.id))
    : DECK_MODE.ADVENTURE
  const mode = openingHandSize !== undefined ? DECK_MODE.CHALLENGE
    : editingChallenge && !editing?.systemOpponent ? DECK_MODE.STANDARD : opponentMode
  const hasFixedSize = mode === DECK_MODE.OPPONENT || mode === DECK_MODE.STANDARD
  const requiredSize = hasFixedSize ? DECK_LIMITS[DECK_ISSUES.SIZE]
    : openingHandSize !== undefined ? minimumChallengeDeckSize(openingHandSize) : MINIMUM_ADVENTURE_DECK_SIZE
  const sizeNotice = editingChallenge ? (hasFixedSize ? labels.requiredChallengeSize : labels.minimumChallengeSize)
    : hasFixedSize ? labels.requiredSize : labels.minimumSize

  return <div className="opponent-decks">
    <header className="opponent-decks__heading">
      <h2 id="heading-development">{labels.editNpc}</h2>
      <DialogCloseButton label={text.title.previous} onClick={onBack} />
    </header>
    <div className="opponent-decks__toolbar">
      {workspace && view === VIEW.BROWSE && <>
        <FilterTabs label={text.freeBattle.deckGroup} options={tabs} selected={group} onSelect={next => {
          if (next === group) return

          setGroup(next)
          setSelectedKey(undefined)
        }} />
        {selected && <button type="button" className="menu-button menu-button--compact" onClick={() => open(VIEW.CARDS)}>
          {text.freeBattle.edit}
        </button>}
        <button type="button" className="menu-button menu-button--compact" onClick={() => open(VIEW.ROLES)}>{labels.editRoles}</button>
      </>}
      {view === VIEW.HERO && <button type="button" className="menu-button menu-button--compact" onClick={() => open(VIEW.BROWSE)}>
        {text.title.cancel}
      </button>}
      {(notice || !workspace) && <span role="status">{notice || labels.loading}</span>}
    </div>
    {workspace && view === VIEW.ROLES && <OpponentRoleEditor roles={workspace.roles} decks={workspace.decks} text={text}
      act={act} nameOf={nameOf}
      onSave={roles => save({ type: OPPONENT_UPDATE.ROLES, revision: workspace.revision, roles })}
      onBack={() => open(VIEW.BROWSE)} />}
    {view === VIEW.HERO && <div className="opponent-decks__hero-picker">
      <h3>{text.freeBattle.chooseHero}</h3>
      <HeroPicker options={HERO_OPTIONS} text={text} previewPower onSelect={startDraft} />
    </div>}
    {editing && view === VIEW.CARDS && <DeckCardEditor key={editing.id} deck={editing} text={text}
      sideLabel={draft ? text.freeBattle.opponent : sideLabel} definitions={cardsById} workshopCardIds={NO_WORKSHOP_CARDS} saveLabel={labels.save}
      mode={mode} onSave={saveCards} onBack={() => open(draft ? VIEW.HERO : VIEW.BROWSE)}
      nameField={<input aria-label={text.freeBattle.deckName} value={name} onChange={event => setName(event.currentTarget.value)} />}
      deckDetails={<OpponentDifficultySelect label={editingChallenge ? labels.encounterDifficulty : labels.presetDifficulty}
        difficulty={difficulty} text={text} onChange={setDifficulty} />}
      saveConstraint={cards => {
        const count = deckSize(cards)
        const valid = hasFixedSize ? count === requiredSize : count >= requiredSize

        if (!name.trim()) return text.freeBattle.deckName
        if (!editingChallenge && editing.id === workspace?.roles.adventure[ENCOUNTER_STAGE.BOSS]
          && difficulty !== DECK_DIFFICULTY.HELLFIRE) return labels.bossNeedsHellfire

        return valid ? undefined : sizeNotice.replace('{count}', String(requiredSize))
      }} />}
    {workspace && view === VIEW.BROWSE && <div className="opponent-decks__body">
      <DeckPicker key={group} options={options} currentId={selected?.key} text={text}
        onAdd={editingChallenge ? undefined : () => open(VIEW.HERO)} />
      {selected && hero && <DeckSidebar key={selected.key} deck={selected.deck} text={text} showPower sideLabel={sideLabel}
        nameField={<h3>{nameOf(selected.deck)}</h3>}
        deckDetails={<div className="opponent-decks__details">
          <span>
            {text.adventure.deckCount.replace('{count}', String(deckSize(selected.deck.cards)))}
            {' · '}{text.adventure.playerHealth.replace('{health}', String(battleHeroHealth(hero, selected.deck)))}
          </span>
          <span>{currentRoles.join(' / ') || labels.noRoles}</span>
        </div>} />}
    </div>}
  </div>
}
