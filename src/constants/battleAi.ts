export const AI_SETTINGS = {
  actionDelayMs: 550,
  maxPreviews: 128,
  // Hidden opposing cards carry no assumed combos or triggered effects in a preview.
  unknownCard: 'association-apprentice',
  win: 100_000,
  dangerPenalty: 3,
  enemyBoard: 0.75,
  faceDamage: 0.7,
  manaValue: 0.08,
  tokenSetup: 2,
  formation: 1.5,
  shield: 1.6,
  taunt: 1,
  minion: 1.1,
  pendingSummon: 2.5,
  project: 4,
  projectProgress: 3,
  coreCard: 0.35,
  cardPotential: 0.12,
  discount: 0.35,
} as const

export const MULLIGAN_SCORE = {
  curve: [7, 7, 6.2, 4.2, 0.5, -2.2, -4],
  expensive: -6, keep: 5.5, softKeep: 2.5, core: 8, cheapCore: 3.5,
  project: 4.2, combo: 2.4, missingPartner: 1.8, duplicate: 6,
  host: 2.5, missingHost: 9.5, overCurve: 1.5, threshold: 1,
  engineTag: 2.8, finisher: 1, expensiveFinisher: 3.5, missingEarlyPlay: 1.5,
} as const
