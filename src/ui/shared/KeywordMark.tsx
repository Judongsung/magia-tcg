import { KEYWORD_MARKS, type KeywordMarkId, type KeywordMarkShape } from '../../constants/keywordMarks.ts'

export function KeywordMark({ id }: { id: string }) {
  if (!Object.hasOwn(KEYWORD_MARKS, id)) return null

  const { outline, fill }: KeywordMarkShape = KEYWORD_MARKS[id as KeywordMarkId]

  return <svg aria-hidden="true" data-mark={id} viewBox="0 0 24 24" fill="none">
    {outline && <path d={outline} stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />}
    {fill && <path d={fill} fill="currentColor" />}
  </svg>
}
