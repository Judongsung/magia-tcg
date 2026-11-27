import { getGameText } from './locales/index.ts'
import { TitleScreen } from './ui/title/TitleScreen.tsx'

const text = getGameText(document.documentElement.lang)

export default function App() {
  return <TitleScreen text={text.title} />
}
