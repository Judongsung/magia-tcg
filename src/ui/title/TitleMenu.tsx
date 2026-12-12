import { TITLE_MENU } from '../../constants/title.ts'
import type { GameText } from '../../locales/types.ts'
import type { TitleMenuItem } from './types.ts'

const DIALOG_ITEMS = new Set<TitleMenuItem>([
  TITLE_MENU.START, TITLE_MENU.TUTORIAL, TITLE_MENU.ENCYCLOPEDIA, TITLE_MENU.WORKSHOP, TITLE_MENU.SETTINGS, TITLE_MENU.FREE_BATTLE,
  TITLE_MENU.ADVENTURE_RESTART, TITLE_MENU.DEVELOPMENT, TITLE_MENU.CREDITS,
])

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
            aria-haspopup={DIALOG_ITEMS.has(item) ? 'dialog' : undefined}
            onClick={() => onSelect(item)}
          >
            <span>{labels[item]}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
