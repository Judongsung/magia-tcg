import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { ENCOUNTER_STAGE } from '../../src/constants/adventure.ts'
import { DECK_DIFFICULTY } from '../../src/constants/decks.ts'
import { isDeckDifficulty } from '../../src/game/decks/definition.ts'
import { OPPONENT_DECK_ENDPOINT, OPPONENT_DECK_ID_PREFIX, DEVELOPMENT_ERROR, DEVELOPMENT_HTTP, OPPONENT_UPDATE } from '../../src/constants/development.ts'
import { BASE_LOCALE } from '../../src/constants/locales.ts'
import type { CatalogFile } from '../../src/catalog/catalogFile.ts'
import { officialCatalogId } from '../../src/workshop/developmentCatalog.ts'
import { orderedCatalog } from '../../src/catalog/orderedCatalog.ts'
import { readJsonFiles } from '../../src/catalog/readJsonFiles.node.ts'
import type { CardDefinition } from '../../src/game/cards/definition.ts'
import type { ChallengeDefinition } from '../../src/game/challenges/definition.ts'
import { resolveChallengeOpponentDeck } from '../../src/game/challenges/opponentDeck.ts'
import type { DeckDefinition, OpponentDeckSource } from '../../src/game/decks/definition.ts'
import { validOpponentDeck, validOpponentRoles, type OpponentRoles } from '../../src/game/decks/opponentRoles.ts'
import type { OpponentWorkspace } from '../../src/game/decks/opponentWorkspace.ts'
import { isBattleDeckReady } from '../../src/game/decks/rules.ts'
import type { HeroDefinition } from '../../src/game/heroes/definition.ts'
import type { GameText } from '../../src/locales/types.ts'
import { allowedHost, isRecord, jsonContents, readRequest, replaceFile, sendJson, writeChanges } from './localApi.node.ts'
import { cardEntries, DECK_REQUEST_LIMIT } from './deckRequests.node.ts'

const OPPONENT_PRESET_DIRECTORY = 'src/data/decks/opponents'
const HELLFIRE_PRESET_DIRECTORY = `${OPPONENT_PRESET_DIRECTORY}/hellfire`
const OFFICIAL_PRESET_DIRECTORY = 'src/data/decks/official'
const ADVENTURE_DIRECTORY = 'src/data/adventure/opponent-decks'
const CHALLENGE_DIRECTORY = 'src/data/challenges'
const HERO_DIRECTORY = 'src/data/heroes'
const LOCALE_DIRECTORY = `src/locales/${BASE_LOCALE}`
const DECK_LOCALE_FILE = `${LOCALE_DIRECTORY}/decks.json`
const ROLES_FILE = 'src/data/decks/roles/opponents.json'

type Preset = OpponentDeckSource & Pick<DeckDefinition, 'openingHandSize'>

function parseRoles(value: unknown): OpponentRoles | undefined {
  if (!isRecord(value) || !isRecord(value.adventure) || !Array.isArray(value.freeBattle)) return

  const adventure = value.adventure
  const stages = Object.values(ENCOUNTER_STAGE)

  if (Object.keys(adventure).length !== stages.length
    || !stages.every(stage => Object.hasOwn(adventure, stage) && typeof adventure[stage] === 'string')
    || !value.freeBattle.every(id => typeof id === 'string')) return

  const difficulties = value.adventureDifficulty

  if (difficulties !== undefined && (!isRecord(difficulties) || !Object.entries(difficulties).every(([key, level]) =>
    Object.hasOwn(adventure, key) && isDeckDifficulty(level)))) return

  return { adventure: adventure as OpponentRoles['adventure'], freeBattle: [...value.freeBattle],
    ...(difficulties && { adventureDifficulty: difficulties as OpponentRoles['adventureDifficulty'] }) }
}

function readChallengeDecks(root: string, presets: Preset[], roles: OpponentRoles) {
  const folder = join(root, CHALLENGE_DIRECTORY)
  const files = readJsonFiles<CatalogFile<ChallengeDefinition>>(folder, '*.json')
  const definitions = orderedCatalog(files)
  const official = Object.values(readJsonFiles<DeckDefinition>(join(root, OFFICIAL_PRESET_DIRECTORY), '*.json'))
  const byId = new Map([...presets, ...official].map(deck => [deck.id, deck]))
  const heroes = new Map(Object.values(readJsonFiles<HeroDefinition>(join(root, HERO_DIRECTORY), '*.json')).map(hero => [hero.id, hero]))
  const entries = new Map<string, { definition: ChallengeDefinition; path: string; deck: DeckDefinition }>()

  for (const definition of definitions) {
    const preset = byId.get(definition.opponentDeckId)
    const hero = heroes.get(definition.opponentHeroId)

    if (!preset || !hero) throw new Error(`Invalid opponent preset or hero for challenge ${definition.id}`)

    const deck = {
      ...resolveChallengeOpponentDeck(definition, preset, hero.faction),
      official: false, starterRecommended: false, aiOpponent: true,
      systemOpponent: preset.systemOpponent ?? roles.freeBattle.includes(preset.id),
    }

    const filename = `./${definition.id}.json`

    entries.set(definition.id, { definition: files[filename], path: join(folder, filename), deck })
  }

  return entries
}

function readWorkspace(root: string) {
  const registered = new Map<string, { path: string; deck: Preset }>()
  const rolesPath = join(root, ROLES_FILE)
  const roles = parseRoles(JSON.parse(readFileSync(rolesPath, 'utf8')))

  if (!roles) throw new Error('Invalid opponent role configuration')

  for (const directory of [ADVENTURE_DIRECTORY, HELLFIRE_PRESET_DIRECTORY, OPPONENT_PRESET_DIRECTORY]) {
    const folder = join(root, directory)
    const files = readJsonFiles<Preset>(folder, '*.json')

    for (const [filename, deck] of Object.entries(files)) {
      if (registered.has(deck.id)) throw new Error(`Duplicate managed deck: ${deck.id}`)

      registered.set(deck.id, { path: join(folder, filename), deck })
    }
  }

  const decks = [...registered.values()].map(entry => entry.deck)
  const challenges = readChallengeDecks(root, decks, roles)
  const challengeDecks = [...challenges.values()].map(entry => entry.deck)
  const localePath = join(root, DECK_LOCALE_FILE)
  const copies = JSON.parse(readFileSync(localePath, 'utf8')) as GameText['decks']
  const deckNames = Object.fromEntries([...decks, ...challengeDecks].flatMap(({ id }) => copies[id]?.name ? [[id, copies[id].name]] : []))
  const challengeDefinitions = [...challenges.values()].map(entry => entry.definition)
  const revision = createHash('sha256').update(JSON.stringify({ decks, challengeDecks, challengeDefinitions, deckNames, roles })).digest('hex')
  const state: OpponentWorkspace = { revision, decks, challengeDecks, deckNames, roles }

  return { state, registered, challenges, rolesPath, localePath, copies }
}

function deckCopy(root: string, name: string, previous?: GameText['decks'][string]) {
  if (previous) return { ...previous, name }

  const labels = JSON.parse(readFileSync(join(root, LOCALE_DIRECTORY, 'development.json'), 'utf8')) as GameText['development']

  return { name, playstyle: labels.opponentDeckPlaystyle, archetypeTags: [] }
}

function createDeck(root: string, current: ReturnType<typeof readWorkspace>, data: Record<string, unknown>,
  definitions: ReadonlyMap<string, CardDefinition>,
) {
  const { deckId, heroId, name, difficulty } = data
  const cards = cardEntries(data.cards)

  if (typeof deckId !== 'string' || !deckId.startsWith(OPPONENT_DECK_ID_PREFIX)
    || deckId !== officialCatalogId(OPPONENT_DECK_ID_PREFIX, deckId.slice(OPPONENT_DECK_ID_PREFIX.length))
    || typeof heroId !== 'string' || typeof name !== 'string' || !name.trim() || !cards || !isDeckDifficulty(difficulty)) return false
  if (current.registered.has(deckId) || current.challenges.has(deckId) || Object.hasOwn(current.copies, deckId)) return false

  const heroes = Object.values(readJsonFiles<HeroDefinition>(join(root, HERO_DIRECTORY), '*.json'))
  const hero = heroes.find(hero => hero.id === heroId)

  if (!hero) return false

  const deck = { id: deckId, heroId, faction: hero.faction, cards, difficulty }

  if (!validOpponentDeck(deck, definitions, false)) return false

  const deckPath = join(root, ADVENTURE_DIRECTORY, `${deckId}.json`)

  if (existsSync(deckPath)) return false

  const copy = deckCopy(root, name.trim())
  writeChanges(new Map([
    [current.localePath, jsonContents({ ...current.copies, [deckId]: copy })],
    [deckPath, jsonContents(deck)],
  ]))

  return true
}

function updateWorkspace(root: string, current: ReturnType<typeof readWorkspace>, data: Record<string, unknown>) {
  const definitions = new Map(Object.values(readJsonFiles<CardDefinition>(join(root, 'src/data/cards'), '**/*.json'))
    .map(card => [card.id, card]))
  const { state, registered, rolesPath } = current

  if (data.type === OPPONENT_UPDATE.CREATE) return createDeck(root, current, data, definitions)

  if (data.type === OPPONENT_UPDATE.ROLES) {
    const roles = parseRoles(data.roles)

    if (!roles || !validOpponentRoles(roles, state.decks, definitions)) return false
    if (JSON.stringify(roles) !== JSON.stringify(state.roles)) replaceFile(rolesPath, jsonContents(roles))

    return true
  }

  if ((data.type !== OPPONENT_UPDATE.CARDS && data.type !== OPPONENT_UPDATE.CHALLENGE) || typeof data.deckId !== 'string') return false

  const cards = cardEntries(data.cards)
  const name = typeof data.name === 'string' ? data.name.trim() : undefined
  const difficulty = data.difficulty
  const changes = new Map<string, string>()

  if (!cards || (difficulty !== undefined && !isDeckDifficulty(difficulty))) return false
  if (data.name !== undefined && !name) return false

  if (data.type === OPPONENT_UPDATE.CHALLENGE) {
    const entry = current.challenges.get(data.deckId)

    if (!entry) return false

    const deck = { ...entry.deck, cards, difficulty: difficulty ?? entry.deck.difficulty }

    if (!isBattleDeckReady(deck, definitions, true)) return false
    if (JSON.stringify(deck) !== JSON.stringify(entry.deck)) {
      changes.set(entry.path, jsonContents({
        ...entry.definition, opponentDeckOverride: { ...entry.definition.opponentDeckOverride, cards, difficulty: deck.difficulty },
      }))
    }
  } else {
    const entry = registered.get(data.deckId)

    if (!entry) return false

    const deck = { ...entry.deck, cards, ...(difficulty && { difficulty }) }

    if (!validOpponentDeck(deck, definitions, state.roles.freeBattle.includes(deck.id))) return false
    if (state.roles.adventure[ENCOUNTER_STAGE.BOSS] === deck.id && deck.difficulty !== DECK_DIFFICULTY.HELLFIRE) return false
    if (JSON.stringify(deck) !== JSON.stringify(entry.deck)) changes.set(entry.path, jsonContents(deck))
  }

  const previous = current.copies[data.deckId]

  if (name && name !== previous?.name) {
    changes.set(current.localePath, jsonContents({ ...current.copies, [data.deckId]: deckCopy(root, name, previous) }))
  }
  writeChanges(changes)

  return true
}

export function developOpponentDecks(): Plugin {
  return {
    name: 'develop-opponent-decks',
    apply: 'serve',
    configureServer(server) {
      const root = server.config.root
      const secure = Boolean(server.config.server.https)

      server.middlewares.use(OPPONENT_DECK_ENDPOINT, async (request, response) => {
        if (!allowedHost(request, secure)) {
          sendJson(response, 403, { error: DEVELOPMENT_ERROR.INVALID })
          return
        }

        try {
          if (request.method === DEVELOPMENT_HTTP.READ) {
            sendJson(response, 200, readWorkspace(root).state)
            return
          }
          if (request.method !== DEVELOPMENT_HTTP.UPDATE || request.headers['content-type'] !== DEVELOPMENT_HTTP.CONTENT_TYPE) {
            sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })
            return
          }

          const data = await readRequest(request, DECK_REQUEST_LIMIT)
          const current = readWorkspace(root)

          if (!isRecord(data) || typeof data.revision !== 'string') {
            sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })
            return
          }
          if (data.revision !== current.state.revision) {
            sendJson(response, 409, { error: DEVELOPMENT_ERROR.CONFLICT })
            return
          }
          if (!updateWorkspace(root, current, data)) {
            sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })
            return
          }
          sendJson(response, 200, readWorkspace(root).state)
        } catch (error) {
          server.config.logger.error('Could not access opponent deck files', {
            error: error instanceof Error ? error : new Error(String(error)),
          })
          sendJson(response, 500, { error: DEVELOPMENT_ERROR.FAILED })
        }
      })
    },
  }
}
