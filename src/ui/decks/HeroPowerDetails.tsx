import { KeywordText } from '../shared/KeywordText.tsx'
import { heroes } from '../../data/heroes/index.ts'
import type { GameText } from '../../locales/types.ts'

export function HeroPowerDetails({ heroId, text }: { heroId: string; text: GameText }) {
  const hero = heroes.find(entry => entry.id === heroId)

  if (!hero) throw new Error(`Unknown deck hero: ${heroId}`)

  const power = text.heroes[heroId].power

  return <section className="hero-power-details" aria-label={text.battle.power}>
    <small>{text.battle.power} · {text.cardFrame.cost} {hero.power.cost}</small>
    <strong>{power.name}</strong>
    <p><KeywordText {...power} /></p>
  </section>
}
