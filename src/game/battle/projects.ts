import { BATTLE_EVENT, RESOLUTION_STEP } from '../../constants/battle/events.ts'
import { PLAYER_INDICES } from '../../constants/battle/rules.ts'
import { activateAbilities, deactivateAbilities } from './hooks.ts'
import { MECHANICS, STATUS } from '../../constants/battle/mechanics.ts'
import { TRIGGER } from '../../constants/cards/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { statValue } from './resolution/conditions.ts'
import { cardSubject, recordBattleEvent } from './history.ts'
import type { BattleCard, BattleState, PlayerIndex } from './types.ts'

export function startProject(state: BattleState, owner: PlayerIndex, entry: BattleCard) {
  const player = state.players[owner]
  const rule = cardsById.get(entry.cardId)!.project!
  const baseline = rule.retroactive ? 0 : statValue(player, rule.stat, rule.cardId)

  if (player.project) deactivateAbilities(state, player.project.instanceId)
  player.project = { ...entry, baseline, progress: 0, completed: false }
  activateAbilities(state, owner, player.board.length, entry)
}

export function refreshProjects(state: BattleState) {
  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    const project = player.project

    if (!project || project.completed) continue

    const rule = cardsById.get(project.cardId)!.project!
    let value = statValue(player, rule.stat, rule.cardId)

    if (rule.engineerHeartProject) {
      const members = project.members?.length ?? 0

      value = (player.statuses[STATUS.TECHNOLOGY]?.stacks ?? 0) >= MECHANICS.FORMATION_TECHNOLOGY ? members : Math.min(members, rule.goal - 1)
    }

    const progress = Math.max(0, Math.min(rule.goal, value - project.baseline))

    if (progress > project.progress) recordBattleEvent(state, owner, { kind: BATTLE_EVENT.PROJECT_PROGRESS }, { source: cardSubject(owner, project) })
    project.progress = progress
    if (project.progress < rule.goal) continue

    project.completed = true
    recordBattleEvent(state, owner, { kind: BATTLE_EVENT.PROJECT_COMPLETE }, { source: cardSubject(owner, project) })
    state.events.push({ kind: RESOLUTION_STEP.TRIGGER, trigger: TRIGGER.PROJECT, owner, source: project })
  }
}
