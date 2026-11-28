import { TITLE_MENU } from '../../constants/title.ts'
export type TitleMenuItem = (typeof TITLE_MENU)[keyof typeof TITLE_MENU]
