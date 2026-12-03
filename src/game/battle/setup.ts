import { registerHeroPower } from './hooks.ts'
import { startProject } from './projects.ts'
import { placeUnit, unitPlacementSlots } from './board/board.ts'
import { refreshAuras } from './board/auras.ts'
import { opponent } from './players.ts'
import { DECK_MODE, DECK_FIELD } from '../../constants/decks.ts'
import { BATTLE_PHASE, BATTLE_RULES, MANA_TOKEN_ID } from '../../constants/battle/rules.ts'
import { runEffects } from './resolution/runEffects.ts'
import { beginTurn } from './turn/turnEffects.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { cardsById } from '../../data/cards/index.ts'
import { findHero } from '../../data/heroes/index.ts'
import { battleHeroHealth, type BattleDeck, type BattleDecks } from '../decks/definition.ts'
import { isAdventureBattleDeck, isCompleteDeck } from '../decks/rules.ts'
import { NONZERO_SEED, shuffle, randomSeed, isValidSeed } from './random.ts'
import type { BattlePlayer, BattleState, PlayerIndex } from './types.ts'

function createPlayer(deck: BattleDeck, allowOpponentDeck: boolean): BattlePlayer {
  const hero = findHero(deck.heroId)
  const handBonus = openingHandBonus(deck)

  const validDeck = DECK_FIELD.MODE in deck && deck.mode === DECK_MODE.ADVENTURE
    ? isAdventureBattleDeck(deck.cards, deck.faction, cardsById, handBonus)
    : isCompleteDeck(deck.cards, deck.faction, cardsById,
      allowOpponentDeck && deck.systemOpponent ? DECK_MODE.OPPONENT : DECK_MODE.STANDARD)

  if (!hero || hero.faction !== deck.faction || !validDeck) {
    throw new Error(`Invalid battle deck: ${deck.id}`)
  }

  if (!allowOpponentDeck && hero.opponentOnly) throw new Error(`Opponent-only hero: ${hero.id}`)

  const maxHealth = battleHeroHealth(hero, deck)

  return {
    deckId: deck.id,
    ...(deck.strategyId && { strategyId: deck.strategyId }),
    heroId: hero.id,
    health: maxHealth,
    maxHealth,
    mana: 0,
    maxMana: 0,
    fatigue: 0,
    repairsPerformed: 0,
    mulliganDone: false,
    opponentHandRevealed: false,
    usedSummonKeys: [],
    stats: {},
    summonedByCard: {},
    statuses: {},
    exile: [],
    project: null,
    powerUsed: false,
    deck: [],
    hand: [],
    board: Array(BATTLE_RULES.BOARD_SLOTS).fill(null),
    graveyard: [],
  }
}

function openingHandBonus(deck: BattleDeck) {
  return DECK_FIELD.MODE in deck ? deck.openingHandBonus ?? 0 : 0
}

export interface BattleOptions {
  seed?: number
  startingPlayer?: PlayerIndex
  deferOpponentChoices?: boolean
}

export function createBattle(decks: BattleDecks, options: BattleOptions = {}) {
  return initializeBattle(decks, options, false)
}

export function createSimulationBattle(decks: BattleDecks, seed: number, startingPlayer: PlayerIndex) {
  return initializeBattle(decks, { seed, startingPlayer, deferOpponentChoices: true }, true)
}

function initializeBattle(decks: BattleDecks, options: BattleOptions, allowNpcMatch: boolean): BattleState {
  const startingPlayer = options.startingPlayer ?? 0
  const seed = options.seed ?? randomSeed()

  if (!isValidSeed(seed)) {
    throw new RangeError('Invalid battle seed')
  }
  if (startingPlayer !== 0 && startingPlayer !== 1) {
    throw new RangeError('Invalid starting player')
  }

  const state: BattleState = {
    hooks: {},
    deferOpponentChoices: options.deferOpponentChoices ?? false,
    phase: BATTLE_PHASE.MULLIGAN,
    turn: 0,
    history: [],
    startingPlayer,
    active: startingPlayer,
    seed,
    randomState: seed || NONZERO_SEED,
    nextInstanceId: 1,
    pendingSummon: null,
    pendingChoice: null,
    events: [],
    actionSteps: [],
    players: [createPlayer(decks[0], allowNpcMatch), createPlayer(decks[1], true)],
    result: null,
  }

  decks.forEach((definition, index) => {
    const player = state.players[index]

    registerHeroPower(state.hooks!, index as PlayerIndex, player.heroId)

    for (const { cardId, count } of definition.cards) {
      for (let copy = 0; copy < count; copy++) {
        player.deck.push({ cardId, instanceId: state.nextInstanceId++ })
      }
    }
    shuffle(state, player.deck)

    const projectIndex = player.deck.findLastIndex(entry => cardsById.get(entry.cardId)!.type === CARD_TYPES.PROJECT)

    if (projectIndex >= 0) {
      const [project] = player.deck.splice(projectIndex, 1)

      player.hand.push(project)
    }

    const baseHandSize = index === startingPlayer ? BATTLE_RULES.FIRST_HAND : BATTLE_RULES.SECOND_HAND
    const handSize = baseHandSize + openingHandBonus(definition)

    while (player.hand.length < handSize) {
      player.hand.push(player.deck.pop()!)
    }
  })

  return state
}

export function resolveMulligan(state: BattleState, owner: PlayerIndex, replace: number[]) {
  const player = state.players[owner]
  const returned = player.hand.filter(card => replace.includes(card.instanceId))

  player.hand = player.hand.filter(card => !replace.includes(card.instanceId))
  if (returned.length > 0) {
    for (let i = 0; i < returned.length; i++) {
      player.hand.push(player.deck.pop()!)
    }

    player.deck.push(...returned)
    shuffle(state, player.deck)
  }

  player.mulliganDone = true
  if (state.players.every(side => side.mulliganDone)) {
    const secondPlayer = state.players[opponent(state.startingPlayer)]

    secondPlayer.hand.push({ cardId: MANA_TOKEN_ID, instanceId: state.nextInstanceId++ })

    state.phase = BATTLE_PHASE.PLAYING
    if (state.afterMulligan) applyOpeningCards(state, state.afterMulligan)
    beginTurn(state, state.startingPlayer)
    runEffects(state)
  }
}

function applyOpeningCards(state: BattleState, opening: NonNullable<BattleState['afterMulligan']>) {
  for (const { owner, cardId } of opening.hand ?? []) {
    const player = state.players[owner]

    if (!cardsById.has(cardId)) throw new Error(`Unknown opening hand card: ${cardId}`)
    if (player.hand.length >= BATTLE_RULES.HAND_LIMIT) throw new Error(`No opening hand space for ${cardId}`)
    player.hand.push({ cardId, instanceId: state.nextInstanceId++ })
  }
  for (const { owner, cardId } of opening.board ?? []) {
    const card = cardsById.get(cardId)

    if (card?.type !== CARD_TYPES.UNIT) throw new Error(`Invalid opening unit: ${cardId}`)

    const [slot] = unitPlacementSlots(state.players[owner], card)

    if (slot === undefined) throw new Error(`No opening board space for ${cardId}`)
    placeUnit(state, owner, slot, { cardId, instanceId: state.nextInstanceId++ })
  }
  for (const { owner, cardId } of opening.projects ?? []) {
    const card = cardsById.get(cardId)

    if (card?.type !== CARD_TYPES.PROJECT || !card.project) throw new Error(`Invalid opening project: ${cardId}`)
    if (state.players[owner].project) throw new Error(`Opening project slot already occupied: ${cardId}`)
    startProject(state, owner, { cardId, instanceId: state.nextInstanceId++ })
  }
  refreshAuras(state)
  delete state.afterMulligan
}
