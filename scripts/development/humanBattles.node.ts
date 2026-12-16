import { createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { BATTLE_ACTION, BATTLE_END_REASON, BATTLE_PHASE, CHALLENGE_MODE, PLAYER_INDEX, PLAYER_INDICES } from '../../src/constants/battle/rules.ts'
import { DECK_MODE } from '../../src/constants/decks.ts'
import { DEVELOPMENT_ERROR, DEVELOPMENT_HTTP, HUMAN_BATTLE_ENDPOINT, HUMAN_BATTLE_VERSION } from '../../src/constants/development.ts'
import { isValidSeed } from '../../src/game/battle/random.ts'
import type { HumanBattle } from '../../src/storage/battle/human.ts'
import { allowedHost, isRecord, readRequest, replaceFile, sendJson } from './localApi.node.ts'

export const HUMAN_BATTLE_ROOT = 'temp/ai-human-battles'
const REQUEST_LIMIT = 2 * 1024 * 1024
const MODES = new Set<unknown>([DECK_MODE.STANDARD, DECK_MODE.ADVENTURE, CHALLENGE_MODE])
const ACTIONS = new Set<unknown>(Object.values(BATTLE_ACTION))
const REASONS = new Set<unknown>(Object.values(BATTLE_END_REASON))
const SIDES = new Set<unknown>(PLAYER_INDICES)
const HASH = /^[0-9a-f]{64}$/

// Only accept the recording envelope here. The offline importer checks each move with the engine.
export function isHumanBattle(value: unknown): value is HumanBattle {
  if (!isRecord(value) || value.version !== HUMAN_BATTLE_VERSION || value.player !== PLAYER_INDEX.PLAYER ||
      !isRecord(value.context) || !MODES.has(value.context.mode) || !Array.isArray(value.customHeroes) ||
      typeof value.catalogHash !== 'string' || !HASH.test(value.catalogHash) ||
      typeof value.battleRulesHash !== 'string' || !HASH.test(value.battleRulesHash) ||
      typeof value.finalHash !== 'string' || !HASH.test(value.finalHash)) return false
  const { initial, inputs, result } = value
  if (!isRecord(initial) || initial.phase !== BATTLE_PHASE.MULLIGAN || initial.turn !== 0 || initial.result !== null ||
      !SIDES.has(initial.startingPlayer) || typeof initial.seed !== 'number' || !isValidSeed(initial.seed) ||
      !Array.isArray(initial.players) || initial.players.length !== PLAYER_INDICES.length ||
      !initial.players.every(p => isRecord(p) && typeof p.heroId === 'string' && typeof p.deckId === 'string' &&
        Array.isArray(p.hand) && Array.isArray(p.deck) && p.mulliganDone === false)) return false
  if (!isRecord(result) || !REASONS.has(result.reason) || !(result.winner === null || SIDES.has(result.winner))) return false

  return Array.isArray(inputs) && inputs.length >= PLAYER_INDICES.length && inputs.every((step, index) =>
    isRecord(step) && SIDES.has(step.owner) && Number.isSafeInteger(step.turn) && isRecord(step.action) &&
    ACTIONS.has(step.action.type) && !(step.owner === PLAYER_INDEX.OPPONENT && step.action.type === BATTLE_ACTION.SURRENDER) &&
    (index >= PLAYER_INDICES.length || (step.action.type === BATTLE_ACTION.MULLIGAN && step.owner === index)))
}

export function storeHumanBattle(directory: string, record: HumanBattle) {
  const json = JSON.stringify(record)
  const key = createHash('sha256').update(json).digest('hex')
  const path = join(directory, key + '.json')
  mkdirSync(directory, { recursive: true })
  if (!existsSync(path)) replaceFile(path, json + '\n')

  return key
}

export function developHumanBattles(): Plugin {
  return {
    name: 'human-battle-recordings',
    apply: 'serve',
    configureServer(server) {
      const directory = join(server.config.root, HUMAN_BATTLE_ROOT)
      server.middlewares.use(HUMAN_BATTLE_ENDPOINT, async (request, response) => {
        if (request.method !== DEVELOPMENT_HTTP.UPDATE || !allowedHost(request, Boolean(server.config.server.https))) {
          sendJson(response, 403, { error: DEVELOPMENT_ERROR.INVALID })
          return
        }

        try {
          const record = await readRequest(request, REQUEST_LIMIT)
          if (!isHumanBattle(record)) {
            sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })
            return
          }

          const id = storeHumanBattle(directory, record)
          sendJson(response, 200, { id })
        } catch (error) {
          server.config.logger.error('Could not store human battle', { error: error instanceof Error ? error : new Error(String(error)) })
          sendJson(response, 500, { error: DEVELOPMENT_ERROR.FAILED })
        }
      })
    },
  }
}
