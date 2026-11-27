function isUnitCard(card) {
  return card?.type === 'unit';
}

function staticFilterMayMatch(card, filter = {}) {
  if (!isUnitCard(card)) return false;
  if (filter.cardId && card.id !== filter.cardId) return false;
  if (filter.tag && !(card.tags || []).includes(filter.tag)) return false;
  if (filter.token !== undefined && (card.token === true) !== filter.token) return false;
  // status, damaged, equipped, connected, linkedToEnemy는 경기 상태에 따라 달라진다.
  // 정적 검증에서는 해당 조건을 만족할 가능성이 있다고 보고 보수적으로 포함한다.
  return true;
}

export function possibleAttackCopyTargets(sourceCard, aura, cards) {
  if (!sourceCard || aura?.type !== 'setAttackFromSource') return [];
  if (aura.target === 'self') {
    return staticFilterMayMatch(sourceCard, aura.filter || {}) ? [sourceCard] : [];
  }
  if (!['allFriendlyUnits', 'allOtherFriendlyUnits', 'allEnemyUnits'].includes(aura.target)) return [];
  return cards.filter(card => staticFilterMayMatch(card, aura.filter || {}));
}

export function buildAttackCopyAuraGraph(cards = []) {
  const graph = new Map(cards.filter(isUnitCard).map(card => [card.id, []]));
  for (const source of cards.filter(isUnitCard)) {
    for (const [auraIndex, aura] of (source.auras || []).entries()) {
      if (aura.type !== 'setAttackFromSource') continue;
      for (const target of possibleAttackCopyTargets(source, aura, cards)) {
        graph.get(source.id).push({
          from: source.id,
          to: target.id,
          auraIndex,
          targetSelector: aura.target,
        });
      }
    }
  }
  return graph;
}

function canonicalCycleKey(nodes) {
  const body = nodes.slice(0, -1);
  if (!body.length) return '';
  const rotations = body.map((_, index) => [...body.slice(index), ...body.slice(0, index)]);
  const reversed = [...body].reverse();
  rotations.push(...reversed.map((_, index) => [...reversed.slice(index), ...reversed.slice(0, index)]));
  return rotations.map(row => row.join('>')).sort()[0];
}

export function findDirectedCycles(graph) {
  const color = new Map();
  const stack = [];
  const stackIndex = new Map();
  const cycles = [];
  const seen = new Set();

  const visit = node => {
    color.set(node, 1);
    stackIndex.set(node, stack.length);
    stack.push(node);
    for (const edge of graph.get(node) || []) {
      const next = edge.to;
      if (!graph.has(next)) continue;
      if ((color.get(next) || 0) === 0) {
        visit(next);
      } else if (color.get(next) === 1) {
        const start = stackIndex.get(next);
        const nodes = [...stack.slice(start), next];
        const key = canonicalCycleKey(nodes);
        if (!seen.has(key)) {
          seen.add(key);
          cycles.push({ nodes });
        }
      }
    }
    stack.pop();
    stackIndex.delete(node);
    color.set(node, 2);
  };

  for (const node of graph.keys()) if ((color.get(node) || 0) === 0) visit(node);
  return cycles;
}

export function analyzeAttackCopyAuraCycles(cards = []) {
  const graph = buildAttackCopyAuraGraph(cards);
  const cardMap = new Map(cards.map(card => [card.id, card]));
  return findDirectedCycles(graph).map(cycle => ({
    ...cycle,
    labels: cycle.nodes.map(id => {
      const card = cardMap.get(id);
      return card ? `${card.name}(${card.id})` : id;
    }),
  }));
}

export function formatAttackCopyAuraCycle(cycle) {
  return `공격력 복사 오라 순환 참조: ${cycle.labels.join(' → ')}`;
}

export function assertNoAttackCopyAuraCycles(cards = []) {
  const cycles = analyzeAttackCopyAuraCycles(cards);
  if (cycles.length) throw new Error(formatAttackCopyAuraCycle(cycles[0]));
  return true;
}
