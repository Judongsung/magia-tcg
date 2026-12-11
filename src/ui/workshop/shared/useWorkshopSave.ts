import { useState } from 'react'
import type { CatalogSource } from '../../../workshop/developmentCatalog.ts'

const STORAGE_QUOTA_ERROR = 'QuotaExceededError'

export type WorkshopPublisher<Source extends CatalogSource> = (source: Source, id: string) => Promise<void>

export function workshopSaveError(error: unknown, fallback: string, quotaMessage: string, publishing = false) {
  if (publishing && error instanceof Error) return error.message

  return error instanceof DOMException && error.name === STORAGE_QUOTA_ERROR ? quotaMessage : fallback
}

export function useWorkshopSave<Source extends CatalogSource>(publish?: WorkshopPublisher<Source>) {
  const [publishing, setPublishing] = useState(false)

  async function persist<T>(saveLocal: () => T, officialId: string | undefined, source: () => Source): Promise<T | undefined> {
    if (!publish) return saveLocal()
    if (!officialId) throw new Error('Missing official catalog ID')

    setPublishing(true)
    try {
      await publish(source(), officialId)
    } finally {
      setPublishing(false)
    }
  }

  return { persist, publishing }
}
