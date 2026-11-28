import { EFFECT } from '../../../constants/effects.ts'
import { buff } from './buff.ts'
import { chooseOne } from './chooseOne.ts'
import { createCard } from './createCard.ts'
import { damage } from './damage.ts'
import { draw } from './draw.ts'
import { drawToHandLimit } from './drawToHandLimit.ts'
import { gainMana } from './gainMana.ts'
import { heal } from './heal.ts'
import { repair } from './repair.ts'
import { revealEnemyHand } from './revealEnemyHand.ts'
import { searchCard } from './searchCard.ts'
import { summon } from './summon.ts'
import type { EffectHandler } from './types.ts'

type EffectKey = (typeof EFFECT)[keyof typeof EFFECT]

const EFFECT_HANDLERS = {
  [EFFECT.DAMAGE]: damage,
  [EFFECT.HEAL]: heal,
  [EFFECT.REPAIR]: repair,
  [EFFECT.BUFF]: buff,
  [EFFECT.DRAW]: draw,
  [EFFECT.DRAW_TO_HAND_LIMIT]: drawToHandLimit,
  [EFFECT.GAIN_MANA]: gainMana,
  [EFFECT.CHOOSE_ONE]: chooseOne,
  [EFFECT.CREATE_CARD]: createCard,
  [EFFECT.SEARCH_CARD]: searchCard,
  [EFFECT.REVEAL_ENEMY_HAND]: revealEnemyHand,
  [EFFECT.SUMMON]: summon,
} satisfies Record<EffectKey, EffectHandler>

export function getEffectHandler(key: string): EffectHandler | undefined {
  if (!Object.hasOwn(EFFECT_HANDLERS, key)) return undefined

  return EFFECT_HANDLERS[key as EffectKey]
}
