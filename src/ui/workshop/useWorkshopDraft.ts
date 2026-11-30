import { useRef, useState } from 'react'

export function useWorkshopDraft<T extends object>(create: () => T) {
  const [draft, setDraft] = useState<T | null>(create)
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null)
  const baseline = useRef(draft)

  function open(next: T | null) {
    baseline.current = next
    setDraft(next)
  }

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

  function confirmNavigation(save?: () => boolean) {
    if (!pendingNavigation || (save && !save())) return

    cancelNavigation()
    pendingNavigation()
  }

  return { draft, open, edit, navigate, pendingNavigation, cancelNavigation, confirmNavigation }
}
