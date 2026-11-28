import { BATTLE_RULES } from '../../constants/battle.ts'
import { STAT } from '../../constants/battleStats.ts'
import { TRIGGER } from '../../constants/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { heroes } from '../../data/heroes/index.ts'
import { refreshAuras } from './auras.ts'
import { placeUnit } from './board.ts'
import { effectiveCardCost } from './cardCost.ts'
import { addStat } from './conditions.ts'
import { queueTrigger } from './events.ts'
import { boardUnit } from './effects/targets.ts'
import { refreshProjects, startProject } from './projects.ts'
import { plannedTargets, recordBattleEvent } from './history.ts'
import type { BattleCard, BattleState, EffectSelections, PlayerIndex } from './types.ts'
import { detach } from './zones.ts'
import { planSteps } from './planSteps.ts'

export function playEntry(state: BattleState, owner: PlayerIndex, source: BattleCard, choices: EffectSelections = {}, slot?: number, options: EffectSelections[] = []) {
  const player = state.players[owner]
  const card = cardsById.get(source.cardId)!
  const handIndex = player.hand.findIndex(entry => entry.instanceId === source.instanceId)
  const trigger = { kind: 'trigger', owner, source, trigger: TRIGGER.PLAY } as const
  const awaitingCard = options.some(option => Object.keys(option).length > 0)
  const steps = awaitingCard ? [] : planSteps(state, trigger, choices)
  const cost = effectiveCardCost(source, card, state, owner)

  const hostId = card.type === 'equipment' ? choices[card.equip?.targetKey ?? 'host'] : undefined
  const historyIndex = state.history.length

  recordBattleEvent(state, owner, { kind: 'play', cardId: card.id }, plannedTargets(state, owner, steps, hostId))
  player.mana -= cost
  player.hand.splice(handIndex, 1)
  delete source.nextUseCostReduction
  delete source.nextUseMinimumCost

  if (card.type === 'unit' && slot !== undefined) {
    placeUnit(state, owner, slot, source)
    addStat(player, STAT.UNITS_PLAYED)
    queueTrigger(state, owner, source, TRIGGER.ENTER)
  } else if (card.type === 'spell') {
    player.graveyard.push(source)
    addStat(player, STAT.SPELLS)
    addStat(player, STAT.TURN_SPELLS)
    addStat(player, STAT.SPELL_MANA, cost)
  } else if (card.type === 'project') {
    startProject(state, owner, source)
  } else if (card.type === 'equipment') {
    const host = boardUnit(state, choices[card.equip?.targetKey ?? 'host'])!

    host.equipment ??= []
    while (host.equipment.length >= BATTLE_RULES.equipmentLimit) detach(state, owner, host, host.equipment[0])
    host.equipment.push(source)

    const attached = cardsById.get(host.cardId)!.equipmentAttachedBuff
    if (attached && (!attached.once || !host.equipmentBonusUsed)) {
      host.attack += attached.attack ?? 0
      host.health += attached.health ?? 0
      host.maxHealth += attached.health ?? 0
      host.equipmentBonusUsed = true
    }
    queueTrigger(state, owner, source, TRIGGER.EQUIP, { hostId: host.instanceId })
  } else throw new Error(`Invalid play for '${card.id}'`)

  if (card.tags.includes('association')) addStat(player, STAT.ASSOCIATION)
  if (card.tags.includes('undying-ember')) {
    addStat(player, STAT.EMBERS)
    addStat(player, STAT.TURN_EMBERS)
  }
  if (card.id === 'neutral-clue-record') {
    addStat(player, STAT.CLUES)
    addStat(player, STAT.TURN_CLUES)
  }
  refreshAuras(state)
  refreshProjects(state)
  state.actionSteps.unshift(...steps, { kind: 'deaths' })
  if (awaitingCard) {
    state.pendingChoice = { owner, step: trigger, options, committedPlay: { choices, historyIndex } }
  }
}

export function activateHeroPower(state: BattleState, owner: PlayerIndex, choices: EffectSelections) {
  const player = state.players[owner]
  const hero = heroes.find(hero => hero.id === player.heroId)!
  const source = { instanceId: -1 - owner, cardId: hero.id }
  const steps = planSteps(state, { kind: 'trigger', owner, source, trigger: TRIGGER.PLAY, effects: hero.power.effects }, choices)

  recordBattleEvent(state, owner, { kind: 'power', heroId: hero.id }, plannedTargets(state, owner, steps))
  player.mana -= hero.power.cost
  player.powerUsed = true
  addStat(player, STAT.HERO_POWERS)
  state.actionSteps.push(...steps)
}
