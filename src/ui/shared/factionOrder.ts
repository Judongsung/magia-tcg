import { FACTION_ORDER } from '../../constants/factions.ts'
import { playableOfficialHeroes } from '../../catalog/heroes/index.ts'
import { workshopHeroes } from '../../game/heroes/registry.ts'

function factionRank(faction: string) {
  const index = FACTION_ORDER.indexOf(faction)

  return index < 0 ? FACTION_ORDER.length : index
}

export function factionOrder(a: { faction: string }, b: { faction: string }) {
  return factionRank(a.faction) - factionRank(b.faction)
}

export const playableHeroesByFaction = playableOfficialHeroes.toSorted(factionOrder)

export function workshopHeroesByFaction() {
  return workshopHeroes().sort(factionOrder)
}
