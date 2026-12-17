import { BATTLE_ACTION, BATTLE_FIELD, COMBAT_TAGS as TAG, HERO_TARGET } from '../../../src/constants/battle/rules.ts'
import { EFFECT, TRIGGER } from '../../../src/constants/cards/effects.ts'
import { CARD_TAG } from '../../../src/constants/cards/definition.ts'
import { planningPosition } from '../../../src/game/ai/planning.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { effectiveCardCost } from '../../../src/game/battle/cards/cardCost.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import type { BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { Candidate } from './actions.ts'
import { encodeView, POLICY_COLUMNS, POLICY_VERSION } from './features.ts'
import { cardSelections, ROLE } from './selectedCards.ts'

const FLAGS = [
  ...[TAG.TAUNT, TAG.SHIELD, TAG.STEALTH, TAG.RUSH, TAG.CHARGE, TAG.LIFESTEAL, TAG.IMMUNE, CARD_TAG.UNIDENTIFIED].map(t => 'tag.' + t),
  ...[TRIGGER.DEATH, TRIGGER.ENTER, TRIGGER.PLAY, TRIGGER.TURN_END, TRIGGER.TURN_START, TRIGGER.DISCARD].map(t => 'trigger.' + t),
  ...[EFFECT.DAMAGE, EFFECT.BUFF, EFFECT.HEAL, EFFECT.DRAW, EFFECT.SUMMON, EFFECT.DISCARD_FROM_HAND,
    EFFECT.CREATE_CARD, EFFECT.SEARCH_CARD, EFFECT.EXILE, EFFECT.MOVE_CARD, EFFECT.CHANGE_MANA].map(t => 'effect.' + t),
  'conditional', 'expires',
]
const ZONES = [ROLE.ALLY, ROLE.ENEMY, ROLE.HAND, ROLE.GRAVE, ROLE.EXILE, ROLE.OFFER]
export const ENTITY_COLUMNS = [...ZONES, 'hero', 'empty', 'position', 'attacked', 'healthMissing', 'cost', 'attack', 'health', ...FLAGS]
const STAT_SCALE = 8
const HERO_SCALE = 30
const ENEMY_HERO = POLICY_COLUMNS.indexOf('targetsEnemyHero')
const OWN_HERO = POLICY_COLUMNS.indexOf('targetsOwnHero')
const NONE = -1

export interface Entities {
  tokens: number[][]
  // Each decision shares three zone means. Each move reads source, slot and mean target.
  zones: number[][]
  refs: number[][]
}

export function entityInputs(state: BattleState, owner: PlayerIndex, candidates: Candidate[]) {
  return entitiesFromView(planningPosition(state, owner).view, owner, candidates)
}

export function entitiesFromView(view: BattleState, owner: PlayerIndex, candidates: Candidate[]) {
  const cards = battleCards(view)
  const selections = cardSelections()
  const rows = encodeView(view, owner, candidates, POLICY_VERSION, selections)
  const tokens: number[][] = []
  const zones: number[][] = [[], [], []]
  const byId = new Map<number, number>()
  const bySelection = new Map<number, number>()
  const other = opponent(owner)

  function token(zone: string, index?: number, hero = 0, slot = 0, attacked = false, missing = 0) {
    const attrs = index === undefined ? undefined : selections.cards[index]
    const id = tokens.length
    tokens.push([...ZONES.map(z => Number(zone === z)), Number(hero > 0), Number(!attrs && slot > 0), slot,
      Number(attacked), missing / STAT_SCALE, (attrs?.currentCost ?? 0) / STAT_SCALE,
      (attrs?.currentAttack ?? 0) / STAT_SCALE, hero || (attrs?.currentHealth ?? 0) / STAT_SCALE,
      ...FLAGS.map(k => Number(!!attrs?.[k]))])
    if (index !== undefined) bySelection.set(index, id)

    return id
  }

  const slots = new Map<PlayerIndex, number[]>()
  const heroes = [owner, other].map((side, i) => {
    const player = view.players[side]
    const zone = side === owner ? ROLE.ALLY : ROLE.ENEMY
    const hero = token(zone, undefined, player.health / HERO_SCALE)
    const board = player.board.map((unit, j) => {
      const index = unit ? selections.register(cards.get(unit.cardId), unit) : undefined
      const position = (side === 0 ? j + 1 : player.board.length - j) / player.board.length
      const id = token(zone, index, 0, position, unit?.attacked, unit ? unit.maxHealth - unit.health : 0)
      if (unit) byId.set(unit.instanceId, id)

      return id
    })
    slots.set(side, board)
    zones[i].push(hero, ...board)

    return hero
  })
  for (const entry of view.players[owner].hand) {
    const card = cards.get(entry.cardId)!
    const index = selections.register(card, entry, effectiveCardCost(entry, card, view, owner))
    const id = token(ROLE.HAND, index)
    zones[2].push(id)
    byId.set(entry.instanceId, id)
  }

  const refs = candidates.map(({ action }, i) => {
    const source = BATTLE_FIELD.INSTANCE_ID in action ? byId.get(action.instanceId)
      : action.type === BATTLE_ACTION.ATTACK ? byId.get(action.attackerId)
        : action.type === BATTLE_ACTION.POWER ? heroes[0] : undefined
    const slot = BATTLE_FIELD.SLOT in action ? slots.get(view.pendingSummon?.boardOwner ?? owner)?.[action.slot] : undefined
    const ids = [source ?? NONE, slot ?? NONE]
    const offset = i * POLICY_COLUMNS.length
    if (rows[offset + ENEMY_HERO] || (action.type === BATTLE_ACTION.ATTACK && action.target === HERO_TARGET)) ids.push(heroes[1])
    if (rows[offset + OWN_HERO]) ids.push(heroes[0])

    return ids
  })
  for (const [i, zone, indices] of selections.groups) {
    for (const index of indices) refs[i].push(bySelection.get(index) ?? token(zone, index))
  }

  return { rows, entities: { tokens, zones, refs } }
}
