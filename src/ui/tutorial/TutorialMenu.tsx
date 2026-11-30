import { TUTORIAL_CHAPTERS, type TutorialChapter } from '../../data/tutorial/chapters.ts'
import type { GameText } from '../../locales/types.ts'
import './tutorial.css'

interface TutorialMenuProps {
  text: GameText
  completed?: TutorialChapter
  onStart: (chapter: TutorialChapter) => void
  onShowChapters: () => void
}

export function TutorialMenu({ text, completed, onStart, onShowChapters }: TutorialMenuProps) {
  const copy = text.tutorial
  const next = completed ? TUTORIAL_CHAPTERS[TUTORIAL_CHAPTERS.indexOf(completed) + 1] : undefined
  const title = completed ? copy.chapterComplete.replace('{number}', String(completed.number)) : copy.title

  return <>
    <header className="training-header">
      <h2 id="heading-tutorial">{title}</h2>
      <form method="dialog">
        <button className="menu-button menu-button--compact">{text.title.back}</button>
      </form>
    </header>
    {completed ? <div className="training-result">
      <p>{copy.chapters[completed.id].title}</p>
      <footer>
        {next && <button type="button" onClick={() => onStart(next)}>{copy.next}</button>}
        <button type="button" onClick={onShowChapters}>{copy.list}</button>
      </footer>
    </div> : <div className="training-chapters">{TUTORIAL_CHAPTERS.map(chapter => {
      const description = copy.chapters[chapter.id]

      return <section key={chapter.id} aria-label={description.title}>
        <small>{copy.chapter.replace('{number}', String(chapter.number))}</small>
        <h3>{description.title}</h3>
        <p>{description.subtitle}</p>
        <button className="menu-button" type="button" onClick={() => onStart(chapter)}>{copy.start}</button>
      </section>
    })}</div>}
  </>
}
