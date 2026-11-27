export const COMBAT_IMPACT_TIERS = Object.freeze(['light', 'normal', 'heavy', 'crushing', 'extreme']);

export function attackImpactTier(value) {
  const amount = Math.max(0, Number(value) || 0);
  if (amount <= 2) return 'light';
  if (amount <= 4) return 'normal';
  if (amount <= 6) return 'heavy';
  if (amount <= 9) return 'crushing';
  return 'extreme';
}

export function damageImpactTier(value, preventedReason = null) {
  if (preventedReason) return preventedReason === 'shield' ? 'shield' : 'blocked';
  const amount = Math.max(0, Number(value) || 0);
  if (amount <= 2) return 'light';
  if (amount <= 4) return 'normal';
  if (amount <= 6) return 'heavy';
  if (amount <= 9) return 'crushing';
  return 'extreme';
}

export function impactTierRank(tier) {
  const index = COMBAT_IMPACT_TIERS.indexOf(String(tier || ''));
  return index < 0 ? 0 : index;
}

export function isHeavyImpact(tier) {
  return impactTierRank(tier) >= impactTierRank('heavy');
}

export function isCrushingImpact(tier) {
  return impactTierRank(tier) >= impactTierRank('crushing');
}
