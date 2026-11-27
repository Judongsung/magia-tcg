// 이미지 최적화 도구가 자동 생성합니다.
// WebP가 누락되거나 불러오기에 실패하면 보존된 PNG 원본을 대신 사용합니다.

export const ASSET_FALLBACKS = Object.freeze({

});

export function normalizedAssetPath(value) {
  return String(value || '').trim().replace(/^\.\//, '');
}

export function fallbackAssetUrl(value) {
  return ASSET_FALLBACKS[normalizedAssetPath(value)] || null;
}
