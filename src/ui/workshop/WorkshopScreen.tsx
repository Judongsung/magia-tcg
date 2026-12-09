import { WORKSHOP_EDITOR, type WorkshopEditor } from '../../constants/workshop.ts'
import type { GameText } from '../../locales/types.ts'
import { HeroWorkshop } from './heroes/HeroWorkshop.tsx'
import { CardWorkshop } from './cards/CardWorkshop.tsx'

export default function WorkshopScreen({ editor, text, onBack, onBackToTitle }: {
  editor: WorkshopEditor; text: GameText; onBack: () => void; onBackToTitle: () => void
}) {
  if (editor === WORKSHOP_EDITOR.CARD) {
    return <CardWorkshop text={text} onBack={onBack} onBackToTitle={onBackToTitle} />
  }

  return <HeroWorkshop text={text} onBack={onBack} onBackToTitle={onBackToTitle} />
}
