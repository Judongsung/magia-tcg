import { heroPowerInstanceId } from '../players.ts'
import { initialConcealment } from '../board/concealment.ts'
import { activateAbilities, publishBoardEvent } from '../hooks.ts'
import { RESOLUTION_STEP, BATTLE_EVENT } from '../../../constants/battle/events.ts'
import { CARD_TYPES, CARD_TAG } from '../../../constants/cards/definition.ts'
import { BATTLE_END_REASON, BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { TRIGGER, EQUIPMENT_HOST_KEY } from '../../../constants/cards/effects.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { findHero } from '../../../data/heroes/index.ts'
import { applyStatBuff, refreshAuras } from '../board/auras.ts'
import { placeUnit } from '../board/board.ts'
import { effectiveCardCost } from '../cardCost.ts'
import { addStat } from './conditions.ts'
import { queueTrigger } from './events.ts'
import { boardUnit } from '../effects/targets.ts'
import { refreshProjects, startProject } from '../projects.ts'
import { plannedTargets, recordBattleEvent } from '../history.ts'
import type { BattleCard, BattleState, EffectSelections, PlayerIndex, ResolutionStep } from '../types.ts'
import { detach } from '../board/zones.ts'
import { planSteps } from './planSteps.ts'
import { nextChoices, type ChoicePlan } from './choicePlan.ts'
import { isVictorySpell } from '../spellObjective.ts'

const CLUE_RECORD_ID = 'neutral-clue-record'

export function playEntry(state: BattleState, owner: PlayerIndex, source: BattleCard, choices: EffectSelections = {}, slot?: number, options: ChoicePlan = null) {
  const player = state.players[owner]
  const card = cardsById.get(source.cardId)!
  const handIndex = player.hand.findIndex(entry => entry.instanceId === source.instanceId)
  const trigger = { kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger: TRIGGER.PLAY } as const
  const awaitingCard = options !== null && nextChoices(options).options.length > 0
  const steps = awaitingCard ? [] : planSteps(state, trigger, choices)
  const cost = effectiveCardCost(source, card, state, owner)

  const hostId = card.type === CARD_TYPES.EQUIPMENT ? choices[card.equip?.targetKey ?? EQUIPMENT_HOST_KEY] : undefined
  const historyIndex = state.history.length

  recordBattleEvent(state, owner, { kind: BATTLE_EVENT.PLAY, cardId: card.id }, {
    ...plannedTargets(state, owner, steps, hostId), ...initialConcealment(card),
  })
  player.mana -= cost
  player.hand.splice(handIndex, 1)
  delete source.nextUseCostReduction
  delete source.nextUseMinimumCost

  if (card.type === CARD_TYPES.UNIT && slot !== undefined) {
    placeUnit(state, owner, slot, source)
    addStat(player, STAT.UNITS_PLAYED)
    queueTrigger(state, owner, source, TRIGGER.ENTER)
  } else if (card.type === CARD_TYPES.SPELL) {
    player.graveyard.push(source)
    addStat(player, STAT.SPELLS)
    addStat(player, STAT.TURN_SPELLS)
    addStat(player, STAT.SPELL_MANA, cost)

    publishBoardEvent(state, owner, TRIGGER.FRIENDLY_SPELL_PLAYED)
  } else if (card.type === CARD_TYPES.PROJECT) {
    startProject(state, owner, source)
  } else if (card.type === CARD_TYPES.EQUIPMENT) {
    const host = boardUnit(state, choices[card.equip?.targetKey ?? EQUIPMENT_HOST_KEY])!

    host.equipment ??= []
    while (host.equipment.length >= BATTLE_RULES.EQUIPMENT_LIMIT) detach(state, owner, host, host.equipment[0])
    host.equipment.push(source)
    activateAbilities(state, owner, player.board.indexOf(host), source)

    const attached = cardsById.get(host.cardId)!.equipmentAttachedBuff

    if (attached && (!attached.once || !host.equipmentBonusUsed)) {
      applyStatBuff(state, owner, host, attached.attack ?? 0, attached.health ?? 0)
      host.equipmentBonusUsed = true
    }
    queueTrigger(state, owner, source, TRIGGER.EQUIP, { hostId: host.instanceId })
  } else throw new Error(`Invalid play for '${card.id}'`)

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
  const resolution: ResolutionStep[] = [...steps, { kind: RESOLUTION_STEP.DEATHS }]

  if (card.type === CARD_TYPES.SPELL && isVictorySpell(state, owner, card.id)) {
    resolution.push({ kind: RESOLUTION_STEP.VICTORY_REQUEST, owner, cardId: card.id, reason: BATTLE_END_REASON.VICTORY_SPELL })
  }
  state.actionSteps.unshift(...resolution)
  if (awaitingCard) {
    state.pendingChoice = { owner, step: trigger, options, committedPlay: { choices, historyIndex } }
  }
}

export function activateHeroPower(state: BattleState, owner: PlayerIndex, choices: EffectSelections) {
  const player = state.players[owner]
  const hero = findHero(player.heroId)!
  const source = { instanceId: heroPowerInstanceId(owner), cardId: hero.id }
  const steps = planSteps(state, { kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger: TRIGGER.PLAY, effects: hero.power.effects }, choices)

  recordBattleEvent(state, owner, { kind: BATTLE_EVENT.POWER, heroId: hero.id }, plannedTargets(state, owner, steps))
  player.mana -= hero.power.cost
  player.powerUsed = true
  addStat(player, STAT.HERO_POWERS)
  state.actionSteps.push(...steps)
}
