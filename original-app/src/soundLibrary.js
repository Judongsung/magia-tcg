export const SOUND_LIBRARY_SCHEMA_VERSION = 1;
export const SOUND_LIBRARY_DB_NAME = 'magia-tcg-sound-library';
export const SOUND_LIBRARY_DB_VERSION = 2;
export const PACKAGED_SOUND_PACK_URL = './assets/audio/sound-pack.json';
export const PACKAGED_MUSIC_PACK_URL = './assets/audio/music-pack.json';

const FILE_STORE = 'files';
const MAPPING_STORE = 'mappings';
const MUSIC_FILE_STORE = 'musicFiles';
const MUSIC_MAPPING_STORE = 'musicMappings';
const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_EVENT_FILES = 8;
const MAX_PACK_BYTES = 96 * 1024 * 1024;
const MAX_MUSIC_FILE_BYTES = 32 * 1024 * 1024;
const MAX_MUSIC_SLOT_FILES = 12;
const MAX_MUSIC_PACK_BYTES = 256 * 1024 * 1024;

export const SOUND_EVENT_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'ui', label: '카드·UI' }),
  Object.freeze({ id: 'combat', label: '전투' }),
  Object.freeze({ id: 'magic', label: '마법·상태' }),
  Object.freeze({ id: 'system', label: '시스템' }),
]);

export const SFX_EVENT_DEFINITIONS = Object.freeze([
  Object.freeze({ id: 'card', category: 'ui', label: '카드 선택', description: '손패 카드나 음향 시험 버튼을 선택할 때 재생합니다.', fallback: Object.freeze({ name: 'card', detail: {} }) }),
  Object.freeze({ id: 'draw', category: 'ui', label: '카드 뽑기', description: '카드가 손으로 들어올 때 재생합니다.', fallback: Object.freeze({ name: 'draw', detail: {} }) }),
  Object.freeze({ id: 'turn', category: 'ui', label: '턴 시작', description: '새 턴이 시작될 때 재생합니다.', fallback: Object.freeze({ name: 'turn', detail: {} }) }),
  Object.freeze({ id: 'summon', category: 'magic', label: '하수인 소환', description: '하수인 카드를 사용해 전장에 소환할 때 재생합니다.', fallback: Object.freeze({ name: 'summon', detail: {} }) }),
  Object.freeze({ id: 'spell', category: 'magic', label: '일반 주문', description: '일반 주문 카드를 사용할 때 재생합니다.', fallback: Object.freeze({ name: 'spell', detail: {} }) }),
  Object.freeze({ id: 'forbidden', category: 'magic', label: '금단마도', description: '금단마도급 대형 주문 연출에서 재생합니다.', fallback: Object.freeze({ name: 'forbidden', detail: {} }) }),
  Object.freeze({ id: 'equipment', category: 'combat', label: '장비 장착', description: '장비 카드를 하수인에게 장착할 때 재생합니다.', fallback: Object.freeze({ name: 'equipment', detail: {} }) }),
  Object.freeze({ id: 'attack-light', category: 'combat', label: '공격 · 약', description: '낮은 공격력의 공격이 시작될 때 재생합니다.', fallback: Object.freeze({ name: 'attack', detail: Object.freeze({ impactTier: 'light' }) }) }),
  Object.freeze({ id: 'attack-normal', category: 'combat', label: '공격 · 보통', description: '일반적인 공격이 시작될 때 재생합니다.', fallback: Object.freeze({ name: 'attack', detail: Object.freeze({ impactTier: 'normal' }) }) }),
  Object.freeze({ id: 'attack-heavy', category: 'combat', label: '공격 · 강', description: '강력·압도 등급의 공격이 시작될 때 재생합니다.', fallback: Object.freeze({ name: 'attack', detail: Object.freeze({ impactTier: 'heavy' }) }) }),
  Object.freeze({ id: 'damage-light', category: 'combat', label: '피해 · 약', description: '작은 피해가 적용될 때 재생합니다.', fallback: Object.freeze({ name: 'damage', detail: Object.freeze({ impactTier: 'light', amount: 1 }) }) }),
  Object.freeze({ id: 'damage-normal', category: 'combat', label: '피해 · 보통', description: '일반적인 피해가 적용될 때 재생합니다.', fallback: Object.freeze({ name: 'damage', detail: Object.freeze({ impactTier: 'normal', amount: 3 }) }) }),
  Object.freeze({ id: 'damage-heavy', category: 'combat', label: '피해 · 강', description: '큰 피해나 압도적인 피해가 적용될 때 재생합니다.', fallback: Object.freeze({ name: 'damage', detail: Object.freeze({ impactTier: 'heavy', amount: 7 }) }) }),
  Object.freeze({ id: 'shield', category: 'combat', label: '보호막 방어', description: '보호막이 피해를 막아낼 때 재생합니다.', fallback: Object.freeze({ name: 'shield', detail: Object.freeze({ requestedAmount: 4 }) }) }),
  Object.freeze({ id: 'death', category: 'combat', label: '하수인 사망', description: '하수인이 사망해 전장에서 제거될 때 재생합니다.', fallback: Object.freeze({ name: 'death', detail: {} }) }),
  Object.freeze({ id: 'heal', category: 'magic', label: '치유·봉합', description: '영웅 치유 또는 하수인 봉합이 적용될 때 재생합니다.', fallback: Object.freeze({ name: 'heal', detail: {} }) }),
  Object.freeze({ id: 'poison', category: 'magic', label: '중독', description: '중독 계열 상태가 적용되거나 중독 피해가 발생할 때 재생합니다.', fallback: Object.freeze({ name: 'poison', detail: {} }) }),
  Object.freeze({ id: 'exile', category: 'magic', label: '유폐', description: '카드나 하수인이 유폐 영역으로 이동할 때 재생합니다.', fallback: Object.freeze({ name: 'exile', detail: {} }) }),
  Object.freeze({ id: 'connect', category: 'magic', label: '연결·프로젝트', description: '연결 생성·해제, 프로젝트 진행에 재생합니다.', fallback: Object.freeze({ name: 'connect', detail: {} }) }),
  Object.freeze({ id: 'versus', category: 'system', label: '대전 시작', description: 'VS 화면과 대전 진입 연출에서 재생합니다.', fallback: Object.freeze({ name: 'versus', detail: {} }) }),
  Object.freeze({ id: 'victory', category: 'system', label: '승리', description: '플레이어 승리 또는 프로젝트 완료 연출에서 재생합니다.', fallback: Object.freeze({ name: 'victory', detail: {} }) }),
  Object.freeze({ id: 'defeat', category: 'system', label: '패배', description: '플레이어 패배 결과에서 재생합니다.', fallback: Object.freeze({ name: 'defeat', detail: {} }) }),
]);

const SOUND_EVENT_BY_ID = new Map(SFX_EVENT_DEFINITIONS.map(definition => [definition.id, definition]));
export const MUSIC_SLOT_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'base', label: '기본·메뉴' }),
  Object.freeze({ id: 'battle', label: '대전' }),
  Object.freeze({ id: 'situation', label: '대전 상황별' }),
]);

export const MUSIC_SLOT_DEFINITIONS = Object.freeze([
  Object.freeze({ id: 'lobby', category: 'base', label: '로비 음악', description: '게임의 기본 배경음악입니다. 별도 음악이 없는 메뉴에서도 이 곡을 사용합니다.', mode: 'single' }),
  Object.freeze({ id: 'menu-title', category: 'base', label: '타이틀 화면', description: '타이틀 화면 전용 음악입니다. 설정하지 않으면 로비 음악을 사용합니다.', mode: 'single', fallbackSlot: 'lobby' }),
  Object.freeze({ id: 'menu-game', category: 'base', label: '대전 준비', description: '상대와 난이도를 고르는 대전 준비 화면 음악입니다. 설정하지 않으면 로비 음악을 사용합니다.', mode: 'single', fallbackSlot: 'lobby' }),
  Object.freeze({ id: 'menu-decks', category: 'base', label: '덱·카드 목록', description: '내 덱과 카드 목록 화면 음악입니다. 설정하지 않으면 로비 음악을 사용합니다.', mode: 'single', fallbackSlot: 'lobby' }),
  Object.freeze({ id: 'menu-dev', category: 'base', label: '제작 도구', description: '일러스트·음향·테스트 제작 도구 화면 음악입니다. 설정하지 않으면 로비 음악을 사용합니다.', mode: 'single', fallbackSlot: 'lobby' }),
  Object.freeze({ id: 'menu-settings', category: 'base', label: '설정·데이터', description: '설정과 데이터 관리 화면 음악입니다. 설정하지 않으면 로비 음악을 사용합니다.', mode: 'single', fallbackSlot: 'lobby' }),
  Object.freeze({ id: 'menu-help', category: 'base', label: '도움말·훈련', description: '도움말과 튜토리얼 화면 음악입니다. 설정하지 않으면 로비 음악을 사용합니다.', mode: 'single', fallbackSlot: 'lobby' }),
  Object.freeze({ id: 'menu-profile', category: 'base', label: '프로필·첫 설정', description: '프로필 카드와 첫 실행 화면 음악입니다. 설정하지 않으면 로비 음악을 사용합니다.', mode: 'single', fallbackSlot: 'lobby' }),
  Object.freeze({ id: 'battle', category: 'battle', label: '일반 대전 음악', description: '대전 중 기본으로 재생합니다. 활성화한 곡이 여러 개면 같은 곡의 연속 반복을 피해서 무작위 재생합니다.', mode: 'pool' }),
  Object.freeze({ id: 'battle-player-danger', category: 'situation', label: '내 생명력이 낮을 때', description: '내 영웅 생명력이 10 이하일 때 일반 대전 음악보다 우선합니다. 활성 곡이 없으면 일반 사용자 대전 음악을 계속 재생하며, 사용자 대전 음악도 없으면 기존 낮은 생명력 음악을 사용합니다.', mode: 'pool' }),
  Object.freeze({ id: 'battle-enemy-danger', category: 'situation', label: '적 생명력이 낮을 때', description: '상대 영웅 생명력이 10 이하일 때 일반 대전 음악보다 우선합니다. 활성 곡이 없으면 일반 사용자 대전 음악을 계속 재생하며, 사용자 대전 음악도 없으면 기존 낮은 생명력 음악을 사용합니다.', mode: 'pool' }),
]);

const MUSIC_SLOT_BY_ID = new Map(MUSIC_SLOT_DEFINITIONS.map(definition => [definition.id, definition]));

export function musicSlotDefinition(slotId) {
  return MUSIC_SLOT_BY_ID.get(String(slotId || '')) || null;
}


export function soundEventDefinition(eventId) {
  return SOUND_EVENT_BY_ID.get(String(eventId || '')) || null;
}

export function soundLibrarySupported() {
  return Boolean(globalThis.indexedDB?.open);
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB 요청에 실패했습니다.'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error || new Error('IndexedDB 저장에 실패했습니다.'));
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB 작업이 취소되었습니다.'));
  });
}

let databasePromise = null;

export function openSoundLibraryDatabase() {
  if (!soundLibrarySupported()) return Promise.reject(new Error('이 브라우저는 사용자 사운드 저장소를 지원하지 않습니다.'));
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(SOUND_LIBRARY_DB_NAME, SOUND_LIBRARY_DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(FILE_STORE)) database.createObjectStore(FILE_STORE, { keyPath: 'id' });
      if (!database.objectStoreNames.contains(MAPPING_STORE)) database.createObjectStore(MAPPING_STORE, { keyPath: 'eventId' });
      if (!database.objectStoreNames.contains(MUSIC_FILE_STORE)) database.createObjectStore(MUSIC_FILE_STORE, { keyPath: 'id' });
      if (!database.objectStoreNames.contains(MUSIC_MAPPING_STORE)) database.createObjectStore(MUSIC_MAPPING_STORE, { keyPath: 'slotId' });
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => {
      databasePromise = null;
      reject(request.error || new Error('사용자 사운드 저장소를 열지 못했습니다.'));
    };
    request.onblocked = () => {
      databasePromise = null;
      reject(new Error('다른 게임 탭이 사운드 저장소 갱신을 막고 있습니다. 다른 탭을 닫고 다시 시도하십시오.'));
    };
  });
  return databasePromise;
}

function safeVolume(value, fallback = 1) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, Math.min(1.5, numeric)) : fallback;
}

function normalizeMapping(mapping) {
  const eventId = String(mapping?.eventId || '');
  if (!soundEventDefinition(eventId)) return null;
  return {
    eventId,
    fileIds: [...new Set((Array.isArray(mapping?.fileIds) ? mapping.fileIds : []).map(value => String(value || '')).filter(Boolean))].slice(0, MAX_EVENT_FILES),
    volume: safeVolume(mapping?.volume, 1),
    updatedAt: String(mapping?.updatedAt || ''),
  };
}

function fileExtension(name) {
  const match = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] || '';
}

export function audioFileIssue(file, { maxBytes = MAX_FILE_BYTES } = {}) {
  if (!file || typeof file.arrayBuffer !== 'function') return '유효한 오디오 파일이 아닙니다.';
  const extension = fileExtension(file.name);
  const type = String(file.type || '').toLowerCase();
  const supportedExtension = ['ogg', 'mp3', 'wav'].includes(extension);
  const supportedType = ['audio/ogg', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave'].includes(type);
  if (!supportedExtension && !supportedType) return 'OGG, MP3, WAV 파일만 사용할 수 있습니다.';
  if (!Number.isFinite(Number(file.size)) || Number(file.size) <= 0) return '비어 있는 파일은 사용할 수 없습니다.';
  if (Number(file.size) > maxBytes) return `파일 하나는 ${Math.round(maxBytes / 1024 / 1024)}MB를 넘을 수 없습니다.`;
  return '';
}

function randomId(prefix = 'sfx') {
  const generated = globalThis.crypto?.randomUUID?.();
  if (generated) return `${prefix}-${generated}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

async function getAllFromStore(database, storeName) {
  const transaction = database.transaction(storeName, 'readonly');
  const done = transactionDone(transaction);
  const store = transaction.objectStore(storeName);
  const result = typeof store.getAll === 'function'
    ? await requestResult(store.getAll())
    : await new Promise((resolve, reject) => {
      const rows = [];
      const cursorRequest = store.openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return resolve(rows);
        rows.push(cursor.value);
        cursor.continue();
      };
      cursorRequest.onerror = () => reject(cursorRequest.error || new Error('사운드 목록을 읽지 못했습니다.'));
    });
  await done;
  return result;
}

export async function loadSoundLibrarySnapshot({ includeBlobs = false } = {}) {
  if (!soundLibrarySupported()) return { available: false, files: [], mappings: [], totalBytes: 0 };
  const database = await openSoundLibraryDatabase();
  const [rawFiles, rawMappings] = await Promise.all([
    getAllFromStore(database, FILE_STORE),
    getAllFromStore(database, MAPPING_STORE),
  ]);
  const files = rawFiles.map(file => ({
    id: String(file?.id || ''),
    name: String(file?.name || '이름 없는 효과음'),
    type: String(file?.type || ''),
    size: Math.max(0, Number(file?.size) || Number(file?.blob?.size) || 0),
    createdAt: String(file?.createdAt || ''),
    lastModified: Number(file?.lastModified) || 0,
    ...(includeBlobs ? { blob: file?.blob || null } : {}),
  })).filter(file => file.id);
  const fileIds = new Set(files.map(file => file.id));
  const mappings = rawMappings.map(normalizeMapping).filter(Boolean).map(mapping => ({
    ...mapping,
    fileIds: mapping.fileIds.filter(id => fileIds.has(id)),
  }));
  return {
    available: true,
    files,
    mappings,
    totalBytes: files.reduce((sum, file) => sum + file.size, 0),
  };
}

async function readMapping(database, eventId) {
  const transaction = database.transaction(MAPPING_STORE, 'readonly');
  const done = transactionDone(transaction);
  const raw = await requestResult(transaction.objectStore(MAPPING_STORE).get(eventId));
  await done;
  return normalizeMapping(raw) || { eventId, fileIds: [], volume: 1, updatedAt: '' };
}

export async function importSoundFiles(eventId, fileList) {
  const definition = soundEventDefinition(eventId);
  if (!definition) throw new Error('알 수 없는 효과음 이벤트입니다.');
  const files = Array.from(fileList || []);
  if (!files.length) throw new Error('가져올 오디오 파일을 선택하십시오.');
  const issues = files.map(file => audioFileIssue(file)).filter(Boolean);
  if (issues.length) throw new Error(issues[0]);
  const database = await openSoundLibraryDatabase();
  const current = await readMapping(database, definition.id);
  if (current.fileIds.length + files.length > MAX_EVENT_FILES) throw new Error(`이벤트 하나에는 최대 ${MAX_EVENT_FILES}개의 효과음을 연결할 수 있습니다.`);
  const now = new Date().toISOString();
  const rows = files.map(file => ({
    id: randomId(),
    name: String(file.name || '이름 없는 효과음'),
    type: String(file.type || ''),
    size: Number(file.size) || 0,
    lastModified: Number(file.lastModified) || 0,
    createdAt: now,
    blob: file,
  }));
  const transaction = database.transaction([FILE_STORE, MAPPING_STORE], 'readwrite');
  const fileStore = transaction.objectStore(FILE_STORE);
  for (const row of rows) fileStore.put(row);
  transaction.objectStore(MAPPING_STORE).put({
    ...current,
    eventId: definition.id,
    fileIds: [...current.fileIds, ...rows.map(row => row.id)],
    updatedAt: now,
  });
  await transactionDone(transaction);
  return rows.map(({ blob, ...row }) => row);
}

export async function setSoundEventVolume(eventId, volume) {
  const definition = soundEventDefinition(eventId);
  if (!definition) throw new Error('알 수 없는 효과음 이벤트입니다.');
  const database = await openSoundLibraryDatabase();
  const current = await readMapping(database, definition.id);
  const transaction = database.transaction(MAPPING_STORE, 'readwrite');
  transaction.objectStore(MAPPING_STORE).put({ ...current, volume: safeVolume(volume, 1), updatedAt: new Date().toISOString() });
  await transactionDone(transaction);
  return true;
}

export async function removeSoundFile(eventId, fileId) {
  const definition = soundEventDefinition(eventId);
  if (!definition) throw new Error('알 수 없는 효과음 이벤트입니다.');
  const database = await openSoundLibraryDatabase();
  const current = await readMapping(database, definition.id);
  const nextFileIds = current.fileIds.filter(id => id !== String(fileId || ''));
  if (nextFileIds.length === current.fileIds.length) return false;
  const transaction = database.transaction([FILE_STORE, MAPPING_STORE], 'readwrite');
  transaction.objectStore(FILE_STORE).delete(String(fileId || ''));
  if (nextFileIds.length) transaction.objectStore(MAPPING_STORE).put({ ...current, fileIds: nextFileIds, updatedAt: new Date().toISOString() });
  else transaction.objectStore(MAPPING_STORE).delete(definition.id);
  await transactionDone(transaction);
  return true;
}

export async function resetSoundEvent(eventId) {
  const definition = soundEventDefinition(eventId);
  if (!definition) throw new Error('알 수 없는 효과음 이벤트입니다.');
  const database = await openSoundLibraryDatabase();
  const current = await readMapping(database, definition.id);
  const transaction = database.transaction([FILE_STORE, MAPPING_STORE], 'readwrite');
  const fileStore = transaction.objectStore(FILE_STORE);
  for (const fileId of current.fileIds) fileStore.delete(fileId);
  transaction.objectStore(MAPPING_STORE).delete(definition.id);
  await transactionDone(transaction);
  return current.fileIds.length;
}

export async function resetAllCustomSounds() {
  if (!soundLibrarySupported()) return false;
  const database = await openSoundLibraryDatabase();
  const transaction = database.transaction([FILE_STORE, MAPPING_STORE], 'readwrite');
  transaction.objectStore(FILE_STORE).clear();
  transaction.objectStore(MAPPING_STORE).clear();
  await transactionDone(transaction);
  return true;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const Reader = globalThis.FileReader;
    if (typeof Reader !== 'function') return reject(new Error('이 브라우저에서는 사운드 팩 내보내기를 지원하지 않습니다.'));
    const reader = new Reader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('오디오 파일을 내보내지 못했습니다.'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const match = String(dataUrl || '').match(/^data:([^;,]*)(;base64)?,(.*)$/s);
  if (!match) throw new Error('사운드 팩에 올바르지 않은 오디오 데이터가 있습니다.');
  const type = match[1] || 'application/octet-stream';
  const encoded = match[3] || '';
  const binary = match[2]
    ? globalThis.atob(encoded)
    : decodeURIComponent(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

export async function exportSoundPack() {
  const snapshot = await loadSoundLibrarySnapshot({ includeBlobs: true });
  if (!snapshot.available) throw new Error('사용자 사운드 저장소를 사용할 수 없습니다.');
  const files = [];
  for (const file of snapshot.files) {
    if (!file.blob) continue;
    files.push({
      id: file.id,
      name: file.name,
      type: file.type || file.blob.type || '',
      size: file.size,
      lastModified: file.lastModified,
      createdAt: file.createdAt,
      dataUrl: await blobToDataUrl(file.blob),
    });
  }
  return {
    kind: 'magia-tcg-sound-pack',
    schemaVersion: SOUND_LIBRARY_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    events: snapshot.mappings,
    files,
  };
}

export async function importSoundPack(pack, { replace = true } = {}) {
  if (!pack || pack.kind !== 'magia-tcg-sound-pack') throw new Error('마기의 나라 TCG 사운드 팩 파일이 아닙니다.');
  if (Number(pack.schemaVersion) !== SOUND_LIBRARY_SCHEMA_VERSION) throw new Error(`지원하지 않는 사운드 팩 버전입니다: ${pack.schemaVersion}`);
  const sourceFiles = Array.isArray(pack.files) ? pack.files : [];
  const sourceMappings = Array.isArray(pack.events) ? pack.events : [];
  const preparedFiles = [];
  let totalBytes = 0;
  for (const source of sourceFiles) {
    const blob = dataUrlToBlob(source?.dataUrl);
    const fakeFile = { name: source?.name || 'imported.ogg', type: source?.type || blob.type, size: blob.size, arrayBuffer: () => blob.arrayBuffer() };
    const issue = audioFileIssue(fakeFile);
    if (issue) throw new Error(`${source?.name || '효과음'}: ${issue}`);
    totalBytes += blob.size;
    if (totalBytes > MAX_PACK_BYTES) throw new Error(`사운드 팩 전체 용량은 ${Math.round(MAX_PACK_BYTES / 1024 / 1024)}MB를 넘을 수 없습니다.`);
    preparedFiles.push({
      id: String(source?.id || randomId()),
      name: String(source?.name || '이름 없는 효과음'),
      type: String(source?.type || blob.type || ''),
      size: blob.size,
      lastModified: Number(source?.lastModified) || 0,
      createdAt: String(source?.createdAt || new Date().toISOString()),
      blob,
    });
  }
  const knownFileIds = new Set(preparedFiles.map(file => file.id));
  const mappings = sourceMappings.map(normalizeMapping).filter(Boolean).map(mapping => ({
    ...mapping,
    fileIds: mapping.fileIds.filter(id => knownFileIds.has(id)).slice(0, MAX_EVENT_FILES),
    updatedAt: new Date().toISOString(),
  })).filter(mapping => mapping.fileIds.length);
  const database = await openSoundLibraryDatabase();
  const transaction = database.transaction([FILE_STORE, MAPPING_STORE], 'readwrite');
  const fileStore = transaction.objectStore(FILE_STORE);
  const mappingStore = transaction.objectStore(MAPPING_STORE);
  if (replace) {
    fileStore.clear();
    mappingStore.clear();
  }
  for (const file of preparedFiles) fileStore.put(file);
  for (const mapping of mappings) mappingStore.put(mapping);
  await transactionDone(transaction);
  return { files: preparedFiles.length, events: mappings.length, totalBytes };
}


function packagedSoundFileId(fileId) {
  return `packaged-sfx:${String(fileId || '')}`;
}

function packagedSoundPackFailure(error, sourceUrl) {
  if (error) console.warn(`배포용 사운드 팩을 불러오지 못했습니다: ${sourceUrl}`, error);
  return { available: false, sourceUrl, files: [], mappings: [], totalBytes: 0, error: error ? String(error?.message || error) : '' };
}

export async function loadPackagedSoundPack({ url = PACKAGED_SOUND_PACK_URL } = {}) {
  const sourceUrl = String(url || PACKAGED_SOUND_PACK_URL);
  if (typeof globalThis.fetch !== 'function') return packagedSoundPackFailure(null, sourceUrl);
  let response;
  try {
    response = await globalThis.fetch(sourceUrl, { cache: 'no-store' });
  } catch (error) {
    return packagedSoundPackFailure(error, sourceUrl);
  }
  if (response.status === 404) return packagedSoundPackFailure(null, sourceUrl);
  if (!response.ok) return packagedSoundPackFailure(new Error(`HTTP ${response.status} ${response.statusText}`), sourceUrl);
  try {
    const pack = await response.json();
    if (!pack || pack.kind !== 'magia-tcg-sound-pack') throw new Error('마기의 나라 TCG 사운드 팩 JSON이 아닙니다.');
    if (Number(pack.schemaVersion) !== SOUND_LIBRARY_SCHEMA_VERSION) throw new Error(`지원하지 않는 사운드 팩 버전입니다: ${pack.schemaVersion}`);
    const sourceFiles = Array.isArray(pack.files) ? pack.files : [];
    const sourceMappings = Array.isArray(pack.events) ? pack.events : [];
    const idMap = new Map();
    const files = [];
    let totalBytes = 0;
    for (const source of sourceFiles) {
      const originalId = String(source?.id || '').trim();
      const dataUrl = String(source?.dataUrl || '');
      if (!originalId || !dataUrl.startsWith('data:')) continue;
      const blob = dataUrlToBlob(dataUrl);
      const fakeFile = { name: source?.name || 'imported.ogg', type: source?.type || blob.type, size: blob.size, arrayBuffer: () => blob.arrayBuffer() };
      const issue = audioFileIssue(fakeFile);
      if (issue) throw new Error(`${source?.name || '효과음'}: ${issue}`);
      totalBytes += blob.size;
      if (totalBytes > MAX_PACK_BYTES) throw new Error(`사운드 팩 전체 용량은 ${Math.round(MAX_PACK_BYTES / 1024 / 1024)}MB를 넘을 수 없습니다.`);
      const id = packagedSoundFileId(originalId);
      idMap.set(originalId, id);
      files.push({
        id,
        sourceId: originalId,
        name: String(source?.name || '이름 없는 효과음'),
        type: String(source?.type || blob.type || ''),
        size: blob.size,
        createdAt: String(source?.createdAt || ''),
        lastModified: Number(source?.lastModified) || 0,
        blob,
        packaged: true,
      });
    }
    const knownIds = new Set(files.map(file => file.id));
    const mappings = sourceMappings.map(normalizeMapping).filter(Boolean).map(mapping => ({
      ...mapping,
      fileIds: mapping.fileIds.map(id => idMap.get(id)).filter(id => knownIds.has(id)).slice(0, MAX_EVENT_FILES),
      packaged: true,
    })).filter(mapping => mapping.fileIds.length);
    return { available: true, sourceUrl, files, mappings, totalBytes, exportedAt: String(pack.exportedAt || '') };
  } catch (error) {
    return packagedSoundPackFailure(error, sourceUrl);
  }
}


function normalizeMusicMapping(mapping) {
  const slotId = String(mapping?.slotId || '');
  const definition = musicSlotDefinition(slotId);
  if (!definition) return null;
  const fileIds = [...new Set((Array.isArray(mapping?.fileIds) ? mapping.fileIds : []).map(value => String(value || '')).filter(Boolean))].slice(0, MAX_MUSIC_SLOT_FILES);
  const sourceEnabled = Array.isArray(mapping?.enabledFileIds) ? mapping.enabledFileIds : fileIds;
  const enabled = new Set(sourceEnabled.map(value => String(value || '')).filter(Boolean));
  const enabledFileIds = fileIds.filter(id => enabled.has(id));
  return {
    slotId,
    fileIds,
    enabledFileIds: definition.mode === 'single' ? enabledFileIds.slice(0, 1) : enabledFileIds,
    volume: safeVolume(mapping?.volume, 1),
    updatedAt: String(mapping?.updatedAt || ''),
  };
}

async function readMusicMapping(database, slotId) {
  const transaction = database.transaction(MUSIC_MAPPING_STORE, 'readonly');
  const done = transactionDone(transaction);
  const raw = await requestResult(transaction.objectStore(MUSIC_MAPPING_STORE).get(slotId));
  await done;
  return normalizeMusicMapping(raw) || { slotId, fileIds: [], enabledFileIds: [], volume: 1, updatedAt: '' };
}

export async function loadMusicLibrarySnapshot({ includeBlobs = false } = {}) {
  if (!soundLibrarySupported()) return { available: false, files: [], mappings: [], totalBytes: 0 };
  const database = await openSoundLibraryDatabase();
  const [rawFiles, rawMappings] = await Promise.all([
    getAllFromStore(database, MUSIC_FILE_STORE),
    getAllFromStore(database, MUSIC_MAPPING_STORE),
  ]);
  const files = rawFiles.map(file => ({
    id: String(file?.id || ''),
    name: String(file?.name || '이름 없는 음악'),
    type: String(file?.type || ''),
    size: Math.max(0, Number(file?.size) || Number(file?.blob?.size) || 0),
    createdAt: String(file?.createdAt || ''),
    lastModified: Number(file?.lastModified) || 0,
    ...(includeBlobs ? { blob: file?.blob || null } : {}),
  })).filter(file => file.id);
  const fileIds = new Set(files.map(file => file.id));
  const mappings = rawMappings.map(normalizeMusicMapping).filter(Boolean).map(mapping => ({
    ...mapping,
    fileIds: mapping.fileIds.filter(id => fileIds.has(id)),
    enabledFileIds: mapping.enabledFileIds.filter(id => fileIds.has(id)),
  }));
  return { available: true, files, mappings, totalBytes: files.reduce((sum, file) => sum + file.size, 0) };
}

function packagedMusicFileId(fileId) {
  return `packaged-music:${String(fileId || '')}`;
}

function packagedMusicPackFailure(error, sourceUrl) {
  if (error) console.warn(`배포용 음악 팩을 불러오지 못했습니다: ${sourceUrl}`, error);
  return { available: false, sourceUrl, files: [], mappings: [], totalBytes: 0, error: error ? String(error?.message || error) : '' };
}

export async function loadPackagedMusicPack({ url = PACKAGED_MUSIC_PACK_URL } = {}) {
  const sourceUrl = String(url || PACKAGED_MUSIC_PACK_URL);
  if (typeof globalThis.fetch !== 'function') return packagedMusicPackFailure(null, sourceUrl);
  let response;
  try {
    response = await globalThis.fetch(sourceUrl, { cache: 'no-store' });
  } catch (error) {
    return packagedMusicPackFailure(error, sourceUrl);
  }
  if (response.status === 404) return packagedMusicPackFailure(null, sourceUrl);
  if (!response.ok) return packagedMusicPackFailure(new Error(`HTTP ${response.status} ${response.statusText}`), sourceUrl);
  try {
    const pack = await response.json();
    if (!pack || pack.kind !== 'magia-tcg-music-pack') throw new Error('마기의 나라 TCG 음악 팩 JSON이 아닙니다.');
    if (Number(pack.schemaVersion) !== 1) throw new Error(`지원하지 않는 음악 팩 버전입니다: ${pack.schemaVersion}`);
    const sourceFiles = Array.isArray(pack.files) ? pack.files : [];
    const sourceMappings = Array.isArray(pack.slots) ? pack.slots : [];
    const idMap = new Map();
    const files = [];
    let totalBytes = 0;
    for (const source of sourceFiles) {
      const originalId = String(source?.id || '').trim();
      const dataUrl = String(source?.dataUrl || '');
      if (!originalId || !dataUrl.startsWith('data:')) continue;
      const id = packagedMusicFileId(originalId);
      const size = Math.max(0, Number(source?.size) || 0);
      if (size > MAX_MUSIC_FILE_BYTES) throw new Error(`${source?.name || '음악'}: 파일 하나는 ${Math.round(MAX_MUSIC_FILE_BYTES / 1024 / 1024)}MB를 넘을 수 없습니다.`);
      totalBytes += size;
      if (totalBytes > MAX_MUSIC_PACK_BYTES) throw new Error(`음악 팩 전체 용량은 ${Math.round(MAX_MUSIC_PACK_BYTES / 1024 / 1024)}MB를 넘을 수 없습니다.`);
      idMap.set(originalId, id);
      files.push({
        id,
        sourceId: originalId,
        name: String(source?.name || '이름 없는 음악'),
        type: String(source?.type || ''),
        size,
        createdAt: String(source?.createdAt || ''),
        lastModified: Number(source?.lastModified) || 0,
        url: dataUrl,
        packaged: true,
      });
    }
    const knownIds = new Set(files.map(file => file.id));
    const mappings = sourceMappings.map(normalizeMusicMapping).filter(Boolean).map(mapping => {
      const fileIds = mapping.fileIds.map(id => idMap.get(id)).filter(id => knownIds.has(id)).slice(0, MAX_MUSIC_SLOT_FILES);
      const enabledFileIds = mapping.enabledFileIds.map(id => idMap.get(id)).filter(id => knownIds.has(id)).slice(0, MAX_MUSIC_SLOT_FILES);
      return { ...mapping, fileIds, enabledFileIds, packaged: true };
    }).filter(mapping => mapping.fileIds.length);
    return { available: true, sourceUrl, files, mappings, totalBytes, exportedAt: String(pack.exportedAt || '') };
  } catch (error) {
    return packagedMusicPackFailure(error, sourceUrl);
  }
}

export async function importMusicFiles(slotId, fileList) {
  const definition = musicSlotDefinition(slotId);
  if (!definition) throw new Error('알 수 없는 음악 슬롯입니다.');
  const files = Array.from(fileList || []);
  if (!files.length) throw new Error('가져올 음악 파일을 선택하십시오.');
  const issues = files.map(file => audioFileIssue(file, { maxBytes: MAX_MUSIC_FILE_BYTES })).filter(Boolean);
  if (issues.length) throw new Error(issues[0]);
  const database = await openSoundLibraryDatabase();
  const current = await readMusicMapping(database, definition.id);
  if (current.fileIds.length + files.length > MAX_MUSIC_SLOT_FILES) throw new Error(`음악 슬롯 하나에는 최대 ${MAX_MUSIC_SLOT_FILES}곡을 연결할 수 있습니다.`);
  const now = new Date().toISOString();
  const rows = files.map(file => ({
    id: randomId('music'), name: String(file.name || '이름 없는 음악'), type: String(file.type || ''),
    size: Number(file.size) || 0, lastModified: Number(file.lastModified) || 0, createdAt: now, blob: file,
  }));
  const transaction = database.transaction([MUSIC_FILE_STORE, MUSIC_MAPPING_STORE], 'readwrite');
  const fileStore = transaction.objectStore(MUSIC_FILE_STORE);
  for (const row of rows) fileStore.put(row);
  const nextIds = rows.map(row => row.id);
  transaction.objectStore(MUSIC_MAPPING_STORE).put({
    ...current, slotId: definition.id,
    fileIds: [...current.fileIds, ...nextIds],
    enabledFileIds: definition.mode === 'single' ? [nextIds[0]] : [...current.enabledFileIds, ...nextIds],
    updatedAt: now,
  });
  await transactionDone(transaction);
  return rows.map(({ blob, ...row }) => row);
}

export async function setMusicSlotVolume(slotId, volume) {
  const definition = musicSlotDefinition(slotId);
  if (!definition) throw new Error('알 수 없는 음악 슬롯입니다.');
  const database = await openSoundLibraryDatabase();
  const current = await readMusicMapping(database, definition.id);
  const transaction = database.transaction(MUSIC_MAPPING_STORE, 'readwrite');
  transaction.objectStore(MUSIC_MAPPING_STORE).put({ ...current, volume: safeVolume(volume, 1), updatedAt: new Date().toISOString() });
  await transactionDone(transaction);
  return true;
}

export async function setMusicFileEnabled(slotId, fileId, enabled) {
  const definition = musicSlotDefinition(slotId);
  if (!definition) throw new Error('알 수 없는 음악 슬롯입니다.');
  const database = await openSoundLibraryDatabase();
  const current = await readMusicMapping(database, definition.id);
  const id = String(fileId || '');
  if (!current.fileIds.includes(id)) return false;
  const enabledSet = new Set(current.enabledFileIds);
  if (enabled) enabledSet.add(id); else enabledSet.delete(id);
  let enabledFileIds = current.fileIds.filter(candidate => enabledSet.has(candidate));
  if (definition.mode === 'single' && enabled && enabledFileIds.length > 1) enabledFileIds = [id];
  const transaction = database.transaction(MUSIC_MAPPING_STORE, 'readwrite');
  transaction.objectStore(MUSIC_MAPPING_STORE).put({ ...current, enabledFileIds, updatedAt: new Date().toISOString() });
  await transactionDone(transaction);
  return true;
}

export async function removeMusicFile(slotId, fileId) {
  const definition = musicSlotDefinition(slotId);
  if (!definition) throw new Error('알 수 없는 음악 슬롯입니다.');
  const database = await openSoundLibraryDatabase();
  const current = await readMusicMapping(database, definition.id);
  const id = String(fileId || '');
  const nextFileIds = current.fileIds.filter(candidate => candidate !== id);
  if (nextFileIds.length === current.fileIds.length) return false;
  const transaction = database.transaction([MUSIC_FILE_STORE, MUSIC_MAPPING_STORE], 'readwrite');
  transaction.objectStore(MUSIC_FILE_STORE).delete(id);
  if (nextFileIds.length) transaction.objectStore(MUSIC_MAPPING_STORE).put({
    ...current, fileIds: nextFileIds, enabledFileIds: current.enabledFileIds.filter(candidate => candidate !== id), updatedAt: new Date().toISOString(),
  });
  else transaction.objectStore(MUSIC_MAPPING_STORE).delete(definition.id);
  await transactionDone(transaction);
  return true;
}

export async function resetMusicSlot(slotId) {
  const definition = musicSlotDefinition(slotId);
  if (!definition) throw new Error('알 수 없는 음악 슬롯입니다.');
  const database = await openSoundLibraryDatabase();
  const current = await readMusicMapping(database, definition.id);
  const transaction = database.transaction([MUSIC_FILE_STORE, MUSIC_MAPPING_STORE], 'readwrite');
  const fileStore = transaction.objectStore(MUSIC_FILE_STORE);
  for (const fileId of current.fileIds) fileStore.delete(fileId);
  transaction.objectStore(MUSIC_MAPPING_STORE).delete(definition.id);
  await transactionDone(transaction);
  return current.fileIds.length;
}

export async function resetAllCustomMusic() {
  if (!soundLibrarySupported()) return false;
  const database = await openSoundLibraryDatabase();
  const transaction = database.transaction([MUSIC_FILE_STORE, MUSIC_MAPPING_STORE], 'readwrite');
  transaction.objectStore(MUSIC_FILE_STORE).clear();
  transaction.objectStore(MUSIC_MAPPING_STORE).clear();
  await transactionDone(transaction);
  return true;
}

export async function exportMusicPack() {
  const snapshot = await loadMusicLibrarySnapshot({ includeBlobs: true });
  if (!snapshot.available) throw new Error('사용자 음악 저장소를 사용할 수 없습니다.');
  const files = [];
  for (const file of snapshot.files) {
    if (!file.blob) continue;
    files.push({ id: file.id, name: file.name, type: file.type || file.blob.type || '', size: file.size,
      lastModified: file.lastModified, createdAt: file.createdAt, dataUrl: await blobToDataUrl(file.blob) });
  }
  return { kind: 'magia-tcg-music-pack', schemaVersion: 1, exportedAt: new Date().toISOString(), slots: snapshot.mappings, files };
}

export async function importMusicPack(pack, { replace = true } = {}) {
  if (!pack || pack.kind !== 'magia-tcg-music-pack') throw new Error('마기의 나라 TCG 음악 팩 파일이 아닙니다.');
  if (Number(pack.schemaVersion) !== 1) throw new Error(`지원하지 않는 음악 팩 버전입니다: ${pack.schemaVersion}`);
  const sourceFiles = Array.isArray(pack.files) ? pack.files : [];
  const sourceMappings = Array.isArray(pack.slots) ? pack.slots : [];
  const preparedFiles = [];
  let totalBytes = 0;
  for (const source of sourceFiles) {
    const blob = dataUrlToBlob(source?.dataUrl);
    const fakeFile = { name: source?.name || 'imported.ogg', type: source?.type || blob.type, size: blob.size, arrayBuffer: () => blob.arrayBuffer() };
    const issue = audioFileIssue(fakeFile, { maxBytes: MAX_MUSIC_FILE_BYTES });
    if (issue) throw new Error(`${source?.name || '음악'}: ${issue}`);
    totalBytes += blob.size;
    if (totalBytes > MAX_MUSIC_PACK_BYTES) throw new Error(`음악 팩 전체 용량은 ${Math.round(MAX_MUSIC_PACK_BYTES / 1024 / 1024)}MB를 넘을 수 없습니다.`);
    preparedFiles.push({ id: String(source?.id || randomId('music')), name: String(source?.name || '이름 없는 음악'),
      type: String(source?.type || blob.type || ''), size: blob.size, lastModified: Number(source?.lastModified) || 0,
      createdAt: String(source?.createdAt || new Date().toISOString()), blob });
  }
  const knownFileIds = new Set(preparedFiles.map(file => file.id));
  const mappings = sourceMappings.map(normalizeMusicMapping).filter(Boolean).map(mapping => ({
    ...mapping, fileIds: mapping.fileIds.filter(id => knownFileIds.has(id)).slice(0, MAX_MUSIC_SLOT_FILES),
    enabledFileIds: mapping.enabledFileIds.filter(id => knownFileIds.has(id)).slice(0, MAX_MUSIC_SLOT_FILES),
    updatedAt: new Date().toISOString(),
  })).filter(mapping => mapping.fileIds.length);
  const database = await openSoundLibraryDatabase();
  const transaction = database.transaction([MUSIC_FILE_STORE, MUSIC_MAPPING_STORE], 'readwrite');
  const fileStore = transaction.objectStore(MUSIC_FILE_STORE);
  const mappingStore = transaction.objectStore(MUSIC_MAPPING_STORE);
  if (replace) { fileStore.clear(); mappingStore.clear(); }
  for (const file of preparedFiles) fileStore.put(file);
  for (const mapping of mappings) mappingStore.put(mapping);
  await transactionDone(transaction);
  return { files: preparedFiles.length, slots: mappings.length, totalBytes };
}

export const MUSIC_LIBRARY_LIMITS = Object.freeze({
  maxFileBytes: MAX_MUSIC_FILE_BYTES,
  maxSlotFiles: MAX_MUSIC_SLOT_FILES,
  maxPackBytes: MAX_MUSIC_PACK_BYTES,
});

export const SOUND_LIBRARY_LIMITS = Object.freeze({
  maxFileBytes: MAX_FILE_BYTES,
  maxEventFiles: MAX_EVENT_FILES,
  maxPackBytes: MAX_PACK_BYTES,
});
