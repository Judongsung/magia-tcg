import type { RuleTextPart } from '../../locales/types.ts'

export function KeywordText({ text, textParts }: { text: string; textParts?: RuleTextPart[] }) {
  if (!textParts) return text

  return textParts.map((part, index) => typeof part === 'string'
    ? part
    : 'keywordId' in part ? <b key={index}>{part.name}</b> : part.name)
}
