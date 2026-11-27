import { attackImpactTier, damageImpactTier, isCrushingImpact } from './combatPresentation.js';
import { loadMusicLibrarySnapshot, loadPackagedMusicPack, loadPackagedSoundPack, loadSoundLibrarySnapshot, musicSlotDefinition, soundEventDefinition } from './soundLibrary.js';
const STORAGE_KEYS = {
  sfxEnabled: 'magia-tcg-sfx-enabled',
  musicEnabled: 'magia-tcg-music-enabled',
  sfxVolume: 'magia-tcg-sfx-volume',
  musicVolume: 'magia-tcg-music-volume',
  battleMusicTrack: 'magia-tcg-battle-music-track-v2',
  legacyBattleMusicTrack: 'magia-tcg-battle-music-track',
};

function readBoolean(key, fallback) {
  try {
    const value = globalThis.localStorage?.getItem?.(key);
    return value === null || value === undefined ? fallback : value !== 'false';
  } catch { return fallback; }
}

function readVolume(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem?.(key);
    if (raw === null || raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
  } catch { return fallback; }
}

function readString(key, fallback) {
  try {
    const value = globalThis.localStorage?.getItem?.(key);
    return value === null || value === undefined || value === '' ? fallback : String(value);
  } catch { return fallback; }
}

function persist(key, value) {
  try { globalThis.localStorage?.setItem?.(key, String(value)); } catch {}
}

const LEGACY_BATTLE_TRACK_IDS = Object.freeze({
  'string-fury': 'classical-fury',
  'string-noble': 'classical-noble',
});

const commonsFileUrl = filename => `https://commons.wikimedia.org/wiki/Special:Redirect/file/${encodeURIComponent(filename)}`;

function classicalTrack({ id, title, mood, composer, performer, filename, localFile, type, durationSeconds, replayGapMs = 2200, fadeInMs = 1400, credit = null, jukebox = false }) {
  return Object.freeze({
    id,
    title,
    mood,
    composer,
    performer,
    credit: credit || `${performer} 실제 연주 · Wikimedia Commons 공개 음원`,
    durationSeconds,
    jukebox,
    replayGapMs,
    fadeInMs,
    sources: Object.freeze([
      { url: `assets/audio/${localFile}`, type, local: true },
      { url: commonsFileUrl(filename), type, remote: true },
    ]),
  });
}

const RANDOM_BATTLE_TRACK = Object.freeze({
  id: 'random',
  title: '클래식 무작위 주크박스',
  mood: '곡이 끝날 때마다 다른 클래식 곡을 재생',
  composer: '',
  credit: '번들 클래식 녹음 중 무작위 재생',
  durationSeconds: 0,
  random: true,
  sources: Object.freeze([]),
});

export const BATTLE_MUSIC_TRACKS = Object.freeze([
  RANDOM_BATTLE_TRACK,
  classicalTrack({
    id: 'classical-fury',
    jukebox: true,
    title: '브람스 · 헝가리 무곡 4번',
    mood: '격렬하게 몰아치는 현악',
    composer: 'Johannes Brahms',
    performer: 'United States Air Force Strolling Strings',
    filename: 'Hungarian Dance No. 4 Brahms US Air Force Bands.ogg',
    localFile: 'classical-hungarian-dance-no4.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 199,
    replayGapMs: 2200,
    fadeInMs: 1400,
    credit: '미 공군 Strolling Strings 실제 연주 · 퍼블릭 도메인',
  }),
  classicalTrack({
    id: 'classical-noble',
    jukebox: true,
    title: '바흐 · G선상의 아리아',
    mood: '진중하고 품위 있는 현악',
    composer: 'Johann Sebastian Bach',
    performer: 'United States Air Force Strings',
    filename: 'Air.ogg',
    localFile: 'classical-bach-air.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 183,
    replayGapMs: 2600,
    fadeInMs: 1800,
    credit: '미 공군 Strings 실제 연주 · 퍼블릭 도메인',
  }),
  classicalTrack({
    id: 'classical-holst-march',
    jukebox: true,
    title: '홀스트 · 제1모음곡 행진곡',
    mood: '무겁고 선명한 군악 행진',
    composer: 'Gustav Holst',
    performer: 'United States Marine Band',
    filename: 'Holst First Suite March.ogg',
    localFile: 'classical-holst-first-suite-march.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 173,
  }),
  classicalTrack({
    id: 'classical-radetzky',
    jukebox: true,
    title: '요한 슈트라우스 1세 · 라데츠키 행진곡',
    mood: '경쾌하고 힘찬 행진',
    composer: 'Johann Strauss I',
    performer: 'United States Marine Band',
    filename: 'Radetzky March.ogg',
    localFile: 'classical-radetzky-march.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 153,
  }),
  classicalTrack({
    id: 'classical-prokofiev-march',
    title: '프로코피예프 · 행진곡 Op. 99',
    mood: '기묘하고 위압적인 행진',
    composer: 'Sergei Prokofiev',
    performer: 'United States Marine Band',
    filename: 'PROKOFIEV March, Opus 99 - "The President\'s Own" U.S. Marine Band.opus',
    localFile: 'classical-prokofiev-march-op99.opus',
    type: 'audio/ogg; codecs=opus',
    durationSeconds: 128,
  }),
  classicalTrack({
    id: 'classical-el-capitan',
    jukebox: true,
    title: '수자 · 엘 카피탄',
    mood: '호쾌한 승전 행진',
    composer: 'John Philip Sousa',
    performer: 'United States Marine Band',
    filename: 'El Capitan - United States Marine Band.ogg',
    localFile: 'classical-el-capitan.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 145,
  }),
  classicalTrack({
    id: 'classical-genevieve-galop',
    title: '오펜바흐 · 주느비에브 드 브라방 갈롭',
    mood: '빠르고 익살스러운 추격전',
    composer: 'Jacques Offenbach',
    performer: 'United States Marine Band',
    filename: 'Galop from Genevieve de Brabant - transcribed by J. R. Bourgeois - U.S. Marine Band.ogg',
    localFile: 'classical-genevieve-galop.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 139,
  }),
  classicalTrack({
    id: 'classical-grieg-praeludium',
    jukebox: true,
    title: '그리그 · 홀베르그 모음곡 전주곡',
    mood: '빠르게 흐르는 고전풍 현악',
    composer: 'Edvard Grieg',
    performer: 'United States Marine Band Chamber Orchestra',
    filename: 'Grieg\'s Suite for Strings, Op. 40, "From Holberg’s Time" - I. Praeludium - Chamber Orchestra - United States Marine Band.mp3',
    localFile: 'classical-grieg-holberg-praeludium.mp3',
    type: 'audio/mpeg',
    durationSeconds: 161,
  }),
  classicalTrack({
    id: 'classical-grieg-rigaudon',
    title: '그리그 · 홀베르그 모음곡 리고동',
    mood: '우아함과 긴장감이 교차하는 현악',
    composer: 'Edvard Grieg',
    performer: 'United States Marine Band Chamber Orchestra',
    filename: 'Grieg\'s Suite for Strings, Op. 40, "From Holberg’s Time" - V. Rigaudon - Chamber Orchestra - United States Marine Band.mp3',
    localFile: 'classical-grieg-holberg-rigaudon.mp3',
    type: 'audio/mpeg',
    durationSeconds: 267,
  }),
  classicalTrack({
    id: 'classical-handel-hornpipe',
    title: '헨델 · 수상음악 알라 혼파이프',
    mood: '화려하고 장엄한 관현악',
    composer: 'George Frideric Handel',
    performer: 'United States Marine Band Chamber Orchestra',
    filename: 'Handel\'s Water Music - 12. Alla hornpipe - Chamber Orchestra - United States Marine Band.opus',
    localFile: 'classical-handel-water-music-hornpipe.opus',
    type: 'audio/ogg; codecs=opus',
    durationSeconds: 229,
  }),
  classicalTrack({
    id: 'classical-mozart-finale',
    jukebox: true,
    title: '모차르트 · 그랑 파르티타 피날레',
    mood: '민첩하고 밝은 목관 합주',
    composer: 'Wolfgang Amadeus Mozart',
    performer: 'United States Marine Band',
    filename: 'Mozart\'s Serenade No. 10 "Grand Partita" - VII. Finale. Molto Allegro - United States Marine Band.mp3',
    localFile: 'classical-mozart-grand-partita-finale.mp3',
    type: 'audio/mpeg',
    durationSeconds: 206,
  }),
  classicalTrack({
    id: 'classical-beethoven-menuetto',
    title: '베토벤 · 교향곡 1번 미뉴에트',
    mood: '날카롭고 역동적인 고전 교향곡',
    composer: 'Ludwig van Beethoven',
    performer: 'United States Marine Band Chamber Orchestra',
    filename: 'Symphony No. 1 in C - III. Menuetto, Allegro molto e vivace - Chamber Orchestra - United States Marine Band.opus',
    localFile: 'classical-beethoven-symphony1-menuetto.opus',
    type: 'audio/ogg; codecs=opus',
    durationSeconds: 218,
  }),
  classicalTrack({
    id: 'classical-smetana-comedians',
    jukebox: true,
    title: '스메타나 · 코미디언의 춤',
    mood: '광란에 가까운 축제의 춤',
    composer: 'Bedřich Smetana',
    performer: 'United States Marine Band',
    filename: 'Three Dances from the Bartered Bride - III. Dance of the Comedians - U.S. Marine Band.ogg',
    localFile: 'classical-smetana-dance-of-comedians.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 251,
  }),
  classicalTrack({
    id: 'classical-aida-triumphal',
    title: '베르디 · 아이다 개선행진곡',
    mood: '웅장한 의식과 승리의 행진',
    composer: 'Giuseppe Verdi',
    performer: 'United States Marine Band',
    filename: 'Triumphal March from Aida.ogg',
    localFile: 'classical-aida-triumphal-march.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 308,
  }),
  classicalTrack({
    id: 'classical-yorckscher',
    title: '베토벤 · 요르크 행진곡',
    mood: '단단하고 절제된 군악',
    composer: 'Ludwig van Beethoven',
    performer: 'United States Marine Band',
    filename: 'Yorckscher Marsch - U.S. Marine Band.ogg',
    localFile: 'classical-beethoven-yorckscher-marsch.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 152,
  }),
  Object.freeze({
    id: 'none',
    title: '전투 음악 없음',
    mood: '효과음만 재생',
    composer: '',
    credit: '전투 BGM을 재생하지 않습니다.',
    durationSeconds: 0,
    silent: true,
    sources: Object.freeze([]),
  }),
]);

export const SPECIAL_BATTLE_MUSIC_TRACKS = Object.freeze({
  playerDanger: classicalTrack({
    id: 'special-player-danger',
    title: '베르디 · 레퀴엠 「진노의 날」',
    mood: '내 영웅 생명력 10 이하에서만 재생',
    composer: 'Giuseppe Verdi',
    performer: "Orchestra and Choir of Teatro Reale dell'Opera di Roma",
    filename: 'ICBSA Verdi - Messa da requiem parte 03, Dies irae.ogg',
    localFile: 'critical-player-dies-irae.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 122,
    replayGapMs: 500,
    fadeInMs: 700,
    credit: 'ICBSA 제공 녹음 · CC BY-SA 4.0',
  }),
  enemyDanger: classicalTrack({
    id: 'special-enemy-lacrimosa',
    title: '모차르트 · 레퀴엠 「라크리모사」',
    mood: '상대 영웅 생명력 10 이하에서만 재생',
    composer: 'Wolfgang Amadeus Mozart',
    performer: 'Lệ Xuân (피아노 편곡 연주)',
    filename: "Mozart, Requiem in D minor, 'Lacrimosa' – piano arrangement.ogg",
    localFile: 'critical-enemy-lacrimosa.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 194,
    replayGapMs: 700,
    fadeInMs: 900,
    credit: 'Lệ Xuân 연주 · CC BY-SA 4.0',
  }),
  enemyDangerNewWorld: classicalTrack({
    id: 'special-enemy-new-world',
    title: '드보르자크 · 교향곡 9번 「신세계로부터」 4악장',
    mood: '상대 영웅 생명력 10 이하에서만 재생',
    composer: 'Antonín Dvořák',
    performer: 'Musopen 공개 연주',
    filename: "Antonin Dvorak - symphony no. 9 in e minor 'from the new world', op. 95 - iv. allegro con fuoco.ogg",
    localFile: 'critical-enemy-new-world-allegro-con-fuoco.ogg',
    type: 'audio/ogg; codecs=vorbis',
    durationSeconds: 703,
    replayGapMs: 700,
    fadeInMs: 900,
    credit: 'Musopen 공개 연주 · 퍼블릭 도메인',
  }),
});

export const SPECIAL_BATTLE_MUSIC_POOLS = Object.freeze({
  playerDanger: Object.freeze([SPECIAL_BATTLE_MUSIC_TRACKS.playerDanger]),
  enemyDanger: Object.freeze([SPECIAL_BATTLE_MUSIC_TRACKS.enemyDanger, SPECIAL_BATTLE_MUSIC_TRACKS.enemyDangerNewWorld]),
});

export const BATTLE_JUKEBOX_TRACKS = Object.freeze(BATTLE_MUSIC_TRACKS.filter(track => track.jukebox));

const BATTLE_MUSIC_TRACK_BY_ID = new Map([
  ...BATTLE_MUSIC_TRACKS.map(track => [track.id, track]),
  ...Object.values(SPECIAL_BATTLE_MUSIC_TRACKS).map(track => [track.id, track]),
]);

export function normalizeBattleTrackId(value) {
  const raw = String(value || '');
  const normalized = raw === 'iron-resolve' ? 'random' : (LEGACY_BATTLE_TRACK_IDS[raw] || raw);
  return BATTLE_MUSIC_TRACK_BY_ID.has(normalized) && !normalized.startsWith('special-') ? normalized : 'random';
}

export const BATTLE_MUSIC_TRACK = RANDOM_BATTLE_TRACK;

export const DEFAULT_AUDIO_SETTINGS = Object.freeze({
  sfxEnabled: true,
  musicEnabled: true,
  sfxVolume: 0.72,
  musicVolume: 0.22,
  battleMusicTrack: 'random',
});

export function loadAudioSettings() {
  return {
    sfxEnabled: readBoolean(STORAGE_KEYS.sfxEnabled, DEFAULT_AUDIO_SETTINGS.sfxEnabled),
    musicEnabled: readBoolean(STORAGE_KEYS.musicEnabled, DEFAULT_AUDIO_SETTINGS.musicEnabled),
    sfxVolume: readVolume(STORAGE_KEYS.sfxVolume, DEFAULT_AUDIO_SETTINGS.sfxVolume),
    musicVolume: readVolume(STORAGE_KEYS.musicVolume, DEFAULT_AUDIO_SETTINGS.musicVolume),
    battleMusicTrack: (() => {
      const current = readString(STORAGE_KEYS.battleMusicTrack, '');
      if (current) return normalizeBattleTrackId(current);
      const legacy = readString(STORAGE_KEYS.legacyBattleMusicTrack, '');
      return legacy === 'none' ? 'none' : DEFAULT_AUDIO_SETTINGS.battleMusicTrack;
    })(),
  };
}

function audioContextConstructor() {
  return globalThis.AudioContext || globalThis.webkitAudioContext || null;
}

export function resolveSfxEventId(name, detail = {}) {
  if (name === 'attack') {
    const tier = detail.impactTier || attackImpactTier(detail.attackPower);
    if (tier === 'light') return 'attack-light';
    if (tier === 'normal') return 'attack-normal';
    return 'attack-heavy';
  }
  if (name === 'damage') {
    const tier = detail.impactTier || damageImpactTier(detail.amount, detail.preventedReason);
    if (tier === 'light') return 'damage-light';
    if (tier === 'normal') return 'damage-normal';
    return 'damage-heavy';
  }
  return String(name || '');
}

export class GameAudio {
  constructor(settings = loadAudioSettings()) {
    this.settings = { ...DEFAULT_AUDIO_SETTINGS, ...settings };
    this.settings.battleMusicTrack = normalizeBattleTrackId(this.settings.battleMusicTrack);
    this.context = null;
    this.master = null;
    this.sfxBus = null;
    this.sfxLimiter = null;
    this.musicBus = null;
    this.activeSfxGain = 1;
    this.unlocked = false;
    this.musicTimer = null;
    this.musicStep = 0;
    this.musicScene = 'menu';
    this.musicTension = 0;
    this.musicFaction = 'neutral';
    this.battleHealth = { playerHealth: null, enemyHealth: null };
    this.battleMusicMode = 'normal';
    this.runtimeBattleTrackId = null;
    this.runtimeSpecialTrackId = null;
    this.battleTrack = null;
    this.battleTrackId = null;
    this.battleSourceCandidates = [];
    this.battleSourceIndex = -1;
    this.failedBattleTracks = new Set();
    this.battleTrackPromise = null;
    this.battleReplayTimer = null;
    this.battleFadeTimer = null;
    this.musicDuckTimer = null;
    this.musicDuckFactor = 1;
    this.battleLoopWaiting = false;
    this.customSfxMappings = new Map();
    this.customSfxFiles = new Map();
    this.customSfxBuffers = new Map();
    this.customSfxLastFile = new Map();
    this.customSfxRefreshPromise = null;
    this.customSfxLoaded = false;
    this.musicView = 'home';
    this.customMusicMappings = new Map();
    this.customMusicFiles = new Map();
    this.customMusicUrls = new Map();
    this.customMusicLoaded = false;
    this.customMusicRefreshPromise = null;
    this.customMusicTrack = null;
    this.customMusicTrackFileId = null;
    this.customMusicSlotId = null;
    this.customMusicLastFile = new Map();
    this.customMusicPreview = false;
  }

  snapshot() { return { ...this.settings }; }

  setSetting(key, value) {
    if (!(key in this.settings)) return false;
    if (key.endsWith('Volume')) value = Math.max(0, Math.min(1, Number(value) || 0));
    else if (key === 'battleMusicTrack') value = normalizeBattleTrackId(value);
    else value = Boolean(value);
    const changed = this.settings[key] !== value;
    this.settings[key] = value;
    persist(STORAGE_KEYS[key], value);
    this.updateBusVolumes();
    if (key === 'musicEnabled') {
      if (value) this.startMusic(this.musicScene, this.musicTension, this.musicFaction);
      else { this.stopMusic(); this.stopCustomMusic(); }
    }
    if (key === 'battleMusicTrack' && changed) {
      this.runtimeBattleTrackId = null;
      this.resetBattleTrack();
      if (this.musicScene === 'battle' && this.unlocked && this.settings.musicEnabled) this.startMusic(this.musicScene, this.musicTension, this.musicFaction);
    }
    return true;
  }

  ensureContext() {
    if (this.context) return this.context;
    const Constructor = audioContextConstructor();
    if (!Constructor) return null;
    try {
      this.context = new Constructor();
      this.master = this.context.createGain();
      this.sfxBus = this.context.createGain();
      this.musicBus = this.context.createGain();
      if (typeof this.context.createDynamicsCompressor === 'function') {
        this.sfxLimiter = this.context.createDynamicsCompressor();
        if (this.sfxLimiter.threshold) this.sfxLimiter.threshold.value = -18;
        if (this.sfxLimiter.knee) this.sfxLimiter.knee.value = 18;
        if (this.sfxLimiter.ratio) this.sfxLimiter.ratio.value = 5;
        if (this.sfxLimiter.attack) this.sfxLimiter.attack.value = 0.004;
        if (this.sfxLimiter.release) this.sfxLimiter.release.value = 0.14;
        this.sfxBus.connect(this.sfxLimiter);
        this.sfxLimiter.connect(this.master);
      } else this.sfxBus.connect(this.master);
      this.musicBus.connect(this.master);
      this.master.connect(this.context.destination);
      this.master.gain.value = 0.9;
      this.updateBusVolumes();
      return this.context;
    } catch {
      this.context = null;
      return null;
    }
  }

  async unlock() {
    const context = this.ensureContext();
    if (!context) return false;
    try {
      if (context.state === 'suspended') await context.resume();
      this.unlocked = context.state === 'running';
      if (this.unlocked) await Promise.allSettled([this.refreshCustomSfx(), this.refreshCustomMusic()]);
      if (this.unlocked && this.settings.musicEnabled) this.startMusic(this.musicScene, this.musicTension, this.musicFaction);
      return this.unlocked;
    } catch { return false; }
  }

  updateBusVolumes() {
    if (this.context) {
      const now = this.context.currentTime;
      this.sfxBus?.gain?.setTargetAtTime?.(this.settings.sfxEnabled ? this.settings.sfxVolume : 0, now, 0.015);
      this.musicBus?.gain?.setTargetAtTime?.(this.settings.musicEnabled ? this.settings.musicVolume : 0, now, 0.05);
    }
    this.updateBattleTrackVolume();
    this.updateCustomMusicVolume();
  }

  configuredBattleTrack() {
    return BATTLE_MUSIC_TRACK_BY_ID.get(normalizeBattleTrackId(this.settings.battleMusicTrack)) || BATTLE_MUSIC_TRACK;
  }

  chooseJukeboxTrack(excludeId = null) {
    const pool = BATTLE_JUKEBOX_TRACKS.filter(track => track.id !== excludeId);
    const candidates = pool.length ? pool : BATTLE_JUKEBOX_TRACKS;
    const index = Math.floor(Math.random() * Math.max(1, candidates.length));
    return candidates[index] || BATTLE_JUKEBOX_TRACKS[0] || BATTLE_MUSIC_TRACK_BY_ID.get('classical-fury');
  }

  chooseSpecialTrack(mode = this.battleMusicMode, excludeId = null) {
    const pool = SPECIAL_BATTLE_MUSIC_POOLS[mode] || [];
    const filtered = pool.filter(track => track.id !== excludeId);
    const candidates = filtered.length ? filtered : pool;
    const index = Math.floor(Math.random() * Math.max(1, candidates.length));
    return candidates[index] || null;
  }

  resolveBattleMusicMode(health = this.battleHealth) {
    const playerHealth = Number(health?.playerHealth);
    const enemyHealth = Number(health?.enemyHealth);
    if (Number.isFinite(playerHealth) && playerHealth > 0 && playerHealth <= 10) return 'playerDanger';
    if (Number.isFinite(enemyHealth) && enemyHealth > 0 && enemyHealth <= 10) return 'enemyDanger';
    return 'normal';
  }

  selectedBattleTrack() {
    const configured = this.configuredBattleTrack();
    if (configured.silent) return configured;
    if (this.battleMusicMode !== 'normal') {
      const pool = SPECIAL_BATTLE_MUSIC_POOLS[this.battleMusicMode] || [];
      const current = BATTLE_MUSIC_TRACK_BY_ID.get(this.runtimeSpecialTrackId);
      if (current && pool.some(track => track.id === current.id)) return current;
      const chosen = this.chooseSpecialTrack(this.battleMusicMode);
      if (chosen) {
        this.runtimeSpecialTrackId = chosen.id;
        return chosen;
      }
    }
    if (!configured.random) return configured;
    const current = BATTLE_MUSIC_TRACK_BY_ID.get(this.runtimeBattleTrackId);
    if (current?.jukebox) return current;
    const chosen = this.chooseJukeboxTrack();
    this.runtimeBattleTrackId = chosen.id;
    return chosen;
  }

  resolveBattleTrackSources(track = this.selectedBattleTrack()) {
    if (track?.silent || !Array.isArray(track?.sources)) return [];
    const AudioConstructor = globalThis.Audio;
    if (typeof AudioConstructor !== 'function') return [];
    try {
      const probe = new AudioConstructor();
      const playable = track.sources.filter(source => !probe.canPlayType || !source.type || probe.canPlayType(source.type));
      return playable.length ? playable : [...track.sources];
    } catch { return [...track.sources]; }
  }

  resolveBattleTrackUrl(track = this.selectedBattleTrack()) {
    return this.resolveBattleTrackSources(track)[0]?.url || null;
  }

  clearBattlePlaybackTimers() {
    if (this.battleReplayTimer && typeof globalThis.clearTimeout === 'function') globalThis.clearTimeout(this.battleReplayTimer);
    if (this.battleFadeTimer && typeof globalThis.clearInterval === 'function') globalThis.clearInterval(this.battleFadeTimer);
    this.battleReplayTimer = null;
    this.battleFadeTimer = null;
  }

  desiredBattleTrackVolume() {
    const tensionLift = this.musicScene === 'battle' ? 0.84 + this.musicTension * 0.16 : 1;
    return Math.max(0, Math.min(1, (this.settings.musicEnabled ? this.settings.musicVolume : 0) * tensionLift * (this.musicDuckFactor || 1)));
  }

  duckBattleMusic(durationMs = 160, factor = 0.72) {
    if ((!this.battleTrack && !this.customMusicTrack) || !this.settings.musicEnabled) return false;
    if (this.musicDuckTimer && typeof globalThis.clearTimeout === 'function') globalThis.clearTimeout(this.musicDuckTimer);
    this.musicDuckFactor = Math.max(0.45, Math.min(1, Number(factor) || 0.72));
    this.updateBattleTrackVolume();
    this.updateCustomMusicVolume();
    const restore = () => {
      this.musicDuckTimer = null;
      this.musicDuckFactor = 1;
      this.updateBattleTrackVolume();
      this.updateCustomMusicVolume();
    };
    if (typeof globalThis.setTimeout === 'function') this.musicDuckTimer = globalThis.setTimeout(restore, Math.max(80, durationMs));
    else restore();
    return true;
  }

  createBattleTrack(selected, sourceIndex = 0) {
    const AudioConstructor = globalThis.Audio;
    if (typeof AudioConstructor !== 'function') return null;
    const source = this.battleSourceCandidates[sourceIndex];
    if (!source) return null;
    try {
      const track = new AudioConstructor(source.url);
      track.loop = false;
      track.preload = source.remote ? 'metadata' : 'auto';
      track.autoplay = false;
      track.addEventListener?.('ended', () => this.scheduleBattleReplay(selected.id, track));
      track.addEventListener?.('error', () => this.tryNextBattleSource(selected.id, sourceIndex, track));
      this.battleTrack = track;
      this.battleTrackId = selected.id;
      this.battleSourceIndex = sourceIndex;
      this.updateBattleTrackVolume();
      return track;
    } catch {
      return this.tryNextBattleSource(selected.id, sourceIndex, null);
    }
  }

  tryNextBattleSource(selectedId, sourceIndex, failedTrack) {
    if (failedTrack && this.battleTrack !== failedTrack) return this.battleTrack;
    const shouldResume = this.musicScene === 'battle' && this.unlocked && this.settings.musicEnabled;
    this.clearBattlePlaybackTimers();
    try { failedTrack?.pause?.(); } catch {}
    this.battleTrack = null;
    this.battleTrackPromise = null;
    this.battleLoopWaiting = false;
    const nextIndex = sourceIndex + 1;
    if (nextIndex < this.battleSourceCandidates.length) {
      const selected = BATTLE_MUSIC_TRACK_BY_ID.get(selectedId);
      const next = selected ? this.createBattleTrack(selected, nextIndex) : null;
      if (next && shouldResume) this.playBattleTrack({ fadeIn: true, forceRestart: true });
      return next;
    }
    this.failedBattleTracks.add(selectedId);
    this.battleTrackId = null;
    this.battleSourceIndex = -1;
    return null;
  }

  ensureBattleTrack() {
    const selected = this.selectedBattleTrack();
    if (selected.silent) return null;
    if (this.battleTrack && this.battleTrackId === selected.id) return this.battleTrack;
    if (this.failedBattleTracks.has(selected.id)) return null;
    this.resetBattleTrack();
    this.battleSourceCandidates = this.resolveBattleTrackSources(selected);
    if (!this.battleSourceCandidates.length) return null;
    return this.createBattleTrack(selected, 0);
  }

  updateBattleTrackVolume() {
    if (!this.battleTrack) return;
    this.battleTrack.muted = !this.settings.musicEnabled;
    if (!this.battleFadeTimer) this.battleTrack.volume = this.desiredBattleTrackVolume();
  }

  fadeBattleTrackIn(durationMs = 1400, track = this.battleTrack) {
    if (!track || track !== this.battleTrack) return;
    if (this.battleFadeTimer && typeof globalThis.clearInterval === 'function') globalThis.clearInterval(this.battleFadeTimer);
    this.battleFadeTimer = null;
    const target = this.desiredBattleTrackVolume();
    if (!durationMs || typeof globalThis.setInterval !== 'function') {
      track.volume = target;
      return;
    }
    track.volume = Math.min(target, Math.max(0.001, target * 0.04));
    const started = Date.now();
    this.battleFadeTimer = globalThis.setInterval(() => {
      if (!this.battleTrack || this.battleTrack !== track) {
        this.clearBattlePlaybackTimers();
        return;
      }
      const progress = Math.max(0, Math.min(1, (Date.now() - started) / durationMs));
      track.volume = this.desiredBattleTrackVolume() * progress;
      if (progress >= 1) {
        if (this.battleFadeTimer && typeof globalThis.clearInterval === 'function') globalThis.clearInterval(this.battleFadeTimer);
        this.battleFadeTimer = null;
      }
    }, 50);
  }

  playBattleTrack({ fadeIn = true, forceRestart = false } = {}) {
    if (!this.unlocked || !this.settings.musicEnabled) return false;
    const selected = this.selectedBattleTrack();
    if (selected.silent) {
      this.resetBattleTrack();
      return true;
    }
    if (this.battleLoopWaiting && !forceRestart) return true;
    const track = this.ensureBattleTrack();
    if (!track) return false;
    this.battleLoopWaiting = false;
    if (fadeIn) track.volume = 0;
    else this.updateBattleTrackVolume();
    try {
      const promise = track.play();
      if (fadeIn) this.fadeBattleTrackIn(selected.fadeInMs || 1400, track);
      if (promise?.catch) {
        this.battleTrackPromise = promise.catch(() => {
          this.battleTrackPromise = null;
          // 자동 재생 거부나 네트워크 실패 시 합성 전투곡으로 대체하지 않는다.
        });
      }
      return true;
    } catch { return false; }
  }

  scheduleBattleReplay(selectedId, endedTrack) {
    if (this.battleTrack !== endedTrack || this.musicScene !== 'battle' || !this.settings.musicEnabled) return;
    const selected = BATTLE_MUSIC_TRACK_BY_ID.get(selectedId);
    if (!selected || selected.silent) return;
    const randomNormal = this.battleMusicMode === 'normal' && this.configuredBattleTrack().random;
    const specialPool = SPECIAL_BATTLE_MUSIC_POOLS[this.battleMusicMode] || [];
    const rotatingSpecial = this.battleMusicMode !== 'normal' && specialPool.length > 1;
    if (randomNormal) {
      const next = this.chooseJukeboxTrack(selectedId);
      this.runtimeBattleTrackId = next.id;
    } else if (rotatingSpecial) {
      const next = this.chooseSpecialTrack(this.battleMusicMode, selectedId);
      this.runtimeSpecialTrackId = next?.id || null;
    }
    this.clearBattlePlaybackTimers();
    this.battleLoopWaiting = true;
    endedTrack.volume = 0;
    const restart = () => {
      this.battleReplayTimer = null;
      if (this.battleTrack !== endedTrack || this.musicScene !== 'battle' || !this.settings.musicEnabled) return;
      if (randomNormal || rotatingSpecial) {
        this.resetBattleTrack();
      } else {
        try { endedTrack.currentTime = 0; } catch {}
      }
      this.battleLoopWaiting = false;
      this.playBattleTrack({ fadeIn: true, forceRestart: true });
    };
    if (typeof globalThis.setTimeout === 'function') this.battleReplayTimer = globalThis.setTimeout(restart, selected.replayGapMs || 2200);
    else restart();
  }

  pauseBattleTrack(reset = false) {
    this.clearBattlePlaybackTimers();
    this.battleLoopWaiting = false;
    if (!this.battleTrack) return;
    try {
      this.battleTrack.pause();
      if (reset) this.battleTrack.currentTime = 0;
    } catch {}
  }

  resetBattleTrack() {
    if (this.musicDuckTimer && typeof globalThis.clearTimeout === 'function') globalThis.clearTimeout(this.musicDuckTimer);
    this.musicDuckTimer = null;
    this.musicDuckFactor = 1;
    this.pauseBattleTrack(true);
    this.battleTrack = null;
    this.battleTrackId = null;
    this.battleSourceCandidates = [];
    this.battleSourceIndex = -1;
    this.battleTrackPromise = null;
  }


  menuMusicSlotForView(view = this.musicView) {
    const normalized = String(view || 'home');
    if (normalized === 'home') return 'lobby';
    if (normalized === 'title') return 'menu-title';
    if (normalized === 'game') return 'menu-game';
    if (['decks', 'catalog'].includes(normalized)) return 'menu-decks';
    if (['dev', 'art', 'sound', 'test'].includes(normalized)) return 'menu-dev';
    if (['settings', 'data'].includes(normalized)) return 'menu-settings';
    if (['help', 'tutorial'].includes(normalized)) return 'menu-help';
    if (['profile', 'alliance', 'welcome'].includes(normalized)) return 'menu-profile';
    return 'lobby';
  }

  customMusicMapping(slotId) {
    const mapping = this.customMusicMappings.get(String(slotId || ''));
    if (!mapping?.fileIds?.length) return null;
    const enabled = mapping.enabledFileIds?.length ? mapping.enabledFileIds : [];
    const playable = enabled.filter(fileId => this.customMusicUrls.has(fileId));
    return playable.length ? { ...mapping, playable } : null;
  }

  resolveCustomMusicSlot(scene = this.musicScene, mode = this.battleMusicMode, view = this.musicView) {
    if (scene === 'battle') {
      const dangerSlot = mode === 'playerDanger' ? 'battle-player-danger' : mode === 'enemyDanger' ? 'battle-enemy-danger' : null;
      if (dangerSlot && this.customMusicMapping(dangerSlot)) return dangerSlot;
      return this.customMusicMapping('battle') ? 'battle' : null;
    }
    const menuSlot = scene === 'lobby' ? 'lobby' : this.menuMusicSlotForView(view);
    if (this.customMusicMapping(menuSlot)) return menuSlot;
    const definition = musicSlotDefinition(menuSlot);
    if (definition?.fallbackSlot && this.customMusicMapping(definition.fallbackSlot)) return definition.fallbackSlot;
    return menuSlot !== 'lobby' && this.customMusicMapping('lobby') ? 'lobby' : null;
  }

  async refreshCustomMusic({ force = false } = {}) {
    if (this.customMusicLoaded && !force) return true;
    if (this.customMusicRefreshPromise && !force) return this.customMusicRefreshPromise;
    const job = (async () => {
      try {
        const [packagedSnapshot, userSnapshot] = await Promise.all([
          loadPackagedMusicPack(),
          loadMusicLibrarySnapshot({ includeBlobs: true }).catch(error => {
            console.warn('사용자 음악 저장소를 읽지 못해 배포용 음악 팩만 사용합니다.', error);
            return { available: false, files: [], mappings: [], totalBytes: 0 };
          }),
        ]);
        const normalizeRuntimeMapping = mapping => ({
          slotId: mapping.slotId,
          fileIds: [...(mapping.fileIds || [])],
          enabledFileIds: [...(mapping.enabledFileIds || [])],
          volume: Math.max(0, Math.min(1.5, Number.isFinite(Number(mapping.volume)) ? Number(mapping.volume) : 1)),
          packaged: Boolean(mapping.packaged),
        });
        const nextMappings = new Map((packagedSnapshot.mappings || []).map(mapping => [mapping.slotId, normalizeRuntimeMapping(mapping)]));
        // 브라우저에서 직접 만든 사용자 슬롯은 같은 슬롯의 배포 기본값보다 우선한다.
        for (const mapping of userSnapshot.mappings || []) nextMappings.set(mapping.slotId, normalizeRuntimeMapping(mapping));
        const nextFiles = new Map();
        for (const file of packagedSnapshot.files || []) nextFiles.set(file.id, file);
        for (const file of userSnapshot.files || []) nextFiles.set(file.id, file);
        const nextUrls = new Map();
        for (const [fileId, file] of nextFiles) {
          if (file.url) {
            nextUrls.set(fileId, file.url);
            continue;
          }
          if (!file.blob || typeof globalThis.URL?.createObjectURL !== 'function') continue;
          const existing = this.customMusicUrls.get(fileId);
          nextUrls.set(fileId, existing || globalThis.URL.createObjectURL(file.blob));
        }
        if (this.customMusicTrackFileId && !nextUrls.has(this.customMusicTrackFileId)) this.stopCustomMusic();
        for (const [fileId, url] of this.customMusicUrls) {
          if (!nextUrls.has(fileId) && String(url || '').startsWith('blob:')) { try { globalThis.URL?.revokeObjectURL?.(url); } catch {} }
        }
        this.customMusicMappings = nextMappings;
        this.customMusicFiles = nextFiles;
        this.customMusicUrls = nextUrls;
        this.customMusicLoaded = true;
        // 라이브러리를 다시 읽더라도 실제 재생 파일이 계속 유효하면 재생 위치를 유지한다.
        if (force) this.syncMusicPlayback({ forceRestart: false });
        return true;
      } catch {
        this.customMusicMappings = new Map();
        this.customMusicFiles = new Map();
        for (const url of this.customMusicUrls.values()) { if (String(url || '').startsWith('blob:')) { try { globalThis.URL?.revokeObjectURL?.(url); } catch {} } }
        this.customMusicUrls = new Map();
        this.customMusicLoaded = true;
        return false;
      }
    })();
    this.customMusicRefreshPromise = job;
    try { return await job; }
    finally { if (this.customMusicRefreshPromise === job) this.customMusicRefreshPromise = null; }
  }

  desiredCustomMusicVolume(slotId = this.customMusicSlotId) {
    const mapping = this.customMusicMappings.get(String(slotId || ''));
    const slotVolume = Math.max(0, Math.min(1.5, Number.isFinite(Number(mapping?.volume)) ? Number(mapping.volume) : 1));
    const tensionLift = this.musicScene === 'battle' ? 0.84 + this.musicTension * 0.16 : 1;
    return Math.max(0, Math.min(1, (this.settings.musicEnabled ? this.settings.musicVolume : 0) * slotVolume * tensionLift * (this.musicDuckFactor || 1)));
  }

  updateCustomMusicVolume() {
    if (!this.customMusicTrack) return;
    this.customMusicTrack.muted = !this.settings.musicEnabled;
    this.customMusicTrack.volume = this.desiredCustomMusicVolume();
  }

  stopCustomMusic({ reset = true } = {}) {
    const track = this.customMusicTrack;
    this.customMusicTrack = null;
    this.customMusicTrackFileId = null;
    this.customMusicSlotId = null;
    this.customMusicPreview = false;
    if (!track) return;
    try { track.pause(); if (reset) track.currentTime = 0; } catch {}
  }

  customMusicFilePlayableInSlot(slotId, fileId = this.customMusicTrackFileId) {
    if (!fileId) return false;
    const mapping = this.customMusicMapping(slotId);
    return Boolean(mapping?.playable?.includes(fileId));
  }

  chooseCustomMusicFile(slotId, preferredFileId = null, { preserveCurrent = true } = {}) {
    const rawMapping = this.customMusicMappings.get(String(slotId || ''));
    if (preferredFileId && rawMapping?.fileIds?.includes(preferredFileId) && this.customMusicUrls.has(preferredFileId)) return preferredFileId;
    const mapping = this.customMusicMapping(slotId);
    if (!mapping) return null;
    if (preserveCurrent && this.customMusicFilePlayableInSlot(slotId)) return this.customMusicTrackFileId;
    const previous = this.customMusicLastFile.get(slotId);
    const alternatives = mapping.playable.length > 1 ? mapping.playable.filter(fileId => fileId !== previous) : mapping.playable;
    return alternatives[Math.floor(Math.random() * alternatives.length)] || mapping.playable[0] || null;
  }

  playCustomMusic(slotId, { preferredFileId = null, forceRestart = false, preview = false, preserveCurrent = true } = {}) {
    if (!this.unlocked || !this.settings.musicEnabled) return false;
    const fileId = this.chooseCustomMusicFile(slotId, preferredFileId, { preserveCurrent });
    const url = this.customMusicUrls.get(fileId);
    if (!fileId || !url || typeof globalThis.Audio !== 'function') return false;
    if (!forceRestart && this.customMusicTrack && this.customMusicTrackFileId === fileId) {
      // 화면/슬롯 이름이 달라도 실제 파일이 같으면 Audio 객체와 currentTime을 그대로 유지한다.
      this.customMusicSlotId = slotId;
      this.customMusicPreview = preview;
      this.customMusicLastFile.set(slotId, fileId);
      this.pauseBattleTrack(true);
      this.updateCustomMusicVolume();
      try {
        const promise = this.customMusicTrack.play();
        promise?.catch?.(() => {});
      } catch {}
      return true;
    }
    this.stopCustomMusic();
    this.pauseBattleTrack(true);
    try {
      const track = new globalThis.Audio(url);
      track.preload = 'auto';
      track.loop = false;
      track.autoplay = false;
      this.customMusicTrack = track;
      this.customMusicTrackFileId = fileId;
      this.customMusicSlotId = slotId;
      this.customMusicPreview = preview;
      this.customMusicLastFile.set(slotId, fileId);
      this.updateCustomMusicVolume();
      track.addEventListener?.('ended', () => {
        if (this.customMusicTrack !== track) return;
        if (preview) {
          this.stopCustomMusic();
          this.syncMusicPlayback({ forceRestart: true });
          return;
        }
        const activeSlotId = this.customMusicSlotId;
        if (!activeSlotId) return;
        // 곡이 자연스럽게 끝난 경우에만 현재 슬롯에서 다음 곡을 새로 뽑는다.
        this.playCustomMusic(activeSlotId, { forceRestart: true, preserveCurrent: false });
      });
      track.addEventListener?.('error', () => {
        if (this.customMusicTrack !== track) return;
        const activeSlotId = this.customMusicSlotId || slotId;
        this.stopCustomMusic();
        this.syncMusicPlayback({ forceRestart: true, skipCustomSlot: activeSlotId });
      });
      const promise = track.play();
      promise?.catch?.(() => {});
      return true;
    } catch { this.stopCustomMusic(); return false; }
  }

  previewCustomMusic(slotId, fileId = null) {
    return this.playCustomMusic(slotId, { preferredFileId: fileId, forceRestart: true, preview: true });
  }

  syncMusicPlayback({ forceRestart = false, skipCustomSlot = null } = {}) {
    if (!this.unlocked || !this.settings.musicEnabled) return false;
    const customSlot = this.resolveCustomMusicSlot(this.musicScene, this.battleMusicMode, this.musicView);
    if (customSlot && customSlot !== skipCustomSlot) {
      this.resetBattleTrack();
      return this.playCustomMusic(customSlot, { forceRestart });
    }
    this.stopCustomMusic();
    if (this.musicScene === 'battle') return this.playBattleTrack({ fadeIn: true, forceRestart });
    this.pauseBattleTrack(true);
    return true;
  }

  tone({ frequency = 440, endFrequency = null, duration = 0.12, volume = 0.16, type = 'sine', delay = 0, bus = 'sfx', attack = 0.008 } = {}) {
    if (!this.unlocked) return false;
    if (bus === 'sfx' && !this.settings.sfxEnabled) return false;
    if (bus === 'music' && !this.settings.musicEnabled) return false;
    const context = this.ensureContext();
    const destination = bus === 'music' ? this.musicBus : this.sfxBus;
    if (!context || !destination) return false;
    const start = context.currentTime + Math.max(0, delay);
    const end = start + Math.max(0.02, duration);
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(30, frequency), start);
    if (endFrequency !== null) oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, endFrequency), end);
    gain.gain.setValueAtTime(0.0001, start);
    const normalizedVolume = bus === 'sfx' ? volume * (this.activeSfxGain || 1) : volume;
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, normalizedVolume), start + Math.min(attack, duration / 2));
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(gain);
    gain.connect(destination);
    oscillator.start(start);
    oscillator.stop(end + 0.02);
    return true;
  }

  noise({ duration = 0.12, volume = 0.08, delay = 0, highpass = 500 } = {}) {
    if (!this.unlocked || !this.settings.sfxEnabled) return false;
    const context = this.ensureContext();
    if (!context || !this.sfxBus) return false;
    const frames = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, frames, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = highpass;
    const gain = context.createGain();
    const start = context.currentTime + Math.max(0, delay);
    gain.gain.setValueAtTime(volume * (this.activeSfxGain || 1), start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    source.start(start);
    return true;
  }

  chord(frequencies, options = {}) {
    frequencies.forEach((frequency, index) => this.tone({ ...options, frequency, delay: (options.delay || 0) + index * 0.015 }));
  }

  async decodeCustomSfxBlob(blob) {
    const context = this.ensureContext();
    if (!context || !blob?.arrayBuffer) return null;
    const encoded = await blob.arrayBuffer();
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        resolve(value || null);
      };
      const fail = error => {
        if (settled) return;
        settled = true;
        reject(error || new Error('효과음 파일을 해석하지 못했습니다.'));
      };
      try {
        const promise = context.decodeAudioData(encoded.slice(0), finish, fail);
        if (promise?.then) promise.then(finish, fail);
      } catch (error) { fail(error); }
    });
  }

  async refreshCustomSfx({ force = false } = {}) {
    if (this.customSfxLoaded && !force) return true;
    if (this.customSfxRefreshPromise && !force) return this.customSfxRefreshPromise;
    const job = (async () => {
      try {
        const [packagedSnapshot, userSnapshot] = await Promise.all([
          loadPackagedSoundPack(),
          loadSoundLibrarySnapshot({ includeBlobs: true }).catch(error => {
            console.warn('사용자 효과음 저장소를 읽지 못해 배포용 사운드 팩만 사용합니다.', error);
            return { available: false, files: [], mappings: [], totalBytes: 0 };
          }),
        ]);
        const normalizeRuntimeMapping = mapping => ({
          eventId: mapping.eventId,
          fileIds: [...(mapping.fileIds || [])],
          volume: Math.max(0, Math.min(1.5, Number.isFinite(Number(mapping.volume)) ? Number(mapping.volume) : 1)),
          packaged: Boolean(mapping.packaged),
        });
        const nextMappings = new Map((packagedSnapshot.mappings || []).map(mapping => [mapping.eventId, normalizeRuntimeMapping(mapping)]));
        // 브라우저에서 직접 만든 사용자 효과음은 같은 이벤트의 배포 기본값보다 우선한다.
        for (const mapping of userSnapshot.mappings || []) nextMappings.set(mapping.eventId, normalizeRuntimeMapping(mapping));
        const nextFiles = new Map();
        for (const file of packagedSnapshot.files || []) nextFiles.set(file.id, file);
        for (const file of userSnapshot.files || []) nextFiles.set(file.id, file);
        if (force) this.customSfxBuffers.clear();
        for (const fileId of [...this.customSfxBuffers.keys()]) {
          if (!nextFiles.has(fileId)) this.customSfxBuffers.delete(fileId);
        }
        this.customSfxMappings = nextMappings;
        this.customSfxFiles = nextFiles;
        const context = this.ensureContext();
        if (context) {
          const jobs = [];
          for (const [fileId, file] of nextFiles) {
            if (this.customSfxBuffers.has(fileId) || !file.blob) continue;
            jobs.push(this.decodeCustomSfxBlob(file.blob)
              .then(buffer => { if (buffer) this.customSfxBuffers.set(fileId, buffer); })
              .catch(() => { this.customSfxBuffers.delete(fileId); }));
          }
          await Promise.allSettled(jobs);
        }
        this.customSfxLoaded = true;
        return true;
      } catch {
        this.customSfxMappings = new Map();
        this.customSfxFiles = new Map();
        this.customSfxBuffers = new Map();
        this.customSfxLoaded = true;
        return false;
      }
    })();
    this.customSfxRefreshPromise = job;
    try { return await job; }
    finally { if (this.customSfxRefreshPromise === job) this.customSfxRefreshPromise = null; }
  }

  playCustomSfx(eventId, { preferredFileId = null } = {}) {
    if (!this.unlocked || !this.settings.sfxEnabled) return false;
    const mapping = this.customSfxMappings.get(String(eventId || ''));
    if (!mapping?.fileIds?.length) return false;
    const playable = mapping.fileIds.filter(fileId => this.customSfxBuffers.has(fileId));
    if (!playable.length) return false;
    let fileId = preferredFileId && playable.includes(preferredFileId) ? preferredFileId : null;
    if (!fileId) {
      const previous = this.customSfxLastFile.get(mapping.eventId);
      const alternatives = playable.length > 1 ? playable.filter(candidate => candidate !== previous) : playable;
      fileId = alternatives[Math.floor(Math.random() * alternatives.length)] || playable[0];
    }
    const buffer = this.customSfxBuffers.get(fileId);
    const context = this.ensureContext();
    if (!buffer || !context || !this.sfxBus) return false;
    try {
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      gain.gain.value = Math.max(0, Math.min(1.5, Number.isFinite(Number(mapping.volume)) ? Number(mapping.volume) : 1)) * (this.activeSfxGain || 1);
      source.connect(gain);
      gain.connect(this.sfxBus);
      source.start();
      this.customSfxLastFile.set(mapping.eventId, fileId);
      return true;
    } catch { return false; }
  }

  previewSfxEvent(eventId) {
    const definition = soundEventDefinition(eventId);
    if (!definition) return false;
    if (this.playCustomSfx(definition.id)) return true;
    return this.playSfx(definition.fallback?.name || definition.id, { ...(definition.fallback?.detail || {}) });
  }

  playSfx(name, detail = {}) {
    if (!this.unlocked || !this.settings.sfxEnabled) return false;
    this.activeSfxGain = ({ attack: 0.72, damage: 0.68, equipment: 0.62, shield: 0.62, death: 0.72, spell: 0.78, forbidden: 0.82 }[name] || 0.82);
    const customEventId = resolveSfxEventId(name, detail);
    if (this.playCustomSfx(customEventId)) {
      this.activeSfxGain = 1;
      return true;
    }
    switch (name) {
      case 'card':
        this.tone({ frequency: 420, endFrequency: 620, duration: 0.11, volume: 0.1, type: 'triangle' });
        this.noise({ duration: 0.07, volume: 0.035, highpass: 1600 });
        break;
      case 'summon':
        this.chord([180, 270, 360], { duration: 0.22, volume: 0.065, type: 'triangle' });
        break;
      case 'spell':
        this.tone({ frequency: 620, endFrequency: 330, duration: 0.22, volume: 0.085, type: 'sine' });
        this.tone({ frequency: 780, endFrequency: 470, duration: 0.17, volume: 0.035, type: 'triangle', delay: 0.03 });
        break;
      case 'forbidden':
        this.tone({ frequency: 118, endFrequency: 52, duration: 0.58, volume: 0.12, type: 'sine' });
        this.tone({ frequency: 236, endFrequency: 92, duration: 0.5, volume: 0.055, type: 'triangle', delay: 0.035 });
        this.chord([174, 207.65, 261.63], { duration: 0.42, volume: 0.036, type: 'sine', delay: 0.15 });
        this.noise({ duration: 0.34, volume: 0.025, highpass: 180 });
        break;
      case 'equipment':
        this.tone({ frequency: 760, endFrequency: 560, duration: 0.09, volume: 0.07, type: 'triangle' });
        this.tone({ frequency: 980, endFrequency: 720, duration: 0.08, volume: 0.03, type: 'triangle', delay: 0.025 });
        break;
      case 'attack': {
        const tier = detail.impactTier || attackImpactTier(detail.attackPower);
        const profile = {
          light: { air: 0.07, airVol: 0.065, highpass: 1500, start: 240, end: 145, toneVol: 0.075 },
          normal: { air: 0.11, airVol: 0.10, highpass: 900, start: 180, end: 95, toneVol: 0.12 },
          heavy: { air: 0.14, airVol: 0.115, highpass: 650, start: 150, end: 72, toneVol: 0.13 },
          crushing: { air: 0.17, airVol: 0.125, highpass: 420, start: 122, end: 52, toneVol: 0.14 },
          extreme: { air: 0.2, airVol: 0.13, highpass: 320, start: 105, end: 42, toneVol: 0.145 },
        }[tier] || null;
        const hit = profile || { air: 0.11, airVol: 0.10, highpass: 900, start: 180, end: 95, toneVol: 0.12 };
        this.noise({ duration: hit.air, volume: hit.airVol, highpass: hit.highpass });
        this.tone({ frequency: hit.start, endFrequency: hit.end, duration: hit.air + 0.03, volume: hit.toneVol, type: 'sawtooth' });
        if (tier === 'heavy' || tier === 'crushing' || tier === 'extreme') this.tone({ frequency: 96, endFrequency: 54, duration: 0.16, volume: 0.045, type: 'sine', delay: 0.015 });
        if (tier === 'crushing' || tier === 'extreme') this.noise({ duration: 0.11, volume: 0.035, highpass: 180, delay: 0.025 });
        if (tier === 'extreme') this.tone({ frequency: 58, endFrequency: 36, duration: 0.22, volume: 0.05, type: 'sine', delay: 0.025 });
        break;
      }
      case 'damage': {
        const tier = detail.impactTier || damageImpactTier(detail.amount, detail.preventedReason);
        const profile = {
          light: { start: 230, end: 100, duration: 0.12, toneVol: 0.075, noiseVol: 0.04, highpass: 720 },
          normal: { start: 190, end: 68, duration: 0.16, toneVol: 0.11, noiseVol: 0.065, highpass: 450 },
          heavy: { start: 150, end: 52, duration: 0.19, toneVol: 0.125, noiseVol: 0.075, highpass: 300 },
          crushing: { start: 118, end: 42, duration: 0.22, toneVol: 0.135, noiseVol: 0.085, highpass: 220 },
          extreme: { start: 96, end: 34, duration: 0.26, toneVol: 0.14, noiseVol: 0.09, highpass: 170 },
        }[tier] || null;
        const hit = profile || { start: 190, end: 68, duration: 0.16, toneVol: 0.11, noiseVol: 0.065, highpass: 450 };
        this.tone({ frequency: hit.start, endFrequency: hit.end, duration: hit.duration, volume: hit.toneVol, type: 'sawtooth' });
        this.noise({ duration: Math.max(0.08, hit.duration * 0.65), volume: hit.noiseVol, highpass: hit.highpass });
        if (tier === 'heavy' || tier === 'crushing' || tier === 'extreme') this.tone({ frequency: 92, endFrequency: 44, duration: 0.18, volume: 0.05, type: 'sine', delay: 0.015 });
        if (tier === 'crushing' || tier === 'extreme') this.noise({ duration: 0.16, volume: 0.04, highpass: 140, delay: 0.025 });
        if (detail.targetKind === 'hero') this.tone({ frequency: 74, endFrequency: 48, duration: 0.13, volume: 0.038, type: 'sine', delay: 0.02 });
        if (detail.lethal && detail.targetKind === 'hero') {
          this.tone({ frequency: 62, endFrequency: 31, duration: 0.28, volume: 0.065, type: 'sine', delay: 0.035 });
          this.duckBattleMusic(190, 0.68);
        } else if (isCrushingImpact(tier)) this.duckBattleMusic(145, 0.76);
        break;
      }
      case 'shield': {
        const tier = attackImpactTier(detail.requestedAmount || detail.attackPower || 1);
        const strong = tier === 'heavy' || tier === 'crushing' || tier === 'extreme';
        this.tone({ frequency: strong ? 1120 : 940, endFrequency: strong ? 350 : 420, duration: strong ? 0.24 : 0.18, volume: strong ? 0.095 : 0.08, type: 'triangle' });
        this.noise({ duration: strong ? 0.15 : 0.1, volume: strong ? 0.055 : 0.035, highpass: strong ? 1150 : 1500 });
        if (strong) this.tone({ frequency: 120, endFrequency: 58, duration: 0.17, volume: 0.04, type: 'sine', delay: 0.02 });
        break;
      }
      case 'heal':
        this.chord([440, 554, 659], { duration: 0.24, volume: 0.05, type: 'sine' });
        break;
      case 'poison':
        this.tone({ frequency: 155, endFrequency: 105, duration: 0.24, volume: 0.08, type: 'sine' });
        this.tone({ frequency: 232, endFrequency: 140, duration: 0.2, volume: 0.04, type: 'triangle', delay: 0.04 });
        break;
      case 'death':
        this.noise({ duration: 0.28, volume: 0.09, highpass: 300 });
        this.tone({ frequency: 170, endFrequency: 45, duration: 0.3, volume: 0.1, type: 'sawtooth' });
        break;
      case 'exile':
        this.tone({ frequency: 360, endFrequency: 70, duration: 0.42, volume: 0.09, type: 'sine' });
        this.tone({ frequency: 540, endFrequency: 90, duration: 0.36, volume: 0.045, type: 'triangle', delay: 0.03 });
        break;
      case 'draw':
        this.tone({ frequency: 520, endFrequency: 690, duration: 0.09, volume: 0.065, type: 'triangle' });
        break;
      case 'connect':
        this.tone({ frequency: 340, endFrequency: 540, duration: 0.18, volume: 0.055, type: 'sine' });
        this.tone({ frequency: 510, endFrequency: 720, duration: 0.17, volume: 0.035, type: 'sine', delay: 0.035 });
        break;
      case 'turn':
        this.chord([330, 415, 494], { duration: 0.2, volume: 0.04, type: 'triangle' });
        break;
      case 'versus':
        this.tone({ frequency: 110, endFrequency: 220, duration: 0.34, volume: 0.09, type: 'sawtooth' });
        this.chord([220, 329.63, 440], { duration: 0.34, volume: 0.045, type: 'triangle', delay: 0.16 });
        break;
      case 'victory':
        [392, 494, 587, 784].forEach((frequency, i) => this.tone({ frequency, duration: 0.28, volume: 0.06, type: 'triangle', delay: i * 0.11 }));
        break;
      case 'defeat':
        [330, 247, 196, 147].forEach((frequency, i) => this.tone({ frequency, duration: 0.3, volume: 0.055, type: 'sine', delay: i * 0.12 }));
        break;
      default:
        this.activeSfxGain = 1;
        return false;
    }
    this.activeSfxGain = 1;
    return true;
  }

  handlePresentation(event, { playerResult = null } = {}) {
    if (!event) return false;
    if (event.type === 'cardPlay') {
      if (event.cinematicTier === 'forbidden-magic') return this.playSfx('forbidden');
      const type = event.cardType === 'unit' ? 'summon' : event.cardType === 'equipment' ? 'equipment' : 'spell';
      this.playSfx(type);
      return true;
    }
    if (event.type === 'projectProgress') return this.playSfx('connect');
    if (event.type === 'projectComplete') return this.playSfx('victory');
    if (event.type === 'attack') return this.playSfx('attack', event);
    if (event.type === 'damage') {
      if (event.preventedReason === 'shield') return this.playSfx('shield', event);
      if (event.damageType === 'poison') return this.playSfx('poison');
      return this.playSfx('damage', event);
    }
    if (event.type === 'heal' || event.type === 'repair') return this.playSfx('heal');
    if (event.type === 'death') return this.playSfx('death');
    if (event.type === 'draw') return this.playSfx('draw');
    if (event.type === 'connect' || event.type === 'disconnect' || event.type === 'linkSpread') return this.playSfx('connect');
    if (event.type === 'turnStart') return this.playSfx('turn');
    if (event.type === 'effect') {
      if (event.effectType === 'applyStatus' && ['poison', 'explosivePoison', 'lifestealPoison'].includes(event.status)) return this.playSfx('poison');
      if (event.effectType === 'exile' || (event.effectType === 'moveCard' && event.to === 'exile')) return this.playSfx('exile');
    }
    if (event.type === 'gameEnd') return this.playSfx(playerResult === 'victory' ? 'victory' : playerResult === 'defeat' ? 'defeat' : 'turn');
    return false;
  }

  startMusic(scene = 'battle', tension = 0, faction = 'neutral', battleHealth = this.battleHealth, view = this.musicView) {
    this.musicScene = scene;
    this.musicTension = Math.max(0, Math.min(1, Number(tension) || 0));
    this.musicFaction = faction || 'neutral';
    this.musicView = view || this.musicView || 'home';
    this.battleHealth = { ...this.battleHealth, ...(battleHealth || {}) };
    this.battleMusicMode = this.resolveBattleMusicMode(this.battleHealth);
    if (!this.unlocked || !this.settings.musicEnabled) return false;
    this.stopSynthMusic();
    return this.syncMusicPlayback({ forceRestart: true });
  }

  updateMusic(scene = this.musicScene, tension = this.musicTension, faction = this.musicFaction, battleHealth = this.battleHealth, view = this.musicView) {
    const changedScene = scene !== this.musicScene;
    const changedView = view !== this.musicView;
    const previousMode = this.battleMusicMode;
    this.musicScene = scene;
    this.musicTension = Math.max(0, Math.min(1, Number(tension) || 0));
    this.musicFaction = faction || 'neutral';
    this.musicView = view || this.musicView || 'home';
    this.battleHealth = { ...this.battleHealth, ...(battleHealth || {}) };
    this.battleMusicMode = this.resolveBattleMusicMode(this.battleHealth);
    const changedMode = previousMode !== this.battleMusicMode;
    if (changedMode) this.runtimeSpecialTrackId = null;
    if (!this.unlocked || !this.settings.musicEnabled) return;
    this.stopSynthMusic();
    if (this.customMusicPreview && this.customMusicTrack && !this.customMusicTrack.paused) {
      this.updateCustomMusicVolume();
      return;
    }
    const desiredCustomSlot = this.resolveCustomMusicSlot(this.musicScene, this.battleMusicMode, this.musicView);
    const customChanged = desiredCustomSlot !== this.customMusicSlotId;
    if (changedScene || changedView || changedMode || customChanged) {
      // 장면 이름이 아니라 최종 음악 파일을 기준으로 교체한다. 같은 파일이면 재생 위치를 유지한다.
      this.syncMusicPlayback({ forceRestart: false });
      return;
    }
    if (desiredCustomSlot) {
      this.updateCustomMusicVolume();
      if (!this.customMusicTrack || this.customMusicTrack.paused) this.playCustomMusic(desiredCustomSlot, { forceRestart: true });
      return;
    }
    if (scene === 'battle') {
      if (this.selectedBattleTrack().silent) { this.resetBattleTrack(); return; }
      this.updateBattleTrackVolume();
      if (!this.battleLoopWaiting && (!this.battleTrack || this.battleTrack.paused)) this.playBattleTrack({ fadeIn: true });
      return;
    }
    this.pauseBattleTrack(changedScene || changedView);
  }

  startSynthMusic() {
    // v0.74.0: 초기 전자 합성 배경 음악은 완전히 폐기했다.
    return false;
  }

  stopSynthMusic() {
    if (this.musicTimer && typeof globalThis.clearInterval === 'function') globalThis.clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  stopMusic() {
    this.stopSynthMusic();
    this.pauseBattleTrack(true);
    this.stopCustomMusic();
    return true;
  }
}
