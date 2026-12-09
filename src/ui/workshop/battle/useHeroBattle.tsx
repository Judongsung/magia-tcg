import { useEffect, useRef, useState } from 'react'
import { decks } from '../../../data/decks/index.ts'
import { registerTestHero } from '../../../data/heroes/index.ts'
import { createTestBattle, TEST_BATTLE_DECKS } from '../../../game/battle/setup/testBattle.ts'
import type { BattleDecks } from '../../../game/decks/definition.ts'
import type { HeroDefinition } from '../../../game/heroes/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { BattleScreen } from '../../battle/BattleScreen.tsx'

export function useHeroBattle(text: GameText) {
  const [battle, setBattle] = useState<{ decks: BattleDecks; text: GameText; cost: number }>()
  const unregister = useRef<() => void>(null)

  useEffect(() => () => unregister.current?.(), [])

  function testHero(definition: HeroDefinition, copy: GameText['heroes'][string], template: GameText['heroes'][string]['power']) {
    if (unregister.current) return

    const hero = { ...definition, id: crypto.randomUUID(), opponentOnly: false }
    const preset = decks.find(deck => deck.faction === hero.faction && deck.official)
      ?? decks.find(deck => deck.faction === hero.faction)

    if (!preset) throw new Error('Missing test deck for hero faction')

    const player = { ...preset, heroId: hero.id, heroPresentation: undefined, userName: copy.name, id: hero.id }
    const powerTemplates = { ...text.powerTemplates, [hero.id]: template }

    unregister.current = registerTestHero(hero)
    setBattle({ decks: [player, TEST_BATTLE_DECKS[1]], cost: hero.power.cost,
      text: { ...text, powerTemplates, heroes: { ...text.heroes, [hero.id]: copy } } })
  }

  const heroBattle = battle && <BattleScreen decks={battle.decks} text={battle.text} subtitle={text.workshopEffects.test}
    createInitial={() => {
      const state = createTestBattle(battle.decks)
      const player = state.players[0]

      player.mana = player.maxMana = Math.max(player.mana, battle.cost)

      return state
    }} onBack={() => {
      unregister.current?.()
      unregister.current = null
      setBattle(undefined)
    }} />

  return { heroBattle, testHero }
}
