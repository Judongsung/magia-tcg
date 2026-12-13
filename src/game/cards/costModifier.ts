import { STAT } from '../../constants/battle/stats.ts'
import type { StatCostModifier } from './definition.ts'

export function validStatCostModifier(value: unknown): value is StatCostModifier {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false

  const modifier = value as Partial<StatCostModifier>

  return Object.values(STAT).some(stat => stat === modifier.stat)
    && Number.isSafeInteger(modifier.multiplier) && modifier.multiplier !== 0
}
