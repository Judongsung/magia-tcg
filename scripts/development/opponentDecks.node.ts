import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { ENCOUNTER_STAGE } from '../../src/constants/adventure.ts'
import { DECK_DIFFICULTY, isDeckDifficulty } from '../../src/constants/decks.ts'
import { OPPONENT_DECK_ENDPOINT, OPPONENT_DECK_ID_PREFIX, DEVELOPMENT_ERROR, DEVELOPMENT_HTTP, OPPONENT_UPDATE } from '../../src/constants/development.ts'
import { BASE_LOCALE } from '../../src/constants/locales.ts'
import { officialCatalogId } from '../../src/data/developmentCatalog.ts'
import { readJsonFiles } from '../../src/data/readJsonFiles.node.ts'
import type { CardDefinition } from '../../src/game/cards/definition.ts'
import type { OpponentDeckSource } from '../../src/game/decks/definition.ts'
import { validOpponentDeck, validOpponentRoles, type OpponentRoles } from '../../src/game/decks/opponentRoles.ts'
import type { OpponentWorkspace } from '../../src/game/decks/opponentWorkspace.ts'
import type { HeroDefinition } from '../../src/game/heroes/definition.ts'
import type { GameText } from '../../src/locales/types.ts'
import { allowedHost, isRecord, jsonContents, readRequest, replaceFile, sendJson, writeChanges } from './localApi.node.ts'
import { cardEntries, DECK_REQUEST_LIMIT } from './deckRequests.node.ts'

const OPPONENT_PRESET_DIRECTORY = 'src/data/decks/opponents'
const HELLFIRE_PRESET_DIRECTORY = `${OPPONENT_PRESET_DIRECTORY}/hellfire`
const ADVENTURE_DIRECTORY = 'src/data/adventure/opponent-decks'
const HERO_DIRECTORY = 'src/data/heroes'
const LOCALE_DIRECTORY = `src/locales/${BASE_LOCALE}`
const DECK_LOCALE_FILE = `${LOCALE_DIRECTORY}/decks.json`
const ROLES_FILE = 'src/data/decks/roles/opponents.json'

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

function readWorkspace(root: string) {
  const registered = new Map<string, { path: string; deck: OpponentDeckSource }>()
  const rolesPath = join(root, ROLES_FILE)
  const roles = parseRoles(JSON.parse(readFileSync(rolesPath, 'utf8')))

  if (!roles) throw new Error('Invalid opponent role configuration')

  for (const directory of [ADVENTURE_DIRECTORY, HELLFIRE_PRESET_DIRECTORY, OPPONENT_PRESET_DIRECTORY]) {
    const folder = join(root, directory)
    const files = readJsonFiles<OpponentDeckSource>(folder, '*.json')

    for (const [filename, deck] of Object.entries(files)) {
      if (registered.has(deck.id)) throw new Error(`Duplicate managed deck: ${deck.id}`)

      registered.set(deck.id, { path: join(folder, filename), deck })
    }
  }

  const decks = [...registered.values()].map(entry => entry.deck)
  const localePath = join(root, DECK_LOCALE_FILE)
  const copies = JSON.parse(readFileSync(localePath, 'utf8')) as GameText['decks']
  const deckNames = Object.fromEntries(decks.flatMap(({ id }) => copies[id]?.name ? [[id, copies[id].name]] : []))
  const revision = createHash('sha256').update(JSON.stringify({ decks, deckNames, roles })).digest('hex')
  const state: OpponentWorkspace = { revision, decks, deckNames, roles }

  return { state, registered, rolesPath, localePath, copies }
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
  if (current.registered.has(deckId) || Object.hasOwn(current.copies, deckId)) return false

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

  if (data.type !== OPPONENT_UPDATE.CARDS || typeof data.deckId !== 'string') return false

  const entry = registered.get(data.deckId)
  const cards = cardEntries(data.cards)
  const name = typeof data.name === 'string' ? data.name.trim() : undefined

  if (!entry || !cards || (data.difficulty !== undefined && !isDeckDifficulty(data.difficulty))) return false
  if (data.name !== undefined && !name) return false

  const deck = { ...entry.deck, cards, ...(data.difficulty && { difficulty: data.difficulty }) }

  if (!validOpponentDeck(deck, definitions, state.roles.freeBattle.includes(deck.id))) return false
  if (state.roles.adventure[ENCOUNTER_STAGE.BOSS] === deck.id && deck.difficulty !== DECK_DIFFICULTY.HELLFIRE) return false

  const changes = new Map<string, string>()
  const previous = current.copies[deck.id]

  if (JSON.stringify(deck) !== JSON.stringify(entry.deck)) changes.set(entry.path, jsonContents(deck))
  if (name && name !== previous?.name) {
    changes.set(current.localePath, jsonContents({ ...current.copies, [deck.id]: deckCopy(root, name, previous) }))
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
