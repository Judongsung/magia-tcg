import { useCallback, useRef, useState } from 'react'

export function useWorkshopDraft<T extends object>(create: () => T | null) {
  const [draft, setDraft] = useState<T | null>(create)
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null)
  const baseline = useRef(draft)

  const open = useCallback((next: T | null, unsaved = false) => {
    baseline.current = unsaved ? null : next
    setDraft(next)
  }, [])

  function edit(changes: Partial<T>) {
    setDraft(current => current && { ...current, ...changes })
  }

  function navigate(next: () => void, onPrompt?: () => void) {
    if (draft !== baseline.current && JSON.stringify(draft) !== JSON.stringify(baseline.current)) {
      onPrompt?.()
      setPendingNavigation(() => next)

      return
    }
    next()
  }

  function cancelNavigation() {
    setPendingNavigation(null)
  }

  async function confirmNavigation(save?: () => boolean | Promise<boolean>) {
    if (!pendingNavigation || (save && !await save())) return

    cancelNavigation()
    pendingNavigation()
  }

  return { draft, open, edit, navigate, pendingNavigation, cancelNavigation, confirmNavigation }
}
