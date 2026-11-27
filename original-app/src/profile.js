import { normalizeAllianceIdentity } from './allianceIdentity.js';

export const PLAYER_PROFILE_KEY = 'magia-tcg-player-profile-v1';
export const DEFAULT_PLAYER_NAME = '방랑 마도사';
export const PROFILE_EMBLEMS = Object.freeze([
  Object.freeze({ id: 'empire', label: '제국', sigil: '⚔' }),
  Object.freeze({ id: 'tower', label: '마탑', sigil: '◈' }),
  Object.freeze({ id: 'cult', label: '교단', sigil: '✧' }),
  Object.freeze({ id: 'principia', label: '프린키피아', sigil: '⚙' }),
  Object.freeze({ id: 'neutral', label: '중립', sigil: '◇' }),
]);

const storageAvailable = () => typeof localStorage !== 'undefined' && localStorage;

export function sanitizeNickname(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 12);
}

export function nicknameIssue(value) {
  const nickname = sanitizeNickname(value);
  if (nickname.length < 2) return '닉네임은 두 글자 이상이어야 합니다.';
  if (nickname.length > 12) return '닉네임은 열두 글자 이하여야 합니다.';
  if (!/^[0-9A-Za-z가-힣ㄱ-ㅎㅏ-ㅣ ]+$/.test(nickname)) return '한글, 영문, 숫자와 공백만 사용할 수 있습니다.';
  return '';
}

export function normalizePlayerProfile(source = {}) {
  const nickname = sanitizeNickname(source.nickname || DEFAULT_PLAYER_NAME) || DEFAULT_PLAYER_NAME;
  const emblem = PROFILE_EMBLEMS.some(item => item.id === source.emblem) ? source.emblem : 'neutral';
  return {
    version: 2,
    nickname,
    emblem,
    createdAt: source.createdAt || new Date().toISOString(),
    updatedAt: source.updatedAt || source.createdAt || new Date().toISOString(),
    tutorialCompleted: source.tutorialCompleted === true,
    tutorialVersion: Number(source.tutorialVersion) || 0,
    allianceIdentity: normalizeAllianceIdentity(source.allianceIdentity),
  };
}

export function loadPlayerProfile() {
  try {
    const raw = storageAvailable()?.getItem(PLAYER_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const profile = normalizePlayerProfile(parsed);
    if (nicknameIssue(profile.nickname)) return null;
    return profile;
  } catch {
    return null;
  }
}

export function savePlayerProfile(source) {
  const profile = normalizePlayerProfile({ ...source, updatedAt: new Date().toISOString() });
  const issue = nicknameIssue(profile.nickname);
  if (issue) throw new Error(issue);
  try { storageAvailable()?.setItem(PLAYER_PROFILE_KEY, JSON.stringify(profile)); } catch {}
  return profile;
}

export function createDefaultPlayerProfile(overrides = {}) {
  return savePlayerProfile({ nickname: DEFAULT_PLAYER_NAME, emblem: 'neutral', ...overrides });
}

export function profileEmblem(profile) {
  return PROFILE_EMBLEMS.find(item => item.id === profile?.emblem) || PROFILE_EMBLEMS.at(-1);
}
