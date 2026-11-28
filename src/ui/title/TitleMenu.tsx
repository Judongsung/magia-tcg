import type { GameText } from '../../locales/types.ts'
import type { TitleMenuItem } from './types.ts'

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
            aria-haspopup={item === 'start' || item === 'previous' || item === 'tutorial' ? undefined : 'dialog'}
            onClick={() => onSelect(item)}
          >
            {labels[item]}
          </button>
        </li>
      ))}
    </ul>
  )
}
