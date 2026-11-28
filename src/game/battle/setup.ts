import { BATTLE_END_REASON, BATTLE_PHASE, BATTLE_RULES, MANA_TOKEN_ID } from '../../constants/battle.ts'
import { queueTrigger } from './events.ts'
import { TRIGGER } from '../../constants/effects.ts'
import { runEffects } from './effects.ts'
import { TURN_STATS } from '../../constants/battleStats.ts'
import { CARD_TYPES } from '../../constants/cards.ts'
import { cardsById } from '../../data/cards/index.ts'
import { heroes } from '../../data/heroes/index.ts'
import { cardSubject, heroSubject, recordBattleEvent } from './history.ts'
import type { DeckDefinition } from '../decks/definition.ts'
import { isCompleteDeck } from '../decks/rules.ts'
import { checkHeroDefeats } from './result.ts'
import { randomIndex } from './random.ts'
import type { BattleCard, BattlePlayer, BattleState, PlayerIndex } from './types.ts'

const NONZERO_SEED = 0x6d2b79f5

export function opponent(player: PlayerIndex): PlayerIndex {
  return player === 0 ? 1 : 0
}

export function shuffle(state: BattleState, pile: BattleCard[]) {
  for (let i = pile.length - 1; i > 0; i--) {
    const j = randomIndex(state, i + 1)
    const card = pile[i]

    pile[i] = pile[j]
    pile[j] = card
  }
}

function createPlayer(deck: DeckDefinition): BattlePlayer {
  const hero = heroes.find(candidate => candidate.id === deck.heroId)

  if (!hero || hero.faction !== deck.faction || !isCompleteDeck(deck.cards, deck.faction, cardsById)) {
    throw new Error(`Invalid battle deck: ${deck.id}`)
  }

  return {
    deckId: deck.id,
    heroId: hero.id,
    health: hero.maxHealth,
    maxHealth: hero.maxHealth,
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
    board: Array(BATTLE_RULES.boardSlots).fill(null),
    graveyard: [],
  }
}

export function createBattle(
  decks: readonly [DeckDefinition, DeckDefinition],
  options: { seed?: number; startingPlayer?: PlayerIndex; deferOpponentChoices?: boolean } = {},
): BattleState {
  const startingPlayer = options.startingPlayer ?? 0
  const seed = options.seed ?? crypto.getRandomValues(new Uint32Array(1))[0]

  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('Invalid battle seed')
  }
  if (startingPlayer !== 0 && startingPlayer !== 1) {
    throw new RangeError('Invalid starting player')
  }

  const state: BattleState = {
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
    players: [createPlayer(decks[0]), createPlayer(decks[1])],
    result: null,
  }

  decks.forEach((definition, index) => {
    const player = state.players[index]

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

    const handSize = index === startingPlayer ? BATTLE_RULES.firstHand : BATTLE_RULES.secondHand

    while (player.hand.length < handSize) {
      player.hand.push(player.deck.pop()!)
    }
  })

  return state
}

export function beginTurn(state: BattleState, owner: PlayerIndex) {
  if (state.turn >= BATTLE_RULES.turnLimit) {
    state.phase = BATTLE_PHASE.FINISHED
    state.result = { winner: null, reason: BATTLE_END_REASON.TURN_LIMIT }

    return
  }

  state.active = owner
  state.turn++
  recordBattleEvent(state, owner, { kind: 'turn' })

  const player = state.players[owner]

  player.maxMana = Math.min(BATTLE_RULES.manaLimit, player.maxMana + BATTLE_RULES.manaGrowth)
  player.mana = player.maxMana
  player.powerUsed = false
  for (const stat of TURN_STATS) player.stats[stat] = 0
  for (const unit of player.board) {
    if (unit) unit.attacked = false
  }

  state.actionSteps.unshift(...(['forced', 'return', 'poison', 'start', 'draw', 'forced'] as const).map(phase => ({ kind: 'turn' as const, owner, phase })))
}

export function drawCards(state: BattleState, owner: PlayerIndex, count: number) {
  const player = state.players[owner]
  const initialFatigue = player.fatigue

  for (let i = 0; i < count; i++) {
    const drawn = player.deck.pop()

    if (drawn) {
      const destination = player.hand.length < BATTLE_RULES.handLimit ? player.hand : player.graveyard

      destination.push(drawn)
      const visible = owner === 0 || destination === player.graveyard || state.players[0].opponentHandRevealed

      recordBattleEvent(state, owner, { kind: destination === player.hand ? 'draw' : 'burn' },
        visible ? { targets: [cardSubject(owner, drawn)] } : {})
      if (destination === player.hand) queueTrigger(state, owner, drawn, TRIGGER.DRAW)
      continue
    }
    player.fatigue += BATTLE_RULES.fatigueGrowth
    recordBattleEvent(state, owner, { kind: 'fatigue', amount: player.fatigue }, { targets: [heroSubject(state, owner)] })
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
