interface WorkshopChip {
  id: string | number
  name: string
  removeLabel: string
}

export function WorkshopChips({ label, chips, onRemove, removeDisabled = false, stacked = false }: {
  label: string; chips: readonly WorkshopChip[]; onRemove: (index: number) => void; removeDisabled?: boolean; stacked?: boolean
}) {
  if (chips.length === 0) return null

  return <ul className="card-workshop__selected-tags" data-stacked={stacked || undefined} aria-label={label}>
    {chips.map(({ id, name, removeLabel }, index) => (
      <li className="card-workshop__tag" key={id}>
        <span>{name}</span>
        <button type="button" aria-label={removeLabel} disabled={removeDisabled} onClick={() => onRemove(index)} />
      </li>
    ))}
  </ul>
}
