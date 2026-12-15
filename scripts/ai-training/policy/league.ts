import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chooseDefaultAction } from '../../../src/game/ai/gameplay.ts'
import { VARIANT, STUDY_VARIANT, type Policies } from '../inference.ts'
import { policyStrategy } from './strategy.ts'

export const LEAGUE = { FLAG: '--policies', FIRST_SEED: 383195027 } as const
export interface Checkpoint {
  name: string
  path: string
  hash: string
}

export function checkpoints(args: string[]): Checkpoint[] {
  if (!args.length) throw new Error('Expected one or more name=checkpoint pairs')

  return args.map(arg => {
    const index = arg.indexOf('=')
    if (index <= 0) throw new Error('Expected name=checkpoint')
    const path = arg.slice(index + 1)

    return { name: arg.slice(0, index), path, hash: createHash('sha256').update(readFileSync(path)).digest('hex') }
  })
}

export function leaguePolicies(models: Checkpoint[]) {
  const policies: Policies = { [VARIANT.BASELINE]: chooseDefaultAction }
  for (const { name, path, hash } of models) {
    if (name in policies || name === STUDY_VARIANT.GUIDED || !/^[a-z][a-z0-9-]*$/.test(name)) {
      throw new Error('Invalid or duplicate policy name ' + name)
    }
    const raw = readFileSync(path, 'utf8')
    assert.equal(createHash('sha256').update(raw).digest('hex'), hash, path)
    policies[name] = policyStrategy(JSON.parse(raw))
  }

  return policies
}
