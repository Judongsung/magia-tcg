import { useRef, useState } from 'react'

export function useWorkshopDraft<T extends object>(create: () => T) {
  const [draft, setDraft] = useState<T | null>(create)
  const baseline = useRef(draft)

  function open(next: T | null) {
    baseline.current = next
    setDraft(next)
  }

  function edit(changes: Partial<T>) {
    setDraft(current => current && { ...current, ...changes })
  }

  function hasChanges() {
    return draft !== baseline.current && JSON.stringify(draft) !== JSON.stringify(baseline.current)
  }

  return { draft, open, edit, hasChanges }
}
