import { SOUND_CUE } from '../constants/sound.ts'
import { BATTLE_EVENT } from '../constants/battle/events.ts'
import { CARD_TYPES, CARD_TAG } from '../constants/cards/definition.ts'
import { officialCardsById } from '../catalog/cards/index.ts'
import type { CardDefinition } from '../game/cards/definition.ts'
import type { BattleLogEntry } from '../game/battle/types.ts'
import type { SoundCue } from './soundCues.ts'

type EventByKind = { [Event in BattleLogEntry as Event['kind']]: Event }
type SoundHandlers = {
  [Kind in keyof EventByKind]: (event: EventByKind[Kind], cards: ReadonlyMap<string, CardDefinition>) => SoundCue | undefined
}

function damageSound(event: EventByKind[typeof BATTLE_EVENT.UNIT_DAMAGE | typeof BATTLE_EVENT.HERO_DAMAGE]): SoundCue {
  if (event.poison) return { name: SOUND_CUE.POISON }

  const hero = event.kind === BATTLE_EVENT.HERO_DAMAGE

  return { name: SOUND_CUE.DAMAGE, amount: event.amount, hero, lethal: hero && event.lethal }
}

function shieldSound(event: EventByKind[typeof BATTLE_EVENT.SHIELD | typeof BATTLE_EVENT.HERO_DAMAGE_PREVENTED]): SoundCue {
  return { name: SOUND_CUE.SHIELD, amount: event.amount }
}

const EVENT_SOUNDS: SoundHandlers = {
  [BATTLE_EVENT.ATTACK]: event => ({ name: SOUND_CUE.ATTACK, amount: event.attackPower }),
  [BATTLE_EVENT.SHIELD]: shieldSound,
  [BATTLE_EVENT.UNIT_DAMAGE]: damageSound,
  [BATTLE_EVENT.HERO_DAMAGE]: damageSound,
  [BATTLE_EVENT.HERO_DAMAGE_PREVENTED]: shieldSound,
  [BATTLE_EVENT.FATIGUE]: event => ({ name: SOUND_CUE.DAMAGE, amount: event.amount, hero: true }),
  [BATTLE_EVENT.PLAY](event, cards) {
    const card = cards.get(event.cardId)!

    if (card.type === CARD_TYPES.UNIT) return
    if (card.tags.includes(CARD_TAG.FORBIDDEN_MAGIC)) return { name: SOUND_CUE.FORBIDDEN }

    return { name: card.type === CARD_TYPES.EQUIPMENT ? SOUND_CUE.EQUIPMENT : SOUND_CUE.SPELL }
  },
  [BATTLE_EVENT.REPAIR]: () => ({ name: SOUND_CUE.HEAL }),
  [BATTLE_EVENT.HERO_HEAL]: () => ({ name: SOUND_CUE.HEAL }),
  [BATTLE_EVENT.PROJECT_PROGRESS]: () => ({ name: SOUND_CUE.CONNECT }),
  [BATTLE_EVENT.DISCONNECT]: () => ({ name: SOUND_CUE.CONNECT }),
  [BATTLE_EVENT.LINK_SPREAD]: () => ({ name: SOUND_CUE.CONNECT }),
  [BATTLE_EVENT.PROJECT_COMPLETE]: () => ({ name: SOUND_CUE.VICTORY }),
  [BATTLE_EVENT.RESULT](event) {
    if (event.winner === null) return { name: SOUND_CUE.TURN }

    return { name: event.winner === 0 ? SOUND_CUE.VICTORY : SOUND_CUE.DEFEAT }
  },
  [BATTLE_EVENT.BURN]: () => ({ name: SOUND_CUE.DRAW }),
  [BATTLE_EVENT.TURN]: () => ({ name: SOUND_CUE.TURN }),
  [BATTLE_EVENT.DRAW]: () => ({ name: SOUND_CUE.DRAW }),
  [BATTLE_EVENT.SUMMON]: () => ({ name: SOUND_CUE.SUMMON }),
  [BATTLE_EVENT.POISON]: () => ({ name: SOUND_CUE.POISON }),
  [BATTLE_EVENT.CONNECT]: () => ({ name: SOUND_CUE.CONNECT }),
  [BATTLE_EVENT.EXILE]: () => ({ name: SOUND_CUE.EXILE }),
  [BATTLE_EVENT.DEATH]: () => ({ name: SOUND_CUE.DEATH }),
  [BATTLE_EVENT.CREATE_IN_DECK]: () => undefined,
  [BATTLE_EVENT.DISCARD]: () => undefined,
  [BATTLE_EVENT.REVEAL]: () => undefined,
  [BATTLE_EVENT.SAMPLE]: () => undefined,
  [BATTLE_EVENT.POWER]: () => undefined,
}

export function soundForEvent<Kind extends keyof EventByKind>(event: EventByKind[Kind] & { kind: Kind },
  cards: ReadonlyMap<string, CardDefinition> = officialCardsById) {
  return EVENT_SOUNDS[event.kind](event, cards)
}
