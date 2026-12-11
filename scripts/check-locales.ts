import assert from 'node:assert/strict'
import { EFFECT_TARGET, TARGET_PREFIX } from '../src/constants/cards/effects.ts'
import { officialCards, decks, officialHeroes } from '../src/catalog/index.ts'
import { challenges } from '../src/catalog/challenges/index.ts'
import { availableLocales, BASE_LOCALE, getGameText } from '../src/locales/index.ts'
import { checkAbility, checkString } from '../src/locales/validate.node.ts'

assert.ok(availableLocales.includes(BASE_LOCALE), `Missing base locale: ${BASE_LOCALE}`)
for (const language of availableLocales) {
  const text = getGameText(language)

  assert.ok(text.keywords && Object.keys(text.keywords).length, `Missing keyword glossary: ${language}`)
  for (const [id, keyword] of Object.entries(text.keywords)) {
    checkString(keyword?.name, `${language}.keywords.${id}.name`)
    checkString(keyword?.text, `${language}.keywords.${id}.text`)
  }
  for (const target of Object.values(EFFECT_TARGET)) {
    if (target.startsWith(TARGET_PREFIX.CHOSEN)) checkString(text.battle[target], `${language}.battle.${target}`)
  }
  for (const card of officialCards) {
    const entry = text.cards[card.id]

    checkAbility(entry, card.effects, `${language}.cards.${card.id}`)
    if (card.project) checkString(entry.project?.name, `${card.id}.project.name`)
  }
  for (const hero of officialHeroes) {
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
  for (const challenge of challenges) {
    const path = `${language}.decks.${challenge.id}`
    const entry = text.decks[challenge.id]

    checkString(entry?.name, `${path}.name`)
    checkString(entry.playstyle, `${path}.playstyle`)
  }
}
console.log(`Checked ${officialCards.length} cards, ${officialHeroes.length} heroes and ${decks.length} decks across ${availableLocales.join(', ')}.`)
