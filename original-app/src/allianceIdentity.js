export const ALLIANCE_IMAGE_DB_NAME = 'magia-tcg-profile-images-v1';
export const ALLIANCE_IMAGE_STORE = 'images';

export const ALLIANCE_BACKGROUND_PRESETS = Object.freeze([
  Object.freeze({ id: 'alliance-dark', label: '어두운 기록 문서', tone: 'neutral' }),
  Object.freeze({ id: 'arcane-blue', label: '청색 마법진', tone: 'tower' }),
  Object.freeze({ id: 'sealed-crimson', label: '검붉은 봉인 문서', tone: 'cult' }),
]);

export const ALLIANCE_BACKGROUND_TONES = Object.freeze([
  Object.freeze({ id: 'dark', label: '어둡게', overlay: 0.66, saturation: 0.62 }),
  Object.freeze({ id: 'normal', label: '보통', overlay: 0.52, saturation: 0.76 }),
  Object.freeze({ id: 'vivid', label: '선명하게', overlay: 0.40, saturation: 0.90 }),
]);


// 미리보기와 저장 이미지가 같은 정보 위계와 비율을 사용하도록 한곳에서 관리한다.
export const ALLIANCE_CARD_LAYOUT = Object.freeze({
  preview: Object.freeze({ sidePadding: 7, portraitWidth: 27, bodyGap: 4.25, favoriteWidth: 25.3, favoriteGap: 2.75 }),
  canvas: Object.freeze({
    // 좌표는 1600×1000 논리 해상도를 기준으로 한다. 저장 시 이 좌표계를
    // 1×/1.5×/2×로 확대해 같은 배치를 더 높은 실제 픽셀 수로 렌더링한다.
    width: 1600,
    height: 1000,
    frame: Object.freeze({ x: 58, y: 58, width: 1484, height: 884 }),
    portrait: Object.freeze({ x: 112, y: 220, width: 430, height: 540 }),
    info: Object.freeze({ x: 610, right: 1480, nameY: 318, styleLabelY: 414, styleY: 474, favoriteLabelY: 558, favoriteY: 588 }),
    favorite: Object.freeze({ width: 220, height: 220, gap: 24, artHeight: 142 }),
  }),
});

export const ALLIANCE_EXPORT_SIZES = Object.freeze([
  Object.freeze({ id: 'standard', label: '표준', scale: 1, width: 1600, height: 1000 }),
  Object.freeze({ id: 'high', label: '고화질', scale: 1.5, width: 2400, height: 1500 }),
  Object.freeze({ id: 'ultra', label: '최고 화질', scale: 2, width: 3200, height: 2000 }),
]);

export const ALLIANCE_PLAYSTYLE_OPTIONS = Object.freeze({
  pace: Object.freeze([
    Object.freeze({ id: 'fast', label: '속전속결', short: '속전속결' }),
    Object.freeze({ id: 'balanced', label: '균형 운영', short: '균형 운영' }),
    Object.freeze({ id: 'late', label: '장기전 선호', short: '장기전' }),
  ]),
  victory: Object.freeze([
    Object.freeze({ id: 'board', label: '전장 중심', short: '전장' }),
    Object.freeze({ id: 'direct', label: '직접 피해', short: '직접 피해' }),
    Object.freeze({ id: 'combo', label: '연계 중심', short: '연계' }),
    Object.freeze({ id: 'resource', label: '자원 압박', short: '자원 압박' }),
    Object.freeze({ id: 'lead', label: '주역 중심', short: '주역 중심' }),
    Object.freeze({ id: 'trick', label: '변칙 전술', short: '변칙 전술' }),
  ]),
  temperament: Object.freeze([
    Object.freeze({ id: 'stable', label: '안정적 운영', short: '안정적' }),
    Object.freeze({ id: 'calculated', label: '계산적 운영', short: '계산적' }),
    Object.freeze({ id: 'aggressive', label: '공격적 운영', short: '공격적' }),
    Object.freeze({ id: 'bold', label: '과감한 운영', short: '과감함' }),
    Object.freeze({ id: 'flexible', label: '유연한 운영', short: '유연함' }),
    Object.freeze({ id: 'persistent', label: '집요한 운영', short: '집요함' }),
  ]),
});

const cropNumber = (value, min, max, fallback) => Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : fallback));

export function normalizeAllianceCrop(source = {}) {
  return {
    x: cropNumber(source?.x, 0, 1, 0.5),
    y: cropNumber(source?.y, 0, 1, 0.5),
    zoom: cropNumber(source?.zoom, 1, 3, 1),
  };
}

function normalizeImageSource(source = {}, { background = false } = {}) {
  const sourceType = ['default', 'gameArt', 'local'].includes(source?.sourceType) ? source.sourceType : 'default';
  const kind = ['card', 'hero'].includes(source?.kind) ? source.kind : null;
  const id = typeof source?.id === 'string' && source.id ? source.id : null;
  const localKey = typeof source?.localKey === 'string' && source.localKey ? source.localKey : null;
  const normalized = {
    sourceType,
    kind: sourceType === 'gameArt' ? kind : null,
    id: sourceType === 'gameArt' ? id : null,
    localKey: sourceType === 'local' ? localKey : null,
    crop: normalizeAllianceCrop(source?.crop),
  };
  if (background) {
    normalized.presetId = ALLIANCE_BACKGROUND_PRESETS.some(item => item.id === source?.presetId) ? source.presetId : 'alliance-dark';
    normalized.tone = ALLIANCE_BACKGROUND_TONES.some(item => item.id === source?.tone) ? source.tone : 'dark';
  }
  if (sourceType === 'gameArt' && (!kind || !id)) normalized.sourceType = 'default';
  if (sourceType === 'local' && !localKey) normalized.sourceType = 'default';
  return normalized;
}

export function normalizeAllianceIdentity(source = {}) {
  const choice = (group, value, fallback) => ALLIANCE_PLAYSTYLE_OPTIONS[group].some(item => item.id === value) ? value : fallback;
  const favorites = [...new Set((Array.isArray(source?.favoriteCardIds) ? source.favoriteCardIds : []).map(String).filter(Boolean))].slice(0, 3);
  return {
    version: 2,
    portrait: normalizeImageSource(source?.portrait),
    background: normalizeImageSource(source?.background, { background: true }),
    favoriteCardIds: favorites,
    display: {
      recordNumber: source?.display?.recordNumber === true,
      favoriteCards: source?.display?.favoriteCards !== false,
    },
    playStyle: {
      pace: choice('pace', source?.playStyle?.pace, 'balanced'),
      victory: choice('victory', source?.playStyle?.victory, 'board'),
      temperament: choice('temperament', source?.playStyle?.temperament, 'calculated'),
    },
  };
}

export function playStyleLabels(identity) {
  const normalized = normalizeAllianceIdentity(identity);
  return ['pace', 'victory', 'temperament'].map(group => {
    const id = normalized.playStyle[group];
    return ALLIANCE_PLAYSTYLE_OPTIONS[group].find(item => item.id === id)?.label || id;
  });
}

export function allianceSerial(profile) {
  const seed = `${profile?.createdAt || ''}|${profile?.nickname || ''}|MAGIA`;
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(10).padStart(10, '0');
}

export function allianceSerialLabel(profile) {
  const serial = allianceSerial(profile).slice(0, 8);
  return `${serial.slice(0, 4)}-${serial.slice(4)}`;
}

function openImageDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('이 브라우저는 로컬 프로필 이미지 저장을 지원하지 않습니다.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(ALLIANCE_IMAGE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(ALLIANCE_IMAGE_STORE)) database.createObjectStore(ALLIANCE_IMAGE_STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('프로필 이미지 저장소를 열지 못했습니다.'));
  });
}

export async function putAllianceImage(blob, { key = null, name = '', slot = 'image' } = {}) {
  if (!(blob instanceof Blob) || !String(blob.type || '').startsWith('image/')) throw new Error('이미지 파일만 저장할 수 있습니다.');
  const generated = key || `alliance-${slot}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const database = await openImageDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(ALLIANCE_IMAGE_STORE, 'readwrite');
      transaction.objectStore(ALLIANCE_IMAGE_STORE).put({ key: generated, blob, name: String(name || ''), type: blob.type, size: blob.size, updatedAt: new Date().toISOString() });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('프로필 이미지를 저장하지 못했습니다.'));
      transaction.onabort = () => reject(transaction.error || new Error('프로필 이미지 저장이 취소되었습니다.'));
    });
    return generated;
  } finally {
    database.close();
  }
}

export async function getAllianceImage(key) {
  if (!key) return null;
  const database = await openImageDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(ALLIANCE_IMAGE_STORE, 'readonly');
      const request = transaction.objectStore(ALLIANCE_IMAGE_STORE).get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('프로필 이미지를 읽지 못했습니다.'));
    });
  } finally {
    database.close();
  }
}

export async function deleteAllianceImage(key) {
  if (!key || typeof indexedDB === 'undefined') return false;
  const database = await openImageDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(ALLIANCE_IMAGE_STORE, 'readwrite');
      transaction.objectStore(ALLIANCE_IMAGE_STORE).delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('프로필 이미지를 삭제하지 못했습니다.'));
    });
    return true;
  } finally {
    database.close();
  }
}

async function decodeImageBlob(blob) {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  if (typeof Image === 'undefined' || typeof URL === 'undefined') throw new Error('이 브라우저에서는 이미지를 해석할 수 없습니다.');
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('이미지 파일을 해석하지 못했습니다.'));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasBlob(canvas, type, quality) {
  if (typeof canvas?.convertToBlob === 'function') return canvas.convertToBlob({ type, quality });
  if (typeof canvas?.toBlob !== 'function') return Promise.reject(new Error('이 브라우저는 이미지 변환을 지원하지 않습니다.'));
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('이미지 변환 결과가 비어 있습니다.')), type, quality));
}

export async function prepareAllianceLocalImage(file, { maxDimension = 4096, quality = 0.96, preserveOriginal = true } = {}) {
  if (!(file instanceof Blob) || !String(file.type || '').match(/^image\/(?:png|jpeg|webp)$/)) throw new Error('PNG, JPG 또는 WebP 이미지를 선택하십시오.');
  const decoded = await decodeImageBlob(file);
  try {
    const width = Number(decoded.naturalWidth || decoded.width || 0);
    const height = Number(decoded.naturalHeight || decoded.height || 0);
    if (!width || !height) throw new Error('이미지 크기를 확인하지 못했습니다.');
    const limit = Math.max(1600, Number(maxDimension) || 4096);
    const withinLimit = Math.max(width, height) <= limit;
    if (preserveOriginal && withinLimit) {
      // 미리보기용 축소본을 저장 이미지에 다시 확대하던 흐림을 막기 위해
      // 지원 범위 안의 파일은 재압축하지 않고 원본 바이트를 그대로 보관한다.
      return {
        blob: file.slice(0, file.size, file.type),
        width,
        height,
        originalWidth: width,
        originalHeight: height,
        originalPreserved: true,
      };
    }
    const scale = Math.min(1, limit / Math.max(width, height));
    const outputWidth = Math.max(1, Math.round(width * scale));
    const outputHeight = Math.max(1, Math.round(height * scale));
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(outputWidth, outputHeight) : document.createElement('canvas');
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) throw new Error('이미지 변환 캔버스를 만들지 못했습니다.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(decoded, 0, 0, outputWidth, outputHeight);
    let blob;
    try { blob = await canvasBlob(canvas, 'image/webp', quality); }
    catch { blob = file.slice(0, file.size, file.type); }
    return {
      blob,
      width: outputWidth,
      height: outputHeight,
      originalWidth: width,
      originalHeight: height,
      originalPreserved: false,
    };
  } finally {
    decoded.close?.();
  }
}
