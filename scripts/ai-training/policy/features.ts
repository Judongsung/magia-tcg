import { BATTLE_ACTION, BATTLE_FIELD, COMBAT_TAGS as TAG, HERO_TARGET } from '../../../src/constants/battle/rules.ts'
import { CHOICE_KIND } from '../../../src/constants/battle/input.ts'
import type { ChoiceDisplay } from '../../../src/game/battle/resolution/choicePlan.ts'
import { EFFECT, TRIGGER } from '../../../src/constants/cards/effects.ts'
import { cardFeatures } from '../../../src/game/ai/learning/cardFeatures.ts'
import { planningPosition } from '../../../src/game/ai/planning.ts'
import { hasActiveTaunt } from '../../../src/game/battle/board/concealment.ts'
import { designatedSlot, unitAtSlot } from '../../../src/game/battle/board/positions.ts'
import { cardStatBonus } from '../../../src/game/battle/board/statModifiers.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { effectiveCardCost } from '../../../src/game/battle/cards/cardCost.ts'
import { resolveAttackDefender } from '../../../src/game/battle/combat/attackDefender.ts'
import { heroCanPreventDamage } from '../../../src/game/battle/hooks.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { CardDefinition } from '../../../src/game/cards/definition.ts'
import { findHero } from '../../../src/game/heroes/registry.ts'
import type { Candidate } from './actions.ts'
import { ROLE, type SelectionWriter } from './selectedCards.ts'
import { EFFECT_COLUMNS, effectSignals } from './effects.ts'
import { ENTRY_COLUMNS, entryOptions, NO_ENTRY } from './entryOptions.ts'
import { MANA_COLUMNS } from './manaOptions.ts'
import { selfAura } from './selfAura.ts'
import { choiceOutcomes, OUTCOME_COLUMNS } from './choiceOutcomes.ts'

export const ORIGINAL_VERSION = 1
export const STATIC_VERSION = 2
export const DYNAMIC_VERSION = 3
export const AURA_VERSION = 4
export const TURN_DAMAGE_VERSION = 5
export const MANA_VERSION = 6
export const TARGET_BRANCH_VERSION = 7
export const ENTRY_VERSION = 8
export const OUTCOME_VERSION = 9
export const COUNT_VERSION = 10
export const POLICY_VERSION = COUNT_VERSION
export const CONTEXT_VERSIONS = [DYNAMIC_VERSION, AURA_VERSION, TURN_DAMAGE_VERSION, MANA_VERSION, TARGET_BRANCH_VERSION,
  ENTRY_VERSION, OUTCOME_VERSION, COUNT_VERSION]
export const ACTIONS = Object.values(BATTLE_ACTION).filter(type => type !== BATTLE_ACTION.MULLIGAN && type !== BATTLE_ACTION.SURRENDER)
const TAGS = [TAG.TAUNT, TAG.SHIELD, TAG.STEALTH, TAG.LIFESTEAL, TAG.RUSH, TAG.CHARGE, TAG.CLEAVE, TAG.OVERWHELM, TAG.IMMUNE]
const EFFECTS = [EFFECT.DAMAGE, EFFECT.HEAL, EFFECT.BUFF, EFFECT.DRAW, EFFECT.SUMMON, EFFECT.CREATE_CARD,
  EFFECT.SEARCH_CARD, EFFECT.EXILE, EFFECT.MOVE_CARD, EFFECT.DISCARD_FROM_HAND, EFFECT.CHANGE_MANA, EFFECT.APPLY_STATUS]
const SIDES = ['own', 'enemy']
export const MAX_VALUE = 127

export const ORIGINAL_COLUMNS = [
  'turn', 'mana', 'maxMana', 'powerUsed', 'attackers', 'faceDamage', 'faceLethal', 'playable', 'affordableMax', 'coinUnlocks',
  ...SIDES.flatMap(side => ['health', 'hand', 'deck', 'units', 'attack', 'unitHealth', 'taunts', 'shields', 'project', 'protection'].map(k => side + '.' + k)),
  ...ACTIONS.map(type => 'action.' + type),
  'cost', 'manaLeft', 'onCurve', 'attack', 'health', 'ongoing', 'hasPlay', 'hasDeath', 'token', 'discount', 'temporary', 'discardReward',
  ...TAGS.map(tag => 'tag.' + tag), ...EFFECTS.map(effect => 'effect.' + effect),
  'damage', 'heal', 'buffAttack', 'buffHealth',
  'position', 'preferred', 'adjacent', 'facingAttack', 'facingHealth', 'facing', 'adjacentAttack',
  'hero', 'lethal', 'targetAttack', 'targetHealth', 'targetMissing', 'targetShield', 'targetTaunt',
  'targetOngoing', 'targetConcealed', 'kill', 'survive', 'cleanKill', 'trade', 'overkill',
  'friendlyTargets', 'enemyTargets', 'choices', 'chosenCost', 'chosenAttack', 'chosenHealth', 'chosenDiscardReward',
  'chosenTemporary', 'chosenToken', 'chosenOngoing', 'chosenOptions', 'chosenFromHand', 'chosenFromGrave',
]

const EFFECT_POLICY_COLUMNS = [...ORIGINAL_COLUMNS, ...EFFECT_COLUMNS]
const RESOURCE_COLUMNS = [...EFFECT_POLICY_COLUMNS, ...MANA_COLUMNS]
const ENTRY_POLICY_COLUMNS = [...RESOURCE_COLUMNS, ...ENTRY_COLUMNS]
export const POLICY_COLUMNS = [...ENTRY_POLICY_COLUMNS, ...OUTCOME_COLUMNS]

export function policyColumns(version: number) {
  if (version === ORIGINAL_VERSION) return ORIGINAL_COLUMNS
  if (version === OUTCOME_VERSION || version === COUNT_VERSION) return POLICY_COLUMNS
  if (version === ENTRY_VERSION) return ENTRY_POLICY_COLUMNS
  if (version === MANA_VERSION || version === TARGET_BRANCH_VERSION) return RESOURCE_COLUMNS
  if (version === STATIC_VERSION || CONTEXT_VERSIONS.includes(version)) return EFFECT_POLICY_COLUMNS

  throw new Error('Invalid policy version')
}

function boardValues(view: BattleState, side: PlayerIndex) {
  const player = view.players[side]
  const units = player.board.filter((unit): unit is BattleUnit => !!unit)

  return [player.health, player.hand.length, player.deck.length, units.length,
    units.reduce((n, u) => n + u.attack, 0), units.reduce((n, u) => n + u.health, 0),
    units.filter(hasActiveTaunt).length, units.filter(u => u.tags.includes(TAG.SHIELD)).length,
    Number(!!player.project), Number(heroCanPreventDamage(view, side))]
}

// All identifiers are lookup keys only. Neither card IDs nor future simulation results enter the vector.
export function encodeCandidates(state: BattleState, owner: PlayerIndex, candidates: Candidate[], version = POLICY_VERSION,
  selections?: SelectionWriter) {
  return encodeView(planningPosition(state, owner).view, owner, candidates, version, selections)
}

export function encodeView(view: BattleState, owner: PlayerIndex, candidates: Candidate[], version = POLICY_VERSION,
  selections?: SelectionWriter) {
  const width = policyColumns(version).length
  const other = opponent(owner)
  const own = view.players[owner]
  const enemy = view.players[other]
  const cards = battleCards(view)
  const hand = new Map(own.hand.map(entry => {
    const card = cards.get(entry.cardId)!

    return [entry.instanceId, { entry, card, cost: effectiveCardCost(entry, card, view, owner) }]
  }))
  const attackers = new Set<number>()
  const ready = { ids: new Set<number>(), damage: 0 }
  const auras = new Map<number, ReturnType<typeof selfAura>>()
  const playable = new Set<number>()
  let faceDamage = 0
  let maxCost = 0

  for (const { action } of candidates) {
    if (action.type === BATTLE_ACTION.ATTACK) {
      attackers.add(action.attackerId)
      if (action.target === HERO_TARGET) {
        faceDamage += own.board.find(u => u?.instanceId === action.attackerId)!.attack
        ready.ids.add(action.attackerId)
      }
    }
    if (BATTLE_FIELD.INSTANCE_ID in action) {
      playable.add(action.instanceId)
      maxCost = Math.max(maxCost, hand.get(action.instanceId)!.cost)
    }
  }

  ready.damage = faceDamage
  const common = [view.turn, own.mana, own.maxMana, Number(own.powerUsed), attackers.size, faceDamage,
    Number(faceDamage >= enemy.health), playable.size, maxCost, Number([...hand.values()].some(h => h.cost === own.mana + 1)),
    ...boardValues(view, owner), ...boardValues(view, other)]
  const rows = new Int8Array(width * candidates.length)
  let offset = 0

  for (const [i, { action, displays }] of candidates.entries()) {
    const held = BATTLE_FIELD.INSTANCE_ID in action ? hand.get(action.instanceId) : undefined
    const strike = action.type === BATTLE_ACTION.ATTACK ? action : undefined
    const attacker = strike && own.board.find(u => u?.instanceId === strike.attackerId)
    const power = action.type === BATTLE_ACTION.POWER ? findHero(own.heroId)?.power : undefined
    const sourceId = action.type === BATTLE_ACTION.PLACE_SUMMON ? view.pendingSummon?.cardId : attacker?.cardId
    const card = held?.card ?? (sourceId ? cards.get(sourceId) : undefined)
    const flags = card && cardFeatures(card)
    const bonus = cardStatBonus(held?.entry)
    const cost = held?.cost ?? power?.cost ?? 0
    let aura: ReturnType<typeof selfAura> | undefined
    if (version >= AURA_VERSION && action.type === BATTLE_ACTION.SUMMON && card?.auras?.length) {
      aura = auras.get(action.instanceId) ?? selfAura(view, owner, card)
      auras.set(action.instanceId, aura)
    }
    const attack = attacker?.attack ?? ((card?.attack ?? 0) + (bonus?.attack ?? 0) + (aura?.attack ?? 0))
    const health = attacker?.health ?? ((card?.health ?? 0) + (bonus?.health ?? 0) + (aura?.health ?? 0))
    const tags = attacker?.tags ?? card?.tags
    const effects = power?.effects ?? card?.effects ?? []
    const face = strike?.target === HERO_TARGET
    let target = strike ? resolveAttackDefender(enemy.board, strike.attackerId, strike.target) : undefined
    if (target) selections?.add(i, ROLE.ENEMY, cards.get(target.cardId), target)
    let friendly = 0, hostile = 0, count = 0, chosenCost = 0, chosenAttack = 0, chosenHealth = 0
    let reward = 0, temporary = 0, tokens = 0, engines = 0, options = 0, fromHand = 0, fromGrave = 0

    function selected(c: CardDefinition, price = c.cost) {
      const f = cardFeatures(c)

      count++
      chosenCost += price
      chosenAttack += c.attack ?? 0
      chosenHealth += c.health ?? 0
      reward += Number(f.discardReward)
      tokens += Number(f.token)
      engines += Number(f.ongoing)
    }

    if (BATTLE_FIELD.CHOICES in action && action.choices) {
      for (const [key, value] of Object.entries(action.choices)) {
        const display = displays?.get(key)
        const offerId = offeredId(display, value)
        if (offerId) {
          const offered = cards.get(offerId)
          selections?.add(i, ROLE.OFFER, offered)
          if (offered) selected(offered)
          continue
        }
        if (display?.kind === CHOICE_KIND.OPTION) {
          options++
          continue
        }
        if (typeof value !== 'number') continue
        const ally = own.board.find(u => u?.instanceId === value)
        const foe = enemy.board.find(u => u?.instanceId === value)
        if (ally || foe) {
          const unit = ally ?? foe!
          selections?.add(i, ally ? ROLE.ALLY : ROLE.ENEMY, cards.get(unit.cardId), unit)
          target ??= ally ?? foe
          friendly += Number(!!ally)
          hostile += Number(!!foe)
          count++
          chosenAttack += (ally ?? foe)!.attack
          chosenHealth += (ally ?? foe)!.health
          continue
        }
        const h = hand.get(value)
        if (h) {
          selections?.add(i, ROLE.HAND, h.card, h.entry, h.cost)
          fromHand++
          selected(h.card, h.cost)
          temporary += Number(!!h.entry.discardAtTurnEnd)
          continue
        }
        const grave = own.graveyard.find(e => e.instanceId === value)
        const entry = grave ?? own.exile.find(e => e.instanceId === value)
        if (entry) {
          selections?.add(i, grave ? ROLE.GRAVE : ROLE.EXILE, cards.get(entry.cardId), entry)
          fromGrave += Number(!!grave)
          selected(cards.get(entry.cardId)!)
        }
      }
    }
    const slot = BATTLE_FIELD.SLOT in action ? action.slot : undefined
    const side = view.pendingSummon?.boardOwner ?? owner
    const board = view.players[side].board
    const adjacent = slot === undefined ? [] : [board[slot - 1], board[slot + 1]].filter((u): u is BattleUnit => !!u)
    const facing = slot === undefined ? undefined : unitAtSlot(view.players[opponent(side)].board, slot)
    const shield = !!target?.tags.includes(TAG.SHIELD)
    const kill = !!(strike && target && !shield && target.health <= attack)
    const survive = !!(attacker && target && (attacker.tags.includes(TAG.SHIELD) || attacker.tags.includes(TAG.OVERWHELM) || target.attack < health))
    const targetHealth = face ? enemy.health : target?.health ?? 0
    const damage = effects.find(e => e.type === EFFECT.DAMAGE)?.amount ?? 0
    const buff = effects.find(e => e.type === EFFECT.BUFF)
    const values = [
      ...common, ...ACTIONS.map(type => type === action.type),
      cost, own.mana - cost, cost === own.mana && cost > 0, attack, health, flags?.ongoing,
      effects.some(e => e.trigger === TRIGGER.PLAY || e.trigger === TRIGGER.ENTER), effects.some(e => e.trigger === TRIGGER.DEATH),
      flags?.token, held ? held.card.cost - cost : 0, held?.entry.discardAtTurnEnd, flags?.discardReward,
      ...TAGS.map(tag => tags?.includes(tag) || aura?.tags.includes(tag)), ...EFFECTS.map(type => effects.some(e => e.type === type)),
      damage, effects.find(e => e.type === EFFECT.HEAL)?.amount, buff?.attack, buff?.health,
      slot === undefined ? 0 : side === 0 ? slot + 1 : board.length - slot,
      slot !== undefined && card && designatedSlot(view, side, card.id) === slot, adjacent.length,
      facing?.attack, facing?.health, !!facing, adjacent.reduce((n, u) => n + u.attack, 0),
      face, face && attack >= enemy.health && !heroCanPreventDamage(view, other), target?.attack, targetHealth,
      target && target.maxHealth - target.health, shield, target && hasActiveTaunt(target),
      target && cardFeatures(cards.get(target.cardId)!).ongoing, target?.concealedCost !== undefined,
      kill, survive, kill && survive, kill && !survive, strike ? Math.max(0, attack - targetHealth) : 0,
      friendly, hostile, count, chosenCost, chosenAttack, chosenHealth, reward, temporary, tokens, engines, options, fromHand, fromGrave,
    ]
    const outcomes = version >= OUTCOME_VERSION ? choiceOutcomes(view, owner, action, cost, !!held) : undefined
    if (version !== ORIGINAL_VERSION) values.push(...effectSignals(view, owner, action, held?.entry, cost, {
      dynamic: version >= DYNAMIC_VERSION, extended: version >= AURA_VERSION,
      ready: version >= TURN_DAMAGE_VERSION ? ready : undefined, resources: version >= MANA_VERSION,
      branches: version >= TARGET_BRANCH_VERSION, outcomes,
    }))
    if (version >= ENTRY_VERSION) {
      values.push(...(action.type === BATTLE_ACTION.SUMMON && held
        ? entryOptions(view, owner, held.entry, held.card, action.slot, cost) : NO_ENTRY))
    }
    if (outcomes) values.push(...outcomes.signals())
    if (values.length !== width) throw new Error('Policy feature width mismatch')
    for (const value of values) {
      const n = Number(value ?? 0)
      if (!Number.isFinite(n)) throw new Error('Non-finite policy feature')
      rows[offset++] = Math.max(-MAX_VALUE, Math.min(MAX_VALUE, Math.round(n)))
    }
  }

  return rows
}

export function offeredId(display: ChoiceDisplay | undefined, value: number | string) {
  if (display?.multiple) return

  return display?.cardId ?? (display?.kind === CHOICE_KIND.CARD && typeof value === 'string' ? value : undefined)
}
