import type { Model } from '../../../scripts/ai-training/model.ts'
import baselineUrl from '../../../scripts/ai-training/baseline/e10.json.gz?url'
import { PolicyDefinitionMismatch } from '../../../scripts/ai-training/policy/definitions.ts'
import { SEARCH_POLICY } from '../../constants/battle/ai.ts'
import { chooseDefaultAction } from '../../game/ai/gameplay.ts'

const AI_QUERY_KEY = 'ai'
const LOCAL_POLICY = 'local'

async function loadBaseline(): Promise<Model> {
  const response = await fetch(baselineUrl)
  if (!response.ok) throw new Error('E10 checkpoint request failed: ' + response.status)

  // Vite serves the .json.gz asset with Content-Encoding: gzip.
  return response.json()
}

export async function loadOpponentPolicy(): Promise<typeof chooseDefaultAction> {
  const selection = new URLSearchParams(window.location.search).get(AI_QUERY_KEY)
  if (selection === SEARCH_POLICY.BEAM) return chooseDefaultAction

  const [local] = Object.values(import.meta.glob<Model>('/temp/ai-policy/opponent.json', { import: 'default' }))
  const loadModel = selection === LOCAL_POLICY ? local : loadBaseline
  if (!loadModel) return chooseDefaultAction

  const [{ livePolicyStrategy }, model] = await Promise.all([
    import('../../../scripts/ai-training/policy/livePolicy.ts'),
    loadModel(),
  ])

  const choose = livePolicyStrategy(model)
  const warned = new Set<string>()

  return (state, owner, weights, budget) => {
    try {
      return choose(state, owner)
    } catch (error) {
      if (!(error instanceof PolicyDefinitionMismatch)) throw error
      if (!warned.has(error.message)) {
        warned.add(error.message)
        console.warn('Using beam AI for this decision because a visible rule is unsupported.', error)
      }

      return chooseDefaultAction(state, owner, weights, budget)
    }
  }
}
