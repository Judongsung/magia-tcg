import { useEffect, useRef, useState } from 'react'
import { PLAYER_INDEX } from '../../../constants/battle/rules.ts'
import { officialCardsById } from '../../../catalog/cards/index.ts'
import { decks } from '../../../catalog/decks/index.ts'
import { registerTestHero } from '../../../game/heroes/registry.ts'
import { TEST_BATTLE_DECKS } from '../../../game/battle/setup/testBattle.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { HeroDefinition } from '../../../game/heroes/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { WorkshopBattle, type WorkshopBattleSetup } from './WorkshopBattle.tsx'

const TEST_SPELL_ID = 'tower-research-note'

export function useWorkshopBattle(text: GameText) {
  const [setup, setSetup] = useState<WorkshopBattleSetup>()
  const unregister = useRef<() => void>(null)

  useEffect(() => () => unregister.current?.(), [])

  function leaveBattle() {
    unregister.current?.()
    unregister.current = null
    setSetup(undefined)
  }

  function testCard(card: CardDefinition, library: { customCards: readonly CardDefinition[]; text: GameText }) {
    const spell = officialCardsById.get(TEST_SPELL_ID)!

    setSetup({
      decks: TEST_BATTLE_DECKS, text: library.text, customCards: library.customCards,
      minimumMana: card.cost + spell.cost, extraHand: [card.id, spell.id],
    })
  }

  function testHero(definition: HeroDefinition, copy: GameText['heroes'][string], template: GameText['heroes'][string]['power']) {
    if (unregister.current) return

    const hero = { ...definition, id: crypto.randomUUID(), opponentOnly: false }
    const preset = decks.find(deck => deck.faction === hero.faction && deck.official)
      ?? decks.find(deck => deck.faction === hero.faction)

    if (!preset) throw new Error('Missing test deck for hero faction')

    const player = { ...preset, heroId: hero.id, heroPresentation: undefined, userName: copy.name, id: hero.id }
    const powerTemplates = { ...text.powerTemplates, [hero.id]: template }

    unregister.current = registerTestHero(hero)
    setSetup({
      decks: [player, TEST_BATTLE_DECKS[PLAYER_INDEX.OPPONENT]], minimumMana: hero.power.cost, extraHand: [],
      text: { ...text, powerTemplates, heroes: { ...text.heroes, [hero.id]: copy } },
    })
  }

  const battle = setup && <WorkshopBattle setup={setup} onBack={leaveBattle} />

  return { battle, testCard, testHero }
}
