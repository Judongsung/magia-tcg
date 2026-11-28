import { MECHANICS } from '../../constants/battleMechanics.ts'
import { TRIGGER } from '../../constants/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { statValue } from './conditions.ts'
import { cardSubject, recordBattleEvent } from './history.ts'
import type { BattleCard, BattleState, PlayerIndex } from './types.ts'

export function startProject(state: BattleState, owner: PlayerIndex, entry: BattleCard) {
  const player = state.players[owner]
  const rule = cardsById.get(entry.cardId)!.project!
  const baseline = rule.retroactive ? 0 : statValue(player, rule.stat, rule.cardId)

  player.project = { ...entry, baseline, progress: 0, completed: false }
}

export function refreshProjects(state: BattleState) {
  for (const owner of [0, 1] as const) {
    const player = state.players[owner]
    const project = player.project

    if (!project || project.completed) continue

    const rule = cardsById.get(project.cardId)!.project!
    let value = statValue(player, rule.stat, rule.cardId)

    if (rule.engineerHeartProject) {
      const members = project.members?.length ?? 0

      value = (player.statuses.technologyProgress?.stacks ?? 0) >= MECHANICS.formationTechnology ? members : Math.min(members, rule.goal - 1)
    }
    const progress = Math.max(0, Math.min(rule.goal, value - project.baseline))

    if (progress > project.progress) recordBattleEvent(state, owner, { kind: 'projectProgress' }, { source: cardSubject(owner, project) })
    project.progress = progress
    if (project.progress < rule.goal) continue

    project.completed = true
    recordBattleEvent(state, owner, { kind: 'projectComplete' }, { source: cardSubject(owner, project) })
    state.events.push({ kind: 'trigger', trigger: TRIGGER.PROJECT, owner, source: project })
  }
}
