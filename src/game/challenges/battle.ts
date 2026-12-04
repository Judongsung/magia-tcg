import { PLAYER_INDEX } from '../../constants/battle/rules.ts'
import { decks } from '../../data/decks/index.ts'
import type { BattleDeck, BattleDecks } from '../decks/definition.ts'
import { createBattle, type BattleOptions } from '../battle/setup.ts'
import type { ChallengeDefinition, ChallengeSide } from './definition.ts'

function playerIndex(side: ChallengeSide) {
  if (!Object.hasOwn(PLAYER_INDEX, side)) throw new Error(`Invalid challenge side: ${side}`)

  return PLAYER_INDEX[side]
}

function resolveOwner<T extends { owner: ChallengeSide }>({ owner, ...entry }: T) {
  return { ...entry, owner: playerIndex(owner) }
}

export function challengeOpponentDeck(challenge: ChallengeDefinition) {
  const preset = decks.find(deck => deck.id === challenge.opponentDeckId)

  if (!preset) throw new Error(`Unknown opponent deck for ${challenge.id}: ${challenge.opponentDeckId}`)

  return { ...preset, ...challenge.opponentDeckOverride, id: challenge.id, heroId: challenge.opponentHeroId,
    strategyId: preset.strategyId ?? preset.id }
}

export function prepareChallenge(challenge: ChallengeDefinition, playerDeck: BattleDeck) {
  const pair: BattleDecks = [playerDeck, challengeOpponentDeck(challenge)]
  const startingPlayer = challenge.startingSide === undefined ? undefined : playerIndex(challenge.startingSide)
  const hiddenHealthOwner = challenge.hiddenHealthOwner === undefined ? undefined : playerIndex(challenge.hiddenHealthOwner)

  function createInitial(options?: BattleOptions) {
    const state = createBattle(pair, { deferOpponentChoices: true, ...options, startingPlayer: startingPlayer ?? options?.startingPlayer })
    const { afterMulligan, allowedVictorySources, costModifiers } = structuredClone(challenge)

    if (afterMulligan) {
      state.afterMulligan = {
        hand: afterMulligan.hand?.map(resolveOwner),
        board: afterMulligan.board?.map(resolveOwner),
        projects: afterMulligan.projects?.map(resolveOwner),
      }
    }
    state.allowedVictorySources = allowedVictorySources?.map(resolveOwner)
    state.costModifiers = costModifiers?.map(resolveOwner)

    return state
  }

  return { decks: pair, hiddenHealthOwner, createInitial }
}
