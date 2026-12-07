import { applyStatBuff, refreshAuras } from '../board/auras.ts'
import { collectDeaths, markUnitForDeath } from '../combat/deaths.ts'
import { boardUnit, unitTargets } from './targets.ts'
import type { EffectHandler } from './types.ts'

export const sacrificeUnit: EffectHandler = {
  apply(context) {
    const { state, owner, source, effect, path } = context
    const trackDeaths = effect.gainSacrificedStats || effect.effects?.length
    const marked = []

    for (const unit of unitTargets(context)) {
      const { attack, health, instanceId } = unit

      if (markUnitForDeath(unit) && trackDeaths) marked.push({ attack, health, instanceId })
    }
    if (!marked.length) return

    // Lethal protection can keep a marked unit on the board.
    collectDeaths(state)
    const sacrificed = marked.filter(unit => !boardUnit(state, unit.instanceId))

    if (!sacrificed.length) return

    const recipient = effect.gainSacrificedStats ? boardUnit(state, source.instanceId) : undefined

    if (recipient) {
      const attack = sacrificed.reduce((sum, unit) => sum + unit.attack, 0)
      const health = sacrificed.reduce((sum, unit) => sum + unit.health, 0)

      applyStatBuff(state, owner, recipient, attack, health)
      refreshAuras(state)
    }
    if (effect.effects?.length) return { effects: effect.effects, path, selectTargets: true }
  },
}
