import { officialCards, decks } from '../../src/catalog/index.ts'
import { createBattle, applyBattleAction } from '../../src/game/battle/index.ts'

export function scenario(cardId, pair = [decks[0], decks[1]], customCards) {
  let state = createBattle(pair, { seed: 44, customCards })

  for (const owner of [0, 1]) {
    state = applyBattleAction(state, owner, { type: 'mulligan', replace: [] })
  }

  const player = state.players[0]

  player.hand = [{ instanceId: state.nextInstanceId++, cardId }]
  player.mana = 10

  return state
}

export function addUnit(state, owner, cardId, tags = []) {
  const player = state.players[owner]
  const slot = player.board.indexOf(null)
  const card = officialCards.find(entry => entry.id === cardId)
  const unit = {
    cardId, instanceId: state.nextInstanceId++, tags, attack: card.attack,
    health: card.health, maxHealth: card.health, summonedTurn: 0, attacked: false,
  }

  player.board[slot] = unit

  return unit
}
