import * as ART_MANIFEST from './artManifest.js';
import * as HERO_DIALOGUE_MANIFEST from './heroDialogueManifest.js';
const { CARD_ART = {}, HERO_ART = {}, CARD_ART_CROP = {}, HERO_ART_CROP = {} } = ART_MANIFEST;
const { HERO_DIALOGUES = {}, normalizeHeroDialogues } = HERO_DIALOGUE_MANIFEST;
import { inferCardFaction } from './storage.js';
import { cardMatchesSearch } from './cardInfo.js';

export const ART_STUDIO_SUPPORTED_EXTENSIONS = Object.freeze(['webp', 'png', 'jpg', 'jpeg', 'avif']);
const ART_EXTENSION_PRIORITY = Object.freeze({ webp: 0, png: 1, jpg: 2, jpeg: 3, avif: 4 });
const VALID_CONTENT_ID = /^[0-9A-Za-z][0-9A-Za-z_.-]*$/;
const HANDLE_DB_NAME = 'magia-tcg-art-studio';
const HANDLE_STORE_NAME = 'handles';
const HANDLE_KEY = 'project-root';
export const ART_STUDIO_PAGE_SIZE = 18;


export const WEBP_OPTIMIZER_DEFAULTS = Object.freeze({
  minSavingsPercent: 10,
  quality: Object.freeze({ cards: 86, heroes: 88, backgrounds: 84, ui: 90, other: 86 }),
  include: Object.freeze({ cards: true, heroes: true, backgrounds: true, ui: true, other: true }),
});
const WEBP_REPORT_PATH = 'assets/webp-optimization-report.json';
const ASSET_FALLBACK_MANIFEST_FILE = 'assetFallbackManifest.js';
const OPTIMIZER_TEXT_EXTENSIONS = new Set(['js', 'css', 'html', 'json']);

export function normalizeProjectAssetPath(value) {
  return String(value || '').trim().replace(/^\.\//, '').replace(/\\/g, '/');
}

export function webpPathForPng(value) {
  const path = normalizeProjectAssetPath(value);
  return /\.png$/i.test(path) ? path.replace(/\.png$/i, '.webp') : '';
}

export function classifyPngAssetPath(value) {
  const path = normalizeProjectAssetPath(value).toLowerCase();
  if (/^assets\/cards\//.test(path)) return 'cards';
  if (/^assets\/heroes\//.test(path)) return 'heroes';
  if (/^assets\/ui\//.test(path)) return /(?:^|\/)(?:bg|background|battle|board|field)[-_]/.test(path) ? 'backgrounds' : 'ui';
  if (/(?:^|\/)(?:backgrounds?|battlefields?|boards?)\//.test(path) || /(?:^|\/)(?:bg|background|battle|board|field)[-_]/.test(path)) return 'backgrounds';
  return 'other';
}

export function shouldAdoptWebp(originalBytes, webpBytes, minSavingsPercent = WEBP_OPTIMIZER_DEFAULTS.minSavingsPercent) {
  const original = Number(originalBytes) || 0;
  const output = Number(webpBytes) || 0;
  const threshold = Math.min(95, Math.max(0, Number(minSavingsPercent) || 0));
  return original > 0 && output > 0 && output <= original * (1 - threshold / 100);
}

export function remapArtworkPaths(source = {}, pngToWebp = {}) {
  const mapping = pngToWebp instanceof Map ? pngToWebp : new Map(Object.entries(pngToWebp || {}));
  return Object.fromEntries(Object.entries(source || {}).map(([id, value]) => {
    const normalized = normalizeProjectAssetPath(value);
    return [id, mapping.get(normalized) || value];
  }));
}

export function buildAssetFallbackManifestSource(fallbacks = {}) {
  const entries = Object.entries(fallbacks || {})
    .map(([primary, fallback]) => [normalizeProjectAssetPath(primary), normalizeProjectAssetPath(fallback)])
    .filter(([primary, fallback]) => primary && fallback)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([primary, fallback]) => `  ${JSON.stringify(primary)}: ${JSON.stringify(fallback)},`)
    .join('\n');
  return `// 이미지 최적화 도구가 자동 생성합니다.\n// WebP가 누락되거나 불러오기에 실패하면 보존된 PNG 원본을 대신 사용합니다.\n\nexport const ASSET_FALLBACKS = Object.freeze({\n${entries}\n});\n\nexport function normalizedAssetPath(value) {\n  return String(value || '').trim().replace(/^\\.\\//, '');\n}\n\nexport function fallbackAssetUrl(value) {\n  return ASSET_FALLBACKS[normalizedAssetPath(value)] || null;\n}\n`;
}

export function replaceConvertedAssetReferences(text, pngToWebp = {}) {
  let output = String(text ?? '');
  let replacements = 0;
  const mapping = pngToWebp instanceof Map ? pngToWebp : new Map(Object.entries(pngToWebp || {}));
  for (const [rawPng, rawWebp] of mapping.entries()) {
    const png = normalizeProjectAssetPath(rawPng);
    const webp = normalizeProjectAssetPath(rawWebp);
    if (!png || !webp) continue;
    for (const [from, to] of [[`./${png}`, `./${webp}`], [`/${png}`, `/${webp}`], [png, webp]]) {
      if (!output.includes(from)) continue;
      const parts = output.split(from);
      replacements += Math.max(0, parts.length - 1);
      output = parts.join(to);
    }
  }
  return { text: output, replacements };
}

const escapeForJson = value => JSON.stringify(value, null, 0);

export const DEFAULT_ART_CROP = Object.freeze({ x: 0.5, y: 0.5, zoom: 1 });
export const DEFAULT_ART_CROP_BY_TYPE = Object.freeze({
  unit: Object.freeze({ x: 0.5, y: 0.34, zoom: 1.22 }),
  spell: Object.freeze({ x: 0.5, y: 0.46, zoom: 1.05 }),
  equipment: Object.freeze({ x: 0.5, y: 0.42, zoom: 1.14 }),
  project: Object.freeze({ x: 0.5, y: 0.4, zoom: 1.08 }),
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
const roundCrop = value => Math.round(Number(value) * 1000) / 1000;

export function defaultArtCropForCard(card) {
  const preset = DEFAULT_ART_CROP_BY_TYPE[String(card?.type || '')] || DEFAULT_ART_CROP;
  return { x: preset.x, y: preset.y, zoom: preset.zoom };
}

export function normalizeArtCrop(value, fallback = DEFAULT_ART_CROP) {
  const base = value && typeof value === 'object' ? value : fallback;
  return {
    x: roundCrop(clamp(base?.x ?? fallback.x, 0, 1)),
    y: roundCrop(clamp(base?.y ?? fallback.y, 0, 1)),
    zoom: roundCrop(clamp(base?.zoom ?? fallback.zoom, 1, 3)),
  };
}

export function cropEquals(a, b) {
  const left = normalizeArtCrop(a);
  const right = normalizeArtCrop(b);
  return left.x === right.x && left.y === right.y && left.zoom === right.zoom;
}

export function cardCropPresets(card) {
  return {
    auto: defaultArtCropForCard(card),
    portrait: normalizeArtCrop({ x: 0.5, y: 0.28, zoom: 1.55 }, defaultArtCropForCard(card)),
    upperBody: normalizeArtCrop({ x: 0.5, y: 0.34, zoom: 1.28 }, defaultArtCropForCard(card)),
    full: normalizeArtCrop({ x: 0.5, y: 0.5, zoom: 1 }, defaultArtCropForCard(card)),
  };
}

function cropToCss(crop) {
  const safe = normalizeArtCrop(crop);
  return {
    position: `${(safe.x * 100).toFixed(2)}% ${(safe.y * 100).toFixed(2)}%`,
    zoom: safe.zoom,
  };
}

function applyCropToBackgroundElement(element, imageUrl, crop) {
  if (!element) return;
  const safeUrl = String(imageUrl || '').trim();
  const safe = cropToCss(crop);
  if (element.classList?.toggle) element.classList.toggle('has-art', Boolean(safeUrl));
  else if ('className' in element) {
    const names = new Set(String(element.className || '').split(/\s+/).filter(Boolean));
    if (safeUrl) names.add('has-art'); else names.delete('has-art');
    element.className = [...names].join(' ');
  }
  if (!element.style) element.style = {};
  element.style.backgroundImage = safeUrl ? `url(${JSON.stringify(safeUrl)})` : '';
  element.style.backgroundPosition = safe.position;
  element.style.transform = safeUrl ? `scale(${safe.zoom})` : '';
}


export function normalizeArtworkKey(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/[^0-9a-z가-힣]+/g, '');
}

export function artworkFileExtension(fileOrName) {
  const name = typeof fileOrName === 'string' ? fileOrName : fileOrName?.name;
  const match = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  let extension = match?.[1] || '';
  if (!ART_STUDIO_SUPPORTED_EXTENSIONS.includes(extension)) {
    const type = String(fileOrName?.type || '').toLowerCase();
    if (type === 'image/webp') extension = 'webp';
    else if (type === 'image/png') extension = 'png';
    else if (type === 'image/jpeg') extension = 'jpg';
    else if (type === 'image/avif') extension = 'avif';
  }
  return ART_STUDIO_SUPPORTED_EXTENSIONS.includes(extension) ? extension : '';
}

export function artworkPathForCard(cardId, extension) {
  const id = String(cardId || '');
  const ext = String(extension || '').toLowerCase();
  if (!VALID_CONTENT_ID.test(id)) throw new Error(`올바르지 않은 카드 ID입니다: ${id}`);
  if (!ART_STUDIO_SUPPORTED_EXTENSIONS.includes(ext)) throw new Error(`지원하지 않는 이미지 형식입니다: ${ext || '알 수 없음'}`);
  return `assets/cards/${id}.${ext}`;
}


export function artworkPathForHero(heroId, extension) {
  const id = String(heroId || '');
  const ext = String(extension || '').toLowerCase();
  if (!VALID_CONTENT_ID.test(id)) throw new Error(`올바르지 않은 영웅 ID입니다: ${id}`);
  if (!ART_STUDIO_SUPPORTED_EXTENSIONS.includes(ext)) throw new Error(`지원하지 않는 이미지 형식입니다: ${ext || '알 수 없음'}`);
  return `assets/heroes/${id}.${ext}`;
}

export function buildArtManifestSource(cardArt = {}, heroArt = {}, cardArtCrop = {}, heroArtCrop = {}) {
  const entries = source => Object.entries(source || {})
    .filter(([id, value]) => VALID_CONTENT_ID.test(String(id)) && ((typeof value === 'object' && value) || String(value || '').trim()))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, value]) => `  ${escapeForJson(id)}: ${escapeForJson(value)},`)
    .join('\n');
  return `// 이 파일은 카드 일러스트 작업실 또는 tools/update_art_manifest.py가 자동 생성합니다.\n// 일러스트 작업을 마친 뒤에도 이 파일과 assets/cards, assets/heroes 이미지는 그대로 유지합니다.\n\nexport const CARD_ART = Object.freeze({\n${entries(cardArt)}\n});\n\nexport const HERO_ART = Object.freeze({\n${entries(heroArt)}\n});\n\nexport const CARD_ART_CROP = Object.freeze({\n${entries(cardArtCrop)}\n});\n\nexport const HERO_ART_CROP = Object.freeze({\n${entries(heroArtCrop)}\n});\n\nexport function applyArtManifest(target) {\n  const cards = Array.isArray(target) ? target : target?.cards;\n  const heroes = Array.isArray(target?.heroes) ? target.heroes : [];\n\n  if (Array.isArray(cards)) {\n    for (const card of cards) {\n      const cardId = String(card?.id || '');\n      const artUrl = CARD_ART[cardId];\n      const artCrop = CARD_ART_CROP[cardId];\n      if (artUrl) card.artUrl = artUrl;\n      else if (card && 'artUrl' in card) delete card.artUrl;\n      if (artCrop) card.artCrop = typeof structuredClone === 'function' ? structuredClone(artCrop) : JSON.parse(JSON.stringify(artCrop));\n      else if (card && 'artCrop' in card) delete card.artCrop;\n    }\n  }\n\n  for (const hero of heroes) {\n    const heroId = String(hero?.id || '');\n    const portraitUrl = HERO_ART[heroId];\n    const portraitCrop = HERO_ART_CROP[heroId];\n    if (portraitUrl) hero.portraitUrl = portraitUrl;\n    else if (hero && 'portraitUrl' in hero) delete hero.portraitUrl;\n    if (portraitCrop) hero.portraitCrop = typeof structuredClone === 'function' ? structuredClone(portraitCrop) : JSON.parse(JSON.stringify(portraitCrop));\n    else if (hero && 'portraitCrop' in hero) delete hero.portraitCrop;\n  }\n\n  return target;\n}\n`;
}


export function buildHeroDialogueManifestSource(dialogueMap = {}) {
  const entries = Object.entries(dialogueMap || {})
    .filter(([id, lines]) => VALID_CONTENT_ID.test(String(id)) && normalizeHeroDialogues(lines).length)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, lines]) => `  ${escapeForJson(id)}: Object.freeze(${JSON.stringify(normalizeHeroDialogues(lines))}),`)
    .join('\n');
  return `// 이 파일은 영웅 초상화 작업실의 대사 편집기에서 자동 생성합니다.\n// 영웅 ID는 고정하며, 각 배열의 문자열 중 하나가 영웅 클릭 시 무작위로 표시됩니다.\n\nexport const HERO_DIALOGUES = Object.freeze({\n${entries}\n});\n\nexport function normalizeHeroDialogues(value) {\n  const seen = new Set();\n  const lines = [];\n  for (const entry of Array.isArray(value) ? value : []) {\n    const line = String(entry || '').trim().replace(/\\s+/g, ' ');\n    if (!line || seen.has(line)) continue;\n    seen.add(line);\n    lines.push(line.slice(0, 160));\n    if (lines.length >= 40) break;\n  }\n  return lines;\n}\n\nexport function applyHeroDialogueManifest(target) {\n  const heroes = Array.isArray(target) ? target : target?.heroes;\n  if (!Array.isArray(heroes)) return target;\n  for (const hero of heroes) {\n    const lines = normalizeHeroDialogues(HERO_DIALOGUES[String(hero?.id || '')]);\n    hero.dialogues = [...lines];\n  }\n  return target;\n}\n`;
}

function heroDialogueChangeCount(state, heroes = []) {
  return (heroes || []).filter(hero => {
    const saved = normalizeHeroDialogues(hero?.dialogues || HERO_DIALOGUES[hero?.id] || []);
    const current = normalizeHeroDialogues(state.heroDialogueMap?.[hero?.id] || []);
    return JSON.stringify(saved) !== JSON.stringify(current);
  }).length;
}

export function matchArtworkFiles(files, cards, { selectedCardId = null } = {}) {
  const list = Array.from(files || []).filter(file => artworkFileExtension(file));
  const byId = new Map((cards || []).map(card => [String(card.id || '').toLowerCase(), card]));
  const byName = new Map();
  for (const card of cards || []) {
    const key = normalizeArtworkKey(card.name);
    if (!key) continue;
    if (!byName.has(key)) byName.set(key, card);
    else byName.set(key, null);
  }
  const assignments = [];
  const unmatched = [];
  for (const file of list) {
    const rawStem = String(file.name || '').replace(/\.[^.]+$/, '');
    const exactId = byId.get(rawStem.toLowerCase());
    const nameMatch = byName.get(normalizeArtworkKey(rawStem));
    const card = exactId || nameMatch || null;
    if (card) assignments.push({ cardId: card.id, file });
    else unmatched.push(file);
  }
  if (list.length === 1 && unmatched.length === 1 && selectedCardId) {
    return { assignments: [{ cardId: selectedCardId, file: unmatched[0] }], unmatched: [] };
  }
  return { assignments, unmatched };
}

function createObjectUrl(file) {
  return typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : '';
}

function revokeObjectUrl(url) {
  if (url && typeof URL !== 'undefined' && URL.revokeObjectURL) URL.revokeObjectURL(url);
}

export function paginateArtworkCards(cards, requestedPage = 1, requestedPageSize = ART_STUDIO_PAGE_SIZE) {
  const list = Array.isArray(cards) ? cards : [];
  const pageSize = Math.max(6, Math.min(60, Math.floor(Number(requestedPageSize) || ART_STUDIO_PAGE_SIZE)));
  const pageCount = Math.max(1, Math.ceil(list.length / pageSize));
  const page = Math.max(1, Math.min(pageCount, Math.floor(Number(requestedPage) || 1)));
  const start = (page - 1) * pageSize;
  return { page, pageSize, pageCount, start, end: Math.min(list.length, start + pageSize), items: list.slice(start, start + pageSize) };
}

function resetArtworkBrowserPage(state) {
  state.page = 1;
  state.browserScrollTop = 0;
}

function revealArtworkCardOnPage(state, cards, cardId) {
  const index = (cards || []).findIndex(card => card.id === cardId);
  if (index < 0) return;
  state.page = Math.floor(index / (Number(state.pageSize) || ART_STUDIO_PAGE_SIZE)) + 1;
  state.browserScrollTop = 0;
}

function queueLazyArtwork(queue, element, imageUrl, crop) {
  if (!element) return;
  const safeUrl = String(imageUrl || '').trim();
  if (!safeUrl) return applyCropToBackgroundElement(element, '', crop);
  element.classList?.add?.('art-lazy-pending');
  queue.push({ element, imageUrl: safeUrl, crop });
}

function activateLazyArtwork(queue, scrollRoot, state = null) {
  if (!Array.isArray(queue) || !queue.length) return;
  const load = entry => {
    if (!entry?.element) return;
    applyCropToBackgroundElement(entry.element, entry.imageUrl, entry.crop);
    entry.element.classList?.remove?.('art-lazy-pending');
  };
  const start = () => {
    if (typeof globalThis.IntersectionObserver !== 'function') {
      queue.forEach(load);
      return;
    }
    let remaining = queue.length;
    const observer = new globalThis.IntersectionObserver(entries => {
      for (const item of entries) {
        if (!item.isIntersecting) continue;
        const entry = queue.find(candidate => candidate.element === item.target);
        if (entry) load(entry);
        observer.unobserve(item.target);
        remaining -= 1;
      }
      if (remaining <= 0) {
        observer.disconnect();
        if (state?.lazyObserver === observer) state.lazyObserver = null;
      }
    }, { root: scrollRoot || null, rootMargin: '320px 0px' });
    if (state) state.lazyObserver = observer;
    for (const entry of queue) observer.observe(entry.element);
  };
  if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(start);
  else start();
}

export function createArtworkStudioState(data) {
  const cards = (data?.cards || []).filter(card => card.collectible !== false || card.artUrl || CARD_ART[card.id]);
  const firstMissing = cards.find(card => !CARD_ART[card.id] && !card.artUrl) || cards[0] || null;
  const heroes = data?.heroes || [];
  return {
    mode: 'cards',
    search: '',
    faction: 'all',
    status: 'all',
    type: 'all',
    selectedCardId: firstMissing?.id || null,
    selectedHeroId: heroes.find(hero => !HERO_ART[hero.id] && !hero.portraitUrl)?.id || heroes[0]?.id || null,
    artMap: { ...CARD_ART },
    cropMap: Object.fromEntries(Object.entries(CARD_ART_CROP || {}).map(([id, crop]) => [id, normalizeArtCrop(crop)])),
    heroArtMap: { ...HERO_ART },
    heroCropMap: Object.fromEntries(Object.entries(HERO_ART_CROP || {}).map(([id, crop]) => [id, normalizeArtCrop(crop)])),
    heroDialogueMap: Object.fromEntries(heroes.map(hero => [hero.id, normalizeHeroDialogues(hero.dialogues || HERO_DIALOGUES[hero.id] || [])])),
    heroPending: new Map(),
    heroRemovals: new Set(),
    cropClipboard: null,
    pending: new Map(),
    removals: new Set(),
    looseFiles: [],
    selectedLooseIndex: 0,
    projectHandle: null,
    restoringHandle: false,
    message: null,
    browserScrollTop: 0,
    page: 1,
    pageSize: ART_STUDIO_PAGE_SIZE,
    searchTimer: null,
    lastRenderError: null,
    lazyObserver: null,
    webpOptimizer: {
      open: false,
      running: false,
      cancelRequested: false,
      quality: { ...WEBP_OPTIMIZER_DEFAULTS.quality },
      include: { ...WEBP_OPTIMIZER_DEFAULTS.include },
      minSavingsPercent: WEBP_OPTIMIZER_DEFAULTS.minSavingsPercent,
      progress: { total: 0, processed: 0, converted: 0, skipped: 0, failed: 0, originalBytes: 0, outputBytes: 0, savedBytes: 0, currentPath: '' },
      results: [],
      summary: null,
      startedAt: null,
      finishedAt: null,
      lastRenderAt: 0,
    },
  };
}

function ensureArtworkState(ui) {
  if (!ui.artStudio) ui.artStudio = createArtworkStudioState(ui.data);
  return ui.artStudio;
}

function setMessage(ui, type, text) {
  const state = ensureArtworkState(ui);
  state.message = { type, text };
  ui.render();
}

function stageArtworkFile(ui, cardId, file) {
  const state = ensureArtworkState(ui);
  const extension = artworkFileExtension(file);
  if (!extension) throw new Error(`${file?.name || '파일'}: 지원하지 않는 이미지 형식입니다.`);
  const previous = state.pending.get(cardId);
  if (previous) revokeObjectUrl(previous.previewUrl);
  state.pending.set(cardId, {
    file,
    extension,
    previewUrl: createObjectUrl(file),
    sourceName: file.name || `${cardId}.${extension}`,
  });
  state.removals.delete(cardId);
  state.selectedCardId = cardId;
}

function discardPendingForCard(state, cardId) {
  const pending = state.pending.get(cardId);
  if (pending) revokeObjectUrl(pending.previewUrl);
  state.pending.delete(cardId);
}

function clearLooseFiles(state) {
  for (const entry of state.looseFiles) revokeObjectUrl(entry.previewUrl);
  state.looseFiles = [];
  state.selectedLooseIndex = 0;
}

async function writeBlobFile(directoryHandle, filename, blob) {
  const handle = await directoryHandle.getFileHandle(filename, { create: true });
  const writable = await handle.createWritable();
  await writable.write(blob);
  await writable.close();
}

async function writeTextFile(directoryHandle, filename, text) {
  await writeBlobFile(directoryHandle, filename, new Blob([text], { type: 'text/plain;charset=utf-8' }));
}

async function removeExistingCardFiles(cardsDirectory, cardId, exceptName = null) {
  for (const extension of ART_STUDIO_SUPPORTED_EXTENSIONS) {
    const filename = `${cardId}.${extension}`;
    if (filename === exceptName) continue;
    try { await cardsDirectory.removeEntry(filename); } catch {}
  }
}


async function removeExistingHeroFiles(heroesDirectory, heroId, exceptName = null) {
  for (const extension of ART_STUDIO_SUPPORTED_EXTENSIONS) {
    const filename = `${heroId}.${extension}`;
    if (filename === exceptName) continue;
    try { await heroesDirectory.removeEntry(filename); } catch {}
  }
}

async function scanArtworkDirectory(directoryHandle, webPrefix) {
  const grouped = new Map();
  for await (const [name, handle] of directoryHandle.entries()) {
    if (handle.kind !== 'file') continue;
    const extension = artworkFileExtension(name);
    if (!extension) continue;
    const id = name.slice(0, -(extension.length + 1));
    if (!VALID_CONTENT_ID.test(id)) continue;
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push({ name, extension });
  }
  const result = {};
  for (const [id, candidates] of [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    candidates.sort((a, b) => (ART_EXTENSION_PRIORITY[a.extension] ?? 99) - (ART_EXTENSION_PRIORITY[b.extension] ?? 99) || a.name.localeCompare(b.name));
    result[id] = `${webPrefix}/${candidates[0].name}`;
  }
  return result;
}

function isMissingFileSystemEntry(error) {
  const name = String(error?.name || '');
  const message = String(error?.message || '');
  return name === 'NotFoundError'
    || /requested file or directory could not be found/i.test(message)
    || /missing (?:file|directory|entry)/i.test(message);
}

async function optionalFileHandle(directoryHandle, filename) {
  try {
    return await directoryHandle.getFileHandle(filename);
  } catch (error) {
    if (isMissingFileSystemEntry(error)) return null;
    throw error;
  }
}

async function optionalDirectoryHandle(directoryHandle, dirname) {
  try {
    return await directoryHandle.getDirectoryHandle(dirname);
  } catch (error) {
    if (isMissingFileSystemEntry(error)) return null;
    throw error;
  }
}

async function inspectProjectRoot(rootHandle) {
  if (!rootHandle || rootHandle.kind !== 'directory') return { valid: false, missing: ['폴더'] };
  const missing = [];
  const indexHandle = await optionalFileHandle(rootHandle, 'index.html');
  if (!indexHandle) missing.push('index.html');
  const sourceDirectory = await optionalDirectoryHandle(rootHandle, 'src');
  if (!sourceDirectory) {
    missing.push('src');
  } else {
    const appHandle = await optionalFileHandle(sourceDirectory, 'app.js');
    const manifestHandle = await optionalFileHandle(sourceDirectory, 'artManifest.js');
    if (!appHandle) missing.push('src/app.js');
    if (!manifestHandle) missing.push('src/artManifest.js');
  }
  return { valid: missing.length === 0, missing };
}

async function validateOptionalProjectPackage(rootHandle) {
  const packageHandle = await optionalFileHandle(rootHandle, 'package.json');
  if (!packageHandle) return;
  try {
    const packageFile = await packageHandle.getFile();
    const packageData = JSON.parse(await packageFile.text());
    if (packageData?.name && packageData.name !== 'magia-tcg-web-prototype') {
      throw new Error('다른 프로젝트의 package.json이 발견되었습니다.');
    }
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('package.json을 읽을 수 없습니다. 올바른 게임 폴더인지 확인하세요.');
    throw error;
  }
}

async function resolveProjectRoot(selectedHandle) {
  const direct = await inspectProjectRoot(selectedHandle);
  if (direct.valid) {
    await validateOptionalProjectPackage(selectedHandle);
    return selectedHandle;
  }

  const nestedCandidates = [];
  try {
    for await (const [, childHandle] of selectedHandle.entries()) {
      if (childHandle?.kind !== 'directory') continue;
      const inspection = await inspectProjectRoot(childHandle);
      if (inspection.valid) nestedCandidates.push(childHandle);
    }
  } catch (error) {
    if (!isMissingFileSystemEntry(error)) throw error;
  }

  if (nestedCandidates.length === 1) {
    await validateOptionalProjectPackage(nestedCandidates[0]);
    return nestedCandidates[0];
  }
  if (nestedCandidates.length > 1) {
    throw new Error('게임 프로젝트 폴더가 여러 개 발견되었습니다. index.html이 들어 있는 정확한 버전 폴더를 선택하세요.');
  }

  const missing = direct.missing.length ? ` 찾지 못한 항목: ${direct.missing.join(', ')}.` : '';
  throw new Error(`게임 프로젝트를 찾지 못했습니다.${missing} 압축을 푼 뒤 index.html과 src 폴더가 들어 있는 게임 폴더 또는 그 바로 위 폴더를 선택하세요.`);
}

async function verifyProjectRoot(rootHandle) {
  try {
    return await resolveProjectRoot(rootHandle);
  } catch (error) {
    if (String(error?.name || '') === 'AbortError') throw new Error('폴더 선택을 취소했습니다.');
    if (error?.message?.startsWith('게임 프로젝트')) throw error;
    if (error?.message?.startsWith('다른 프로젝트')) throw error;
    if (error?.message?.startsWith('package.json')) throw error;
    throw new Error(`프로젝트 폴더를 확인할 수 없습니다: ${error?.message || '알 수 없는 오류'}`);
  }
}

function openHandleDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(HANDLE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) db.createObjectStore(HANDLE_STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function rememberProjectHandle(handle) {
  const db = await openHandleDb();
  if (!db) return;
  await new Promise((resolve, reject) => {
    const transaction = db.transaction(HANDLE_STORE_NAME, 'readwrite');
    transaction.objectStore(HANDLE_STORE_NAME).put(handle, HANDLE_KEY);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

async function forgetProjectHandle() {
  const db = await openHandleDb();
  if (!db) return;
  await new Promise((resolve, reject) => {
    const transaction = db.transaction(HANDLE_STORE_NAME, 'readwrite');
    transaction.objectStore(HANDLE_STORE_NAME).delete(HANDLE_KEY);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

async function loadRememberedProjectHandle() {
  const db = await openHandleDb();
  if (!db) return null;
  const handle = await new Promise((resolve, reject) => {
    const transaction = db.transaction(HANDLE_STORE_NAME, 'readonly');
    const request = transaction.objectStore(HANDLE_STORE_NAME).get(HANDLE_KEY);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return handle;
}

async function requestHandlePermission(handle) {
  if (!handle) return false;
  const options = { mode: 'readwrite' };
  if ((await handle.queryPermission?.(options)) === 'granted') return true;
  return (await handle.requestPermission?.(options)) === 'granted';
}

async function chooseProjectDirectory(ui) {
  if (typeof window === 'undefined' || typeof window.showDirectoryPicker !== 'function') {
    throw new Error('이 기능은 Chrome 또는 Edge에서 localhost로 게임을 실행할 때 사용할 수 있습니다.');
  }
  let selectedHandle;
  try {
    selectedHandle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'magia-tcg-project-root' });
  } catch (error) {
    if (String(error?.name || '') === 'AbortError') throw new Error('폴더 선택을 취소했습니다.');
    throw error;
  }
  const projectHandle = await verifyProjectRoot(selectedHandle);
  if (!(await requestHandlePermission(projectHandle))) throw new Error('프로젝트 폴더에 쓸 권한이 필요합니다.');
  const state = ensureArtworkState(ui);
  state.projectHandle = projectHandle;
  await rememberProjectHandle(projectHandle).catch(() => {});
  return projectHandle;
}

async function restoreProjectDirectory(ui) {
  const state = ensureArtworkState(ui);
  if (state.restoringHandle || state.projectHandle) return state.projectHandle;
  state.restoringHandle = true;
  try {
    const handle = await loadRememberedProjectHandle();
    if (handle && await requestHandlePermission(handle)) {
      const projectHandle = await verifyProjectRoot(handle);
      state.projectHandle = projectHandle;
      if (projectHandle !== handle) await rememberProjectHandle(projectHandle).catch(() => {});
    }
  } catch {
    state.projectHandle = null;
    await forgetProjectHandle().catch(() => {});
  }
  state.restoringHandle = false;
  return state.projectHandle;
}

export async function saveArtworkChanges(ui) {
  const state = ensureArtworkState(ui);
  const cropChanges = artworkCropChangeCount(state, ui.data.cards || []);
  const heroCropChanges = (ui.data.heroes || []).filter(hero => {
    const saved = normalizeArtCrop(hero?.portraitCrop || DEFAULT_ART_CROP);
    const current = normalizeArtCrop(state.heroCropMap[hero.id] || DEFAULT_ART_CROP);
    return Boolean(hero?.portraitCrop) !== Boolean(state.heroCropMap[hero.id]) || !cropEquals(saved, current);
  }).length;
  const heroDialogueChanges = heroDialogueChangeCount(state, ui.data.heroes || []);
  if (!state.pending.size && !state.removals.size && !cropChanges && !state.heroPending.size && !state.heroRemovals.size && !heroCropChanges && !heroDialogueChanges) {
    throw new Error('저장할 일러스트, 표시 영역 또는 영웅 대사 변경 사항이 없습니다.');
  }
  let rootHandle = state.projectHandle;
  if (!rootHandle || !(await requestHandlePermission(rootHandle))) rootHandle = await chooseProjectDirectory(ui);
  rootHandle = await verifyProjectRoot(rootHandle);
  state.projectHandle = rootHandle;
  const assetsDirectory = await rootHandle.getDirectoryHandle('assets', { create: true });
  const cardsDirectory = await assetsDirectory.getDirectoryHandle('cards', { create: true });
  const heroesDirectory = await assetsDirectory.getDirectoryHandle('heroes', { create: true });
  const sourceDirectory = await rootHandle.getDirectoryHandle('src', { create: true });

  for (const cardId of state.removals) await removeExistingCardFiles(cardsDirectory, cardId);
  for (const [cardId, entry] of state.pending.entries()) {
    const filename = `${cardId}.${entry.extension}`;
    await removeExistingCardFiles(cardsDirectory, cardId, filename);
    await writeBlobFile(cardsDirectory, filename, entry.file);
  }
  for (const heroId of state.heroRemovals) await removeExistingHeroFiles(heroesDirectory, heroId);
  for (const [heroId, entry] of state.heroPending.entries()) {
    const filename = `${heroId}.${entry.extension}`;
    await removeExistingHeroFiles(heroesDirectory, heroId, filename);
    await writeBlobFile(heroesDirectory, filename, entry.file);
  }

  const cardArt = await scanArtworkDirectory(cardsDirectory, 'assets/cards');
  const heroArt = await scanArtworkDirectory(heroesDirectory, 'assets/heroes');
  const cardArtCrop = {};
  for (const [cardId, crop] of Object.entries(state.cropMap || {})) {
    if (cardArt[cardId]) cardArtCrop[cardId] = normalizeArtCrop(crop);
  }
  const heroArtCrop = {};
  for (const [heroId, crop] of Object.entries(state.heroCropMap || {})) {
    if (heroArt[heroId]) heroArtCrop[heroId] = normalizeArtCrop(crop);
  }
  await writeTextFile(sourceDirectory, 'artManifest.js', buildArtManifestSource(cardArt, heroArt, cardArtCrop, heroArtCrop));
  const heroDialogues = Object.fromEntries((ui.data.heroes || []).map(hero => [hero.id, normalizeHeroDialogues(state.heroDialogueMap?.[hero.id] || [])]).filter(([, lines]) => lines.length));
  await writeTextFile(sourceDirectory, 'heroDialogueManifest.js', buildHeroDialogueManifestSource(heroDialogues));
  const cardNames = Object.fromEntries((ui.data.cards || []).map(card => [card.id, card.name]));
  const heroNames = Object.fromEntries((ui.data.heroes || []).map(hero => [hero.id, hero.name]));
  const assignmentDocument = {
    format: 'magia-tcg-artwork-assignments',
    version: 3,
    updatedAt: new Date().toISOString(),
    cards: Object.fromEntries(Object.entries(cardArt).map(([id, path]) => [id, { name: cardNames[id] || id, path, crop: cardArtCrop[id] || null }])),
    heroes: Object.fromEntries(Object.entries(heroArt).map(([id, path]) => [id, { name: heroNames[id] || id, path, crop: heroArtCrop[id] || null }])),
  };
  await writeTextFile(assetsDirectory, 'artwork-assignments.json', `${JSON.stringify(assignmentDocument, null, 2)}\n`);

  state.artMap = cardArt;
  state.cropMap = { ...cardArtCrop };
  state.heroArtMap = heroArt;
  state.heroCropMap = { ...heroArtCrop };
  for (const card of ui.data.cards || []) {
    if (cardArt[card.id]) card.artUrl = cardArt[card.id]; else delete card.artUrl;
    if (cardArtCrop[card.id]) card.artCrop = normalizeArtCrop(cardArtCrop[card.id]); else delete card.artCrop;
  }
  for (const hero of ui.data.heroes || []) {
    if (heroArt[hero.id]) hero.portraitUrl = heroArt[hero.id]; else delete hero.portraitUrl;
    if (heroArtCrop[hero.id]) hero.portraitCrop = normalizeArtCrop(heroArtCrop[hero.id]); else delete hero.portraitCrop;
    hero.dialogues = normalizeHeroDialogues(heroDialogues[hero.id] || []);
  }
  for (const entry of [...state.pending.values(), ...state.heroPending.values()]) revokeObjectUrl(entry.previewUrl);
  state.pending.clear();
  state.removals.clear();
  state.heroPending.clear();
  state.heroRemovals.clear();
  state.message = { type: 'success', text: `카드 ${Object.keys(cardArt).length}장, 영웅 ${Object.keys(heroArt).length}명의 일러스트·표시 영역과 영웅 대사를 저장했습니다.` };
  ui.render();
  return { cardArt, heroArt, cardArtCrop, heroArtCrop, heroDialogues };
}


function ensureWebpOptimizerState(state) {
  if (!state.webpOptimizer) {
    state.webpOptimizer = {
      open: false,
      running: false,
      cancelRequested: false,
      quality: { ...WEBP_OPTIMIZER_DEFAULTS.quality },
      include: { ...WEBP_OPTIMIZER_DEFAULTS.include },
      minSavingsPercent: WEBP_OPTIMIZER_DEFAULTS.minSavingsPercent,
      progress: { total: 0, processed: 0, converted: 0, skipped: 0, failed: 0, originalBytes: 0, outputBytes: 0, savedBytes: 0, currentPath: '' },
      results: [],
      summary: null,
      startedAt: null,
      finishedAt: null,
      lastRenderAt: 0,
    };
  }
  return state.webpOptimizer;
}

function formatByteSize(value) {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

async function collectPngAssetEntries(directoryHandle, relativePath = 'assets', output = []) {
  for await (const [name, handle] of directoryHandle.entries()) {
    const path = `${relativePath}/${name}`;
    if (handle.kind === 'directory') await collectPngAssetEntries(handle, path, output);
    else if (handle.kind === 'file' && /\.png$/i.test(name)) output.push({ directoryHandle, fileHandle: handle, name, path: normalizeProjectAssetPath(path), category: classifyPngAssetPath(path) });
  }
  return output;
}

async function canvasToWebpBlob(canvas, quality) {
  if (typeof canvas?.convertToBlob === 'function') return canvas.convertToBlob({ type: 'image/webp', quality });
  if (typeof canvas?.toBlob !== 'function') throw new Error('이 브라우저는 Canvas WebP 인코딩을 지원하지 않습니다.');
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('WebP 인코딩 결과가 비어 있습니다.')), 'image/webp', quality));
}

export async function convertPngBlobToWebp(blob, quality = 0.86) {
  if (!blob || typeof blob.arrayBuffer !== 'function') throw new Error('PNG 파일을 읽을 수 없습니다.');
  const safeQuality = Math.min(1, Math.max(0.1, Number(quality) || 0.86));
  let bitmap = null;
  let objectUrl = null;
  let image = null;
  try {
    if (typeof createImageBitmap === 'function') bitmap = await createImageBitmap(blob);
    else {
      if (typeof Image === 'undefined' || typeof URL?.createObjectURL !== 'function') throw new Error('이미지를 해석할 수 있는 브라우저 기능이 없습니다.');
      objectUrl = URL.createObjectURL(blob);
      image = await new Promise((resolve, reject) => {
        const target = new Image();
        target.onload = () => resolve(target);
        target.onerror = () => reject(new Error('PNG 이미지 해석에 실패했습니다.'));
        target.src = objectUrl;
      });
    }
    const width = Number(bitmap?.width || image?.naturalWidth || image?.width || 0);
    const height = Number(bitmap?.height || image?.naturalHeight || image?.height || 0);
    if (!width || !height) throw new Error('이미지 해상도를 확인할 수 없습니다.');
    const maxDimension = 32767;
    if (width > maxDimension || height > maxDimension) throw new Error(`이미지 해상도 ${width}×${height}가 브라우저 변환 한도를 넘습니다.`);
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) throw new Error('이미지 변환용 Canvas를 만들지 못했습니다.');
    context.clearRect(0, 0, width, height);
    context.drawImage(bitmap || image, 0, 0, width, height);
    const output = await canvasToWebpBlob(canvas, safeQuality);
    if (!output || output.size < 16 || !/image\/webp/i.test(output.type || 'image/webp')) throw new Error('올바른 WebP 파일을 만들지 못했습니다.');
    if (typeof createImageBitmap === 'function') {
      const verification = await createImageBitmap(output);
      verification.close?.();
    }
    return { blob: output, width, height };
  } finally {
    bitmap?.close?.();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

async function verifyWrittenImage(directoryHandle, filename, expectedSize) {
  const handle = await directoryHandle.getFileHandle(filename);
  const file = await handle.getFile();
  if (!file.size || (Number(expectedSize) > 0 && file.size !== Number(expectedSize))) throw new Error('저장된 WebP 파일의 크기가 일치하지 않습니다.');
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    bitmap.close?.();
  }
  return file;
}

async function convertPngAssetEntry(entry, optimizer) {
  const sourceFile = await entry.fileHandle.getFile();
  const quality = clamp((optimizer.quality?.[entry.category] ?? 86) / 100, 0.1, 1);
  const converted = await convertPngBlobToWebp(sourceFile, quality);
  const webpName = entry.name.replace(/\.png$/i, '.webp');
  const webpPath = webpPathForPng(entry.path);
  if (!shouldAdoptWebp(sourceFile.size, converted.blob.size, optimizer.minSavingsPercent)) {
    return { status: 'skipped', reason: `절감률이 ${optimizer.minSavingsPercent}% 미만`, path: entry.path, webpPath, category: entry.category, originalBytes: sourceFile.size, outputBytes: converted.blob.size, width: converted.width, height: converted.height };
  }
  const temporaryName = `${webpName}.magia-tmp`;
  try {
    await writeBlobFile(entry.directoryHandle, temporaryName, converted.blob);
    await verifyWrittenImage(entry.directoryHandle, temporaryName, converted.blob.size);
    await writeBlobFile(entry.directoryHandle, webpName, converted.blob);
    await verifyWrittenImage(entry.directoryHandle, webpName, converted.blob.size);
  } finally {
    try { await entry.directoryHandle.removeEntry(temporaryName); } catch {}
  }
  return { status: 'converted', path: entry.path, webpPath, category: entry.category, originalBytes: sourceFile.size, outputBytes: converted.blob.size, savedBytes: sourceFile.size - converted.blob.size, width: converted.width, height: converted.height };
}

async function updateTextFileAssetReferences(fileHandle, mapping) {
  const file = await fileHandle.getFile();
  const original = await file.text();
  const replaced = replaceConvertedAssetReferences(original, mapping);
  if (!replaced.replacements || replaced.text === original) return { changed: false, replacements: 0 };
  const writable = await fileHandle.createWritable();
  await writable.write(new Blob([replaced.text], { type: 'text/plain;charset=utf-8' }));
  await writable.close();
  return { changed: true, replacements: replaced.replacements };
}

async function migrateTextReferencesInDirectory(directoryHandle, relativePath, mapping, report) {
  for await (const [name, handle] of directoryHandle.entries()) {
    const path = `${relativePath}/${name}`;
    if (handle.kind === 'directory') {
      await migrateTextReferencesInDirectory(handle, path, mapping, report);
      continue;
    }
    const extension = String(name).split('.').pop()?.toLowerCase() || '';
    if (!OPTIMIZER_TEXT_EXTENSIONS.has(extension)) continue;
    if (path === 'src/artManifest.js' || path === 'src/assetFallbackManifest.js' || path === WEBP_REPORT_PATH) continue;
    try {
      const result = await updateTextFileAssetReferences(handle, mapping);
      if (result.changed) {
        report.changedFiles += 1;
        report.replacements += result.replacements;
        report.files.push(path);
      }
    } catch (error) {
      report.failures.push({ path, message: error?.message || String(error) });
    }
  }
}

async function migrateProjectTextReferences(rootHandle, mapping) {
  const report = { changedFiles: 0, replacements: 0, files: [], failures: [] };
  for (const filename of ['index.html', 'styles.css']) {
    const handle = await optionalFileHandle(rootHandle, filename);
    if (!handle) continue;
    const result = await updateTextFileAssetReferences(handle, mapping);
    if (result.changed) {
      report.changedFiles += 1;
      report.replacements += result.replacements;
      report.files.push(filename);
    }
  }
  const sourceDirectory = await optionalDirectoryHandle(rootHandle, 'src');
  if (sourceDirectory) await migrateTextReferencesInDirectory(sourceDirectory, 'src', mapping, report);
  return report;
}

function optimizerAssignmentDocument(ui, cardArt, heroArt, cardArtCrop, heroArtCrop, optimizationSummary = null) {
  const cardNames = Object.fromEntries((ui.data.cards || []).map(card => [card.id, card.name]));
  const heroNames = Object.fromEntries((ui.data.heroes || []).map(hero => [hero.id, hero.name]));
  return {
    format: 'magia-tcg-artwork-assignments',
    version: 4,
    updatedAt: new Date().toISOString(),
    optimization: optimizationSummary,
    cards: Object.fromEntries(Object.entries(cardArt).map(([id, path]) => [id, { name: cardNames[id] || id, path, crop: cardArtCrop[id] || null }])),
    heroes: Object.fromEntries(Object.entries(heroArt).map(([id, path]) => [id, { name: heroNames[id] || id, path, crop: heroArtCrop[id] || null }])),
  };
}

function requestOptimizerRender(ui, optimizer, force = false) {
  const now = Date.now();
  if (!force && now - Number(optimizer.lastRenderAt || 0) < 180) return;
  optimizer.lastRenderAt = now;
  ui.render();
}

export async function runWebpOptimization(ui) {
  const state = ensureArtworkState(ui);
  const optimizer = ensureWebpOptimizerState(state);
  if (optimizer.running) return null;
  let rootHandle = state.projectHandle;
  if (!rootHandle || !(await requestHandlePermission(rootHandle))) rootHandle = await chooseProjectDirectory(ui);
  rootHandle = await verifyProjectRoot(rootHandle);
  state.projectHandle = rootHandle;
  if (typeof Blob === 'undefined' || (typeof createImageBitmap !== 'function' && typeof Image === 'undefined')) throw new Error('이 브라우저는 이미지 변환을 지원하지 않습니다. 최신 Chrome 또는 Edge를 사용하세요.');

  optimizer.running = true;
  optimizer.cancelRequested = false;
  optimizer.results = [];
  optimizer.summary = null;
  optimizer.startedAt = new Date().toISOString();
  optimizer.finishedAt = null;
  optimizer.progress = { total: 0, processed: 0, converted: 0, skipped: 0, failed: 0, originalBytes: 0, outputBytes: 0, savedBytes: 0, currentPath: 'PNG 파일 검색 중' };
  requestOptimizerRender(ui, optimizer, true);

  const acceptedMapping = new Map();
  try {
    const assetsDirectory = await rootHandle.getDirectoryHandle('assets', { create: true });
    const allEntries = await collectPngAssetEntries(assetsDirectory);
    const entries = allEntries.filter(entry => optimizer.include?.[entry.category] !== false);
    optimizer.progress.total = entries.length;
    requestOptimizerRender(ui, optimizer, true);
    for (const entry of entries) {
      if (optimizer.cancelRequested) break;
      optimizer.progress.currentPath = entry.path;
      try {
        const result = await convertPngAssetEntry(entry, optimizer);
        optimizer.results.push(result);
        optimizer.progress.originalBytes += result.originalBytes || 0;
        optimizer.progress.outputBytes += result.status === 'converted' ? result.outputBytes || 0 : result.originalBytes || 0;
        if (result.status === 'converted') {
          optimizer.progress.converted += 1;
          optimizer.progress.savedBytes += result.savedBytes || 0;
          acceptedMapping.set(normalizeProjectAssetPath(result.path), normalizeProjectAssetPath(result.webpPath));
        } else optimizer.progress.skipped += 1;
      } catch (error) {
        optimizer.progress.failed += 1;
        optimizer.results.push({ status: 'failed', path: entry.path, category: entry.category, message: error?.message || String(error) });
      }
      optimizer.progress.processed += 1;
      requestOptimizerRender(ui, optimizer);
      await new Promise(resolve => setTimeout(resolve, 0));
    }

    optimizer.progress.currentPath = optimizer.cancelRequested ? '취소 요청 처리 중' : '연결 정보 이전 중';
    requestOptimizerRender(ui, optimizer, true);
    await assetsDirectory.getDirectoryHandle('cards', { create: true });
    await assetsDirectory.getDirectoryHandle('heroes', { create: true });
    const sourceDirectory = await rootHandle.getDirectoryHandle('src', { create: true });
    const currentCardArt = { ...(state.artMap || {}) };
    for (const card of ui.data.cards || []) if (!currentCardArt[card.id] && card.artUrl) currentCardArt[card.id] = card.artUrl;
    const currentHeroArt = { ...(state.heroArtMap || {}) };
    for (const hero of ui.data.heroes || []) if (!currentHeroArt[hero.id] && hero.portraitUrl) currentHeroArt[hero.id] = hero.portraitUrl;
    const cardArt = remapArtworkPaths(currentCardArt, acceptedMapping);
    const heroArt = remapArtworkPaths(currentHeroArt, acceptedMapping);
    const cardArtCrop = {};
    for (const [cardId, crop] of Object.entries(state.cropMap || {})) if (cardArt[cardId]) cardArtCrop[cardId] = normalizeArtCrop(crop);
    const heroArtCrop = {};
    for (const [heroId, crop] of Object.entries(state.heroCropMap || {})) if (heroArt[heroId]) heroArtCrop[heroId] = normalizeArtCrop(crop);

    const fallbackMap = Object.fromEntries([...acceptedMapping.entries()].map(([png, webp]) => [webp, png]));
    await writeTextFile(sourceDirectory, 'artManifest.js', buildArtManifestSource(cardArt, heroArt, cardArtCrop, heroArtCrop));
    await writeTextFile(sourceDirectory, ASSET_FALLBACK_MANIFEST_FILE, buildAssetFallbackManifestSource(fallbackMap));
    const referenceMigration = await migrateProjectTextReferences(rootHandle, acceptedMapping);
    const completedAt = new Date().toISOString();
    const summary = {
      format: 'magia-tcg-webp-optimization-report',
      version: 1,
      startedAt: optimizer.startedAt,
      completedAt,
      cancelled: Boolean(optimizer.cancelRequested),
      settings: { quality: { ...optimizer.quality }, include: { ...optimizer.include }, minSavingsPercent: optimizer.minSavingsPercent },
      progress: { ...optimizer.progress, currentPath: '' },
      acceptedMappings: Object.fromEntries(acceptedMapping),
      referenceMigration,
      results: optimizer.results,
    };
    await writeTextFile(assetsDirectory, 'webp-optimization-report.json', `${JSON.stringify(summary, null, 2)}\n`);
    await writeTextFile(assetsDirectory, 'artwork-assignments.json', `${JSON.stringify(optimizerAssignmentDocument(ui, cardArt, heroArt, cardArtCrop, heroArtCrop, {
      completedAt,
      converted: optimizer.progress.converted,
      savedBytes: optimizer.progress.savedBytes,
    }), null, 2)}\n`);

    state.artMap = cardArt;
    state.cropMap = { ...cardArtCrop };
    state.heroArtMap = heroArt;
    state.heroCropMap = { ...heroArtCrop };
    for (const card of ui.data.cards || []) {
      if (cardArt[card.id]) card.artUrl = cardArt[card.id]; else delete card.artUrl;
      if (cardArtCrop[card.id]) card.artCrop = normalizeArtCrop(cardArtCrop[card.id]); else delete card.artCrop;
    }
    for (const hero of ui.data.heroes || []) {
      if (heroArt[hero.id]) hero.portraitUrl = heroArt[hero.id]; else delete hero.portraitUrl;
      if (heroArtCrop[hero.id]) hero.portraitCrop = normalizeArtCrop(heroArtCrop[hero.id]); else delete hero.portraitCrop;
    }
    ui.registerRuntimeAssetFallbacks?.(fallbackMap);
    optimizer.summary = summary;
    optimizer.finishedAt = completedAt;
    optimizer.progress.currentPath = '';
    state.message = {
      type: optimizer.progress.failed ? 'notice' : 'success',
      text: `WebP 변환 ${optimizer.progress.converted}개 · 유지 ${optimizer.progress.skipped}개 · 실패 ${optimizer.progress.failed}개 · ${formatByteSize(optimizer.progress.savedBytes)} 절감${optimizer.cancelRequested ? ' · 사용자 취소로 중단됨' : ''}.`,
    };
    return summary;
  } finally {
    optimizer.running = false;
    optimizer.progress.currentPath = '';
    requestOptimizerRender(ui, optimizer, true);
  }
}


async function resolveAssetFileLocation(rootHandle, assetPath) {
  const path = normalizeProjectAssetPath(assetPath);
  const parts = path.split('/').filter(Boolean);
  if (parts.shift() !== 'assets' || !parts.length) throw new Error(`assets 내부 경로가 아닙니다: ${path}`);
  const filename = parts.pop();
  let directory = await rootHandle.getDirectoryHandle('assets');
  for (const part of parts) directory = await directory.getDirectoryHandle(part);
  return { directory, filename, path };
}

export async function removeOptimizedPngOriginals(ui) {
  const state = ensureArtworkState(ui);
  const optimizer = ensureWebpOptimizerState(state);
  const mapping = new Map(Object.entries(optimizer.summary?.acceptedMappings || {}));
  if (!mapping.size) throw new Error('이번 실행에서 정리할 변환 성공 PNG가 없습니다.');
  let rootHandle = state.projectHandle;
  if (!rootHandle || !(await requestHandlePermission(rootHandle))) rootHandle = await chooseProjectDirectory(ui);
  rootHandle = await verifyProjectRoot(rootHandle);
  state.projectHandle = rootHandle;
  const keptFallbacks = {};
  const cleanup = { requested: mapping.size, deleted: 0, kept: 0, failed: 0, results: [], completedAt: null };
  for (const [pngPath, webpPath] of mapping.entries()) {
    try {
      const webp = await resolveAssetFileLocation(rootHandle, webpPath);
      const webpHandle = await webp.directory.getFileHandle(webp.filename);
      const webpFile = await webpHandle.getFile();
      if (!webpFile.size) throw new Error('WebP 파일이 비어 있습니다.');
      if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(webpFile);
        bitmap.close?.();
      }
      const png = await resolveAssetFileLocation(rootHandle, pngPath);
      await png.directory.removeEntry(png.filename);
      cleanup.deleted += 1;
      ui.runtimeAssetFallbacks?.delete?.(normalizeProjectAssetPath(webpPath));
      ui.assetFallbackFailures?.delete?.(normalizeProjectAssetPath(webpPath));
      cleanup.results.push({ status: 'deleted', pngPath, webpPath });
    } catch (error) {
      cleanup.failed += 1;
      cleanup.kept += 1;
      keptFallbacks[webpPath] = pngPath;
      cleanup.results.push({ status: 'kept', pngPath, webpPath, message: error?.message || String(error) });
    }
  }
  cleanup.completedAt = new Date().toISOString();
  const sourceDirectory = await rootHandle.getDirectoryHandle('src', { create: true });
  await writeTextFile(sourceDirectory, ASSET_FALLBACK_MANIFEST_FILE, buildAssetFallbackManifestSource(keptFallbacks));
  const assetsDirectory = await rootHandle.getDirectoryHandle('assets', { create: true });
  const reportHandle = await optionalFileHandle(assetsDirectory, 'webp-optimization-report.json');
  let report = optimizer.summary || {};
  if (reportHandle) {
    try { report = JSON.parse(await (await reportHandle.getFile()).text()); } catch {}
  }
  report.pngCleanup = cleanup;
  report.acceptedMappings = Object.fromEntries(Object.entries(keptFallbacks).map(([webpPath, pngPath]) => [pngPath, webpPath]));
  await writeTextFile(assetsDirectory, 'webp-optimization-report.json', `${JSON.stringify(report, null, 2)}\n`);
  optimizer.summary = report;
  optimizer.pngCleanup = cleanup;
  state.message = {
    type: cleanup.failed ? 'notice' : 'success',
    text: `검증된 PNG 원본 ${cleanup.deleted}개를 삭제했습니다.${cleanup.failed ? ` ${cleanup.failed}개는 WebP 검증 또는 파일 접근 문제로 보존했습니다.` : ''}`,
  };
  ui.render();
  return cleanup;
}

function optimizerNumberInput(ui, value, { min, max, step = 1, disabled = false, onChange }) {
  const input = ui.el('input', 'webp-number-input');
  input.type = 'number';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.disabled = disabled;
  input.onchange = event => onChange(clamp(Number(event.target.value), min, max));
  return input;
}

function optimizerCheckbox(ui, checked, label, disabled, onChange) {
  const wrapper = ui.el('label', 'webp-check');
  const input = ui.el('input');
  input.type = 'checkbox';
  input.checked = Boolean(checked);
  input.disabled = disabled;
  input.onchange = event => onChange(Boolean(event.target.checked));
  wrapper.append(input, ui.el('span', '', label));
  return wrapper;
}

function renderWebpOptimizerPanel(ui, state) {
  const optimizer = ensureWebpOptimizerState(state);
  if (!optimizer.open) return null;
  const panel = ui.el('section', 'panel webp-optimizer-panel');
  const head = ui.el('div', 'webp-optimizer-head');
  const title = ui.el('div');
  title.append(ui.el('h3', '', 'PNG → WebP 이미지 최적화'), ui.el('p', 'muted', '프로젝트의 assets 폴더를 순차 변환하고, 성공한 파일만 연결 경로를 WebP로 이전합니다. PNG 원본은 삭제하지 않습니다.'));
  head.append(title, ui.button('닫기', () => { if (!optimizer.running) { optimizer.open = false; ui.render(); } }, 'button subtle'));
  panel.append(head);

  const settings = ui.el('div', 'webp-optimizer-settings');
  const categories = [
    ['cards', '카드 일러스트', '품질 86 권장'],
    ['heroes', '영웅 초상화', '품질 88 권장'],
    ['backgrounds', '전장·배경', '품질 84 권장'],
    ['ui', 'UI 이미지', '품질 90 권장'],
    ['other', '기타 PNG', '품질 86 권장'],
  ];
  for (const [id, label, hint] of categories) {
    const row = ui.el('div', 'webp-optimizer-setting-row');
    row.append(
      optimizerCheckbox(ui, optimizer.include[id], label, optimizer.running, value => { optimizer.include[id] = value; ui.render(); }),
      ui.el('small', 'muted', hint),
      optimizerNumberInput(ui, optimizer.quality[id], { min: 50, max: 100, disabled: optimizer.running, onChange: value => { optimizer.quality[id] = value; ui.render(); } }),
      ui.el('span', 'webp-setting-unit', '%'),
    );
    settings.append(row);
  }
  const threshold = ui.el('div', 'webp-optimizer-setting-row threshold');
  threshold.append(ui.el('strong', '', '최소 절감률'), ui.el('small', 'muted', '변환본이 이만큼 작아지지 않으면 PNG 연결을 유지'), optimizerNumberInput(ui, optimizer.minSavingsPercent, { min: 0, max: 80, disabled: optimizer.running, onChange: value => { optimizer.minSavingsPercent = value; ui.render(); } }), ui.el('span', 'webp-setting-unit', '%'));
  settings.append(threshold);
  panel.append(settings);

  const actions = ui.el('div', 'toolbar webp-optimizer-actions');
  if (optimizer.running) {
    actions.append(ui.button('현재 파일 이후 취소', () => { optimizer.cancelRequested = true; optimizer.progress.currentPath = '취소 요청됨'; ui.render(); }, 'button danger'));
  } else {
    actions.append(ui.button('분석 및 변환 시작', async () => {
      try { await runWebpOptimization(ui); } catch (error) { state.message = { type: 'error', text: error?.message || String(error) }; optimizer.running = false; ui.render(); }
    }, 'button primary'));
  }
  if (!optimizer.running && optimizer.summary?.acceptedMappings && Object.keys(optimizer.summary.acceptedMappings).length) {
    actions.append(ui.button('검증된 PNG 원본 삭제', async () => {
      const count = Object.keys(optimizer.summary.acceptedMappings || {}).length;
      const approved = typeof globalThis.confirm === 'function'
        ? globalThis.confirm(`변환과 연결 이전에 성공한 PNG 원본 ${count}개를 프로젝트 폴더에서 삭제합니다. 기존 프로젝트 폴더를 별도로 백업한 뒤 진행하는 것을 권장합니다. 계속할까요?`)
        : false;
      if (!approved) return;
      try { await removeOptimizedPngOriginals(ui); } catch (error) { state.message = { type: 'error', text: error?.message || String(error) }; ui.render(); }
    }, 'button danger'));
  }
  actions.append(ui.el('span', 'muted', 'Chrome·Edge에서 localhost로 실행하고 프로젝트 폴더 쓰기 권한을 허용해야 합니다. PNG 삭제는 변환 완료 후 별도 버튼을 눌러야 실행됩니다.'));
  panel.append(actions);

  const progress = optimizer.progress || {};
  if (optimizer.running || progress.processed || optimizer.summary) {
    const progressWrap = ui.el('div', 'webp-optimizer-progress');
    const ratio = progress.total ? Math.min(100, Math.round(progress.processed / progress.total * 100)) : 0;
    const bar = ui.el('div', 'webp-progress-track');
    const fill = ui.el('span', 'webp-progress-fill');
    fill.style.width = `${ratio}%`;
    bar.append(fill);
    progressWrap.append(
      ui.el('div', 'webp-progress-label', `${progress.processed || 0}/${progress.total || 0} · ${ratio}%${progress.currentPath ? ` · ${progress.currentPath}` : ''}`),
      bar,
      ui.el('div', 'webp-progress-stats', `변환 ${progress.converted || 0} · 유지 ${progress.skipped || 0} · 실패 ${progress.failed || 0} · 절감 ${formatByteSize(progress.savedBytes || 0)}`),
    );
    panel.append(progressWrap);
  }

  if (optimizer.results?.length) {
    const resultList = ui.el('div', 'webp-result-list');
    const visible = optimizer.results.slice(-80).reverse();
    for (const result of visible) {
      const tone = result.status === 'converted' ? 'success' : result.status === 'failed' ? 'error' : 'muted';
      const detail = result.status === 'converted'
        ? `${formatByteSize(result.originalBytes)} → ${formatByteSize(result.outputBytes)} · ${formatByteSize(result.savedBytes)} 절감`
        : result.status === 'skipped' ? `${result.reason} · 예상 ${formatByteSize(result.outputBytes)}` : result.message || '변환 실패';
      const row = ui.el('div', `webp-result-row ${tone}`);
      row.append(ui.el('code', '', result.path || ''), ui.el('span', '', detail));
      resultList.append(row);
    }
    panel.append(ui.el('h4', '', `최근 처리 결과${optimizer.results.length > visible.length ? ` · 최근 ${visible.length}개 표시` : ''}`), resultList);
  }
  return panel;
}


function stageHeroArtworkFile(ui, heroId, file) {
  const state = ensureArtworkState(ui);
  const extension = artworkFileExtension(file);
  if (!extension) throw new Error(`${file?.name || '파일'}: 지원하지 않는 이미지 형식입니다.`);
  const previous = state.heroPending.get(heroId);
  if (previous) revokeObjectUrl(previous.previewUrl);
  state.heroPending.set(heroId, {
    file,
    extension,
    previewUrl: createObjectUrl(file),
    sourceName: file.name || `${heroId}.${extension}`,
  });
  state.heroRemovals.delete(heroId);
  state.selectedHeroId = heroId;
}

function discardPendingForHero(state, heroId) {
  const pending = state.heroPending.get(heroId);
  if (pending) revokeObjectUrl(pending.previewUrl);
  state.heroPending.delete(heroId);
}

function currentHeroArtworkUrl(ui, state, hero) {
  if (!hero) return '';
  const pending = state.heroPending.get(hero.id);
  if (pending) return pending.previewUrl;
  if (state.heroRemovals.has(hero.id)) return '';
  return ui.safeAssetUrl(state.heroArtMap[hero.id] || hero.portraitUrl || '') || '';
}

function currentHeroArtworkCrop(state, hero) {
  return normalizeArtCrop(state.heroCropMap[hero?.id] || hero?.portraitCrop || DEFAULT_ART_CROP);
}

function heroCropChangeCount(state, heroes = []) {
  return (heroes || []).filter(hero => {
    const saved = normalizeArtCrop(hero?.portraitCrop || DEFAULT_ART_CROP);
    const current = normalizeArtCrop(state.heroCropMap[hero.id] || DEFAULT_ART_CROP);
    return Boolean(hero?.portraitCrop) !== Boolean(state.heroCropMap[hero.id]) || !cropEquals(saved, current);
  }).length;
}

function openHeroArtworkFile(ui) {
  const state = ensureArtworkState(ui);
  const hero = (ui.data.heroes || []).find(item => item.id === state.selectedHeroId);
  if (!hero) return;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = ART_STUDIO_SUPPORTED_EXTENSIONS.map(extension => `.${extension}`).join(',');
  input.onchange = () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      stageHeroArtworkFile(ui, hero.id, file);
      state.message = { type: 'success', text: `${hero.name} 초상화를 변경 대기 상태로 추가했습니다.` };
      ui.render();
    } catch (error) {
      setMessage(ui, 'error', error.message);
    }
  };
  input.click();
}

function artStudioModeTabs(ui, state) {
  const tabs = ui.el('div', 'art-studio-mode-tabs');
  const cardTab = ui.button('카드 일러스트', () => { state.mode = 'cards'; ui.render(); }, state.mode === 'cards' ? 'button primary' : 'button');
  const heroTab = ui.button('영웅 초상화', () => { state.mode = 'heroes'; ui.render(); }, state.mode === 'heroes' ? 'button primary' : 'button');
  tabs.append(cardTab, heroTab);
  return tabs;
}

function renderHeroArtworkStudioView(ui) {
  const state = ensureArtworkState(ui);
  const hadProjectHandle = Boolean(state.projectHandle);
  restoreProjectDirectory(ui).then(handle => {
    if (handle && ui.view === 'art' && state.mode === 'heroes' && !hadProjectHandle) ui.render();
  }).catch(() => {});
  const heroes = ui.data.heroes || [];
  const cropDirtyCount = heroCropChangeCount(state, heroes);
  const dialogueDirtyCount = heroDialogueChangeCount(state, heroes);
  const totalDirty = state.heroPending.size + state.heroRemovals.size + cropDirtyCount + dialogueDirtyCount;
  const section = ui.el('section', 'art-studio art-studio-v2 hero-art-studio');

  const header = ui.el('div', 'art-studio-header panel');
  const title = ui.el('div');
  title.append(ui.el('h2', '', '영웅 초상화 작업실'), ui.el('p', 'muted', '영웅 초상화를 연결하고 게임 화면에 보일 위치와 클릭 대사를 편집합니다.'), artStudioModeTabs(ui, state));
  const tools = ui.el('div', 'toolbar art-studio-main-tools');
  tools.append(
    ui.button(state.projectHandle ? `연결됨: ${state.projectHandle.name}` : '프로젝트 폴더 연결', async () => {
      try { await chooseProjectDirectory(ui); setMessage(ui, 'success', `프로젝트 폴더 「${state.projectHandle.name}」에 연결했습니다.`); }
      catch (error) { setMessage(ui, 'error', error.message); }
    }),
    ui.button('선택 영웅 이미지 변경', () => openHeroArtworkFile(ui)),
    ui.button('PNG → WebP', () => { const optimizer = ensureWebpOptimizerState(state); optimizer.open = !optimizer.open; ui.render(); }),
  );
  const save = ui.button(`변경 저장 (${totalDirty})`, async () => {
    try { await saveArtworkChanges(ui); } catch (error) { setMessage(ui, 'error', error.message); }
  }, 'button primary art-save-button');
  save.disabled = totalDirty === 0;
  tools.append(save);
  header.append(title, tools);
  section.append(header);
  if (state.message) section.append(ui.el('div', `notice ${state.message.type || ''}`, state.message.text));
  const optimizerPanel = renderWebpOptimizerPanel(ui, state);
  if (optimizerPanel) section.append(optimizerPanel);

  const workspace = ui.el('div', 'hero-art-workspace');
  const browser = ui.el('div', 'panel hero-art-browser');
  browser.append(ui.el('h3', '', `영웅 목록 · ${heroes.length}명`));
  const list = ui.el('div', 'hero-art-grid');
  for (const hero of heroes) {
    const url = currentHeroArtworkUrl(ui, state, hero);
    const selected = hero.id === state.selectedHeroId;
    const tile = ui.button('', () => { state.selectedHeroId = hero.id; ui.render(); }, `hero-art-tile ${selected ? 'selected' : ''}`);
    tile.dataset.heroId = hero.id;
    const thumb = ui.el('span', `hero-art-thumb ${url ? 'has-art' : ''}`, url ? '' : String(hero.name || '?').slice(0, 1));
    if (url) {
      const thumbMedia = ui.el('span', 'art-crop-media');
      applyCropToBackgroundElement(thumbMedia, url, currentHeroArtworkCrop(state, hero));
      thumb.append(thumbMedia);
    }
    const copy = ui.el('span', 'hero-art-tile-copy');
    copy.append(ui.el('strong', '', hero.name), ui.el('small', '', `${hero.id} · ${hero.faction || 'neutral'}`));
    const status = state.heroPending.has(hero.id) ? '변경' : state.heroRemovals.has(hero.id) ? '삭제' : url ? '설정' : '없음';
    tile.append(thumb, copy, ui.el('span', `art-status-badge ${status === '변경' ? 'pending' : status === '삭제' ? 'removing' : status === '설정' ? 'assigned' : 'missing'}`, status));
    list.append(tile);
  }
  browser.append(list);

  const editor = ui.el('aside', 'panel hero-art-editor');
  const hero = heroes.find(item => item.id === state.selectedHeroId) || heroes[0] || null;
  if (hero && !state.selectedHeroId) state.selectedHeroId = hero.id;
  if (!hero) {
    editor.append(ui.el('p', 'muted', '편집할 영웅이 없습니다.'));
  } else {
    const url = currentHeroArtworkUrl(ui, state, hero);
    let crop = currentHeroArtworkCrop(state, hero);
    editor.append(ui.el('h3', '', hero.name), ui.el('p', 'muted', `${hero.id} · ${hero.faction || 'neutral'}`));

    const frameRow = ui.el('div', 'hero-frame-row');
    const stage = ui.el('div', `hero-crop-stage ${url ? 'has-art' : ''}`);
    stage.tabIndex = 0;
    let media = null;
    if (url) {
      media = ui.el('div', 'art-crop-media');
      applyCropToBackgroundElement(media, url, crop);
      stage.append(media, ui.el('div', 'hero-crop-safe'), ui.el('span', 'art-drag-hint', '드래그하여 위치 조절'));
    } else stage.append(ui.el('div', 'art-frame-empty', '초상화가 없습니다.'));
    const livePreview = ui.el('div', 'hero-portrait-live-preview');
    const previewPortrait = ui.el('span', `hero-portrait hero-portrait-studio ${url ? 'has-art' : ''}`, url ? '' : String(hero.name || '?').slice(0, 1));
    if (url) {
      const safe = cropToCss(crop);
      previewPortrait.style.backgroundImage = `url(${JSON.stringify(url)})`;
      previewPortrait.style.backgroundPosition = safe.position;
      previewPortrait.style.backgroundSize = `${safe.zoom * 100}%`;
    }
    livePreview.append(previewPortrait, ui.el('strong', '', '게임 초상화 미리보기'));
    frameRow.append(stage, livePreview);
    editor.append(frameRow);

    const controls = ui.el('div', 'hero-crop-controls');
    const zoomLabel = ui.el('span', '', `확대 ${crop.zoom.toFixed(2)}x`);
    const zoom = ui.el('input');
    zoom.type = 'range'; zoom.min = '1'; zoom.max = '3'; zoom.step = '0.01'; zoom.value = String(crop.zoom);
    const meta = ui.el('p', 'art-crop-meta', `중심 X ${crop.x.toFixed(3)} · 중심 Y ${crop.y.toFixed(3)} · 확대 ${crop.zoom.toFixed(2)}x`);
    const nudge = ui.el('div', 'art-crop-presets');
    const buttons = [
      ['←', -0.015, 0], ['↑', 0, -0.015], ['↓', 0, 0.015], ['→', 0.015, 0],
    ].map(([label, dx, dy]) => ui.button(label, () => update({ x: crop.x + dx, y: crop.y + dy, zoom: crop.zoom }), 'button'));
    nudge.append(...buttons, ui.button('가운데', () => update({ x: .5, y: .5, zoom: crop.zoom }), 'button'), ui.button('초기화', () => update(DEFAULT_ART_CROP), 'button'));
    controls.append(zoomLabel, zoom, nudge, meta);
    editor.append(controls);

    const fileTools = ui.el('div', 'toolbar hero-art-file-tools');
    fileTools.append(
      ui.button(url ? '이미지 교체' : '이미지 선택', () => openHeroArtworkFile(ui), 'button primary'),
      ui.button('변경 취소', () => { discardPendingForHero(state, hero.id); state.heroRemovals.delete(hero.id); if (hero.portraitCrop) state.heroCropMap[hero.id] = normalizeArtCrop(hero.portraitCrop); else delete state.heroCropMap[hero.id]; ui.render(); }),
      ui.button('초상화 삭제', () => { discardPendingForHero(state, hero.id); state.heroRemovals.add(hero.id); ui.render(); }, 'button danger'),
    );
    editor.append(fileTools);

    const dialogueBox = ui.el('section', 'hero-dialogue-editor');
    dialogueBox.append(
      ui.el('h4', '', '영웅 클릭 대사'),
      ui.el('p', 'muted', '한 줄에 대사 하나를 입력합니다. 전투 중 내 영웅 초상화를 클릭하면 등록된 대사 중 하나가 무작위로 표시됩니다.'),
    );
    const dialogueInput = ui.el('textarea', 'hero-dialogue-textarea');
    dialogueInput.rows = 8;
    dialogueInput.maxLength = 6800;
    dialogueInput.placeholder = '예: 아직 전열은 무너지지 않았어.\n예: 다음 수를 준비해.';
    dialogueInput.value = normalizeHeroDialogues(state.heroDialogueMap?.[hero.id] || []).join('\n');
    const dialogueMeta = ui.el('small', 'hero-dialogue-meta', `${normalizeHeroDialogues(state.heroDialogueMap?.[hero.id] || []).length}/40개`);
    dialogueInput.oninput = event => {
      state.heroDialogueMap[hero.id] = normalizeHeroDialogues(String(event.target.value || '').split(/\r?\n/));
      dialogueMeta.textContent = `${state.heroDialogueMap[hero.id].length}/40개`;
      refresh();
    };
    const dialogueTools = ui.el('div', 'toolbar hero-dialogue-tools');
    dialogueTools.append(ui.button('대사 초기화', () => {
      state.heroDialogueMap[hero.id] = normalizeHeroDialogues(hero.dialogues || HERO_DIALOGUES[hero.id] || []);
      dialogueInput.value = state.heroDialogueMap[hero.id].join('\n');
      dialogueMeta.textContent = `${state.heroDialogueMap[hero.id].length}/40개`;
      refresh();
    }));
    dialogueBox.append(dialogueInput, dialogueMeta, dialogueTools);
    editor.append(dialogueBox);

    function refresh() {
      const dirty = state.heroPending.size + state.heroRemovals.size + heroCropChangeCount(state, heroes) + heroDialogueChangeCount(state, heroes);
      save.textContent = `변경 저장 (${dirty})`;
      save.disabled = dirty === 0;
    }
    function update(value) {
      crop = normalizeArtCrop(value);
      state.heroCropMap[hero.id] = crop;
      if (media) applyCropToBackgroundElement(media, url, crop);
      if (url) {
        const safe = cropToCss(crop);
        previewPortrait.style.backgroundPosition = safe.position;
        previewPortrait.style.backgroundSize = `${safe.zoom * 100}%`;
      }
      zoom.value = String(crop.zoom);
      zoomLabel.textContent = `확대 ${crop.zoom.toFixed(2)}x`;
      meta.textContent = `중심 X ${crop.x.toFixed(3)} · 중심 Y ${crop.y.toFixed(3)} · 확대 ${crop.zoom.toFixed(2)}x`;
      refresh();
    }
    zoom.oninput = event => update({ ...crop, zoom: Number(event.target.value) || 1 });
    if (url) {
      let dragging = false, startX = 0, startY = 0, base = crop;
      stage.onpointerdown = event => { dragging = true; startX = event.clientX; startY = event.clientY; base = crop; stage.setPointerCapture?.(event.pointerId); event.preventDefault?.(); };
      stage.onpointermove = event => {
        if (!dragging) return;
        const rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        update({ x: base.x - ((event.clientX - startX) / rect.width) / base.zoom, y: base.y - ((event.clientY - startY) / rect.height) / base.zoom, zoom: base.zoom });
      };
      const finish = event => { dragging = false; stage.releasePointerCapture?.(event.pointerId); };
      stage.onpointerup = finish; stage.onpointercancel = finish;
      stage.onkeydown = event => {
        const step = event.shiftKey ? .005 : .015;
        if (event.key === 'ArrowLeft') update({ ...crop, x: crop.x - step });
        else if (event.key === 'ArrowRight') update({ ...crop, x: crop.x + step });
        else if (event.key === 'ArrowUp') update({ ...crop, y: crop.y - step });
        else if (event.key === 'ArrowDown') update({ ...crop, y: crop.y + step });
        else return;
        event.preventDefault?.();
      };
    }
  }
  workspace.append(browser, editor);
  section.append(workspace);
  return section;
}

function currentArtworkUrl(ui, state, card) {
  if (!card) return '';
  const pending = state.pending.get(card.id);
  if (pending) return pending.previewUrl;
  if (state.removals.has(card.id)) return '';
  return ui.safeAssetUrl(state.artMap[card.id] || card.artUrl || '') || '';
}

function currentArtworkCrop(state, card) {
  if (!card) return normalizeArtCrop(DEFAULT_ART_CROP);
  return normalizeArtCrop(state.cropMap[card.id] || card.artCrop || defaultArtCropForCard(card), defaultArtCropForCard(card));
}

function persistArtworkCrop(state, card, crop) {
  if (!card) return;
  const safe = normalizeArtCrop(crop, defaultArtCropForCard(card));
  const defaultCrop = normalizeArtCrop(defaultArtCropForCard(card));
  if (cropEquals(safe, defaultCrop)) delete state.cropMap[card.id];
  else state.cropMap[card.id] = safe;
}

function resetArtworkCrop(state, card) {
  if (!card) return;
  delete state.cropMap[card.id];
}


function cardHasAssignedArt(state, card) {
  return Boolean(state.pending.get(card?.id) || (!state.removals.has(card?.id) && (state.artMap[card?.id] || card?.artUrl)));
}

function hasArtworkCropChanges(state, cards = []) {
  return (cards || []).some(card => {
    if (!cardHasAssignedArt(state, card) && !state.cropMap[card.id] && !card?.artCrop) return false;
    const saved = normalizeArtCrop(card?.artCrop || defaultArtCropForCard(card), defaultArtCropForCard(card));
    const current = normalizeArtCrop(state.cropMap[card.id] || defaultArtCropForCard(card), defaultArtCropForCard(card));
    const savedCustom = Boolean(card?.artCrop);
    const currentCustom = Boolean(state.cropMap[card.id]);
    return savedCustom !== currentCustom || !cropEquals(saved, current);
  });
}

function artworkCropChangeCount(state, cards = []) {
  return (cards || []).filter(card => {
    if (!cardHasAssignedArt(state, card) && !state.cropMap[card.id] && !card?.artCrop) return false;
    const saved = normalizeArtCrop(card?.artCrop || defaultArtCropForCard(card), defaultArtCropForCard(card));
    const current = normalizeArtCrop(state.cropMap[card.id] || defaultArtCropForCard(card), defaultArtCropForCard(card));
    const savedCustom = Boolean(card?.artCrop);
    const currentCustom = Boolean(state.cropMap[card.id]);
    return savedCustom !== currentCustom || !cropEquals(saved, current);
  }).length;
}


function artworkStatus(state, card) {
  if (state.pending.has(card.id)) return 'pending';
  if (state.removals.has(card.id)) return 'removing';
  return state.artMap[card.id] || card.artUrl ? 'assigned' : 'missing';
}

function openArtworkFiles(ui) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = ART_STUDIO_SUPPORTED_EXTENSIONS.map(ext => `image/${ext === 'jpg' ? 'jpeg' : ext}`).join(',');
  input.multiple = true;
  input.onchange = () => {
    const state = ensureArtworkState(ui);
    const files = Array.from(input.files || []);
    if (!files.length) return;
    const { assignments, unmatched } = matchArtworkFiles(files, ui.data.cards, { selectedCardId: state.selectedCardId });
    for (const { cardId, file } of assignments) stageArtworkFile(ui, cardId, file);
    for (const file of unmatched) state.looseFiles.push({ file, previewUrl: createObjectUrl(file) });
    state.selectedLooseIndex = Math.min(state.selectedLooseIndex, Math.max(0, state.looseFiles.length - 1));
    state.message = {
      type: unmatched.length ? 'notice' : 'success',
      text: `자동 연결 ${assignments.length}장${unmatched.length ? ` · 미지정 보관함 ${unmatched.length}장` : ''}.`,
    };
    ui.render();
  };
  input.click();
}

function downloadAssignmentJson(ui) {
  const state = ensureArtworkState(ui);
  const pending = Object.fromEntries([...state.pending.entries()].map(([cardId, entry]) => [cardId, {
    sourceName: entry.sourceName,
    targetPath: artworkPathForCard(cardId, entry.extension),
  }]));
  const heroPending = Object.fromEntries([...state.heroPending.entries()].map(([heroId, entry]) => [heroId, {
    sourceName: entry.sourceName,
    targetPath: artworkPathForHero(heroId, entry.extension),
  }]));
  const data = {
    format: 'magia-tcg-artwork-worklog',
    version: 3,
    createdAt: new Date().toISOString(),
    saved: state.artMap,
    crop: state.cropMap,
    pending,
    removals: [...state.removals],
    heroSaved: state.heroArtMap,
    heroCrop: state.heroCropMap,
    heroPending,
    heroRemovals: [...state.heroRemovals],
  };
  ui.downloadTextFile('magia-tcg-artwork-worklog.json', `${JSON.stringify(data, null, 2)}\n`);
}

function makeSelect(ui, options, value, onchange) {
  const select = ui.el('select');
  for (const [id, label] of options) {
    const option = ui.el('option', '', label);
    option.value = id;
    option.selected = id === value;
    select.append(option);
  }
  select.onchange = event => onchange(event.target.value);
  return select;
}

function selectedLooseEntry(state) {
  return state.looseFiles[state.selectedLooseIndex] || null;
}

function renderArtworkStudioViewContent(ui) {
  const state = ensureArtworkState(ui);
  state.lazyObserver?.disconnect?.();
  state.lazyObserver = null;
  try { globalThis.scrollTo?.({ left: 0, top: 0, behavior: 'auto' }); } catch {}
  if (state.mode === 'heroes') {
    const section = renderHeroArtworkStudioView(ui);
    ui.root.append(section);
    return;
  }
  const cropDirtyCount = artworkCropChangeCount(state, ui.data.cards || []);
  const heroDirtyCount = state.heroPending.size + state.heroRemovals.size + heroCropChangeCount(state, ui.data.heroes || []) + heroDialogueChangeCount(state, ui.data.heroes || []);
  const hadProjectHandle = Boolean(state.projectHandle);
  restoreProjectDirectory(ui).then(handle => {
    if (handle && ui.view === 'art' && !hadProjectHandle) ui.render();
  }).catch(() => {});

  const section = ui.el('section', 'art-studio art-studio-v2');
  const header = ui.el('div', 'art-studio-header panel');
  const titleBlock = ui.el('div');
  titleBlock.append(
    ui.el('h2', '', '카드 일러스트 작업실'),
    ui.el('p', 'muted', '카드를 고르고 이미지를 연결한 뒤, 화면에 보일 위치를 조절하고 저장합니다.'),
    artStudioModeTabs(ui, state),
  );
  const workflow = ui.el('div', 'art-workflow');
  workflow.append(
    ui.el('span', 'art-workflow-step active', '1 · 카드 선택'),
    ui.el('span', 'art-workflow-arrow', '→'),
    ui.el('span', 'art-workflow-step', '2 · 이미지 연결'),
    ui.el('span', 'art-workflow-arrow', '→'),
    ui.el('span', 'art-workflow-step', '3 · 위치 조절'),
    ui.el('span', 'art-workflow-arrow', '→'),
    ui.el('span', 'art-workflow-step', '4 · 저장'),
  );
  titleBlock.append(workflow);
  const headerTools = ui.el('div', 'toolbar art-studio-main-tools');
  const selectFolder = ui.button(state.projectHandle ? `연결됨: ${state.projectHandle.name}` : '프로젝트 폴더 연결', async () => {
    try {
      await chooseProjectDirectory(ui);
      setMessage(ui, 'success', `프로젝트 폴더 「${state.projectHandle.name}」에 연결했습니다.`);
    } catch (error) { setMessage(ui, 'error', error.message); }
  });
  const save = ui.button(`변경 저장 (${state.pending.size + state.removals.size + cropDirtyCount + heroDirtyCount})`, async () => {
    try { await saveArtworkChanges(ui); } catch (error) { setMessage(ui, 'error', error.message); }
  }, 'button primary art-save-button');
  save.disabled = !state.pending.size && !state.removals.size && !cropDirtyCount && !heroDirtyCount;
  headerTools.append(
    selectFolder,
    ui.button('이미지 불러오기', () => openArtworkFiles(ui), 'button'),
    ui.button('PNG → WebP', () => { const optimizer = ensureWebpOptimizerState(state); optimizer.open = !optimizer.open; ui.render(); }, 'button'),
    ui.button('작업 기록 JSON', () => downloadAssignmentJson(ui), 'button subtle'),
    save,
  );
  header.append(titleBlock, headerTools);
  section.append(header);
  if (state.message) section.append(ui.el('div', `notice ${state.message.type || ''}`, state.message.text));
  const optimizerPanel = renderWebpOptimizerPanel(ui, state);
  if (optimizerPanel) section.append(optimizerPanel);

  const stats = ui.el('div', 'art-studio-stats');
  const collectibleCards = (ui.data.cards || []).filter(card => card.collectible !== false);
  const assignedCount = collectibleCards.filter(card => state.artMap[card.id] || card.artUrl).length;
  const fileChangeStat = ui.el('span', 'stat-chip', `파일 변경 ${state.pending.size}`);
  const cropChangeStat = ui.el('span', 'stat-chip', `표시 영역 변경 ${cropDirtyCount}`);
  stats.append(
    ui.el('span', 'stat-chip', `수집 카드 ${collectibleCards.length}`),
    ui.el('span', 'stat-chip success', `설정됨 ${assignedCount}`),
    ui.el('span', 'stat-chip muted', `미설정 ${Math.max(0, collectibleCards.length - assignedCount)}`),
    fileChangeStat,
    cropChangeStat,
    ui.el('span', 'stat-chip', `미지정 이미지 ${state.looseFiles.length}`),
  );
  section.append(stats);

  const filters = ui.el('div', 'panel art-studio-filters');
  const search = ui.el('input', 'art-search-input');
  search.id = 'art-card-search';
  search.placeholder = '이름·ID·효과·키워드·생성 카드명 검색';
  search.value = state.search;
  let searchComposing = false;
  const clearSearchRenderTimer = () => {
    if (!state.searchTimer) return;
    clearTimeout(state.searchTimer);
    state.searchTimer = null;
  };
  const queueSearchRender = (event, delay = 120) => {
    const cursor = event?.currentTarget?.selectionStart ?? event?.target?.selectionStart ?? state.search.length;
    clearSearchRenderTimer();
    state.searchTimer = setTimeout(() => {
      state.searchTimer = null;
      if (searchComposing) return;
      resetArtworkBrowserPage(state);
      ui.render();
      globalThis.requestAnimationFrame?.(() => {
        const next = globalThis.document?.getElementById?.('art-card-search');
        next?.focus?.();
        next?.setSelectionRange?.(cursor, cursor);
      });
    }, delay);
  };
  search.oncompositionstart = () => {
    searchComposing = true;
    clearSearchRenderTimer();
  };
  search.oncompositionend = event => {
    searchComposing = false;
    state.search = String(event.currentTarget?.value ?? event.target?.value ?? '').normalize('NFC');
    queueSearchRender(event, 0);
  };
  search.oninput = event => {
    state.search = String(event.currentTarget?.value ?? event.target?.value ?? '');
    if (searchComposing || event.isComposing || event.inputType === 'insertCompositionText') return;
    queueSearchRender(event);
  };
  search.onkeydown = event => {
    if (event.key !== 'Enter' || searchComposing || event.isComposing || event.keyCode === 229) return;
    event.preventDefault?.();
    clearSearchRenderTimer();
    state.search = String(event.currentTarget?.value ?? event.target?.value ?? '').normalize('NFC');
    resetArtworkBrowserPage(state);
    ui.render();
    globalThis.requestAnimationFrame?.(() => globalThis.document?.getElementById?.('art-card-search')?.focus?.());
  };
  const faction = makeSelect(ui, [['all', '모든 세력'], ['empire', '제국'], ['tower', '마탑'], ['cult', '교단'], ['principia', '프린키피아'], ['neutral', '중립'], ['system', '생성 전용']], state.faction, value => { state.faction = value; resetArtworkBrowserPage(state); ui.render(); });
  const type = makeSelect(ui, [['all', '모든 종류'], ['unit', '하수인'], ['spell', '주문'], ['equipment', '장비'], ['project', '프로젝트']], state.type, value => { state.type = value; resetArtworkBrowserPage(state); ui.render(); });
  const status = makeSelect(ui, [['all', '모든 상태'], ['missing', '미설정'], ['assigned', '설정됨'], ['pending', '변경 대기'], ['removing', '삭제 대기']], state.status, value => { state.status = value; resetArtworkBrowserPage(state); ui.render(); });
  filters.append(search, faction, type, status, ui.button('다음 미설정 카드', () => {
    const cards = collectibleCards
      .filter(card => artworkStatus(state, card) === 'missing')
      .sort((a, b) => inferCardFaction(a).localeCompare(inferCardFaction(b)) || Number(a.cost || 0) - Number(b.cost || 0) || String(a.name || '').localeCompare(String(b.name || '')));
    if (!cards.length) return setMessage(ui, 'success', '모든 수집 카드에 일러스트가 설정되어 있습니다.');
    state.status = 'missing';
    const index = Math.max(-1, cards.findIndex(card => card.id === state.selectedCardId));
    state.selectedCardId = cards[(index + 1) % cards.length].id;
    revealArtworkCardOnPage(state, cards, state.selectedCardId);
    ui.render();
  }));
  section.append(filters);

  const workspace = ui.el('div', 'art-studio-workspace');
  const browser = ui.el('div', 'panel art-card-browser');
  const normalizedSearch = String(state.search || '').trim().toLowerCase();
  const visibleCards = (ui.data.cards || []).filter(card => {
    if (state.faction !== 'all' && inferCardFaction(card) !== state.faction) return false;
    if (state.type !== 'all' && card.type !== state.type) return false;
    if (state.status !== 'all' && artworkStatus(state, card) !== state.status) return false;
    if (normalizedSearch && !cardMatchesSearch(card, normalizedSearch, ui.cardSearchIndex)) return false;
    return true;
  }).sort((a, b) => inferCardFaction(a).localeCompare(inferCardFaction(b)) || Number(a.cost || 0) - Number(b.cost || 0) || String(a.name || '').localeCompare(String(b.name || '')));
  if (visibleCards.length && state.selectedCardId && !visibleCards.some(card => card.id === state.selectedCardId)) state.selectedCardId = visibleCards[0].id;
  const pageData = paginateArtworkCards(visibleCards, state.page, state.pageSize);
  state.page = pageData.page;
  state.pageSize = pageData.pageSize;
  if (pageData.items.length && !pageData.items.some(card => card.id === state.selectedCardId)) state.selectedCardId = pageData.items[0].id;
  const browserTitle = ui.el('div', 'art-browser-title');
  browserTitle.append(ui.el('h3', '', `카드 목록 · ${visibleCards.length}장`), ui.el('p', 'muted', `한 번에 ${pageData.pageSize}장만 불러옵니다. · ${pageData.page}/${pageData.pageCount}쪽`));
  browser.append(browserTitle);
  const pageTools = ui.el('div', 'art-pagination');
  const firstPage = ui.button('처음', () => { state.page = 1; state.browserScrollTop = 0; ui.render(); });
  const previousPage = ui.button('이전', () => { state.page = Math.max(1, pageData.page - 1); state.browserScrollTop = 0; ui.render(); });
  const nextPage = ui.button('다음', () => { state.page = Math.min(pageData.pageCount, pageData.page + 1); state.browserScrollTop = 0; ui.render(); });
  const lastPage = ui.button('마지막', () => { state.page = pageData.pageCount; state.browserScrollTop = 0; ui.render(); });
  firstPage.disabled = previousPage.disabled = pageData.page <= 1;
  nextPage.disabled = lastPage.disabled = pageData.page >= pageData.pageCount;
  pageTools.append(firstPage, previousPage, ui.el('span', 'art-page-label', `${pageData.start + (visibleCards.length ? 1 : 0)}–${pageData.end} / ${visibleCards.length}`), nextPage, lastPage);
  browser.append(pageTools);
  const grid = ui.el('div', 'art-card-grid');
  const lazyArtwork = [];
  for (const card of pageData.items) {
    const tile = ui.el('button', `art-card-tile faction-${inferCardFaction(card)} ${state.selectedCardId === card.id ? 'selected' : ''}`);
    tile.type = 'button';
    tile.dataset.cardId = card.id;
    const url = currentArtworkUrl(ui, state, card);
    const thumb = ui.el('div', `art-card-thumb ${url ? 'has-art' : ''}`);
    if (url) {
      const thumbMedia = ui.el('div', 'art-crop-media');
      queueLazyArtwork(lazyArtwork, thumbMedia, url, currentArtworkCrop(state, card));
      thumb.append(thumbMedia, ui.el('div', 'art-crop-safe')); 
    } else thumb.textContent = card.type === 'unit' ? '◆' : card.type === 'equipment' ? '⚔' : card.type === 'project' ? '▣' : '✦';
    const statusValue = artworkStatus(state, card);
    const statusLabel = { pending: '변경', removing: '삭제', assigned: '설정', missing: '없음' }[statusValue];
    tile.append(thumb, ui.el('strong', 'art-card-tile-name', card.name), ui.el('small', 'art-card-tile-id', card.id), ui.el('span', `art-status-badge ${statusValue}`, statusLabel));
    tile.onclick = () => { state.selectedCardId = card.id; ui.render(); };
    grid.append(tile);
  }
  if (!visibleCards.length) grid.append(ui.el('p', 'muted', '조건에 맞는 카드가 없습니다.'));
  grid.onscroll = () => { state.browserScrollTop = grid.scrollTop; };
  globalThis.requestAnimationFrame?.(() => { grid.scrollTop = Number(state.browserScrollTop) || 0; });
  browser.append(grid);
  activateLazyArtwork(lazyArtwork, grid, state);

  const editor = ui.el('aside', 'panel art-card-editor');
  const selectedCard = (ui.data.cards || []).find(card => card.id === state.selectedCardId) || pageData.items[0] || visibleCards[0] || null;
  if (selectedCard && !state.selectedCardId) state.selectedCardId = selectedCard.id;
  if (!selectedCard) {
    editor.append(ui.el('div', 'art-editor-empty', '왼쪽 카드 목록에서 편집할 카드를 선택하세요.'));
  } else {
    const currentUrl = currentArtworkUrl(ui, state, selectedCard);
    const initialCrop = currentArtworkCrop(state, selectedCard);
    const cropPresets = cardCropPresets(selectedCard);
    const selectedIndex = Math.max(0, visibleCards.findIndex(card => card.id === selectedCard.id));

    const editorHeader = ui.el('div', 'art-editor-header');
    const selectedTitle = ui.el('div', 'art-editor-title');
    selectedTitle.append(
      ui.el('span', `art-status-badge inline ${artworkStatus(state, selectedCard)}`, ({ pending: '변경 대기', removing: '삭제 대기', assigned: '설정됨', missing: '미설정' })[artworkStatus(state, selectedCard)]),
      ui.el('h3', '', selectedCard.name),
      ui.el('p', 'art-selected-meta', `${selectedCard.id} · ${selectedCard.cost}마나 · ${{ unit: '하수인', spell: '주문', equipment: '장비', project: '프로젝트' }[selectedCard.type] || selectedCard.type}`),
    );
    const cardNav = ui.el('div', 'art-editor-nav');
    const moveSelection = offset => {
      if (!visibleCards.length) return;
      const next = visibleCards[(selectedIndex + offset + visibleCards.length) % visibleCards.length];
      state.selectedCardId = next.id;
      revealArtworkCardOnPage(state, visibleCards, state.selectedCardId);
      ui.render();
    };
    cardNav.append(
      ui.button('← 이전 카드', () => moveSelection(-1), 'button'),
      ui.el('span', 'art-editor-counter', `${selectedIndex + 1} / ${visibleCards.length}`),
      ui.button('다음 카드 →', () => moveSelection(1), 'button'),
    );
    editorHeader.append(selectedTitle, cardNav);
    editor.append(editorHeader);

    const frameWorkspace = ui.el('div', 'art-frame-workspace');
    const framePanel = ui.el('div', 'art-frame-panel art-main-frame-panel');
    const frameHeading = ui.el('div', 'art-frame-heading');
    frameHeading.append(
      ui.el('h4', '', '표시 영역 편집'),
      ui.el('span', 'muted', currentUrl ? '이미지를 드래그하거나 방향키로 이동' : '먼저 이미지를 연결하세요'),
    );
    framePanel.append(frameHeading);

    const frameStage = ui.el('div', `art-frame-stage ${currentUrl ? 'has-art' : ''}`);
    frameStage.tabIndex = 0;
    frameStage.title = currentUrl ? '드래그하거나 방향키로 카드에 보일 위치를 조절하세요.' : '먼저 이미지를 연결하세요.';
    let stageMedia = null;
    if (currentUrl) {
      stageMedia = ui.el('div', 'art-crop-media');
      applyCropToBackgroundElement(stageMedia, currentUrl, initialCrop);
      frameStage.append(stageMedia, ui.el('div', 'art-crop-safe'), ui.el('div', 'art-drag-hint', '드래그하여 위치 조절'));
    } else {
      const emptyState = ui.el('div', 'art-frame-empty');
      emptyState.append(ui.el('strong', '', '일러스트가 없습니다'), ui.el('span', '', '아래 버튼으로 이미지를 선택하거나 이 영역에 파일을 놓으세요.'));
      frameStage.append(emptyState);
    }
    framePanel.append(frameStage);

    const cropControls = ui.el('div', 'art-crop-controls');
    const zoomRow = ui.el('label', 'art-slider-row');
    const zoomLabel = ui.el('span', '', `확대 ${initialCrop.zoom.toFixed(2)}x`);
    const zoomInput = ui.el('input');
    zoomInput.type = 'range';
    zoomInput.min = '1';
    zoomInput.max = '3';
    zoomInput.step = '0.01';
    zoomInput.value = String(initialCrop.zoom);
    zoomRow.append(zoomLabel, zoomInput);

    const nudgeWrap = ui.el('div', 'art-control-group');
    nudgeWrap.append(ui.el('strong', 'art-control-label', '미세 이동'));
    const nudgePad = ui.el('div', 'art-nudge-pad');
    const blankA = ui.el('span');
    const blankB = ui.el('span');
    const blankC = ui.el('span');
    nudgePad.append(
      blankA,
      ui.button('↑', () => {}, 'button art-nudge-button'),
      blankB,
      ui.button('←', () => {}, 'button art-nudge-button'),
      ui.button('●', () => {}, 'button art-nudge-center'),
      ui.button('→', () => {}, 'button art-nudge-button'),
      blankC,
      ui.button('↓', () => {}, 'button art-nudge-button'),
      ui.el('span'),
    );

    const presetWrap = ui.el('div', 'art-control-group');
    presetWrap.append(ui.el('strong', 'art-control-label', '빠른 맞춤'));
    const presetRow = ui.el('div', 'art-crop-presets');
    const autoPreset = ui.button('자동 맞춤', () => {}, 'button');
    const portraitPreset = ui.button('얼굴 위주', () => {}, 'button');
    const upperPreset = ui.button('상반신 위주', () => {}, 'button');
    const fullPreset = ui.button('전체 보기', () => {}, 'button');
    presetRow.append(autoPreset, portraitPreset, upperPreset, fullPreset);
    presetWrap.append(presetRow);

    const cropMeta = ui.el('p', 'art-crop-meta', `중심 X ${initialCrop.x.toFixed(3)} · 중심 Y ${initialCrop.y.toFixed(3)} · 확대 ${initialCrop.zoom.toFixed(2)}x`);
    cropControls.append(zoomRow, nudgeWrap, presetWrap, cropMeta);
    framePanel.append(cropControls);

    const previewPanel = ui.el('div', 'art-frame-panel art-preview-panel');
    const previewHeading = ui.el('div', 'art-frame-heading');
    previewHeading.append(ui.el('h4', '', '실제 카드 미리보기'), ui.el('span', 'muted', '게임 화면에 표시되는 모습'));
    previewPanel.append(previewHeading);
    const previewCard = ui.cardElement({ ...selectedCard, artUrl: currentUrl || selectedCard.artUrl, artCrop: initialCrop }, { compact: false });
    previewCard.classList.add('art-live-card-preview');
    previewPanel.append(previewCard);
    const previewMedia = previewCard.querySelector?.('.card-art-media') || null;
    previewPanel.append(ui.el('p', 'art-preview-help', '일러스트의 얼굴이나 핵심 오브젝트가 카드 이름과 텍스트에 가려지지 않는지 확인하세요.'));

    const refreshDirtyIndicators = () => {
      const cropCount = artworkCropChangeCount(state, ui.data.cards || []);
      const total = state.pending.size + state.removals.size + cropCount + state.heroPending.size + state.heroRemovals.size + heroCropChangeCount(state, ui.data.heroes || []);
      save.textContent = `변경 저장 (${total})`;
      save.disabled = total === 0;
      fileChangeStat.textContent = `파일 변경 ${state.pending.size}`;
      cropChangeStat.textContent = `표시 영역 변경 ${cropCount}`;
    };

    const updateCropLive = value => {
      const next = normalizeArtCrop(value, defaultArtCropForCard(selectedCard));
      persistArtworkCrop(state, selectedCard, next);
      if (stageMedia) applyCropToBackgroundElement(stageMedia, currentUrl, next);
      if (previewMedia) applyCropToBackgroundElement(previewMedia, currentUrl, next);
      const tileMedia = grid.querySelector?.(`[data-card-id="${selectedCard.id}"] .art-crop-media`);
      if (tileMedia) applyCropToBackgroundElement(tileMedia, currentUrl, next);
      zoomInput.value = String(next.zoom);
      zoomLabel.textContent = `확대 ${next.zoom.toFixed(2)}x`;
      cropMeta.textContent = `중심 X ${next.x.toFixed(3)} · 중심 Y ${next.y.toFixed(3)} · 확대 ${next.zoom.toFixed(2)}x`;
      refreshDirtyIndicators();
      return next;
    };

    zoomInput.oninput = event => updateCropLive({ ...currentArtworkCrop(state, selectedCard), zoom: Number(event.target.value) || 1 });

    const nudge = (dx, dy) => updateCropLive({
      ...currentArtworkCrop(state, selectedCard),
      x: currentArtworkCrop(state, selectedCard).x + dx,
      y: currentArtworkCrop(state, selectedCard).y + dy,
    });
    const nudgeButtons = nudgePad.querySelectorAll?.('button') || [];
    if (nudgeButtons[0]) nudgeButtons[0].onclick = () => nudge(0, -0.015);
    if (nudgeButtons[1]) nudgeButtons[1].onclick = () => nudge(-0.015, 0);
    if (nudgeButtons[2]) nudgeButtons[2].onclick = () => updateCropLive({ ...currentArtworkCrop(state, selectedCard), x: 0.5, y: 0.5 });
    if (nudgeButtons[3]) nudgeButtons[3].onclick = () => nudge(0.015, 0);
    if (nudgeButtons[4]) nudgeButtons[4].onclick = () => nudge(0, 0.015);

    autoPreset.onclick = () => updateCropLive(cropPresets.auto);
    portraitPreset.onclick = () => updateCropLive(cropPresets.portrait);
    upperPreset.onclick = () => updateCropLive(cropPresets.upperBody);
    fullPreset.onclick = () => updateCropLive(cropPresets.full);

    if (currentUrl) {
      let dragging = false;
      let dragStartX = 0;
      let dragStartY = 0;
      let baseCrop = initialCrop;
      frameStage.onpointerdown = event => {
        dragging = true;
        dragStartX = event.clientX;
        dragStartY = event.clientY;
        baseCrop = currentArtworkCrop(state, selectedCard);
        frameStage.classList.add('dragging');
        frameStage.setPointerCapture?.(event.pointerId);
        event.preventDefault?.();
      };
      frameStage.onpointermove = event => {
        if (!dragging) return;
        const rect = frameStage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const scale = Math.max(1, baseCrop.zoom);
        updateCropLive({
          x: baseCrop.x - ((event.clientX - dragStartX) / rect.width) / scale,
          y: baseCrop.y - ((event.clientY - dragStartY) / rect.height) / scale,
          zoom: baseCrop.zoom,
        });
      };
      const finishDrag = event => {
        dragging = false;
        frameStage.classList.remove('dragging');
        frameStage.releasePointerCapture?.(event.pointerId);
      };
      frameStage.onpointerup = finishDrag;
      frameStage.onpointercancel = finishDrag;
      frameStage.onkeydown = event => {
        const step = event.shiftKey ? 0.005 : 0.015;
        if (event.key === 'ArrowLeft') nudge(-step, 0);
        else if (event.key === 'ArrowRight') nudge(step, 0);
        else if (event.key === 'ArrowUp') nudge(0, -step);
        else if (event.key === 'ArrowDown') nudge(0, step);
        else if (event.key === '+' || event.key === '=') updateCropLive({ ...currentArtworkCrop(state, selectedCard), zoom: currentArtworkCrop(state, selectedCard).zoom + 0.05 });
        else if (event.key === '-') updateCropLive({ ...currentArtworkCrop(state, selectedCard), zoom: currentArtworkCrop(state, selectedCard).zoom - 0.05 });
        else return;
        event.preventDefault?.();
      };
    }

    frameStage.ondragover = event => { event.preventDefault(); frameStage.classList.add('dragover'); };
    frameStage.ondragleave = () => frameStage.classList.remove('dragover');
    frameStage.ondrop = event => {
      event.preventDefault();
      frameStage.classList.remove('dragover');
      const file = Array.from(event.dataTransfer?.files || []).find(candidate => artworkFileExtension(candidate));
      if (!file) return setMessage(ui, 'error', '지원하는 이미지 파일을 놓아 주세요.');
      try { stageArtworkFile(ui, selectedCard.id, file); ui.render(); } catch (error) { setMessage(ui, 'error', error.message); }
    };

    frameWorkspace.append(framePanel, previewPanel);
    editor.append(frameWorkspace);

    const currentPath = state.pending.get(selectedCard.id)
      ? `저장 예정 · ${artworkPathForCard(selectedCard.id, state.pending.get(selectedCard.id).extension)}`
      : state.removals.has(selectedCard.id)
        ? '현재 일러스트 삭제 예정'
        : state.artMap[selectedCard.id] || selectedCard.artUrl || '연결된 파일 없음';
    const pathBox = ui.el('div', 'art-file-status');
    pathBox.append(ui.el('strong', '', '현재 파일'), ui.el('span', '', currentPath));
    editor.append(pathBox);

    const actions = ui.el('div', 'art-editor-actions');
    actions.append(
      ui.button(currentUrl ? '이 카드 이미지 교체' : '이 카드 이미지 선택', () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/webp,image/png,image/jpeg,image/avif';
        input.onchange = () => {
          const file = input.files?.[0];
          if (!file) return;
          try { stageArtworkFile(ui, selectedCard.id, file); ui.render(); } catch (error) { setMessage(ui, 'error', error.message); }
        };
        input.click();
      }, 'button primary art-action-wide'),
      ui.button('표시 영역 복사', () => {
        state.cropClipboard = currentArtworkCrop(state, selectedCard);
        setMessage(ui, 'success', `「${selectedCard.name}」의 표시 영역을 복사했습니다.`);
      }),
      ui.button(state.cropClipboard ? '표시 영역 붙여넣기' : '복사된 영역 없음', () => {
        if (!state.cropClipboard) return;
        updateCropLive(state.cropClipboard);
      }),
      ui.button('표시 영역 초기화', () => updateCropLive(defaultArtCropForCard(selectedCard))),
      ui.button('이 카드 변경 취소', () => {
        discardPendingForCard(state, selectedCard.id);
        state.removals.delete(selectedCard.id);
        if (selectedCard.artCrop) state.cropMap[selectedCard.id] = normalizeArtCrop(selectedCard.artCrop);
        else delete state.cropMap[selectedCard.id];
        ui.render();
      }),
      ui.button('현재 연결 삭제', () => {
        discardPendingForCard(state, selectedCard.id);
        resetArtworkCrop(state, selectedCard);
        if (state.artMap[selectedCard.id] || selectedCard.artUrl) state.removals.add(selectedCard.id);
        else state.removals.delete(selectedCard.id);
        ui.render();
      }, 'button danger'),
    );
    editor.append(actions, ui.el('p', 'art-editor-tip', '권장 형식은 WebP입니다. 세로 2:3이 가장 편하지만, 다른 비율도 드래그와 확대 기능으로 맞출 수 있습니다.'));
  }
  workspace.append(browser, editor);
  section.append(workspace);

  if (state.looseFiles.length) {
    const queue = ui.el('section', 'panel art-loose-queue');
    const queueHeader = ui.el('div', 'art-loose-header');
    queueHeader.append(ui.el('h3', '', `미지정 이미지 보관함 · ${state.looseFiles.length}장`), ui.button('모두 비우기', () => { clearLooseFiles(state); ui.render(); }, 'button danger'));
    queue.append(queueHeader, ui.el('p', 'muted', '파일명으로 자동 매칭되지 않은 이미지입니다. 이미지를 선택하고 카드 목록에서 대상 카드를 고른 뒤 연결하세요.'));
    const queueGrid = ui.el('div', 'art-loose-grid');
    for (let index = 0; index < state.looseFiles.length; index += 1) {
      const entry = state.looseFiles[index];
      const item = ui.el('button', `art-loose-item ${index === state.selectedLooseIndex ? 'selected' : ''}`);
      item.type = 'button';
      const image = ui.el('img'); image.src = entry.previewUrl; image.alt = entry.file.name;
      item.append(image, ui.el('span', '', entry.file.name));
      item.onclick = () => { state.selectedLooseIndex = index; ui.render(); };
      queueGrid.append(item);
    }
    const queueTools = ui.el('div', 'toolbar');
    const loose = selectedLooseEntry(state);
    const selectedCard = (ui.data.cards || []).find(card => card.id === state.selectedCardId);
    const assign = ui.button(selectedCard && loose ? `「${selectedCard.name}」에 연결` : '카드와 이미지를 선택하세요', () => {
      const entry = selectedLooseEntry(state);
      const cardId = state.selectedCardId;
      if (!entry || !cardId) return;
      try {
        stageArtworkFile(ui, cardId, entry.file);
        revokeObjectUrl(entry.previewUrl);
        state.looseFiles.splice(state.selectedLooseIndex, 1);
        state.selectedLooseIndex = Math.min(state.selectedLooseIndex, Math.max(0, state.looseFiles.length - 1));
        ui.render();
      } catch (error) { setMessage(ui, 'error', error.message); }
    }, 'button primary');
    assign.disabled = !selectedCard || !loose;
    const remove = ui.button('선택 이미지 버리기', () => {
      const entry = selectedLooseEntry(state);
      if (!entry) return;
      revokeObjectUrl(entry.previewUrl);
      state.looseFiles.splice(state.selectedLooseIndex, 1);
      state.selectedLooseIndex = Math.min(state.selectedLooseIndex, Math.max(0, state.looseFiles.length - 1));
      ui.render();
    }, 'button danger');
    remove.disabled = !loose;
    queueTools.append(assign, remove);
    queue.append(queueGrid, queueTools);
    section.append(queue);
  }

  const help = ui.el('section', 'panel art-studio-help');
  help.innerHTML = `<h3>권장 작업 순서</h3><ol><li><strong>프로젝트 폴더 연결</strong>에서 <code>index.html</code>, <code>src</code>, <code>assets</code>가 있는 최상위 폴더를 선택합니다.</li><li>이미지를 여러 장 불러옵니다. 파일명이 카드 ID나 카드 이름과 같으면 자동 연결됩니다.</li><li>자동 연결되지 않은 이미지는 보관함에서 카드에 직접 연결합니다.</li><li><strong>변경 저장</strong>을 누르면 이미지가 <code>assets/cards/카드ID.확장자</code>로 복사되고 <code>src/artManifest.js</code>가 갱신됩니다.</li><li>필요하면 <strong>PNG → WebP</strong>에서 전체 이미지 폴더를 순차 최적화합니다. 성공한 연결만 자동 이전되고 PNG 원본은 보존됩니다.</li><li>완성된 프로젝트 폴더 전체를 ZIP으로 압축해 다시 업로드하면 됩니다.</li></ol><p class="muted">브라우저 보안상 Chrome·Edge의 localhost 환경에서만 프로젝트 폴더에 직접 저장할 수 있습니다. 루트의 <code>UPDATE_ART.bat</code> 방식도 계속 사용할 수 있습니다.</p>`;
  section.append(help);
  ui.root.append(section);
}

function renderArtworkStudioFailure(ui, error) {
  const message = String(error?.message || error || '알 수 없는 오류');
  try { console.error('[Artwork Studio] render failed', error); } catch {}
  const section = ui.el('section', 'art-studio art-studio-v2 art-studio-error');
  const panel = ui.el('div', 'panel art-studio-error-panel');
  panel.append(
    ui.el('h2', '', '일러스트 작업실을 열지 못했습니다.'),
    ui.el('p', 'muted', '이미지나 설정 파일이 손상되어도 게임 전체가 빈 화면이 되지 않도록 작업실만 중단했습니다.'),
    ui.el('pre', 'art-studio-error-message', message),
  );
  const actions = ui.el('div', 'toolbar');
  actions.append(
    ui.button('작업실 다시 열기', () => {
      if (ui.artStudio) {
        ui.artStudio.page = 1;
        ui.artStudio.browserScrollTop = 0;
        ui.artStudio.lastRenderError = null;
      }
      ui.render();
    }, 'button primary'),
    ui.button('제작 도구로 돌아가기', () => { ui.view = 'dev'; ui.render(); }),
  );
  panel.append(actions, ui.el('p', 'muted', '문제가 반복되면 F12의 Console 오류와 함께 이 메시지를 확인해 주세요.'));
  section.append(panel);
  ui.root.append(section);
}

export function renderArtworkStudioView(ui) {
  try {
    return renderArtworkStudioViewContent(ui);
  } catch (error) {
    const state = ensureArtworkState(ui);
    state.lastRenderError = String(error?.stack || error?.message || error || '알 수 없는 오류');
    renderArtworkStudioFailure(ui, error);
    return null;
  }
}

