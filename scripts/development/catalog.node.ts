import { createHash, randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import type { Plugin } from 'vite'
import { INLINE_ART_PREFIX } from '../../src/constants/assets.ts'
import { CARD_TYPES } from '../../src/constants/cards/definition.ts'
import { EFFECT } from '../../src/constants/cards/effects.ts'
import { DEVELOPMENT_CATALOG_ENDPOINT, DEVELOPMENT_ERROR, DEVELOPMENT_HTTP, DEVELOPMENT_UPDATE } from '../../src/constants/development.ts'
import { BASE_LOCALE } from '../../src/constants/locales.ts'
import { FACTION_ORDER, FACTION } from '../../src/constants/factions.ts'
import { CARD_DRAFT_LIMITS } from '../../src/constants/workshop.ts'
import type { CardCopy, CatalogEntry, CatalogSource, DevelopmentCatalog, HeroCopy } from '../../src/data/developmentCatalog.ts'
import { readJsonFiles } from '../../src/data/readJsonFiles.node.ts'
import type { CardDefinition } from '../../src/game/cards/definition.ts'
import type { HeroDefinition } from '../../src/game/heroes/definition.ts'
import { renderRuleText, resolveAbilityText } from '../../src/locales/abilityTemplate.ts'
import { checkAbility } from '../../src/locales/validate.node.ts'
import { allowedHost, isRecord, jsonContents, readRequest, replaceFile, sendJson } from './localApi.node.ts'

const DATA = 'src/data'
const LOCALES = 'src/locales'
const PUBLIC = 'public'
const CARDS = 'cards'
const HEROES = 'heroes'
const CARD_DIRECTORY = `${DATA}/${CARDS}`
const HERO_DIRECTORY = `${DATA}/${HEROES}`
const ADVENTURE_STARTING_DECK_DIRECTORY = `${DATA}/adventure/starting-decks`
const LOCALE_DIRECTORY = `${LOCALES}/${BASE_LOCALE}`
const BACKUP_DIRECTORY = 'temp/development-backups'
const ASSET_DIRECTORY = 'assets'
const BACKUP_ART_DIRECTORIES = [`${PUBLIC}/${ASSET_DIRECTORY}/${CARDS}`, `${PUBLIC}/${ASSET_DIRECTORY}/${HEROES}`]
const REQUEST_LIMIT = 12 * 1024 * 1024
const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,95}$/
const ART_PATH = /^assets\/[\w/.-]+\.(webp|png|jpe?g|avif)$/i
const TYPES = new Set<string>(Object.values(CARD_TYPES))
const EFFECTS = new Set<string>(Object.values(EFFECT))
const CARD_FACTIONS = new Set([...FACTION_ORDER, FACTION.SYSTEM])

function digest(value: string | Buffer) {
  return createHash('sha256').update(value).digest('hex')
}

function readCatalog(root: string) {
  const copies = readJsonFiles<Record<string, CardCopy>>(join(root, LOCALE_DIRECTORY, CARDS), '*.json')
  const heroCopies = readFileSync(join(root, LOCALE_DIRECTORY, `${HEROES}.json`), 'utf8')
  const localizedHeroes = JSON.parse(heroCopies) as Record<string, HeroCopy>
  const cards: DevelopmentCatalog['cards'] = []
  const heroes: DevelopmentCatalog['heroes'] = []

  for (const definition of Object.values(readJsonFiles<CardDefinition>(join(root, CARD_DIRECTORY), '*/*.json'))) {
    const source = Object.values(copies).find(file => Object.hasOwn(file, definition.id))
    const copy = source?.[definition.id]

    if (!copy) throw new Error(`Missing card translation: ${definition.id}`)

    cards.push({ type: DEVELOPMENT_UPDATE.CARD, definition, copy, revision: digest(JSON.stringify({ definition, copy })) })
  }
  for (const definition of Object.values(readJsonFiles<HeroDefinition>(join(root, HERO_DIRECTORY), '*.json'))) {
    const copy = localizedHeroes[definition.id]

    if (!copy) throw new Error(`Missing hero translation: ${definition.id}`)

    heroes.push({ type: DEVELOPMENT_UPDATE.HERO, definition, copy, revision: digest(JSON.stringify({ definition, copy })) })
  }

  return { cards, heroes, copies, localizedHeroes }
}

function validEffects(value: unknown): boolean {
  return Array.isArray(value) && value.every(effect => {
    if (!isRecord(effect) || typeof effect.type !== 'string' || !EFFECTS.has(effect.type)) return false

    return [effect.options, effect.branches].every(group => group === undefined || (Array.isArray(group)
      && group.every(entry => isRecord(entry) && validEffects(entry.effects))))
  })
}

function isWholeNumber(value: unknown, minimum: number) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum
}

function validSource(type: string, definition: Record<string, unknown>, copy: Record<string, unknown>) {
  if (typeof definition.id !== 'string' || !SAFE_ID.test(definition.id)
    || typeof definition.faction !== 'string' || !CARD_FACTIONS.has(definition.faction)
    || typeof copy.name !== 'string' || !copy.name.trim()) return false

  if (type === DEVELOPMENT_UPDATE.CARD) {
    return typeof definition.type === 'string' && TYPES.has(definition.type) && isWholeNumber(definition.cost, CARD_DRAFT_LIMITS.MIN_COST)
      && Array.isArray(definition.tags) && definition.tags.every(tag => typeof tag === 'string')
      && (definition.type !== CARD_TYPES.UNIT || (isWholeNumber(definition.attack, CARD_DRAFT_LIMITS.MIN_ATTACK)
        && isWholeNumber(definition.health, CARD_DRAFT_LIMITS.MIN_HEALTH)))
      && (definition.type !== CARD_TYPES.EQUIPMENT || (isRecord(definition.equip) && typeof definition.equip.target === 'string'))
      && (definition.type !== CARD_TYPES.PROJECT || (isRecord(definition.project) && typeof definition.project.stat === 'string'
        && isWholeNumber(definition.project.goal, 1) && isRecord(copy.project) && typeof copy.project.name === 'string' && Boolean(copy.project.name.trim())))
      && validEffects(definition.effects) && typeof copy.text === 'string'
  }

  const power = definition.power
  const powerCopy = copy.power

  return type === DEVELOPMENT_UPDATE.HERO && FACTION_ORDER.includes(definition.faction) && isWholeNumber(definition.maxHealth, 1)
    && isRecord(power) && isWholeNumber(power.cost, 0) && validEffects(power.effects)
    && (power.passive === undefined || (isRecord(power.passive) && validEffects(power.passive.effects)))
    && (definition.opponentOnly === undefined || typeof definition.opponentOnly === 'boolean')
    && isRecord(powerCopy) && typeof powerCopy.name === 'string' && Boolean(powerCopy.name.trim()) && typeof powerCopy.text === 'string'
    && (power.passive === undefined || (typeof powerCopy.passiveText === 'string' && Boolean(powerCopy.passiveText.trim())))
    && Array.isArray(copy.dialogues) && copy.dialogues.every(line => typeof line === 'string')
}

function validateCopy(root: string, source: CatalogSource) {
  const keywords = JSON.parse(readFileSync(join(root, LOCALE_DIRECTORY, 'keywords.json'), 'utf8'))

  if (source.type === DEVELOPMENT_UPDATE.CARD) {
    checkAbility(source.copy, source.definition.effects, source.definition.id)
    resolveAbilityText(source.copy, source.definition, keywords, source.definition.id)
  } else {
    const { power } = source.definition
    const { passiveText } = source.copy.power

    checkAbility(source.copy.power, power.effects, source.definition.id)
    resolveAbilityText(source.copy.power, power, keywords, source.definition.id)
    if (passiveText) renderRuleText(passiveText, power, keywords, source.definition.id)
  }
}

function artwork(root: string, folder: string, id: string, url?: string) {
  if (url === undefined) return {}
  if (typeof url !== 'string') throw new Error('Invalid artwork path')
  if (!url.startsWith(INLINE_ART_PREFIX)) {
    if (!ART_PATH.test(url) || url.split('/').includes('..')) throw new Error('Invalid artwork path')

    return { url }
  }

  const bytes = Buffer.from(url.slice(INLINE_ART_PREFIX.length), 'base64')

  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') throw new Error('Invalid WebP artwork')

  const asset = `${ASSET_DIRECTORY}/${folder}/${id}-${digest(bytes).slice(0, 12)}.webp`

  return { url: asset, path: join(root, PUBLIC, asset), bytes }
}

function writeChanges(changes: Map<string, string | Buffer | undefined>) {
  const completed: { path: string; before?: Buffer }[] = []

  try {
    for (const [path, contents] of changes) {
      const before = existsSync(path) ? readFileSync(path) : undefined

      if (contents === undefined) rmSync(path)
      else replaceFile(path, contents)
      completed.push({ path, before })
    }
  } catch (error) {
    const errors = [error]

    for (const { path, before } of completed.reverse()) {
      try {
        if (before) replaceFile(path, before)
        else rmSync(path)
      } catch (rollbackError) {
        errors.push(rollbackError)
      }
    }

    throw new AggregateError(errors, 'Could not update catalog files')
  }
}

function saveSource(root: string, catalog: ReturnType<typeof readCatalog>, source: CatalogSource, previous?: CatalogEntry) {
  const { definition, copy } = source
  const id = definition.id
  const changes = new Map<string, string | Buffer | undefined>()
  const changedCopy = !previous || JSON.stringify(copy) !== JSON.stringify(previous.copy)

  if (source.type === DEVELOPMENT_UPDATE.CARD) {
    const image = artwork(root, CARDS, id, source.definition.artUrl)
    const currentFile = Object.keys(catalog.copies).find(path => Object.hasOwn(catalog.copies[path], id))
    const targetFile = `./${definition.faction}.json`
    const copyPath = join(root, LOCALE_DIRECTORY, CARDS)
    const path = join(root, CARD_DIRECTORY, definition.faction, `${id}.json`)

    if (image.path && image.bytes && !existsSync(image.path)) changes.set(image.path, image.bytes)
    if (currentFile && currentFile !== targetFile) {
      const { [id]: _copy, ...other } = catalog.copies[currentFile]

      changes.set(join(copyPath, currentFile), jsonContents(other))
    }
    const nextDefinition = { ...source.definition, ...(image.url && { artUrl: image.url }) }

    if (JSON.stringify(nextDefinition) !== JSON.stringify(previous?.definition)) changes.set(path, jsonContents(nextDefinition))
    if (changedCopy || currentFile !== targetFile) {
      changes.set(join(copyPath, targetFile), jsonContents({ ...catalog.copies[targetFile], [id]: copy }))
    }
    if (previous && previous.definition.faction !== definition.faction) {
      changes.set(join(root, CARD_DIRECTORY, previous.definition.faction, `${id}.json`), undefined)
    }
  } else {
    const image = artwork(root, HEROES, id, source.definition.portraitUrl)

    if (image.path && image.bytes && !existsSync(image.path)) changes.set(image.path, image.bytes)
    const nextDefinition = { ...source.definition, ...(image.url && { portraitUrl: image.url }) }

    if (JSON.stringify(nextDefinition) !== JSON.stringify(previous?.definition)) {
      changes.set(join(root, HERO_DIRECTORY, `${id}.json`), jsonContents(nextDefinition))
    }
    if (changedCopy) changes.set(join(root, LOCALE_DIRECTORY, `${HEROES}.json`), jsonContents({ ...catalog.localizedHeroes, [id]: copy }))
  }

  writeChanges(changes)
}

function backupCatalog(root: string) {
  const stamp = new Date().toISOString().replaceAll(':', '-')
  const directory = `${BACKUP_DIRECTORY}/${stamp}-${randomUUID().slice(0, 8)}`
  const destination = join(root, directory)
  const pending = `${destination}.partial`

  mkdirSync(dirname(destination), { recursive: true })
  mkdirSync(pending)
  for (const source of [DATA, LOCALES, ...BACKUP_ART_DIRECTORIES]) {
    const target = join(pending, source)
    const jsonOnly = source === DATA || source === LOCALES

    mkdirSync(dirname(target), { recursive: true })
    cpSync(join(root, source), target, {
      recursive: true, filter: path => !jsonOnly || statSync(path).isDirectory() || extname(path) === '.json',
    })
  }
  renameSync(pending, destination)

  return directory
}

export function developCatalog(): Plugin {
  return {
    name: 'develop-catalog', apply: 'serve',
    configureServer(server) {
      const root = server.config.root
      const secure = Boolean(server.config.server.https)

      server.middlewares.use(DEVELOPMENT_CATALOG_ENDPOINT, async (request, response) => {
        if (!allowedHost(request, secure)) return sendJson(response, 403, { error: DEVELOPMENT_ERROR.INVALID })

        try {
          if (request.method === DEVELOPMENT_HTTP.READ) {
            const { cards, heroes } = readCatalog(root)

            return sendJson(response, 200, { cards, heroes })
          }
          if (request.method !== DEVELOPMENT_HTTP.UPDATE || request.headers['content-type'] !== DEVELOPMENT_HTTP.CONTENT_TYPE) {
            return sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })
          }

          const data = await readRequest(request, REQUEST_LIMIT)

          if (isRecord(data) && data.type === DEVELOPMENT_UPDATE.BACKUP) return sendJson(response, 200, { path: backupCatalog(root) })
          if (!isRecord(data) || typeof data.type !== 'string' || !isRecord(data.definition) || !isRecord(data.copy)
            || !validSource(data.type, data.definition, data.copy)) return sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID })

          const source = data as unknown as CatalogSource
          const catalog = readCatalog(root)
          const entries = source.type === DEVELOPMENT_UPDATE.CARD ? catalog.cards : catalog.heroes
          const previous = entries.find(entry => entry.definition.id === source.definition.id)

          if (data.revision !== (previous?.revision ?? null)) return sendJson(response, 409, { error: DEVELOPMENT_ERROR.CONFLICT })
          if (source.type === DEVELOPMENT_UPDATE.HERO && !source.definition.opponentOnly
            && !existsSync(join(root, ADVENTURE_STARTING_DECK_DIRECTORY, `${source.definition.id}.json`))) {
            return sendJson(response, 400, { error: DEVELOPMENT_ERROR.STARTING_DECK })
          }

          try {
            validateCopy(root, source)
          } catch (error) {
            return sendJson(response, 400, { error: DEVELOPMENT_ERROR.INVALID, detail: String(error) })
          }

          if (!previous || JSON.stringify(source.definition) !== JSON.stringify(previous.definition)
            || JSON.stringify(source.copy) !== JSON.stringify(previous.copy)) saveSource(root, catalog, source, previous)

          return sendJson(response, 200, { id: source.definition.id })
        } catch (error) {
          server.config.logger.error('Could not access development catalog files', {
            error: error instanceof Error ? error : new Error(String(error)),
          })
          return sendJson(response, 500, { error: DEVELOPMENT_ERROR.FAILED })
        }
      })
    },
  }
}
