import { DEVELOPMENT_CATALOG_ENDPOINT, DEVELOPMENT_ERROR, DEVELOPMENT_HTTP, DEVELOPMENT_UPDATE } from '../../constants/development.ts'
import type { CatalogUpdate, DevelopmentCatalog } from '../../data/developmentCatalog.ts'
import type { GameText } from '../../locales/types.ts'

type BackupRequest = { type: typeof DEVELOPMENT_UPDATE.BACKUP }

async function requestCatalog<T>(text: GameText, update?: CatalogUpdate | BackupRequest, signal?: AbortSignal): Promise<T> {
  const response = await fetch(DEVELOPMENT_CATALOG_ENDPOINT, {
    signal,
    ...(update && {
      method: DEVELOPMENT_HTTP.UPDATE, headers: { 'Content-Type': DEVELOPMENT_HTTP.CONTENT_TYPE }, body: JSON.stringify(update),
    }),
  })
  const payload = await response.json()

  if (!response.ok) {
    const labels = text.development
    const message = payload.error === DEVELOPMENT_ERROR.CONFLICT ? labels.conflict
      : payload.error === DEVELOPMENT_ERROR.DUPLICATE_ID ? labels.duplicateId
      : payload.error === DEVELOPMENT_ERROR.STARTING_DECK ? labels.missingStartingDeck
      : payload.error === DEVELOPMENT_ERROR.INVALID ? labels.catalogInvalid : update ? labels.saveError : labels.catalogLoadError

    throw new Error(payload.detail ? `${message} ${payload.detail}` : message)
  }

  return payload
}

export function loadCatalog(text: GameText, signal?: AbortSignal) {
  return requestCatalog<DevelopmentCatalog>(text, undefined, signal)
}

export function saveCatalog(text: GameText, update: CatalogUpdate) {
  return requestCatalog<{ id: string }>(text, update)
}

export function backupCatalog(text: GameText) {
  return requestCatalog<{ path: string }>(text, { type: DEVELOPMENT_UPDATE.BACKUP })
}
