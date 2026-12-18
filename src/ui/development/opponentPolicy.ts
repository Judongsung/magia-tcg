import type { Model } from '../../../scripts/ai-training/model.ts'
import { SEARCH_POLICY } from '../../constants/battle/ai.ts'
import { chooseDefaultAction } from '../../game/ai/gameplay.ts'

const AI_QUERY_KEY = 'ai'

// An optional local checkpoint selects the test opponent for this page only.
export async function loadOpponentPolicy(): Promise<typeof chooseDefaultAction> {
  const [loadModel] = Object.values(import.meta.glob<Model>('/temp/ai-policy/opponent.json', { import: 'default' }))
  if (!loadModel || new URLSearchParams(window.location.search).get(AI_QUERY_KEY) === SEARCH_POLICY.BEAM) {
    return chooseDefaultAction
  }

  const [{ policyStrategy }, model] = await Promise.all([
    import('../../../scripts/ai-training/policy/strategy.ts'),
    loadModel(),
  ])

  return policyStrategy(model)
}
