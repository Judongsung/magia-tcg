import { addValueModifier } from './addValueModifier.ts'
import { setCardCost } from './setCardCost.ts'
import { EFFECT } from '../../../constants/cards/effects.ts'
import { buff } from './buff.ts'
import { reactThisTurn } from './reactThisTurn.ts'
import { scheduleTurnStart } from './scheduleTurnStart.ts'
import { shuffleBoard } from './shuffleBoard.ts'
import { chooseOne } from './chooseOne.ts'
import { createCard } from './createCard.ts'
import { createAdjustedCard } from './createAdjustedCard.ts'
import { createRandomCard } from './createRandomCard.ts'
import { damage } from './damage.ts'
import { draw } from './draw.ts'
import { drawToHandLimit } from './drawToHandLimit.ts'
import { gainEmptyManaCrystal } from './gainEmptyManaCrystal.ts'
import { changeMana } from './changeMana.ts'
import { castSourceFromHand } from './castSourceFromHand.ts'
import { heal } from './heal.ts'
import { repair } from './repair.ts'
import { requestVictory } from './requestVictory.ts'
import { revealEnemyHand } from './revealEnemyHand.ts'
import { searchCard } from './searchCard.ts'
import { summon } from './summon.ts'
import { absorbFriendlyUnits } from './absorbFriendlyUnits.ts'
import { applyStatus } from './applyStatus.ts'
import { branchByTargetKind } from './branchByTargetKind.ts'
import { buffAllByEngineerHeartCount } from './buffAllByEngineerHeartCount.ts'
import { connect } from './connect.ts'
import { consumeHandCard } from './consumeHandCard.ts'
import { consumeHandFuelForDamage } from './consumeHandFuelForDamage.ts'
import { consumeSourceCard } from './consumeSourceCard.ts'
import { createCardIfTargetSurvives } from './createCardIfTargetSurvives.ts'
import { damageFromStatus } from './damageFromStatus.ts'
import { destroyEquipment } from './destroyEquipment.ts'
import { destroyWeakerEnemy } from './destroyWeakerEnemy.ts'
import { directionalBlessing } from './directionalBlessing.ts'
import { discoverCard } from './discoverCard.ts'
import { engineerHeartCodeCycle } from './engineerHeartCodeCycle.ts'
import { engineerHeartUnitedStar } from './engineerHeartUnitedStar.ts'
import { exile } from './exile.ts'
import { extendStatus } from './extendStatus.ts'
import { grantTag } from './grantTag.ts'
import { moveCard } from './moveCard.ts'
import { randomAttackRampage } from './randomAttackRampage.ts'
import { randomEffect } from './randomEffect.ts'
import { reduceRandomHandCost } from './reduceRandomHandCost.ts'
import { removeNegativeStatuses } from './removeNegativeStatuses.ts'
import { removeStatus } from './removeStatus.ts'
import { reviveEngineerHearts } from './reviveEngineerHearts.ts'
import { sacrificeUnit } from './sacrificeUnit.ts'
import { temporaryExileFacingEngineerHearts } from './temporaryExileFacingEngineerHearts.ts'
import { transformSelfIntoTarget } from './transformSelfIntoTarget.ts'
import { transformZoneCards } from './transformZoneCards.ts'
import type { EffectHandler } from './types.ts'

type EffectKey = (typeof EFFECT)[keyof typeof EFFECT]

const EFFECT_HANDLERS = {
  [EFFECT.REACT_THIS_TURN]: reactThisTurn,
  [EFFECT.REACT_TO_CARDS_THIS_TURN]: reactThisTurn,
  [EFFECT.SCHEDULE_TURN_START]: scheduleTurnStart,
  [EFFECT.CHANGE_MANA]: changeMana,
  [EFFECT.SHUFFLE_BOARD]: shuffleBoard,
  [EFFECT.REQUEST_VICTORY]: requestVictory,
  [EFFECT.ADD_VALUE_MODIFIER]: addValueModifier,
  [EFFECT.SET_CARD_COST]: setCardCost,
  [EFFECT.RANDOM_ATTACK_RAMPAGE]: randomAttackRampage,
  [EFFECT.DAMAGE]: damage,
  [EFFECT.HEAL]: heal,
  [EFFECT.REPAIR]: repair,
  [EFFECT.BUFF]: buff,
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
  [EFFECT.CONNECT]: connect,
  [EFFECT.APPLY_STATUS]: applyStatus,
  [EFFECT.REMOVE_STATUS]: removeStatus,
  [EFFECT.REMOVE_NEGATIVE_STATUSES]: removeNegativeStatuses,
  [EFFECT.EXTEND_STATUS]: extendStatus,
  [EFFECT.DAMAGE_FROM_STATUS]: damageFromStatus,
  [EFFECT.MOVE_CARD]: moveCard,
  [EFFECT.EXILE]: exile,
  [EFFECT.DESTROY_EQUIPMENT]: destroyEquipment,
  [EFFECT.DESTROY_WEAKER_ENEMY]: destroyWeakerEnemy,
  [EFFECT.SACRIFICE_UNIT]: sacrificeUnit,
  [EFFECT.CONSUME_SOURCE_CARD]: consumeSourceCard,
  [EFFECT.CONSUME_HAND_CARD]: consumeHandCard,
  [EFFECT.CONSUME_HAND_FUEL_FOR_DAMAGE]: consumeHandFuelForDamage,
  [EFFECT.BRANCH_BY_TARGET_KIND]: branchByTargetKind,
  [EFFECT.REDUCE_RANDOM_HAND_COST]: reduceRandomHandCost,
  [EFFECT.CREATE_CARD_IF_TARGET_SURVIVES]: createCardIfTargetSurvives,
  [EFFECT.DISCOVER_CARD]: discoverCard,
  [EFFECT.RANDOM_EFFECT]: randomEffect,
  [EFFECT.TRANSFORM_ZONE_CARDS]: transformZoneCards,
  [EFFECT.TRANSFORM_SELF_INTO_TARGET]: transformSelfIntoTarget,
  [EFFECT.ABSORB_FRIENDLY_UNITS]: absorbFriendlyUnits,
  [EFFECT.DIRECTIONAL_BLESSING]: directionalBlessing,
  [EFFECT.BUFF_ALL_BY_ENGINEER_HEART_COUNT]: buffAllByEngineerHeartCount,
  [EFFECT.TEMPORARY_EXILE_FACING_ENGINEER_HEARTS]: temporaryExileFacingEngineerHearts,
  [EFFECT.ENGINEER_HEART_CODE_CYCLE]: engineerHeartCodeCycle,
  [EFFECT.REVIVE_ENGINEER_HEARTS]: reviveEngineerHearts,
  [EFFECT.ENGINEER_HEART_UNITED_STAR]: engineerHeartUnitedStar,
} satisfies Record<EffectKey, EffectHandler>

export function getEffectHandler(key: string): EffectHandler | undefined {
  if (!Object.hasOwn(EFFECT_HANDLERS, key)) return undefined

  return EFFECT_HANDLERS[key as EffectKey]
}
