import type { CardDefinition } from '../game/cards/definition.ts'
import type { DeckDefinition, DeckIssue } from '../game/decks/definition.ts'
import type { RestReward } from '../game/adventure/rewards.ts'
import type { OpponentPlaySpeed } from '../constants/battle/presentation.ts'

import type { ContinuousEffect } from '../constants/workshop.ts'

export type RuleTextPart = string | { keywordId: string; name: string } | { cardId: string; name: string }

interface NamedText {
  name: string
  text: string
  textParts?: RuleTextPart[]
}

interface EffectText {
  text?: string
  textParts?: RuleTextPart[]
  options?: Record<string, { name: string; text?: string; nameParts?: RuleTextPart[]; textParts?: RuleTextPart[] }>
}

export interface AbilityText extends NamedText {
  effects?: Record<string, EffectText>
}

interface HeroAbilityText extends AbilityText {
  passiveText?: string
}

export interface GameText {
  cardTemplates?: Record<string, AbilityText>
  powerTemplates?: Record<string, HeroAbilityText>
  development: {
    cardStats: { title: string; scope: string; buildable: string; official: string; matrix: string; total: string; mana: string; cards: string; count: string }
    allOpponentDecks: string; opponentDeckPlaystyle: string; editRoles: string; save: string; saved: string; loading: string; loadError: string
    saveError: string; conflict: string; invalid: string; noRoles: string; requiredSize: string; minimumSize: string
    requiredChallengeSize: string; minimumChallengeSize: string
    presetDifficulty: string; encounterDifficulty: string; previewLimit: string; bossNeedsHellfire: string
    editCards: string; pickCardFromCatalog: string; editHeroes: string; editNpc: string; backup: string
    editStartingDecks: string; startingDeckMinimumSize: string
    backingUp: string; backupSaved: string; backupError: string
    catalogLoadError: string; catalogInvalid: string; definitionJson: string; translationJson: string; editSource: string
    unsaved: string; selectEntry: string; opponentOnly: string; invalidJson: string; invalidLinks: string; searchEntry: string
    simulation: {
      title: string; target: string; search: string; group: string; groups: Record<string, string>; selectVisible: string; clear: string
      targetDifficulty: string; incompleteTarget: string
      opponents: string; noOpponents: string; seeds: string; invalidSeeds: string; quick: string; defaults: string; reuseSeeds: string
      first: string; starters: Record<string, string>; plan: string; start: string; stop: string; connection: string; requestError: string
      results: string; noResults: string; statuses: Record<string, string>; progress: string; summary: string; logs: string
      seed: string; starter: string; turns: string; outcome: string; outcomes: Record<string, string>
      currentRun: string; history: string; pastRun: string; refreshHistory: string; decksSuffix: string
      historyLoading: string; emptyHistory: string; historyError: string; pastRunError: string
    }
    officialId: string; officialIdHint: string; duplicateId: string; missingCatalogNames: string
  }
  workshopEffects: {
    resultUses: Record<string, string>; resultFields: Record<string, string>
    repeatModes: Record<string, string>
    auraCondition: string; conditionMaximum: string; conditionDamaged: string; conditionEquipped: string
    equipmentEffects: string; equipmentPreventLethal: string
    conditionConnected: string; conditionYes: string; conditionNo: string
    manualDescription: string; equipmentRestriction: string; equipmentBonus: string; equipmentProtection: string
    activationCondition: string; alwaysActive: string; playedTypeCondition: string
    activeZone: string; whileInHand: string
    stat: string; compare: string; atLeast: string; below: string; withinRange: string; outsideRange: string
    addAbility: string; kinds: Record<string, string>; unitOnly: string; amount: string
    values: Record<string, string>
    continuousEffects: Record<ContinuousEffect, NamedText>; exileText: string
    addOption: string; removeOption: string; optionNumber: string; optionName: string; projectGoal: string
    params: Record<string, string>; branches: Record<string, string>; any: string; advanced: string; defaultValue: string
    add: string; remove: string; reorder: string; effect: string; trigger: string; target: string; status: string
    zone: string; card: string; reference: string; optionalTarget: string; independent: string; reuse: string; condition: string
    searchCards: string; addRuleCard: string; removeRuleCard: string; searchZoneOrder: string; anySearchCard: string
    useCondition: string; addCondition: string; removeCondition: string; side: string; minimum: string
    effectDescription: string; conditionDescription: string; reset: string; invalid: string; test: string; useConditionText: string
    names: Record<string, string>; fields: Record<string, string>; targets: Record<string, string>
    triggers: Record<string, string>; sides: Record<string, string>; zones: Record<string, string>
    conditions: Record<string, string>; conditionNames: Record<string, string>; templates: Record<string, string>
  }
  adventure: { start: string; lead: string; cards: string; confirm: string; rewardLimit: string; opponent: string; startingDeck: string
    loadError: string; saveError: string
    firstBattle: string; secondBattle: string; elite: string; boss: string; actComplete: string; claimReward: string; deckCount: string
    actCompleteNotice: string
    routeProgress: string; routeAct: string; routeNode: string; routeUnknownOpponent: string; routeNodeCompleted: string
    rest: string; unique: string; remove: string; playerHealth: string; healthGrowth: string
    restRewards: Record<RestReward, NamedText> }
  tutorial: {
    title: string; chapter: string; start: string
    chapterComplete: string; list: string; next: string; leave: string; restart: string; hint: string
    chapters: Record<string, { title: string; subtitle: string; steps: Record<string, { title: string; text: string; hint: string }> }>
  }
  freeBattle: {
    heroSide: { player: string; opponent: string }
    player: string; opponent: string; selectDeck: string; startMatch: string; edit: string; viewCards: string
    editDeckList: string; deleteSelectedDecks: string; confirmDeleteDecks: string; deleteError: string
    presets: string; userDecks: string; deckGroup: string; reorder: string; addDeck: string
    official: string; noWorkshopHeroes: string
    chooseHero: string; deckName: string; newDeckName: string; editedDeckName: string
    cardCount: string; versus: string; noDecks: string; hiddenDeck: string
    selectionError: string; incompleteDecks: string
    unavailableCard: string; unavailableHero: string; unavailableDeckHero: string
    done: string; removeCard: string; saveError: string; loadError: string; issues: Record<DeckIssue, string>
  }
  decks: Record<string, { name: string; playstyle: string; archetypeTags: string[]; heroName?: string }>
  deckDifficulties: Record<DeckDefinition['difficulty'], string>
  catalog: {
    name: string; heroes: string; faction: string; all: string; factions: Record<string, string>
    heroGroup: string; baseHeroes: string; npcHeroes: string; noHeroes: string
    search: string; cardTypes: string; equipmentFilter: string; showGenerated: string; noMatches: string
    enlargeArt: string; closeArt: string; zoomIn: string; zoomOut: string; zoomLevel: string
    saveCardImage: string; saveCardImageError: string
    mana: string; common: string; collectible: string
    generated: string; noEffect: string; keywords: string; recipes: string; noRecipes: string
  }
  cardFrame: {
    types: Record<CardDefinition['type'], string>
    cost: string
    attack: string
    health: string
    tags: Record<string, string>
  }
  title: {
    name: string
    updateDate: string
    start: string
    roguelike: string
    adventureContinue: string
    adventureRestart: string
    adventureRestartWarning: string
    challenge: string
    confirm: string
    cancel: string
    freeBattle: string
    previous: string
    tutorial: string
    encyclopedia: string
    settings: string
    credits: string
    creditLabels: {
      original: string; originalTitle: string; icons: string; fonts: string
      titleFont: string; bodyFont: string; tools: string; models: string
    }
    language: string
    workshop: string
    development: string
    largeText: string
    opponentPlaySpeed: string
    opponentPlaySpeeds: Record<OpponentPlaySpeed, string>
    settingsSaveError: string
    deleteSavedData: string
    deleteSavedDataWarning: string
    deleteSavedDataConfirm: string
    deleteSavedDataError: string
    back: string
  }
  workshop: {
    heroName: string; newHero: string; addHero: string; heroList: string; selectHero: string
    powerName: string; dialogues: string; heroCondition: string; heroAlways: string; heroSpellPlayed: string; heroCostText: Record<ContinuousEffect, string>; heroRequired: string
    dialogueInput: string; addDialogue: string; removeDialogue: string
    heroSaved: string; heroDeleted: string; confirmHeroSave: string; confirmHeroDelete: string; heroReadError: string; heroSaveError: string; heroDeleteError: string
    createCard: string; createHero: string; editorPending: string
    cardList: string; copyOfficialCard: string; copyOfficialCardHint: string; newCard: string; selectCard: string; editCard: string
    importArt: string; adjustArt: string; applyArt: string; importArtError: string; artSaveQuota: string
    exportImage: string; importCardImage: string; importCardImageHint: string; exportCardImageHint: string
    exportCardImageError: string; importCardImageError: string
    importHeroImage: string; exportHeroImageError: string; importHeroImageError: string; heroImageImported: string; heroImageDuplicate: string
    cardImageImported: string; cardImageDuplicate: string
    cardName: string; mana: string; cardType: string; tags: string
    includeInGame: string; includeCardInGameHint: string; includeHeroInGameHint: string; generatedOnlyCard: string
    addTag: string; removeTag: string; saveCard: string; deleteCard: string; confirmDelete: string
    confirmSave: string; discard: string; cancel: string
    saved: string; deleted: string; readError: string; saveError: string; deleteError: string
  }
  keywords: Record<string, NamedText>
  cards: Record<string, AbilityText & { keywordIds: string[]; project?: { name: string } }>
  heroes: Record<string, { name: string; dialogues: string[]; power: HeroAbilityText }>
  battle: Record<string, string>
}
