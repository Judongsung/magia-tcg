import assert from 'node:assert/strict'
import type { CardEffect } from '../game/cards/definition.ts'
import type { AbilityText } from './types.ts'

export function checkString(value: unknown, path: string) {
  assert.ok(typeof value === 'string' && value.trim(), `Missing text: ${path}`)
}

export function checkAbility(owner: AbilityText, effects: CardEffect[], path: string) {
  checkString(owner?.name, `${path}.name`)
  assert.equal(typeof owner.text, 'string', `Missing rules text: ${path}`)

  const keys = new Set<string>()

  function visit(effect: CardEffect) {
    const key = effect.textKey ?? effect.choiceId

    if (key) {
      assert.ok(!keys.has(key), `Duplicate effect key: ${path}.${key}`)
      keys.add(key)

      const translated = owner.effects?.[key]

      assert.ok(translated, `Missing effect: ${path}.${key}`)
      if (translated.text !== undefined || !effect.options?.length) {
        checkString(translated.text, `${path}.${key}.text`)
      }

      const optionIds = (effect.options ?? []).map(option => option.id)

      assert.deepEqual(Object.keys(translated.options ?? {}).sort(), optionIds.sort(), `Option IDs: ${path}.${key}`)
      for (const [id, option] of Object.entries(translated.options ?? {})) {
        checkString(option.name, `${path}.${key}.${id}.name`)
        if (option.text !== undefined) assert.equal(typeof option.text, 'string', `${path}.${key}.${id}.text`)
      }
    } else if (effect.options?.length) {
      throw new Error(`Missing translation key for options: ${path}.${effect.type}`)
    }
    for (const option of effect.options ?? []) option.effects.forEach(visit)
    for (const branch of effect.branches ?? []) branch.effects.forEach(visit)
    effect.effects?.forEach(visit)
  }

  effects.forEach(visit)
  assert.deepEqual(Object.keys(owner.effects ?? {}).sort(), [...keys].sort(), `Effect keys: ${path}`)
}
