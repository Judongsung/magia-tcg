import { CARD_TAG } from '../../../../constants/cards/definition.ts'
import { CARD_ZONE } from '../../../../constants/cards/effects.ts'
import { randomIndex } from '../../random.ts'
import { battleCards } from '../../cards/cardCatalog.ts'
import type { BattleState, BattleUnit } from '../../types.ts'
import { grantTag as grantUnitTag } from '../../board/auras.ts'
import { unitTargets } from '../targets.ts'
import type { EffectHandler } from '../types.ts'

function grantKeyword(state: BattleState, unit: BattleUnit, tag: string) {
  grantUnitTag(unit, tag)
  if (tag === CARD_TAG.UNIDENTIFIED) unit.concealedCost = battleCards(state).get(unit.cardId)!.cost
}

export const grantRandomTags: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, effect } = context

    for (const unit of unitTargets(context)) {
      const card = battleCards(state).get(unit.cardId)!
      const pool = effect.tagPool!.filter(tag => !unit.tags.includes(tag)
        && !(tag === CARD_TAG.EXILE_ON_DEATH && card.deathReplacement === CARD_ZONE.EXILE))

      for (let count = 0; count < effect.amount! && pool.length; count++) {
        const [tag] = pool.splice(randomIndex(state, pool.length), 1)
        grantKeyword(state, unit, tag)
      }
    }
  },
}

export const grantTag: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    for (const unit of unitTargets(context)) {
      if (!context.effect.onlyIfEquipped || unit.equipment?.length) grantKeyword(context.state, unit, context.effect.tag!)
    }
  },
}
