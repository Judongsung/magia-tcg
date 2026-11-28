import assert from 'node:assert/strict'
import { cards, decks, heroes } from '../src/data/index.ts'
import type { CardEffect } from '../src/game/cards/definition.ts'
import { availableLocales, BASE_LOCALE, getGameText } from '../src/locales/index.ts'
import type { AbilityText } from '../src/locales/types.ts'

function checkString(value: unknown, path: string) {
  assert.ok(typeof value === 'string' && value.trim(), `Missing text: ${path}`)
}

function checkAbility(owner: AbilityText, effects: CardEffect[], path: string) {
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
  }

  effects.forEach(visit)
  assert.deepEqual(Object.keys(owner.effects ?? {}).sort(), [...keys].sort(), `Effect keys: ${path}`)
}

assert.ok(availableLocales.includes(BASE_LOCALE), `Missing base locale: ${BASE_LOCALE}`)
for (const language of availableLocales) {
  const text = getGameText(language)

  assert.ok(text.keywords && Object.keys(text.keywords).length, `Missing keyword glossary: ${language}`)
  for (const [id, keyword] of Object.entries(text.keywords)) {
    checkString(keyword?.name, `${language}.keywords.${id}.name`)
    checkString(keyword?.text, `${language}.keywords.${id}.text`)
  }
  for (const card of cards) {
    const entry = text.cards[card.id]

    checkAbility(entry, card.effects, `${language}.cards.${card.id}`)
    if (card.project) checkString(entry.project?.name, `${card.id}.project.name`)
  }
  for (const hero of heroes) {
    const entry = text.heroes[hero.id]

    checkString(entry?.name, `${language}.heroes.${hero.id}.name`)
    assert.ok(Array.isArray(entry.dialogues) && entry.dialogues.every(line => typeof line === 'string'), hero.id)
    checkAbility(entry.power, hero.power.effects, `${language}.heroes.${hero.id}.power`)
  }
  for (const deck of decks) {
    const path = `${language}.decks.${deck.id}`
    const entry = text.decks[deck.id]

    checkString(entry?.name, `${path}.name`)
    checkString(entry.playstyle, `${path}.playstyle`)
    assert.ok(Array.isArray(entry.archetypeTags), `${path}.archetypeTags`)
    for (const tag of entry.archetypeTags) checkString(tag, `${path}.archetypeTags`)
    if (deck.heroPresentation) checkString(entry.heroName, `${path}.heroName`)
    checkString(text.deckDifficulties[deck.difficulty], `${language}.deckDifficulties.${deck.difficulty}`)
  }
}
console.log(`Checked ${cards.length} cards, ${heroes.length} heroes and ${decks.length} decks across ${availableLocales.join(', ')}.`)
