import { ROOT_EFFECT_PATH, TRIGGER } from '../../constants/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import type { CardEffect } from '../cards/definition.ts'
import { getEffectHandler } from './effects/registry.ts'
import { opponent } from './setup.ts'
import { checkHeroDefeats } from './result.ts'
import type { BattleCard, BattleState, EffectSelections, PlayerIndex } from './types.ts'

export function resolveDeaths(state: BattleState) {
  const dead: { owner: PlayerIndex; card: BattleCard }[] = []

  for (const owner of [state.active, opponent(state.active)]) {
    const player = state.players[owner]

    player.board.forEach((unit, slot) => {
      if (!unit || unit.health > 0) return

      const card = { instanceId: unit.instanceId, cardId: unit.cardId }

      player.board[slot] = null
      player.graveyard.push(card)
      dead.push({ owner, card })
    })
  }

  for (const { owner, card } of dead) {
    if (state.result) break

    resolveCardEffects(state, owner, card, TRIGGER.DEATH)
  }
}

export function resolveCardEffects(
  state: BattleState, owner: PlayerIndex, source: BattleCard,
  trigger: (typeof TRIGGER)[keyof typeof TRIGGER], choices: EffectSelections = {},
) {
  const card = cardsById.get(source.cardId)!

  function run(effects: CardEffect[], prefix: string) {
    for (const [index, effect] of effects.entries()) {
      if (state.result) break
      if (prefix === ROOT_EFFECT_PATH && effect.trigger !== trigger) continue

      const path = `${prefix}/${index}`
      const handler = getEffectHandler(effect.type)

      if (!handler) throw new Error(`Unsupported effect '${effect.type}' on ${source.cardId}`)

      const branch = handler.apply({ state, owner, source, effect, choices, path })

      if (branch) {
        run(branch.effects, branch.path)
        continue
      }

      if (trigger === TRIGGER.PLAY) {
        resolveDeaths(state)
        checkHeroDefeats(state)
      }
    }
  }

  run(card.effects, ROOT_EFFECT_PATH)

  if (trigger === TRIGGER.ENTER) {
    resolveDeaths(state)
    checkHeroDefeats(state)
  }
}
