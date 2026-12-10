import type { ReactNode } from 'react'
import type { GameText } from '../../../locales/types.ts'

export function BattleHeader({ heading, subtitle, headerContent, text, training, autoWin, resultAction, continueFromResult,
  reset, requestLeave, showNavigation }: {
  heading: string
  subtitle?: string
  headerContent?: ReactNode
  text: GameText
  training: boolean
  autoWin: ReactNode
  resultAction: string
  continueFromResult?: () => void
  reset: () => void
  requestLeave: () => void
  showNavigation: boolean
}) {
  const labels = text.battle

  return <header className="arena-top">
    <div className="arena-title">
      <i className="arena-emblem" aria-hidden="true">✦</i>
      <h1>{heading}</h1>
      {subtitle && <span>{subtitle}</span>}
    </div>
    {headerContent && <div className="arena-top__content">{headerContent}</div>}
    <nav>
      {autoWin}
      {continueFromResult && <button type="button" onClick={continueFromResult}>{resultAction}</button>}
      {showNavigation && <>
        <button type="button" onClick={reset}>↻ <span>{training ? text.tutorial.restart : labels.resetSample}</span></button>
        <button type="button" onClick={requestLeave}>{training ? text.tutorial.leave : labels.leaveBoard} ↗</button>
      </>}
    </nav>
  </header>
}
