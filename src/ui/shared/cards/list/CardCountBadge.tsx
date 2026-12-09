import './card-count-badge.css'

export function CardCountBadge({ count }: { count: number }) {
  return <span className="card-count-badge">×{count}</span>
}
