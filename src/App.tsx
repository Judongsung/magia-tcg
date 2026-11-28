import { cards } from './data/cards/index.ts'
import { CardFrame } from './ui/shared/CardFrame.tsx'
import { getGameText } from './locales/index.ts'
import { TitleScreen } from './ui/title/TitleScreen.tsx'

const text = getGameText(document.documentElement.lang)
const example = cards.find(card => card.id === 'seria-knotclaw-spiderling')

export default function App() {
  return <TitleScreen locale={text}
    exampleCard={example && <CardFrame card={example} text={text} />} />
}
