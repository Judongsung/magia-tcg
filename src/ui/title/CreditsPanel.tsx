import type { Ref } from 'react'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { CardSigil } from '../shared/cards/CardSigil.tsx'
import { TitlePanel } from './TitlePanel.tsx'

const ICON_CREDITS = [
  { type: CARD_TYPES.UNIT, label: 'Hood designed by Magnific from Flaticon', url: 'https://www.flaticon.com/kr/free-icon/hood_3786543' },
  { type: CARD_TYPES.PROJECT, label: 'Map designed by adriansyah from Flaticon', url: 'https://www.flaticon.com/kr/free-icon/map_4671636' },
  { type: CARD_TYPES.EQUIPMENT, label: 'Breastplate by Lorc · Game-icons.net', url: 'https://game-icons.net/1x1/lorc/breastplate.html' },
] as const

export function CreditsPanel({ text, ref }: { text: GameText; ref: Ref<HTMLDialogElement> }) {
  const labels = text.title.creditLabels

  return <TitlePanel ref={ref} className="credits-panel" aria-labelledby="heading-credits">
    <h2 id="heading-credits">{text.title.credits}</h2>
    <h3>{labels.original}</h3>
    <a href="https://thelandsofmagi.neocities.org/landsofmagi/" target="_blank" rel="noreferrer">{labels.originalTitle}</a>
    <h3>{labels.icons}</h3>
    <ul>
      {ICON_CREDITS.map(({ type, label, url }) => <li key={type}>
        <CardSigil type={type} labels={text.cardFrame} />
        <a href={url} target="_blank" rel="noreferrer">{label}</a>
        {type === CARD_TYPES.EQUIPMENT && <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>}
      </li>)}
    </ul>
    <h3>{labels.fonts}</h3>
    <ul>
      <li><a href={import.meta.env.BASE_URL + 'fonts/nanum-wairdeu/OFL.txt'} target="_blank" rel="noreferrer">{labels.titleFont}</a></li>
      <li><a href={import.meta.env.BASE_URL + 'fonts/pretendard/OFL.txt'} target="_blank" rel="noreferrer">{labels.bodyFont}</a></li>
    </ul>
    <h3>{labels.tools}</h3>
    <span>{labels.models}</span>
    <form method="dialog" className="title-panel__actions">
      <button className="menu-button" autoFocus>{text.title.back}</button>
    </form>
  </TitlePanel>
}
