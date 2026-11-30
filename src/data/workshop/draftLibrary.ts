interface StoredDraft {
  id: string
  includedInGame?: boolean
}

function storedId(value: unknown) {
  if (!value || typeof value !== 'object' || !('id' in value)) return

  return value.id
}

export function createDraftLibrary<T extends StoredDraft>(key: string, parse: (value: unknown) => T) {
  function read() {
    const raw = localStorage.getItem(key)
    const records: unknown = raw === null ? [] : JSON.parse(raw)

    if (!Array.isArray(records)) throw new Error(`Invalid workshop library: ${key}`)

    const ids = new Set<unknown>()
    const duplicates = new Set<unknown>()

    for (const record of records) {
      const id = storedId(record)

      if (id === undefined) continue
      if (ids.has(id)) duplicates.add(id)
      ids.add(id)
    }

    const drafts = new Map<string, { index: number; draft: T }>()
    let loadFailed = false

    for (const [index, record] of records.entries()) {
      try {
        const draft = parse(record)

        if (duplicates.has(draft.id)) throw new Error(`Duplicate workshop draft ID: ${draft.id}`)
        drafts.set(draft.id, { index, draft })
      } catch (error) {
        loadFailed = true
        console.error('Could not load workshop draft', key, index, error)
      }
    }

    return { records: records as unknown[], drafts, loadFailed }
  }

  function list() {
    const { drafts, loadFailed } = read()

    return { entries: Array.from(drafts.values(), entry => entry.draft), loadFailed }
  }

  function update(id: string, change: (draft: T | undefined) => T | undefined) {
    const { records, drafts } = read()
    const current = drafts.get(id)

    if (!current && records.some(record => storedId(record) === id)) {
      throw new Error(`Cannot overwrite unreadable workshop draft: ${id}`)
    }

    const next = change(current?.draft)
    const entries = Array.from(drafts.values(), entry => entry.draft)

    if (next === current?.draft) return entries
    if (current) {
      const position = entries.indexOf(current.draft)

      if (next) {
        records[current.index] = next
        entries[position] = next
      } else {
        records.splice(current.index, 1)
        entries.splice(position, 1)
      }
    } else if (next) {
      records.push(next)
      entries.push(next)
    }
    localStorage.setItem(key, JSON.stringify(records))

    return entries
  }

  return { list, update }
}
