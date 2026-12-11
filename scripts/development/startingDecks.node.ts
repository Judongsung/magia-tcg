import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { ADVENTURE_STARTING_DECK_ENDPOINT, DEVELOPMENT_ERROR, DEVELOPMENT_HTTP, OFFICIAL_HERO_ID_PREFIX } from '../../src/constants/development.ts'
import { officialCatalogId } from '../../src/workshop/developmentCatalog.ts'
import { readJsonFiles } from '../../src/catalog/readJsonFiles.node.ts'
import type { CardDefinition } from '../../src/game/cards/definition.ts'
import type { DeckDefinition } from '../../src/game/decks/definition.ts'
import { isAdventureBattleDeck } from '../../src/game/decks/rules.ts'
import type { HeroDefinition } from '../../src/game/heroes/definition.ts'
import { ADVENTURE_STARTING_DECK_DIRECTORY, cardEntries, DECK_REQUEST_LIMIT } from './deckRequests.node.ts'
import { allowedHost, isRecord, jsonContents, readRequest, replaceFile, sendJson } from './localApi.node.ts'

function readWorkspace(root: string) {
  const directory = join(root, ADVENTURE_STARTING_DECK_DIRECTORY)
  const files = readJsonFiles<Pick<DeckDefinition, 'heroId' | 'cards'>>(directory, '*.json')
  const decks = Object.values(files)
  const revision = createHash('sha256').update(JSON.stringify(files)).digest('hex')

  return { directory, state: { decks, revision } }
}

export function developStartingDecks(): Plugin {
  return {
    name: 'develop-starting-decks',
    apply: 'serve',
    configureServer(server) {
      const root = server.config.root
      const secure = Boolean(server.config.server.https)

      server.middlewares.use(ADVENTURE_STARTING_DECK_ENDPOINT, async (request, response) => {
        if (!allowedHost(request, secure)) return sendJson(response, 403, { error: DEVELOPMENT_ERROR.INVALID })

        try {
          if (request.method === DEVELOPMENT_HTTP.READ) return sendJson(response, 200, readWorkspace(root).state)
          if (request.method !== DEVELOPMENT_HTTP.UPDATE || request.headers['content-type'] !== DEVELOPMENT_HTTP.CONTENT_TYPE) {
            return sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })
          }

          const data = await readRequest(request, DECK_REQUEST_LIMIT)
          if (!isRecord(data) || typeof data.revision !== 'string' || typeof data.heroId !== 'string') {
            return sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })
          }

          const { heroId } = data
          const current = readWorkspace(root)
          const cards = cardEntries(data.cards)
          if (data.revision !== current.state.revision) return sendJson(response, 409, { error: DEVELOPMENT_ERROR.CONFLICT })
          if (!cards || !heroId.startsWith(OFFICIAL_HERO_ID_PREFIX)
            || heroId !== officialCatalogId(OFFICIAL_HERO_ID_PREFIX, heroId.slice(OFFICIAL_HERO_ID_PREFIX.length))) {
            return sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })
          }

          const heroes = readJsonFiles<HeroDefinition>(join(root, 'src/data/heroes'), '*.json')
          const hero = heroes[`./${heroId}.json`]
          const definitions = new Map(Object.values(readJsonFiles<CardDefinition>(join(root, 'src/data/cards'), '**/*.json'))
            .map(card => [card.id, card]))

          if (hero?.id !== heroId || !isAdventureBattleDeck(cards, hero.faction, definitions)) {
            return sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })
          }

          const previous = current.state.decks.find(deck => deck.heroId === heroId)

          if (JSON.stringify(previous?.cards) !== JSON.stringify(cards)) {
            replaceFile(join(current.directory, `${heroId}.json`), jsonContents({ heroId, cards }))
          }

          return sendJson(response, 200, readWorkspace(root).state)
        } catch (error) {
          server.config.logger.error('Could not access adventure starting decks', {
            error: error instanceof Error ? error : new Error(String(error)),
          })
          return sendJson(response, 500, { error: DEVELOPMENT_ERROR.FAILED })
        }
      })
    },
  }
}
