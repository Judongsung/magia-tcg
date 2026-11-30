import { FACTION_ORDER } from '../../constants/factions.ts'
import { officialHeroes, playableOfficialHeroes } from '../../data/heroes/index.ts'

function factionRank(faction: string) {
  const index = FACTION_ORDER.indexOf(faction)

  return index < 0 ? FACTION_ORDER.length : index
}

export function factionOrder(a: { faction: string }, b: { faction: string }) {
  return factionRank(a.faction) - factionRank(b.faction)
}

export const heroesByFaction = officialHeroes.toSorted(factionOrder)
export const playableHeroesByFaction = playableOfficialHeroes.toSorted(factionOrder)
