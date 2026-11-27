import type { GameText } from '../../locales/types.ts'

export type TitleMenuItem = 'start' | 'help' | 'settings'

interface TitleMenuProps {
  items: readonly TitleMenuItem[]
  labels: Pick<GameText['title'], TitleMenuItem>
  onSelect: (item: TitleMenuItem) => void
}

export function TitleMenu({ items, labels, onSelect }: TitleMenuProps) {
  return (
    <ul className="title-menu">
      {items.map(item => (
        <li key={item}>
          <button
            type="button"
            className="menu-button"
            aria-haspopup="dialog"
            onClick={() => onSelect(item)}
          >
            {labels[item]}
          </button>
        </li>
      ))}
    </ul>
  )
}
