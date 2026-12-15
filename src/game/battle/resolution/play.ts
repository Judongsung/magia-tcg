import { effectSource } from '../board/statModifiers.ts'
import { boardUnit } from '../board/positions.ts'
import { heroPowerInstanceId } from '../players.ts'
import { initialConcealment } from '../board/concealment.ts'
import { activateAbilities, publishCardPlayed } from '../hooks.ts'
import { RESOLUTION_STEP, BATTLE_EVENT } from '../../../constants/battle/events.ts'
import { CARD_TYPES, CARD_TAG } from '../../../constants/cards/definition.ts'
import { BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { TRIGGER, EQUIPMENT_HOST_KEY } from '../../../constants/cards/effects.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { findHero } from '../../heroes/registry.ts'
import { applyStatBuff, refreshAuras } from '../board/auras.ts'
import { placeUnit } from '../board/board.ts'
import { effectiveCardCost } from '../cards/cardCost.ts'
import { addStat } from './conditions.ts'
import { queueTrigger } from './events.ts'
import { refreshProjects, startProject } from '../projects/projects.ts'
import { recordEffectTargets, recordBattleEvent } from '../history.ts'
import type { BattleCard, BattleState, EffectSelections, PlayerIndex } from '../types.ts'
import { clearHandEffects, detach } from '../board/zones.ts'
import { planSteps } from './planSteps.ts'
import { prepareUnitPlay } from './unitPlay.ts'
import { nextChoices, type ChoicePlan } from './choicePlan.ts'
import { automaticSelection } from './autoChoice.ts'
import { planCardPlay, supportsCard } from './effectPlan.ts'

const CLUE_RECORD_ID = 'neutral-clue-record'

export function playAutomaticSpell(state: BattleState, owner: PlayerIndex, instanceId: number) {
  if (state.active !== owner) return

  const player = state.players[owner]
  const entry = player.hand.find(card => card.instanceId === instanceId)
  const card = entry && battleCards(state).get(entry.cardId)

  if (!entry || card?.type !== CARD_TYPES.SPELL || effectiveCardCost(entry, card, state, owner) > player.mana) return
  if (!supportsCard(card)) return

  const { plans } = planCardPlay(state, owner, card, entry.instanceId, true)

  if (!plans) return
  playEntry(state, owner, entry, automaticSelection(state, plans))
}

const EQUIPMENT_BONUS_PATH = 'equipmentAttachedBuff'

export function playEntry(state: BattleState, owner: PlayerIndex, source: BattleCard, choices: EffectSelections = {}, slot?: number, options: ChoicePlan = null) {
  const player = state.players[owner]
  const card = battleCards(state).get(source.cardId)!
  const handIndex = player.hand.findIndex(entry => entry.instanceId === source.instanceId)
  const awaitingCard = options !== null && nextChoices(options).options.length > 0
  const effects = card.type === CARD_TYPES.UNIT ? prepareUnitPlay(state, owner, card.effects) : undefined
  const trigger = { kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger: TRIGGER.PLAY, effects } as const
  const historyIndex = state.history.length
  const steps = awaitingCard ? [] : planSteps(state, trigger, choices, historyIndex)
  const cost = effectiveCardCost(source, card, state, owner)
  const hostId = card.type === CARD_TYPES.EQUIPMENT ? choices[card.equip?.targetKey ?? EQUIPMENT_HOST_KEY] : undefined

  recordBattleEvent(state, owner, { kind: BATTLE_EVENT.PLAY, cardId: card.id }, initialConcealment(card))
  if (hostId !== undefined) recordEffectTargets(state, historyIndex, [hostId])

  player.mana -= cost
  player.hand.splice(handIndex, 1)
  clearHandEffects(source)
  delete source.nextUseCostReduction
  delete source.nextUseMinimumCost

  if (card.type === CARD_TYPES.UNIT && slot !== undefined) {
    placeUnit(state, owner, slot, source)
    addStat(player, STAT.UNITS_PLAYED)
  } else if (card.type === CARD_TYPES.SPELL) {
    player.graveyard.push(source)
    addStat(player, STAT.SPELLS)
    addStat(player, STAT.TURN_SPELLS)
    addStat(player, STAT.SPELL_MANA, cost)
  } else if (card.type === CARD_TYPES.PROJECT) {
    startProject(state, owner, source)
  } else if (card.type === CARD_TYPES.EQUIPMENT) {
    const host = boardUnit(state, choices[card.equip?.targetKey ?? EQUIPMENT_HOST_KEY])!

    host.equipment ??= []
    while (host.equipment.length >= BATTLE_RULES.EQUIPMENT_LIMIT) detach(state, owner, host, host.equipment[0])
    host.equipment.push(source)
    activateAbilities(state, owner, player.board.indexOf(host), source)

    const attached = battleCards(state).get(host.cardId)!.equipmentAttachedBuff

    if (attached && (!attached.once || !host.equipmentBonusUsed)) {
      applyStatBuff(state, owner, host, attached.attack ?? 0, attached.health ?? 0, undefined,
        effectSource(owner, host, EQUIPMENT_BONUS_PATH))
      host.equipmentBonusUsed = true
    }
  } else throw new Error(`Invalid play for '${card.id}'`)

  publishCardPlayed(state, owner, source)
  if (card.type === CARD_TYPES.UNIT) queueTrigger(state, owner, source, TRIGGER.ENTER)
  if (card.type === CARD_TYPES.EQUIPMENT) queueTrigger(state, owner, source, TRIGGER.EQUIP, { hostId: Number(hostId) })

  if (card.tags.includes(CARD_TAG.ASSOCIATION)) addStat(player, STAT.ASSOCIATION)
  if (card.tags.includes(CARD_TAG.UNIDENTIFIED)) addStat(player, STAT.UNIDENTIFIED_PLAYED)
  if (card.tags.includes(CARD_TAG.UNDYING_EMBER)) {
    addStat(player, STAT.EMBERS)
    addStat(player, STAT.TURN_EMBERS)
  }
  if (card.id === CLUE_RECORD_ID) {
    addStat(player, STAT.CLUES)
    addStat(player, STAT.TURN_CLUES)
  }
  refreshAuras(state)
  refreshProjects(state)
  state.actionSteps.unshift(...steps, { kind: RESOLUTION_STEP.DEATHS })
  if (awaitingCard) {
    state.pendingChoice = { owner, step: trigger, options, committedPlay: { choices, historyIndex } }
  }
}

export function activateHeroPower(state: BattleState, owner: PlayerIndex, choices: EffectSelections) {
  const player = state.players[owner]
  const hero = findHero(player.heroId)!
  const source = { instanceId: heroPowerInstanceId(owner), cardId: hero.id }
  const steps = planSteps(state, { kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger: TRIGGER.PLAY, effects: hero.power.effects }, choices, state.history.length)

  recordBattleEvent(state, owner, { kind: BATTLE_EVENT.POWER, heroId: hero.id })
  player.mana -= hero.power.cost
  player.powerUsed = true
  addStat(player, STAT.HERO_POWERS)
  state.actionSteps.push(...steps)
}
