import './filter-tabs.css'

export function FilterTabs<T extends string | null>({ label, options, selected, onSelect }: {
  label: string
  options: { id: T; name: string }[]
  selected: T
  onSelect: (id: T) => void
}) {
  return <div className="filter-tabs" role="group" aria-label={label}>
    {options.map(({ id, name }) => <button key={id ?? ''} type="button" aria-pressed={selected === id}
      onClick={() => onSelect(id)}>{name}</button>)}
  </div>
}
