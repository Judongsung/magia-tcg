import { PLAYER_INDEX } from '../../constants/battle/rules.ts'
import { decks } from '../../data/decks/index.ts'
import { findHero } from '../../data/heroes/index.ts'
import type { BattleDeck, BattleDecks } from '../decks/definition.ts'
import { createBattle, type BattleOptions } from '../battle/setup/setup.ts'
import type { ChallengeDefinition, ChallengeSide } from './definition.ts'
import { resolveChallengeOpponentDeck } from './opponentDeck.ts'

function playerIndex(side: ChallengeSide) {
  if (!Object.hasOwn(PLAYER_INDEX, side)) throw new Error(`Invalid challenge side: ${side}`)

  return PLAYER_INDEX[side]
}

function resolveOwner<T extends { owner: ChallengeSide }>({ owner, ...entry }: T) {
  return { ...entry, owner: playerIndex(owner) }
}

export function challengeOpponentDeck(challenge: ChallengeDefinition) {
  const preset = decks.find(deck => deck.id === challenge.opponentDeckId)
  const hero = findHero(challenge.opponentHeroId)

  if (!preset) throw new Error(`Unknown opponent deck for ${challenge.id}: ${challenge.opponentDeckId}`)
  if (!hero) throw new Error(`Unknown opponent hero for ${challenge.id}: ${challenge.opponentHeroId}`)

  return resolveChallengeOpponentDeck(challenge, preset, hero.faction)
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
