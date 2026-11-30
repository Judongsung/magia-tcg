import { registerHeroPower } from './hooks.ts'
import { opponent } from './players.ts'
import { BATTLE_EVENT, RESOLUTION_STEP, TURN_STEP } from '../../constants/battleEvents.ts'
import { DECK_MODE, DECK_FIELD } from '../../constants/decks.ts'
import { BATTLE_END_REASON, BATTLE_PHASE, BATTLE_RULES, MANA_TOKEN_ID } from '../../constants/battle.ts'
import { queueTrigger } from './events.ts'
import { TRIGGER } from '../../constants/effects.ts'
import { runEffects } from './effects.ts'
import { TURN_STATS } from '../../constants/battleStats.ts'
import { CARD_TYPES } from '../../constants/cards.ts'
import { cardsById } from '../../data/cards/index.ts'
import { heroes } from '../../data/heroes/index.ts'
import { cardSubject, heroSubject, recordBattleEvent } from './history.ts'
import { battleHeroHealth, type BattleDeck, type BattleDecks } from '../decks/definition.ts'
import { deckIssue, deckSize, isCompleteDeck } from '../decks/rules.ts'
import { checkHeroDefeats } from './result.ts'
import { NONZERO_SEED, shuffle, randomSeed, isValidSeed } from './random.ts'
import type { BattlePlayer, BattleState, PlayerIndex } from './types.ts'

const TURN_START_SEQUENCE = [
  TURN_STEP.FORCED, TURN_STEP.RETURN, TURN_STEP.POISON, TURN_STEP.START, TURN_STEP.DRAW, TURN_STEP.FORCED,
] as const

export { shuffle } from './random.ts'
export { opponent } from './players.ts'

function createPlayer(deck: BattleDeck, owner: PlayerIndex): BattlePlayer {
  const hero = heroes.find(candidate => candidate.id === deck.heroId)
  const handBonus = openingHandBonus(deck)

  // Adventure decks must have enough cards to replace an entire opening hand.
  const validDeck = DECK_FIELD.MODE in deck && deck.mode === DECK_MODE.ADVENTURE
    ? deckIssue(deck.cards, deck.faction, cardsById, DECK_MODE.ADVENTURE) === null
      && Number.isSafeInteger(handBonus) && handBonus >= 0
      && deckSize(deck.cards) >= 2 * (Math.max(BATTLE_RULES.FIRST_HAND, BATTLE_RULES.SECOND_HAND) + handBonus)
    : isCompleteDeck(deck.cards, deck.faction, cardsById)

  if (!hero || hero.faction !== deck.faction || !validDeck) {
    throw new Error(`Invalid battle deck: ${deck.id}`)
  }

  if (owner === 0 && hero.opponentOnly) throw new Error(`Opponent-only hero: ${hero.id}`)

  const maxHealth = battleHeroHealth(hero, deck)

  return {
    deckId: deck.id,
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

export function createBattle(
  decks: BattleDecks,
  options: { seed?: number; startingPlayer?: PlayerIndex; deferOpponentChoices?: boolean } = {},
): BattleState {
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
    players: [createPlayer(decks[0], 0), createPlayer(decks[1], 1)],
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

export function beginTurn(state: BattleState, owner: PlayerIndex) {
  if (state.turn >= BATTLE_RULES.TURN_LIMIT) {
    state.phase = BATTLE_PHASE.FINISHED
    state.result = { winner: null, reason: BATTLE_END_REASON.TURN_LIMIT }

    return
  }

  state.active = owner
  state.turn++
  recordBattleEvent(state, owner, { kind: BATTLE_EVENT.TURN })

  const player = state.players[owner]

  player.maxMana = Math.min(BATTLE_RULES.MANA_LIMIT, player.maxMana + BATTLE_RULES.MANA_GROWTH)
  player.mana = player.maxMana
  player.powerUsed = false
  for (const stat of TURN_STATS) player.stats[stat] = 0
  for (const unit of player.board) {
    if (unit) unit.attacked = false
  }

  state.actionSteps.unshift(...TURN_START_SEQUENCE.map(phase => ({ kind: RESOLUTION_STEP.TURN, owner, phase })))
}

export function drawCards(state: BattleState, owner: PlayerIndex, count: number) {
  const player = state.players[owner]
  const initialFatigue = player.fatigue

  for (let i = 0; i < count; i++) {
    const drawn = player.deck.pop()

    if (drawn) {
      const destination = player.hand.length < BATTLE_RULES.HAND_LIMIT ? player.hand : player.graveyard

      destination.push(drawn)

      const visible = owner === 0 || destination === player.graveyard || state.players[0].opponentHandRevealed

      recordBattleEvent(state, owner, { kind: destination === player.hand ? BATTLE_EVENT.DRAW : BATTLE_EVENT.BURN },
        visible ? { targets: [cardSubject(owner, drawn)] } : {})
      if (destination === player.hand) queueTrigger(state, owner, drawn, TRIGGER.DRAW)
      continue
    }
    player.fatigue += BATTLE_RULES.FATIGUE_GROWTH
    recordBattleEvent(state, owner, { kind: BATTLE_EVENT.FATIGUE, amount: player.fatigue }, { targets: [heroSubject(state, owner)] })
    player.health = Math.max(0, player.health - player.fatigue)
  }

  if (player.fatigue > initialFatigue) checkHeroDefeats(state, BATTLE_END_REASON.FATIGUE)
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
    beginTurn(state, state.startingPlayer)
    runEffects(state)
  }
}
