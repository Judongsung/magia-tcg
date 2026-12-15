import { useState } from 'react'

export function useMultiSelection() {
  const [selected, setSelected] = useState(() => new Set<number>())

  function toggle(id: number, exclusive = false) {
    setSelected(previous => {
      const next = exclusive ? new Set<number>() : new Set(previous)

      if (previous.has(id)) next.delete(id)
      else next.add(id)

      return next
    })
  }

  function clear() {
    setSelected(previous => previous.size ? new Set<number>() : previous)
  }

  return { selected, toggle, clear }
}
