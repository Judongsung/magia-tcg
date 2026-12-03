import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { ENCOUNTER_STAGE } from '../../src/constants/adventure.ts'
import { DECK_DIFFICULTY, isDeckDifficulty } from '../../src/constants/decks.ts'
import { OPPONENT_DECK_ENDPOINT, DEVELOPMENT_ERROR, DEVELOPMENT_HTTP, OPPONENT_UPDATE } from '../../src/constants/development.ts'
import { readJsonFiles } from '../../src/data/readJsonFiles.node.ts'
import type { CardDefinition } from '../../src/game/cards/definition.ts'
import type { DeckCardEntry, OpponentDeckSource } from '../../src/game/decks/definition.ts'
import { validOpponentDeck, validOpponentRoles, type OpponentRoles } from '../../src/game/decks/opponentRoles.ts'
import type { OpponentWorkspace } from '../../src/game/decks/opponentWorkspace.ts'
import { allowedHost, isRecord, jsonContents, readRequest, replaceFile, sendJson } from './localApi.node.ts'

const REQUEST_LIMIT = 64 * 1024
const DECK_DIRECTORY = 'src/data/decks'
const OPPONENT_PRESET_DIRECTORY = 'src/data/decks/opponents'
const ADVENTURE_DIRECTORY = 'src/data/adventure/opponent-decks'
const ROLES_FILE = 'src/data/decks/roles/opponents.json'

function cardEntries(value: unknown): DeckCardEntry[] | undefined {
  if (!Array.isArray(value) || !value.every(row =>
    isRecord(row) && typeof row.cardId === 'string' && typeof row.count === 'number'
    && Number.isSafeInteger(row.count) && row.count > 0)) return

  return value.map(({ cardId, count }) => ({ cardId, count }))
}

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

  for (const directory of [ADVENTURE_DIRECTORY, DECK_DIRECTORY, OPPONENT_PRESET_DIRECTORY]) {
    const folder = join(root, directory)
    const files = readJsonFiles<OpponentDeckSource>(folder, '*.json')

    for (const [filename, deck] of Object.entries(files)) {
      if (directory === DECK_DIRECTORY && !deck.systemOpponent) continue
      if (registered.has(deck.id)) throw new Error(`Duplicate managed deck: ${deck.id}`)

      registered.set(deck.id, { path: join(folder, filename), deck })
    }
  }

  const decks = [...registered.values()].map(entry => entry.deck)
  const revision = createHash('sha256').update(JSON.stringify({ decks, roles })).digest('hex')
  const state: OpponentWorkspace = { revision, decks, roles }

  return { state, registered, rolesPath }
}

function updateWorkspace(root: string, current: ReturnType<typeof readWorkspace>, data: Record<string, unknown>) {
  const definitions = new Map(Object.values(readJsonFiles<CardDefinition>(join(root, 'src/data/cards'), '**/*.json'))
    .map(card => [card.id, card]))
  const { state, registered, rolesPath } = current

  if (data.type === OPPONENT_UPDATE.ROLES) {
    const roles = parseRoles(data.roles)

    if (!roles || !validOpponentRoles(roles, state.decks, definitions)) return false
    if (JSON.stringify(roles) !== JSON.stringify(state.roles)) replaceFile(rolesPath, jsonContents(roles))

    return true
  }

  if (data.type !== OPPONENT_UPDATE.CARDS || typeof data.deckId !== 'string') return false

  const entry = registered.get(data.deckId)
  const cards = cardEntries(data.cards)

  if (!entry || !cards || (data.difficulty !== undefined && !isDeckDifficulty(data.difficulty))) return false

  const deck = { ...entry.deck, cards, ...(data.difficulty && { difficulty: data.difficulty }) }

  if (!validOpponentDeck(deck, definitions, state.roles.freeBattle.includes(deck.id))) return false
  if (state.roles.adventure[ENCOUNTER_STAGE.BOSS] === deck.id && deck.difficulty !== DECK_DIFFICULTY.HELLFIRE) return false
  if (JSON.stringify(deck) !== JSON.stringify(entry.deck)) replaceFile(entry.path, jsonContents(deck))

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

          const data = await readRequest(request, REQUEST_LIMIT)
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
