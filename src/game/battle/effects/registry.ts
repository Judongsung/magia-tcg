import { addValueModifier } from './status/addValueModifier.ts'
import { setCardCost } from './resources/setCardCost.ts'
import { EFFECT } from '../../../constants/cards/effects.ts'
import { buff } from './status/buff.ts'
import { setHealth } from './status/setHealth.ts'
import { reactThisTurn } from './control/reactThisTurn.ts'
import { scheduleTurnStart } from './control/scheduleTurnStart.ts'
import { shuffleBoard } from './board/shuffleBoard.ts'
import { chooseOne } from './control/chooseOne.ts'
import { createCard } from './creation/createCard.ts'
import { createAdjustedCard } from './creation/createAdjustedCard.ts'
import { createRandomCard } from './creation/createRandomCard.ts'
import { damage } from './combat/damage.ts'
import { addAttackPower } from './combat/addAttackPower.ts'
import { draw } from './cards/draw.ts'
import { drawToHandLimit } from './cards/drawToHandLimit.ts'
import { gainEmptyManaCrystal } from './resources/gainEmptyManaCrystal.ts'
import { changeMana, spendAllMana } from './resources/changeMana.ts'
import { castSourceFromHand } from './cards/castSourceFromHand.ts'
import { heal } from './combat/heal.ts'
import { repair } from './combat/repair.ts'
import { requestVictory } from './control/requestVictory.ts'
import { revealEnemyHand } from './cards/revealEnemyHand.ts'
import { searchCard } from './cards/searchCard.ts'
import { summon } from './board/summon.ts'
import { absorbFriendlyUnits } from './board/absorbFriendlyUnits.ts'
import { applyStatus } from './status/applyStatus.ts'
import { branchByTargetKind } from './control/branchByTargetKind.ts'
import { readyAttackedUnits } from './combat/readyAttackedUnits.ts'
import { redirectAttack } from './combat/redirectAttack.ts'
import { connect } from './status/connect.ts'
import { countHandCards } from './cards/countHandCards.ts'
import { consumeHandCard } from './cards/consumeHandCard.ts'
import { consumeSelectedCards } from './cards/consumeSelectedCards.ts'
import { consumeSourceCard } from './cards/consumeSourceCard.ts'
import { damageFromStatus } from './combat/damageFromStatus.ts'
import { destroyEquipment } from './board/destroyEquipment.ts'
import { destroyUnit } from './board/destroyUnit.ts'
import { discoverCard } from './cards/discoverCard.ts'
import { discardFromHand } from './cards/discardFromHand.ts'
import { effectAtSlot } from './control/effectAtSlot.ts'
import { exile } from './cards/exile.ts'
import { delayExileReturn } from './cards/delayExileReturn.ts'
import { extendStatus } from './status/extendStatus.ts'
import { grantRandomTags, grantTag } from './status/grantTag.ts'
import { moveCard } from './cards/moveCard.ts'
import { randomAttackRampage } from './combat/randomAttackRampage.ts'
import { randomEffect } from './control/randomEffect.ts'
import { repeat } from './control/repeat.ts'
import { reduceRandomHandCost } from './resources/reduceRandomHandCost.ts'
import { removeNegativeStatuses } from './status/removeNegativeStatuses.ts'
import { removeStatus } from './status/removeStatus.ts'
import { sacrificeUnit } from './board/sacrificeUnit.ts'
import { summonToDesignatedSlots, reviveToDesignatedSlots } from './board/designatedSlotSummons.ts'
import { transformSelfIntoTarget } from './board/transformSelfIntoTarget.ts'
import { transformZoneCards } from './cards/transformZoneCards.ts'
import type { EffectHandler } from './types.ts'

type EffectKey = (typeof EFFECT)[keyof typeof EFFECT]

const EFFECT_HANDLERS = {
  [EFFECT.REACT_THIS_TURN]: reactThisTurn,
  [EFFECT.REACT_TO_CARDS_THIS_TURN]: reactThisTurn,
  [EFFECT.SCHEDULE_TURN_START]: scheduleTurnStart,
  [EFFECT.CHANGE_MANA]: changeMana,
  [EFFECT.SPEND_ALL_MANA]: spendAllMana,
  [EFFECT.SHUFFLE_BOARD]: shuffleBoard,
  [EFFECT.REQUEST_VICTORY]: requestVictory,
  [EFFECT.ADD_VALUE_MODIFIER]: addValueModifier,
  [EFFECT.SET_CARD_COST]: setCardCost,
  [EFFECT.RANDOM_ATTACK_RAMPAGE]: randomAttackRampage,
  [EFFECT.DAMAGE]: damage,
  [EFFECT.ADD_ATTACK_POWER]: addAttackPower,
  [EFFECT.HEAL]: heal,
  [EFFECT.REPAIR]: repair,
  [EFFECT.BUFF]: buff,
  [EFFECT.SET_HEALTH]: setHealth,
  [EFFECT.DRAW]: draw,
  [EFFECT.CAST_SOURCE_FROM_HAND]: castSourceFromHand,
  [EFFECT.DRAW_TO_HAND_LIMIT]: drawToHandLimit,
  [EFFECT.GAIN_EMPTY_MANA_CRYSTAL]: gainEmptyManaCrystal,
  [EFFECT.CHOOSE_ONE]: chooseOne,
  [EFFECT.CREATE_CARD]: createCard,
  [EFFECT.CREATE_ADJUSTED_CARD]: createAdjustedCard,
  [EFFECT.CREATE_RANDOM_CARD]: createRandomCard,
  [EFFECT.SEARCH_CARD]: searchCard,
  [EFFECT.REVEAL_ENEMY_HAND]: revealEnemyHand,
  [EFFECT.SUMMON]: summon,
  [EFFECT.GRANT_TAG]: grantTag,
  [EFFECT.GRANT_RANDOM_TAGS]: grantRandomTags,
  [EFFECT.CONNECT]: connect,
  [EFFECT.REDIRECT_ATTACK]: redirectAttack,
  [EFFECT.APPLY_STATUS]: applyStatus,
  [EFFECT.REMOVE_STATUS]: removeStatus,
  [EFFECT.REMOVE_NEGATIVE_STATUSES]: removeNegativeStatuses,
  [EFFECT.EXTEND_STATUS]: extendStatus,
  [EFFECT.DAMAGE_FROM_STATUS]: damageFromStatus,
  [EFFECT.MOVE_CARD]: moveCard,
  [EFFECT.EXILE]: exile,
  [EFFECT.DELAY_EXILE_RETURN]: delayExileReturn,
  [EFFECT.DESTROY_EQUIPMENT]: destroyEquipment,
  [EFFECT.DESTROY_WEAKER_ENEMY]: destroyUnit,
  [EFFECT.DESTROY_AND_EXILE]: destroyUnit,
  [EFFECT.SACRIFICE_UNIT]: sacrificeUnit,
  [EFFECT.CONSUME_SOURCE_CARD]: consumeSourceCard,
  [EFFECT.COUNT_HAND_CARDS]: countHandCards,
  [EFFECT.CONSUME_HAND_CARD]: consumeHandCard,
  [EFFECT.CONSUME_SELECTED_CARDS]: consumeSelectedCards,
  [EFFECT.BRANCH_BY_TARGET_KIND]: branchByTargetKind,
  [EFFECT.REDUCE_RANDOM_HAND_COST]: reduceRandomHandCost,
  [EFFECT.DISCOVER_CARD]: discoverCard,
  [EFFECT.RANDOM_EFFECT]: randomEffect,
  [EFFECT.REPEAT]: repeat,
  [EFFECT.TRANSFORM_ZONE_CARDS]: transformZoneCards,
  [EFFECT.TRANSFORM_SELF_INTO_TARGET]: transformSelfIntoTarget,
  [EFFECT.ABSORB_FRIENDLY_UNITS]: absorbFriendlyUnits,
  [EFFECT.READY_ATTACKED_UNITS]: readyAttackedUnits,
  [EFFECT.SUMMON_TO_DESIGNATED_SLOTS]: summonToDesignatedSlots,
  [EFFECT.DISCARD_FROM_HAND]: discardFromHand,
  [EFFECT.REVIVE_TO_DESIGNATED_SLOTS]: reviveToDesignatedSlots,
  [EFFECT.EFFECT_AT_SLOT]: effectAtSlot,
} satisfies Record<EffectKey, EffectHandler>

export function getEffectHandler(key: string): EffectHandler | undefined {
  if (!Object.hasOwn(EFFECT_HANDLERS, key)) return undefined

  return EFFECT_HANDLERS[key as EffectKey]
}
