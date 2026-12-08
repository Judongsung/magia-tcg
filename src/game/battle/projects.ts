import { BATTLE_EVENT, RESOLUTION_STEP } from '../../constants/battle/events.ts'
import { PLAYER_INDICES } from '../../constants/battle/rules.ts'
import { activateAbilities, deactivateAbilities } from './hooks.ts'
import { MECHANICS, STATUS } from '../../constants/battle/mechanics.ts'
import { TRIGGER } from '../../constants/cards/effects.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { battleCards } from './cardCatalog.ts'
import { statValue } from './resolution/conditions.ts'
import { effectOwner } from './players.ts'
import type { ProjectRule } from '../cards/definition.ts'
import { cardSubject, recordBattleEvent } from './history.ts'
import type { BattleCard, BattleState, PlayerIndex } from './types.ts'

export function projectStatValue(state: BattleState, owner: PlayerIndex, rule: ProjectRule) {
  return statValue(state.players[effectOwner(owner, rule.statSide)], rule.stat, rule.cardId)
}

export function startProject(state: BattleState, owner: PlayerIndex, entry: BattleCard) {
  const player = state.players[owner]
  const rule = battleCards(state).get(entry.cardId)!.project!
  const baseline = rule.retroactive ? 0 : projectStatValue(state, owner, rule)

  if (player.project) deactivateAbilities(state, player.project.instanceId)
  player.project = { ...entry, baseline, progress: 0, completed: false }
  activateAbilities(state, owner, player.board.length, entry)
}

export function advanceProject(state: BattleState, owner: PlayerIndex, instanceId: number, nextProjectId: string) {
  const current = state.players[owner].project

  if (!current?.completed || current.instanceId !== instanceId) return

  const next = battleCards(state).get(nextProjectId)

  if (next?.type !== CARD_TYPES.PROJECT || !next.project) {
    throw new Error(`Invalid next project '${nextProjectId}' on '${current.cardId}'`)
  }

  startProject(state, owner, { cardId: nextProjectId, instanceId: state.nextInstanceId++ })
}

export function refreshProjects(state: BattleState) {
  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    const project = player.project

    if (!project || project.completed) continue

    const rule = battleCards(state).get(project.cardId)!.project!
    let value = projectStatValue(state, owner, rule)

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
    if (rule.nextProjectId !== undefined) {
      state.events.push({ kind: RESOLUTION_STEP.ADVANCE_PROJECT, owner, instanceId: project.instanceId, nextProjectId: rule.nextProjectId })
    }
  }
}
