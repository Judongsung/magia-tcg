import { FEATURE_VERSION, TURN_FEATURE_VERSION } from '../../src/constants/ai/learning.ts'
import { createPositionScorer, evaluatePosition } from '../../src/game/ai/evaluate.ts'
import { chooseDefaultAction } from '../../src/game/ai/gameplay.ts'
import { FEATURE_NAMES, positionFeaturesFromView } from '../../src/game/ai/learning/features.ts'
import { TURN_FEATURE_NAMES, turnFeaturesFromView } from '../../src/game/ai/learning/turnFeatures.ts'
import { TAUNT_FINISH_BEAM } from '../../src/game/ai/strategies/beam/config.ts'
import { createBeamStrategy } from '../../src/game/ai/strategies/beam/index.ts'
import { compile, type Model } from './model.ts'
import { isPolicy, policyStrategy } from './policy/strategy.ts'
import { guidedPolicy } from './policy/guided.ts'

export const VARIANT = { BASELINE: 'baseline', LEARNED: 'learned', MIXED: 'mixed' } as const
export const POINTS_PER_LOGIT = 10
export const MAX_CORRECTION = 2
const LOGIT_TEMPERATURE = 2
export const CONSERVATIVE = { limit: 0.25, temperature: LOGIT_TEMPERATURE } as const
const TURN_VARIANT = { BOUNDED: 'bounded', RESIDUAL: 'residual' } as const
const POLICY_VARIANT = { FIRST: 'first', BEST: 'best' } as const
export const STUDY_VARIANT = { ORIGINAL: 'original', ENHANCED: 'enhanced', ROLLOUT: 'rollout', GUIDED: 'guided' } as const
export type Policies = Record<string, typeof chooseDefaultAction>

const WIDE_VARIANT = 'wide'

export function studyPolicies(original: Model, enhanced: Model, refined: Model, mixedStudy = false): Policies {
  if (mixedStudy) {
    return {
      [VARIANT.BASELINE]: chooseDefaultAction,
      [STUDY_VARIANT.ENHANCED]: policyStrategy(original),
      [WIDE_VARIANT]: policyStrategy(enhanced),
      [VARIANT.MIXED]: policyStrategy(refined),
    }
  }

  return {
    [VARIANT.BASELINE]: chooseDefaultAction,
    [STUDY_VARIANT.ORIGINAL]: policyStrategy(original),
    [STUDY_VARIANT.ENHANCED]: policyStrategy(enhanced),
    [STUDY_VARIANT.ROLLOUT]: policyStrategy(refined),
    [STUDY_VARIANT.GUIDED]: guidedPolicy(enhanced),
  }
}

export function compileModel(model: Model) {
  return compile(model, FEATURE_VERSION, FEATURE_NAMES)
}

export function compileResidual(model: Model) {
  const calibration = model.calibration
  if (!calibration || !Number.isFinite(calibration.scale) || calibration.scale <= 0 || !Number.isFinite(calibration.bias)) {
    throw new Error('Invalid heuristic calibration')
  }

  return compile(model, TURN_FEATURE_VERSION, TURN_FEATURE_NAMES)
}

function turnStrategy(model: Model, limit: number, temperature?: number) {
  if (!Number.isFinite(limit) || limit < 0) throw new Error('Invalid correction limit')
  if (temperature !== undefined && (!Number.isFinite(temperature) || temperature <= 0)) throw new Error('Invalid temperature')
  const residual = model.featureVersion === TURN_FEATURE_VERSION
  const predict = residual ? compileResidual(model) : compileModel(model)
  // A fixed temperature lets experiments vary the cap without also changing the saturation threshold.
  const divisor = residual ? temperature ?? model.calibration!.scale * limit : LOGIT_TEMPERATURE

  return createBeamStrategy({
    ...TAUNT_FINISH_BEAM,
    createScorer(root, owner, profile, weights) {
      const original = createPositionScorer(root, owner, profile, weights)

      return state => {
        const base = original(state)
        if (!limit || state.result || state.turn === root.turn || state.active === owner ||
          state.pendingChoice || state.pendingSummon) return base

        // Map the learned log-odds correction back to heuristic points before limiting its influence.
        const features = residual ? turnFeaturesFromView(state, owner, profile) : positionFeaturesFromView(state, owner)

        return base + limit * Math.tanh(predict(features) / divisor)
      }
    },
  })
}

export function turnPolicies(model: Model, residual: Model, limit = MAX_CORRECTION, temperature?: number): Policies {
  if (model.featureVersion !== FEATURE_VERSION || residual.featureVersion !== TURN_FEATURE_VERSION) throw new Error('Incompatible model pair')
  return {
    [VARIANT.BASELINE]: chooseDefaultAction,
    [TURN_VARIANT.BOUNDED]: turnStrategy(model, limit),
    [TURN_VARIANT.RESIDUAL]: turnStrategy(residual, limit, temperature),
  }
}

export function residualPolicies(models: Record<string, Model>, limit = MAX_CORRECTION): Policies {
  const policies: Policies = { [VARIANT.BASELINE]: chooseDefaultAction }

  for (const [name, model] of Object.entries(models)) {
    if (model.featureVersion !== TURN_FEATURE_VERSION || name in policies) throw new Error('Invalid residual candidate: ' + name)
    policies[name] = turnStrategy(model, limit)
  }

  return policies
}

export function comparisonPolicies(model: Model, residual?: Model, limit = MAX_CORRECTION,
  conservative?: { limit: number; temperature: number }): Policies {
  if (isPolicy(model)) {
    if (!residual || !isPolicy(residual)) throw new Error('Policy comparison needs first and best checkpoints')
    return {
      [VARIANT.BASELINE]: chooseDefaultAction,
      [POLICY_VARIANT.FIRST]: policyStrategy(model),
      [POLICY_VARIANT.BEST]: policyStrategy(residual),
    }
  }
  if (!residual) return evaluationPolicies(model)
  if (model.featureVersion === TURN_FEATURE_VERSION) return residualPolicies({ reference: model, challenger: residual }, limit)
  const policies = turnPolicies(model, residual, limit)
  if (conservative) policies.conservative = turnStrategy(residual, conservative.limit, conservative.temperature)

  return policies
}

export function evaluationPolicies(model: Model) {
  const predict = compileModel(model)
  const strategy = (mixed: boolean) => createBeamStrategy({
    ...TAUNT_FINISH_BEAM,
    createScorer(root, owner, profile, weights) {
      const original = mixed ? createPositionScorer(root, owner, profile, weights) : undefined

      return state => {
        if (state.result) return evaluatePosition(state, owner, profile, weights)
        const score = POINTS_PER_LOGIT * predict(positionFeaturesFromView(state, owner))

        return original ? (score + original(state)) / 2 : score
      }
    },
  })

  return {
    [VARIANT.BASELINE]: chooseDefaultAction,
    [VARIANT.LEARNED]: strategy(false),
    [VARIANT.MIXED]: strategy(true),
  }
}
