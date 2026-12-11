import { KeywordText } from '../../shared/KeywordText.tsx'
import { findHero } from '../../../game/heroes/registry.ts'
import type { AbilityText, GameText } from '../../../locales/types.ts'

export function HeroPowerDetails({ heroId, text, copy }: { heroId: string; text: GameText; copy?: AbilityText }) {
  const hero = findHero(heroId)

  if (!hero) throw new Error(`Unknown deck hero: ${heroId}`)

  return <PowerDescription power={copy ?? text.heroes[heroId].power} text={text} cost={hero.power.effects.length ? hero.power.cost : undefined} />
}

export function PowerDescription({ power, text, cost }: { power: AbilityText; text: GameText; cost?: number }) {

  return <section className="hero-power-details" aria-label={text.battle.power}>
    <small>{text.battle.power}{cost !== undefined && ` · ${text.cardFrame.cost} ${cost}`}</small>
    <strong>{power.name}</strong>
    <p><KeywordText {...power} /></p>
  </section>
}
