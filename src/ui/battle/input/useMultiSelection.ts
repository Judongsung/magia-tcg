import { useState } from 'react'

export function useMultiSelection() {
  const [selected, setSelected] = useState(() => new Set<number>())

  function toggle(id: number) {
    setSelected(previous => {
      const next = new Set(previous)

      if (next.has(id)) next.delete(id)
      else next.add(id)

      return next
    })
  }

  function clear() {
    setSelected(previous => previous.size ? new Set<number>() : previous)
  }

  return { selected, toggle, clear }
}
