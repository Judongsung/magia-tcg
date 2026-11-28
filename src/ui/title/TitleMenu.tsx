import { TITLE_MENU } from '../../constants/title.ts'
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
            aria-haspopup={item === TITLE_MENU.START || item === TITLE_MENU.PREVIOUS || item === TITLE_MENU.TUTORIAL ? undefined : 'dialog'}
            onClick={() => onSelect(item)}
          >
            {labels[item]}
          </button>
        </li>
      ))}
    </ul>
  )
}
