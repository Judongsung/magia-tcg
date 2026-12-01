import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { ENCOUNTER_STAGE } from '../../src/constants/adventure.ts'
import { OPPONENT_DECK_ENDPOINT, OPPONENT_ERROR, OPPONENT_HTTP, OPPONENT_UPDATE } from '../../src/constants/development.ts'
import { readJsonFiles } from '../../src/data/readJsonFiles.node.ts'
import type { CardDefinition } from '../../src/game/cards/definition.ts'
import type { DeckCardEntry, OpponentDeckSource } from '../../src/game/decks/definition.ts'
import { validOpponentDeck, validOpponentRoles, type OpponentRoles } from '../../src/game/decks/opponentRoles.ts'
import type { OpponentWorkspace } from '../../src/game/decks/opponentWorkspace.ts'

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost'])
const REQUEST_LIMIT = 64 * 1024
const DECK_DIRECTORY = 'src/data/decks'
const ADVENTURE_DIRECTORY = 'src/data/adventure/opponent-decks'
const ROLES_FILE = 'src/data/decks/roles/opponents.json'

type ErrorCode = (typeof OPPONENT_ERROR)[keyof typeof OPPONENT_ERROR]

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cardEntries(value: unknown): DeckCardEntry[] | undefined {
  if (!Array.isArray(value) || !value.every(row =>
    isRecord(row) && typeof row.cardId === 'string' && typeof row.count === 'number'
    && Number.isSafeInteger(row.count) && row.count > 0)) return

  return value.map(({ cardId, count }) => ({ cardId, count }))
}

function parseRoles(value: unknown): OpponentRoles | undefined {
  if (!isRecord(value) || !isRecord(value.adventure) || !Array.isArray(value.hellfire)) return

  const adventure = value.adventure
  const stages = Object.values(ENCOUNTER_STAGE)

  if (Object.keys(adventure).length !== stages.length
    || !stages.every(stage => Object.hasOwn(adventure, stage) && typeof adventure[stage] === 'string')
    || !value.hellfire.every(id => typeof id === 'string')) return

  return { adventure: adventure as OpponentRoles['adventure'], hellfire: [...value.hellfire] }
}

function readWorkspace(root: string) {
  const registered = new Map<string, { path: string; deck: OpponentDeckSource }>()
  const rolesPath = join(root, ROLES_FILE)
  const roles = parseRoles(JSON.parse(readFileSync(rolesPath, 'utf8')))

  if (!roles) throw new Error('Invalid opponent role configuration')

  for (const directory of [ADVENTURE_DIRECTORY, DECK_DIRECTORY]) {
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

function writeJson(path: string, value: unknown) {
  const pending = `${path}.${randomUUID()}.tmp`

  try {
    writeFileSync(pending, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' })
    renameSync(pending, path)
  } finally {
    rmSync(pending, { force: true })
  }
}

async function readRequest(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0

  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > REQUEST_LIMIT) {
      request.resume()
      return
    }
    chunks.push(chunk)
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

function send(response: ServerResponse, status: number, payload: OpponentWorkspace | { error: ErrorCode }) {
  response.writeHead(status, { 'Content-Type': OPPONENT_HTTP.CONTENT_TYPE, 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(payload))
}

function allowedHost(request: IncomingMessage, secure: boolean) {
  if (!request.headers.host || !LOOPBACK_ADDRESSES.has(request.socket.remoteAddress ?? '')) return false

  const origin = `${secure ? 'https' : 'http'}://${request.headers.host}`
  const hostname = URL.canParse(origin) ? new URL(origin).hostname : ''
  const requestedOrigin = request.headers.origin

  return LOOPBACK_HOSTS.has(hostname) && (request.method === OPPONENT_HTTP.UPDATE
    ? requestedOrigin === origin : !requestedOrigin || requestedOrigin === origin)
}

function updateWorkspace(root: string, current: ReturnType<typeof readWorkspace>, data: Record<string, unknown>) {
  const definitions = new Map(Object.values(readJsonFiles<CardDefinition>(join(root, 'src/data/cards'), '**/*.json'))
    .map(card => [card.id, card]))
  const { state, registered, rolesPath } = current

  if (data.type === OPPONENT_UPDATE.ROLES) {
    const roles = parseRoles(data.roles)

    if (!roles || !validOpponentRoles(roles, state.decks, definitions)) return false
    if (JSON.stringify(roles) !== JSON.stringify(state.roles)) writeJson(rolesPath, roles)

    return true
  }

  if (data.type !== OPPONENT_UPDATE.CARDS || typeof data.deckId !== 'string') return false

  const entry = registered.get(data.deckId)
  const cards = cardEntries(data.cards)

  if (!entry || !cards) return false

  const deck = { ...entry.deck, cards }

  if (!validOpponentDeck(deck, definitions, state.roles.hellfire.includes(deck.id))) return false
  if (JSON.stringify(cards) !== JSON.stringify(entry.deck.cards)) writeJson(entry.path, deck)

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
          send(response, 403, { error: OPPONENT_ERROR.INVALID })
          return
        }

        try {
          if (request.method === OPPONENT_HTTP.READ) {
            send(response, 200, readWorkspace(root).state)
            return
          }
          if (request.method !== OPPONENT_HTTP.UPDATE || request.headers['content-type'] !== OPPONENT_HTTP.CONTENT_TYPE) {
            send(response, 400, { error: OPPONENT_ERROR.INVALID })
            return
          }

          const data = await readRequest(request)
          const current = readWorkspace(root)

          if (!isRecord(data) || typeof data.revision !== 'string') {
            send(response, 400, { error: OPPONENT_ERROR.INVALID })
            return
          }
          if (data.revision !== current.state.revision) {
            send(response, 409, { error: OPPONENT_ERROR.CONFLICT })
            return
          }
          if (!updateWorkspace(root, current, data)) {
            send(response, 400, { error: OPPONENT_ERROR.INVALID })
            return
          }
          send(response, 200, readWorkspace(root).state)
        } catch (error) {
          server.config.logger.error('Could not access opponent deck files', {
            error: error instanceof Error ? error : new Error(String(error)),
          })
          send(response, 500, { error: OPPONENT_ERROR.FAILED })
        }
      })
    },
  }
}
