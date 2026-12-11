import {
  ADVENTURE_ACT_COUNT, ADVENTURE_FIRST_ACT, ADVENTURE_REWARDS, ADVENTURE_STEP, REST_REWARDS,
} from '../../constants/adventure.ts'
import { DECK_MODE, PRESET_DECK_ID } from '../../constants/decks.ts'
import { isDeckDifficulty } from '../../game/decks/definition.ts'
import { GAME_STORAGE_PREFIX } from '../../constants/storage.ts'
import type { AdventureRewards } from '../../game/adventure/rewards.ts'
import { limitRestOffer } from '../../game/adventure/restOffer.ts'
import { isValidSeed } from '../../game/battle/random.ts'
import type { AdventureDeck, DeckCardEntry } from '../../game/decks/definition.ts'
import { isAdventureBattleDeck } from '../../game/decks/rules.ts'
import { ACT_ONE_ENCOUNTERS } from '../../game/adventure/encounters.ts'
import { officialCardsById } from '../../catalog/cards/index.ts'
import { officialHeroes, playableOfficialHeroes } from '../../catalog/heroes/index.ts'

const SAVE_KEY = `${GAME_STORAGE_PREFIX}adventure`
const SAVE_VERSION = 1
const LEGACY_ABRAHAM_HERO_ID = 'hero-seria-weaver'
const ABRAHAM_HERO_ID = 'hero-abraham'
const CARD_REWARD_STEPS = new Set<string>(Object.keys(ADVENTURE_REWARDS))
const AFTER_CARD_STEPS = new Set<string>([ADVENTURE_STEP.BATTLE, ADVENTURE_STEP.REST, ADVENTURE_STEP.BETWEEN_ACTS, ADVENTURE_STEP.ENDED])
const REST_OPTIONS = new Set<string>(REST_REWARDS)

export interface AdventureCheckpoint {
  run: AdventureRewards
  battle?: { seed: number; opponent: AdventureDeck }
}

interface AdventureSave {
  token: string | null
  checkpoint: AdventureCheckpoint | null
  loadFailed: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isInteger(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function isCardId(value: unknown): value is string {
  return typeof value === 'string' && officialCardsById.has(value)
}

function validDeck(cards: unknown): cards is DeckCardEntry[] {
  return Array.isArray(cards) && cards.every(card => isRecord(card) && isCardId(card.cardId) && isInteger(card.count, 1))
}

function validStep(step: unknown): boolean {
  if (!isRecord(step) || typeof step.kind !== 'string') return false

  if (CARD_REWARD_STEPS.has(step.kind)) {
    return Array.isArray(step.options) && step.options.every(isCardId)
      && (step.kind !== ADVENTURE_STEP.CARDS || (typeof step.next === 'string' && AFTER_CARD_STEPS.has(step.next)))
  }
  if (step.kind === ADVENTURE_STEP.REST) {
    return Array.isArray(step.options) && step.options.every(option => typeof option === 'string' && REST_OPTIONS.has(option))
  }

  return step.kind === ADVENTURE_STEP.BATTLE || step.kind === ADVENTURE_STEP.BETWEEN_ACTS
}

function migrateCheckpoint(value: unknown): unknown {
  if (!isRecord(value) || !isRecord(value.battle) || !isRecord(value.battle.opponent)) return value

  const { battle } = value
  const { opponent } = battle

  if (!isRecord(opponent) || opponent.id !== PRESET_DECK_ID.HELLFIRE_ABRAHAM || opponent.heroId !== LEGACY_ABRAHAM_HERO_ID) return value

  return { ...value, battle: { ...battle, opponent: { ...opponent, heroId: ABRAHAM_HERO_ID } } }
}

function validBattle(value: unknown): boolean {
  if (!isRecord(value) || typeof value.seed !== 'number' || !isValidSeed(value.seed)) return false

  const deck = value.opponent

  return isRecord(deck) && deck.mode === DECK_MODE.ADVENTURE && typeof deck.id === 'string'
    && typeof deck.faction === 'string' && officialHeroes.some(hero => hero.id === deck.heroId && hero.faction === deck.faction)
    && isInteger(deck.maxHealth, 1) && validDeck(deck.cards)
    && (deck.strategyId === undefined || typeof deck.strategyId === 'string')
    && (deck.difficulty === undefined || isDeckDifficulty(deck.difficulty))
    && (deck.openingHandBonus === undefined || isInteger(deck.openingHandBonus, 0))
    && isAdventureBattleDeck(deck.cards, deck.faction, officialCardsById, deck.openingHandBonus)
}

function validCheckpoint(value: unknown): value is AdventureCheckpoint {
  if (!isRecord(value) || !isRecord(value.run)) return false

  const { run, battle } = value
  const { step } = run

  return playableOfficialHeroes.some(hero => hero.id === run.heroId && hero.faction === run.faction)
    && isInteger(run.act, ADVENTURE_FIRST_ACT, ADVENTURE_ACT_COUNT)
    && isInteger(run.battlesWonThisAct, 0, ACT_ONE_ENCOUNTERS.length)
    && isInteger(run.maxHealth, 1) && isInteger(run.healthCap, run.maxHealth)
    && isInteger(run.openingHandBonus, 0) && typeof run.seed === 'number' && isValidSeed(run.seed)
    && typeof run.randomState === 'number' && isValidSeed(run.randomState)
    && validDeck(run.cards) && validStep(step)
    && (!(isRecord(step) && step.kind === ADVENTURE_STEP.BATTLE) || run.battlesWonThisAct < ACT_ONE_ENCOUNTERS.length)
    && (battle === undefined || (isRecord(step) && step.kind === ADVENTURE_STEP.BATTLE && validBattle(battle)
      && typeof run.faction === 'string' && isAdventureBattleDeck(run.cards, run.faction, officialCardsById, run.openingHandBonus)))
}

export function loadAdventureSave(): AdventureSave {
  let token: string | null = null

  try {
    token = localStorage.getItem(SAVE_KEY)
    if (token === null) return { token, checkpoint: null, loadFailed: false }

    const data: unknown = JSON.parse(token)

    if (!isRecord(data) || data.version !== SAVE_VERSION) throw new Error('Invalid adventure save')

    const checkpoint = migrateCheckpoint(data.checkpoint)

    if (!validCheckpoint(checkpoint)) throw new Error('Invalid adventure checkpoint')

    return { token, checkpoint: { ...checkpoint, run: limitRestOffer(checkpoint.run) }, loadFailed: false }
  } catch (error) {
    console.error('Could not load adventure save', error)

    return { token, checkpoint: null, loadFailed: true }
  }
}

export function writeAdventureSave(checkpoint: AdventureCheckpoint | null, previousToken: string | null) {
  if (localStorage.getItem(SAVE_KEY) !== previousToken) throw new Error('Adventure save changed since it was loaded')
  if (checkpoint === null) {
    localStorage.removeItem(SAVE_KEY)

    return null
  }

  const token = JSON.stringify({ version: SAVE_VERSION, checkpoint })

  localStorage.setItem(SAVE_KEY, token)

  return token
}
