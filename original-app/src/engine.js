import { deepClone, inferDeckFaction, resolveDeckHero, validateData, validateDeck } from './storage.js';
import {
  SeededRng,
  ENGINE_RULES_VERSION,
  createReplayRulesSnapshot,
  createReplayStatePatch,
  applyReplayStatePatch,
  dataFingerprint,
  generateSeed,
  hashValue,
  normalizeSeed,
  replayDataFromRulesSnapshot,
} from './replay.js';
import { attackImpactTier, damageImpactTier } from './combatPresentation.js';
import { ACTION_PROTOCOL_VERSION, createActionRequest } from './actionProtocol.js';
import {
  SINGLE_CHOICE_SELECTORS,
  RANDOM_SINGLE_SELECTORS,
  effectRequiresAvailableTarget,
} from './schema.js';
import {
  chooseAutomatedTarget,
  chooseAttackTarget,
  chooseAutomatedAction,
  chooseAutomatedAttackTarget,
  chooseHellfireTurnAction,
  rankedHellfireTurnActions,
  scoreHellfireState,
  observePublicCard,
  hasImmediateLethal,
  chooseStrategicMulligan,
  strategyProfileFor,
} from './ai.js';
import {
  STATUS_DEFINITIONS,
  normalizeStatusStore,
  getStatusState,
  getStatusStacks,
  applyStatusState,
  consumeStatusState,
  extendStatusState,
  setStatusStacksState,
  removeStatusState,
  hasNegativeStatus,
  removeNegativeStatusStates,
  tickStatusDuration,
} from './status.js';

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const AREA_UNIT_DAMAGE_SELECTORS = new Set(['allFriendlyUnits', 'allOtherFriendlyUnits', 'allEnemyUnits', 'allConnectedFriendlyUnits']);
const ABSORBABLE_COMBAT_TAGS = new Set(['taunt', 'shield', 'stealth', 'charge', 'rush', 'lifesteal']);

export class GameEngine {
  constructor(data, deckA, deckB, hooks = {}) {
    const {
      seed = generateSeed(),
      recordActions = true,
      replayMode = false,
      testMode = false,
      aiDifficulty = 'hard',
      startingPlayer = 0,
      ...uiHooks
    } = hooks;
    validateData(data);
    this.engineRulesVersion = Number(data.engineRulesVersion || ENGINE_RULES_VERSION);
    this.data = deepClone(data);
    this.cards = new Map(this.data.cards.map(card => [card.id, card]));
    this.seed = normalizeSeed(seed);
    this.rng = new SeededRng(this.seed);
    this.instanceSequence = 0;
    this.recordActions = recordActions !== false;
    this.replayMode = replayMode === true;
    this.testMode = testMode === true;
    this.aiDifficulty = ['easy', 'normal', 'hard', 'hellfire'].includes(aiDifficulty) ? aiDifficulty : 'hard';
    this.startingPlayer = Number(startingPlayer) === 1 ? 1 : 0;
    this.actionLog = [];
    this.replaySnapshotInterval = 5;
    this.replaySnapshots = [];
    this.currentRecordedAction = null;
    this.replayTargetIds = null;
    this.replayTargetCursor = 0;
    this.deckSnapshots = [deepClone(deckA), deepClone(deckB)];
    this.hooks = {
      requestTarget: async candidates => candidates[0],
      requestAction: null,
      onActionState: () => {},
      onChange: () => {},
      present: async () => {},
      analytics: () => {},
      ...uiHooks,
    };
    this.actionProtocolVersion = ACTION_PROTOCOL_VERSION;
    this.actionRequestSequence = 0;
    this.pendingActionRequest = null;
    this.actionInProgress = false;
    this.resolvingForcedHandPlays = false;
    this.eventQueue = [];
    this.processingEvents = false;
    this.processedEvents = 0;
    this.maxEventsPerAction = this.data.settings.maxEventsPerAction || 500;
    this.presentationQueue = [];
    this.effectResolutionSequence = 0;
    this.damageAttribution = new Map();
    this.pendingHeroDefeats = [null, null];
    this.state = {
      players: [this.createPlayer(deckA, 0), this.createPlayer(deckB, 1)],
      active: this.startingPlayer,
      startingPlayer: this.startingPlayer,
      turn: 0,
      selectedAttacker: null,
      actionLocked: false,
      log: [],
      winner: null,
      result: null,
      phase: 'setup',
      mulligan: {
        resolved: [false, false],
        replaced: [0, 0],
        ...(this.engineRulesVersion >= 31 ? { projectOfferIds: [null, null] } : {}),
      },
      secondPlayerBonus: {
        mode: this.data.settings.secondPlayerBonus || 'none',
        owner: 1 - this.startingPlayer,
        applied: false,
        heroPowerDiscountAvailable: false,
        maxManaBoostPending: false,
        manaGrowthSkipPending: false,
        tokenInstanceId: null,
      },
      started: false,
      lastDamageEvent: null,
      match: {
        seed: this.seed,
        rngCalls: this.rng.calls,
        actionCount: 0,
        replayMode: this.replayMode,
        startingPlayer: this.startingPlayer,
      },
    };
    this.initialStateHash = this.stateHash();
    this.captureReplaySnapshot(0);
    this.initialRecordedFrame = this.createRecordedReplayFrame(0, null);
  }

  nextId(prefix) {
    this.instanceSequence += 1;
    return `${prefix}-${this.seed.toString(36)}-${this.instanceSequence.toString(36)}`;
  }

  nextRandom() {
    const value = this.rng.next();
    if (this.state?.match) this.state.match.rngCalls = this.rng.calls;
    return value;
  }

  randomInt(maxExclusive) {
    const value = this.rng.int(maxExclusive);
    if (this.state?.match) this.state.match.rngCalls = this.rng.calls;
    return value;
  }

  replayStateSnapshot() {
    const players = this.state.players.map(player => ({
      index: player.index,
      deckId: player.deckId,
      hero: { health: player.hero.health, powerUsed: player.hero.powerUsed, statuses: player.hero.statuses },
      deck: player.deck,
      hand: player.hand,
      board: player.board,
      ...(this.engineRulesVersion >= 3 ? { project: player.project } : {}),
      graveyard: player.graveyard,
      exile: player.exile,
      mana: player.mana,
      maxMana: player.maxMana,
      fatigue: player.fatigue,
      stats: player.stats,
    }));
    const secondPlayerBonus = deepClone(this.state.secondPlayerBonus);
    const startingPlayer = Number(this.state.startingPlayer) === 1 ? 1 : 0;
    // v0.59.0 이하 리플레이의 기본 선공(플레이어 0) 해시와 호환되도록
    // 기본 후공 소유자 1은 해시 전용 스냅샷에서 생략한다.
    if (startingPlayer === 0 && secondPlayerBonus?.owner === 1) delete secondPlayerBonus.owner;
    return {
      players,
      active: this.state.active,
      ...(startingPlayer === 1 ? { startingPlayer } : {}),
      turn: this.state.turn,
      winner: this.state.winner,
      result: this.state.result,
      phase: this.state.phase,
      mulligan: this.state.mulligan,
      secondPlayerBonus,
      started: this.state.started,
      rng: this.rng.snapshot(),
      instanceSequence: this.instanceSequence,
    };
  }

  stateHash() {
    // v29 이하는 actionStateSnapshot 이름 충돌로 생성된 기존 해시를 그대로 재현한다.
    // v30부터는 실제 전장·손패·난수 상태 전체를 검증한다.
    return hashValue(this.engineRulesVersion >= 30 ? this.replayStateSnapshot() : this.actionStateSnapshot());
  }

  createReplaySnapshot(actionIndex = this.actionLog.length) {
    return {
      actionIndex,
      stateHash: this.stateHash(),
      rngCalls: this.rng.calls,
      instanceSequence: this.instanceSequence,
      rng: this.rng.snapshot(),
      state: deepClone(this.state),
    };
  }

  refreshReplayInitialFrame() {
    if (this.actionLog.length) return false;
    this.initialStateHash = this.stateHash();
    this.initialRecordedFrame = this.createRecordedReplayFrame(0, null);
    this.captureReplaySnapshot(0, { force: true });
    return true;
  }

  recordedReplayFrameHash(frame) {
    return hashValue({
      actionIndex: frame.actionIndex,
      event: frame.event || null,
      instanceSequence: frame.instanceSequence,
      rng: frame.rng,
      state: frame.state,
    });
  }

  createRecordedReplayFrame(actionIndex = this.actionLog.length, event = null) {
    const state = deepClone(this.state);
    // 리플레이는 조작 가능한 실제 대전이 아니므로 일시적인 입력 잠금은 저장하지 않는다.
    state.actionLocked = false;
    const frame = {
      actionIndex,
      event: event ? deepClone(event) : null,
      instanceSequence: this.instanceSequence,
      rng: this.rng.snapshot(),
      state,
    };
    frame.frameHash = this.recordedReplayFrameHash(frame);
    return frame;
  }

  recordReplayPresentation(event) {
    if (!this.recordActions || !this.currentRecordedAction || !event) return null;
    const frame = this.createRecordedReplayFrame(this.currentRecordedAction.sequence, event);
    this.currentRecordedAction.resultFrames.push(frame);
    return frame;
  }

  restoreRecordedReplayFrame(frame) {
    if (!frame || !Number.isInteger(frame.actionIndex) || frame.actionIndex < 0
      || !Number.isInteger(frame.instanceSequence) || frame.instanceSequence < 0
      || !frame.state || !frame.rng || typeof frame.frameHash !== 'string') {
      throw new Error('리플레이 프레임의 형식이 올바르지 않습니다.');
    }
    if (this.recordedReplayFrameHash(frame) !== frame.frameHash) {
      throw new Error(`리플레이 프레임 ${frame.actionIndex}이 손상되었거나 변조되었습니다.`);
    }
    this.recordedReplaySourceState = deepClone(frame.state);
    this.state = deepClone(frame.state);
    if (this.state.startingPlayer === undefined) this.state.startingPlayer = this.startingPlayer;
    if (this.state.secondPlayerBonus && this.state.secondPlayerBonus.owner === undefined) {
      this.state.secondPlayerBonus.owner = 1 - this.startingPlayer;
    }
    this.state.actionLocked = false;
    if (this.state.match) {
      this.state.match.replayMode = true;
      this.state.match.actionCount = frame.actionIndex;
    }
    this.instanceSequence = frame.instanceSequence;
    this.rng.restore(frame.rng);
    this.eventQueue = [];
    this.processingEvents = false;
    this.processedEvents = 0;
    this.presentationQueue = [];
    this.currentRecordedAction = null;
    this.replayTargetIds = null;
    this.replayTargetCursor = 0;
    return this;
  }

  static isRecordedResultReplay(replay) {
    return replay?.replayVersion >= 4 && replay?.playbackMode === 'recorded-results';
  }

  static validateRecordedResultReplay(replay) {
    if (!GameEngine.isRecordedResultReplay(replay)) return true;
    if (!replay.initialFrame || !Array.isArray(replay.actions)) throw new Error('리플레이의 상태 기록이 없습니다.');
    if (replay.timelineEncoding !== 'json-patch-v1') throw new Error('지원하지 않는 결과 타임라인 압축 형식입니다.');
    if (replay.actions.length > 2000) throw new Error('리플레이 행동 수가 허용 범위를 초과합니다.');
    const totalFrames = replay.actions.reduce((sum, action) => sum + (Array.isArray(action?.resultFrames) ? action.resultFrames.length : 0) + 1, 1);
    if (totalFrames > 20000) throw new Error('리플레이 상태 프레임 수가 허용 범위를 초과합니다.');
    const measuredBytes = new TextEncoder().encode(JSON.stringify(replay)).length;
    if (measuredBytes > 64 * 1024 * 1024) throw new Error('리플레이 파일이 64MB 제한을 초과합니다.');
    const frameHash = frame => hashValue({
      actionIndex: frame?.actionIndex,
      event: frame?.event || null,
      instanceSequence: frame?.instanceSequence,
      rng: frame?.rng,
      state: frame?.state,
    });
    const validateFullFrame = (frame, expectedActionIndex, label) => {
      if (!frame || frame.actionIndex !== expectedActionIndex || !frame.state || !frame.rng
        || !Number.isInteger(frame.instanceSequence) || typeof frame.frameHash !== 'string') {
        throw new Error(`${label}의 구조가 올바르지 않습니다.`);
      }
      if (frameHash(frame) !== frame.frameHash) throw new Error(`${label}이 손상되었거나 변조되었습니다.`);
    };
    validateFullFrame(replay.initialFrame, 0, '리플레이 시작 프레임');
    let previousState = deepClone(replay.initialFrame.state);
    replay.actions.forEach((action, index) => {
      if (action?.sequence !== index + 1 || !Array.isArray(action.resultFrames) || !action.finalFrame) {
        throw new Error(`리플레이 행동 ${index + 1}의 결과 기록이 올바르지 않습니다.`);
      }
      action.resultFrames.forEach((compactFrame, frameIndex) => {
        if (!compactFrame || compactFrame.actionIndex !== index + 1 || !Array.isArray(compactFrame.statePatch)
          || !compactFrame.rng || !Number.isInteger(compactFrame.instanceSequence) || typeof compactFrame.frameHash !== 'string') {
          throw new Error(`리플레이 행동 ${index + 1} 프레임 ${frameIndex + 1}의 구조가 올바르지 않습니다.`);
        }
        const state = applyReplayStatePatch(previousState, compactFrame.statePatch);
        const fullFrame = { ...compactFrame, state };
        delete fullFrame.statePatch;
        if (frameHash(fullFrame) !== compactFrame.frameHash) throw new Error(`리플레이 행동 ${index + 1} 프레임 ${frameIndex + 1}이 손상되었습니다.`);
        previousState = state;
      });
      validateFullFrame(action.finalFrame, index + 1, `리플레이 행동 ${index + 1} 최종 프레임`);
      if (action.resultStateHash !== action.finalFrame.frameHash) throw new Error(`리플레이 행동 ${index + 1}의 최종 상태 지문이 일치하지 않습니다.`);
      previousState = deepClone(action.finalFrame.state);
    });
    const fingerprint = hashValue({
      initialFrame: replay.initialFrame,
      actions: replay.actions.map(action => ({ sequence: action.sequence, type: action.type, payload: action.payload, targets: action.targets, resultFrames: action.resultFrames, finalFrame: action.finalFrame })),
      result: replay.result || null,
    });
    if (!replay.timelineFingerprint || replay.timelineFingerprint !== fingerprint) {
      throw new Error('리플레이 결과 타임라인이 손상되었거나 변조되었습니다.');
    }
    return true;
  }

  captureReplaySnapshot(actionIndex = this.actionLog.length, { force = false } = {}) {
    if (!force && actionIndex !== 0 && actionIndex % this.replaySnapshotInterval !== 0) return null;
    const snapshot = this.createReplaySnapshot(actionIndex);
    const existingIndex = this.replaySnapshots.findIndex(item => item.actionIndex === actionIndex);
    if (existingIndex >= 0) this.replaySnapshots[existingIndex] = snapshot;
    else this.replaySnapshots.push(snapshot);
    this.replaySnapshots.sort((a, b) => a.actionIndex - b.actionIndex);
    return snapshot;
  }

  restoreReplaySnapshot(snapshot) {
    if (!snapshot || !Number.isInteger(snapshot.actionIndex) || snapshot.actionIndex < 0
      || !Number.isInteger(snapshot.instanceSequence) || snapshot.instanceSequence < 0
      || !snapshot.state || !snapshot.rng) {
      throw new Error('리플레이 상태 스냅샷 형식이 올바르지 않습니다.');
    }
    this.state = deepClone(snapshot.state);
    if (this.state.startingPlayer === undefined) this.state.startingPlayer = this.startingPlayer;
    if (this.state.secondPlayerBonus && this.state.secondPlayerBonus.owner === undefined) {
      this.state.secondPlayerBonus.owner = 1 - this.startingPlayer;
    }
    this.state.actionLocked = false;
    if (this.state.match) {
      this.state.match.replayMode = true;
      this.state.match.actionCount = snapshot.actionIndex;
    }
    this.instanceSequence = snapshot.instanceSequence;
    this.rng.restore(snapshot.rng);
    this.eventQueue = [];
    this.processingEvents = false;
    this.processedEvents = 0;
    this.presentationQueue = [];
    this.currentRecordedAction = null;
    this.replayTargetIds = null;
    this.replayTargetCursor = 0;
    if (snapshot.stateHash && this.stateHash() !== snapshot.stateHash) {
      throw new Error(`리플레이 스냅샷 ${snapshot.actionIndex}의 상태 해시가 올바르지 않습니다.`);
    }
    return this;
  }

  replaySnapshotBefore(replay, actionIndex) {
    const snapshots = Array.isArray(replay?.snapshots) ? replay.snapshots : [];
    return snapshots
      .filter(snapshot => Number.isInteger(snapshot.actionIndex) && snapshot.actionIndex <= actionIndex)
      .sort((a, b) => b.actionIndex - a.actionIndex)[0]
      || this.replaySnapshots.find(snapshot => snapshot.actionIndex === 0)
      || null;
  }

  async recordAction(type, payload, executor) {
    if (!this.recordActions || this.currentRecordedAction) return executor();
    const action = {
      sequence: this.actionLog.length + 1,
      type,
      payload: deepClone(payload || {}),
      targets: [],
      resultFrames: [],
      rngBefore: this.rng.calls,
    };
    this.currentRecordedAction = action;
    try {
      const result = await executor();
      if (result !== false) {
        action.rngAfter = this.rng.calls;
        if (this.state?.match) this.state.match.actionCount = action.sequence;
        action.stateHash = this.stateHash();
        const finalFrame = this.createRecordedReplayFrame(action.sequence, null);
        if (action.resultFrames.at(-1)?.frameHash !== finalFrame.frameHash) action.resultFrames.push(finalFrame);
        action.resultStateHash = action.resultFrames.at(-1).frameHash;
        this.actionLog.push(action);
        this.captureReplaySnapshot(this.actionLog.length);
      }
      return result;
    } finally {
      this.currentRecordedAction = null;
      if (!this.pendingActionRequest) this.hooks.onActionState?.({ stage: 'action-complete', request: null });
    }
  }

  exportReplay() {
    let previousState = deepClone(this.initialRecordedFrame.state);
    const actions = this.actionLog.map(action => {
      const { resultFrames: fullFrames = [], ...baseAction } = deepClone(action);
      const finalFrame = deepClone(fullFrames.at(-1) || this.createRecordedReplayFrame(action.sequence, null));
      const resultFrames = [];
      for (const frame of fullFrames) {
        if (!frame.event) continue;
        resultFrames.push({
          actionIndex: frame.actionIndex,
          event: deepClone(frame.event),
          instanceSequence: frame.instanceSequence,
          rng: deepClone(frame.rng),
          statePatch: createReplayStatePatch(previousState, frame.state),
          frameHash: frame.frameHash,
        });
        previousState = deepClone(frame.state);
      }
      previousState = deepClone(finalFrame.state);
      return { ...baseAction, resultFrames, finalFrame, resultStateHash: finalFrame.frameHash };
    });
    const replay = {
      format: 'magia-tcg-replay',
      replayVersion: 4,
      playbackMode: 'recorded-results',
      timelineEncoding: 'json-patch-v1',
      projectVersion: '0.86.8',
      aiDifficulty: this.aiDifficulty,
      startingPlayer: this.state.startingPlayer,
      dataVersion: this.data.version,
      sourceDataFingerprint: dataFingerprint(this.data),
      dataFingerprint: dataFingerprint(this.data),
      rulesSnapshot: createReplayRulesSnapshot(this.data, this.deckSnapshots),
      seed: this.seed,
      decks: deepClone(this.deckSnapshots),
      initialStateHash: this.initialStateHash,
      initialFrame: deepClone(this.initialRecordedFrame),
      actions,
      finalStateHash: this.stateHash(),
      result: deepClone(this.state.result),
    };
    replay.timelineFingerprint = hashValue({
      initialFrame: replay.initialFrame,
      actions: actions.map(action => ({ sequence: action.sequence, type: action.type, payload: action.payload, targets: action.targets, resultFrames: action.resultFrames, finalFrame: action.finalFrame })),
      result: replay.result || null,
    });
    return replay;
  }

  static fromReplay(data, replay, hooks = {}) {
    if (!replay || replay.format !== 'magia-tcg-replay' || ![1, 2, 3, 4].includes(replay.replayVersion)) throw new Error('지원하지 않는 리플레이 형식입니다.');
    if (!Array.isArray(replay.decks) || replay.decks.length !== 2) throw new Error('리플레이 덱 정보가 올바르지 않습니다.');
    const recordedResults = GameEngine.isRecordedResultReplay(replay);
    if (recordedResults) GameEngine.validateRecordedResultReplay(replay);
    let replayData;
    if (replay.replayVersion >= 3) {
      replayData = replayDataFromRulesSnapshot(replay, data, { allowUnsupportedEngineRules: recordedResults });
    } else {
      if (!data || dataFingerprint(data) !== replay.dataFingerprint) throw new Error('현재 카드 데이터가 리플레이 기록과 일치하지 않습니다.');
      replayData = data;
    }
    const replayDecks = replay.replayVersion >= 3 && Array.isArray(replayData.decks) ? replayData.decks : replay.decks;
    const engine = new GameEngine(replayData, replayDecks[0], replayDecks[1], {
      ...hooks,
      seed: replay.seed,
      recordActions: false,
      replayMode: true,
      aiDifficulty: replay.aiDifficulty || 'hard',
      startingPlayer: Number(replay.startingPlayer) === 1 ? 1 : 0,
    });
    if (recordedResults) engine.restoreRecordedReplayFrame(replay.initialFrame);
    return engine;
  }

  async playReplayAction(replay, index, { verify = true } = {}) {
    if (GameEngine.isRecordedResultReplay(replay)) return this.playRecordedReplayAction(replay, index, { verify });
    const action = replay?.actions?.[index];
    if (!action) throw new Error(`리플레이 행동 ${index + 1}을 찾을 수 없습니다.`);
    if (action.sequence !== index + 1) throw new Error(`리플레이 행동 순서가 올바르지 않습니다: ${action.sequence}`);
    if (Number.isInteger(action.rngBefore)) {
      const rngGap = action.rngBefore - this.rng.calls;
      if (rngGap < 0) throw new Error(`리플레이 행동 ${action.sequence} 전 난수 상태가 기록보다 앞서 있습니다.`);
      if (rngGap > 10000) throw new Error(`리플레이 행동 ${action.sequence} 전 난수 보정량이 허용 범위를 초과합니다.`);
      // AI가 행동·공격 대상을 고르는 과정의 RNG는 행동 기록 바깥에서 소비된다.
      // 리플레이는 선택 결과를 이미 알고 있으므로 기록된 호출 지점까지 같은 RNG를 전진시킨다.
      for (let call = 0; call < rngGap; call += 1) this.nextRandom();
    }
    this.replayTargetIds = (action.targets || []).map(target => target.id);
    this.replayTargetCursor = 0;
    let result;
    try {
      result = await this.executeReplayAction(action);
    } finally {
      this.replayTargetIds = null;
      this.replayTargetCursor = 0;
    }
    if (result === false) throw new Error(`리플레이 행동 ${action.sequence}(${action.type})을 실행할 수 없습니다.`);
    if (Number.isInteger(action.rngAfter) && this.rng.calls !== action.rngAfter) throw new Error(`리플레이 행동 ${action.sequence} 후 난수 상태가 기록과 다릅니다.`);
    if (verify && action.stateHash && this.stateHash() !== action.stateHash) {
      throw new Error(`리플레이 행동 ${action.sequence} 이후 상태가 기록과 다릅니다.`);
    }
    return true;
  }

  async playRecordedReplayAction(replay, index, { verify = true } = {}) {
    const action = replay?.actions?.[index];
    if (!action || action.sequence !== index + 1 || !Array.isArray(action.resultFrames) || !action.finalFrame) {
      throw new Error(`리플레이 행동 ${index + 1}의 결과 기록을 찾을 수 없습니다.`);
    }
    for (const compactFrame of action.resultFrames) {
      const state = applyReplayStatePatch(this.recordedReplaySourceState || this.state, compactFrame.statePatch);
      const frame = { ...compactFrame, state };
      delete frame.statePatch;
      this.restoreRecordedReplayFrame(frame);
      if (frame.event) await this.hooks.present(deepClone(frame.event));
    }
    this.restoreRecordedReplayFrame(action.finalFrame);
    if (verify && action.resultStateHash !== action.finalFrame.frameHash) {
      throw new Error(`리플레이 행동 ${index + 1}의 최종 결과가 기록과 일치하지 않습니다.`);
    }
    return true;
  }

  verifyReplayFinal(replay) {
    if (GameEngine.isRecordedResultReplay(replay)) {
      const finalFrame = replay.actions?.at(-1)?.finalFrame || replay.initialFrame;
      if (!finalFrame || this.recordedReplayFrameHash(finalFrame) !== finalFrame.frameHash) throw new Error('리플레이 최종 결과 기록이 손상되었습니다.');
      return true;
    }
    if (replay.finalStateHash && this.stateHash() !== replay.finalStateHash) throw new Error('리플레이 최종 상태가 기록과 다릅니다.');
    return true;
  }

  async playReplay(replay, { verifyEachAction = true, onAction = null } = {}) {
    if (GameEngine.isRecordedResultReplay(replay)) this.restoreRecordedReplayFrame(replay.initialFrame);
    else if (replay.initialStateHash && this.stateHash() !== replay.initialStateHash) throw new Error('리플레이 시작 상태가 기록과 다릅니다.');
    for (let index = 0; index < (replay.actions || []).length; index++) {
      await this.playReplayAction(replay, index, { verify: verifyEachAction });
      if (onAction) await onAction(index + 1, replay.actions[index], this);
    }
    this.verifyReplayFinal(replay);
    return this;
  }

  async seekReplay(replay, actionIndex, { verifyEachAction = true, onAction = null } = {}) {
    const target = clamp(Number(actionIndex) || 0, 0, replay?.actions?.length || 0);
    if (GameEngine.isRecordedResultReplay(replay)) {
      const frame = target === 0 ? replay.initialFrame : replay.actions?.[target - 1]?.finalFrame;
      if (!frame) throw new Error(`리플레이 행동 ${target}의 최종 상태를 찾을 수 없습니다.`);
      this.restoreRecordedReplayFrame(frame);
      if (onAction && target > 0) await onAction(target, replay.actions[target - 1], this);
      if (target === replay.actions.length) this.verifyReplayFinal(replay);
      return this;
    }
    const snapshot = this.replaySnapshotBefore(replay, target);
    let cursor = 0;
    if (snapshot) {
      try {
        this.restoreReplaySnapshot(snapshot);
        cursor = snapshot.actionIndex;
      } catch (error) {
        // 손상되었거나 다른 표현의 시드를 가진 탐색 스냅샷은 버리고 처음부터 재생한다.
        // 행동별 RNG 호출 수와 상태 해시는 이후에도 그대로 검증된다.
        const baseline = this.replaySnapshots.find(candidate => candidate.actionIndex === 0);
        if (!baseline) throw error;
        this.restoreReplaySnapshot(baseline);
        cursor = 0;
      }
    } else {
      if (replay.initialStateHash && this.stateHash() !== replay.initialStateHash) throw new Error('리플레이 시작 상태가 기록과 다릅니다.');
    }
    for (let index = cursor; index < target; index++) {
      await this.playReplayAction(replay, index, { verify: verifyEachAction });
      if (onAction) await onAction(index + 1, replay.actions[index], this);
    }
    if (target === replay.actions.length) this.verifyReplayFinal(replay);
    return this;
  }

  async executeReplayAction(action) {
    const payload = action.payload || {};
    switch (action.type) {
      case 'start': return this.start(payload);
      case 'mulligan': return this.resolveMulligan(payload.playerIndex, payload.instanceIds || []);
      case 'playCard': {
        const index = this.player(payload.playerIndex).hand.findIndex(entry => entry.instanceId === payload.instanceId);
        return this.playCard(payload.playerIndex, index, payload.automated === true, { summonSlot: payload.summonSlot });
      }
      case 'heroPower': return this.useHeroPower(payload.playerIndex, payload.automated === true, { summonSlot: payload.summonSlot });
      case 'attack': {
        if (!this.selectAttacker(payload.playerIndex, payload.attackerId)) return false;
        const attacker = this.findBoardUnit(payload.attackerId);
        const target = attacker ? this.legalAttackTargets(attacker).find(candidate => candidate.id === payload.targetId) : null;
        return target ? this.attack(payload.playerIndex, target) : false;
      }
      case 'endTurn': return this.state.active === payload.playerIndex ? this.endTurn({ reason: payload.reason || 'manual' }) : false;
      case 'surrender': return this.surrender(payload.playerIndex);
      default: throw new Error(`알 수 없는 리플레이 행동: ${action.type}`);
    }
  }

  createPlayer(deck, index) {
    const errors = validateDeck(deck, this.data);
    if (errors.length) throw new Error(`${deck.name}: ${errors.join(' ')}`);
    const heroDefinition = resolveDeckHero(deck, this.data);
    if (!heroDefinition) throw new Error(`${deck.name}: 선택된 영웅을 찾을 수 없습니다.`);
    const pile = [];
    for (const row of deck.cards) {
      for (let i = 0; i < row.count; i++) pile.push(this.makeZoneCard(row.cardId, index, undefined, 'deck'));
    }
    this.shuffle(pile);
    const stats = {
      cardsPlayed: 0,
      unitsPlayed: 0,
      spellsPlayed: 0,
      spellsThisTurn: 0,
      heroPowerUses: 0,
      unitsDestroyed: 0,
      cardsDrawn: 0,
      cardsCreated: 0,
      cardsExiled: 0,
      unitsSummoned: 0,
      unitsResurrected: 0,
      equipmentPlayed: 0,
      equipmentDestroyed: 0,
      linksCreated: 0,
      repairsPerformed: 0,
    };
    if (this.engineRulesVersion >= 3) Object.assign(stats, {
      attacksMade: 0,
      poisonApplied: 0,
      healingDone: 0,
      technologyProgressGained: 0,
      projectsStarted: 0,
      projectsCompleted: 0,
    });
    if (this.engineRulesVersion >= 5) stats.associationCardsPlayed = 0;
    if (this.engineRulesVersion >= 6) stats.attacksThisTurn = 0;
    if (this.engineRulesVersion >= 7) Object.assign(stats, { eternalFlamesCast: 0, eternalFlamesThisTurn: 0, cardsExiledByPlayer: 0 });
    if (this.engineRulesVersion >= 8) stats.solitaryAttacks = 0;
    if (this.engineRulesVersion >= 10) stats.spellManaSpent = 0;
    if (this.engineRulesVersion >= 19) stats.unitsSummonedByCard = {};
    if (this.engineRulesVersion >= 23) stats.clueRecordsThisTurn = 0;
    if (this.engineRulesVersion >= 39) stats.clueRecordsUsed = 0;
    if (this.engineRulesVersion >= 24) stats.heavyMachineArmorReserve = 0;
    if (this.engineRulesVersion >= 37) stats.engineerHeartFormation = 0;
    if (this.engineRulesVersion >= 42) stats.heroHealingDone = 0;
    return {
      index,
      name: index === 0 ? '플레이어' : '마탑 자동인형',
      deckId: deck.id,
      deckName: deck.name,
      faction: inferDeckFaction(deck),
      hero: { ...deepClone(heroDefinition), health: heroDefinition.maxHealth, powerUsed: false, statuses: {} },
      deck: pile,
      hand: [],
      board: Array(this.data.settings.boardSlots).fill(null),
      project: null,
      graveyard: [],
      exile: [],
      mana: 0,
      maxMana: 0,
      fatigue: 0,
      effectUsage: {},
      opponentHandRevealed: false,
      stats,
    };
  }

  projectDefinition(playerIndex) {
    const entry = this.player(playerIndex)?.project;
    if (!entry) return null;
    const card = this.card(entry.cardId);
    return card?.type === 'project' ? card.project || null : null;
  }

  projectProgressValue(playerIndex, definition = this.projectDefinition(playerIndex)) {
    const p = this.player(playerIndex);
    if (!p || !definition) return 0;
    if (this.engineRulesVersion >= 37 && definition.engineerHeartProject === true) {
      const entry = p.project;
      const count = Array.isArray(entry?.engineerHeartMembers) ? entry.engineerHeartMembers.length : 0;
      const technology = this.statusStacks(p.hero.statuses, 'technologyProgress');
      const goal = Math.max(1, Number(definition.goal) || 1);
      return technology >= 3 ? count : Math.min(count, Math.max(0, goal - 1));
    }
    if (this.engineRulesVersion >= 19 && definition.stat === 'unitsSummoned' && definition.cardId) {
      return Number(p.stats?.unitsSummonedByCard?.[definition.cardId]) || 0;
    }
    return Number(p.stats?.[definition.stat]) || 0;
  }

  projectBoardUnitLimit(playerIndex, pendingProjectCard = null) {
    const active = this.projectDefinition(playerIndex);
    const pending = pendingProjectCard?.type === 'project' ? pendingProjectCard.project || null : null;
    const limits = [active?.boardUnitLimit, pending?.boardUnitLimit]
      .filter(value => Number.isInteger(value) && value >= 0);
    if (!limits.length) return this.player(playerIndex)?.board?.length || 0;
    return Math.min(this.player(playerIndex)?.board?.length || 0, ...limits);
  }

  boardUnitCount(playerIndex) {
    return this.player(playerIndex)?.board?.filter(Boolean).length || 0;
  }

  boardSummonCapacity(playerIndex, pendingProjectCard = null, reserved = 0) {
    const p = this.player(playerIndex);
    if (!p) return 0;
    const freeSlots = p.board.filter(slot => slot === null).length;
    const limitSpace = Math.max(0, this.projectBoardUnitLimit(playerIndex, pendingProjectCard) - this.boardUnitCount(playerIndex) - Math.max(0, reserved));
    return Math.min(freeSlots, limitSpace);
  }

  recordUnitSummoned(playerIndex, cardId, { refresh = true } = {}) {
    const p = this.player(playerIndex);
    if (!p?.stats) return 0;
    p.stats.unitsSummoned = (Number(p.stats.unitsSummoned) || 0) + 1;
    if (this.engineRulesVersion >= 19) {
      p.stats.unitsSummonedByCard ||= {};
      p.stats.unitsSummonedByCard[cardId] = (Number(p.stats.unitsSummonedByCard[cardId]) || 0) + 1;
    }
    if (refresh) this.refreshProjectProgress(playerIndex);
    return p.stats.unitsSummoned;
  }

  addGameStat(playerIndex, stat, amount = 1) {
    if (!Number.isInteger(playerIndex) || !stat || !Number.isFinite(amount) || amount === 0) return 0;
    const p = this.player(playerIndex);
    if (!p?.stats) return 0;
    const v3Only = new Set(['attacksMade', 'poisonApplied', 'healingDone', 'technologyProgressGained', 'projectsStarted', 'projectsCompleted']);
    if (this.engineRulesVersion < 3 && v3Only.has(stat)) return Number(p.stats[stat]) || 0;
    if (this.engineRulesVersion < 6 && stat === 'attacksThisTurn') return Number(p.stats[stat]) || 0;
    if (this.engineRulesVersion < 7 && ['eternalFlamesCast', 'eternalFlamesThisTurn', 'cardsExiledByPlayer'].includes(stat)) return Number(p.stats[stat]) || 0;
    if (this.engineRulesVersion < 8 && stat === 'solitaryAttacks') return Number(p.stats[stat]) || 0;
    if (this.engineRulesVersion < 10 && stat === 'spellManaSpent') return Number(p.stats[stat]) || 0;
    if (this.engineRulesVersion < 23 && stat === 'clueRecordsThisTurn') return Number(p.stats[stat]) || 0;
    if (this.engineRulesVersion < 39 && stat === 'clueRecordsUsed') return Number(p.stats[stat]) || 0;
    if (this.engineRulesVersion < 42 && stat === 'heroHealingDone') return Number(p.stats[stat]) || 0;
    p.stats[stat] = (Number(p.stats[stat]) || 0) + amount;
    this.refreshProjectProgress(playerIndex);
    return p.stats[stat];
  }

  refreshProjectProgress(playerIndex) {
    if (this.engineRulesVersion < 3) return false;
    const p = this.player(playerIndex);
    const entry = p?.project;
    const definition = this.projectDefinition(playerIndex);
    if (!entry || !definition || entry.completed) return false;
    const goal = Math.max(1, Number(definition.goal) || 1);
    const current = this.projectProgressValue(playerIndex, definition);
    const baseline = Number(entry.baseline) || 0;
    const next = clamp(current - baseline, 0, goal);
    if (entry.progress !== next) {
      entry.progress = next;
      this.queuePresentation('projectProgress', {
        owner: playerIndex,
        cardId: entry.cardId,
        sourceId: entry.instanceId,
        progress: next,
        goal,
      });
    }
    if (next < goal) return false;
    entry.completed = true;
    if (this.engineRulesVersion >= 4) entry.completedTurn = this.state.turn;
    p.stats.projectsCompleted = (Number(p.stats.projectsCompleted) || 0) + 1;
    const card = this.card(entry.cardId);
    this.log(`${p.name}의 프로젝트 「${card.name}」이(가) 완료되었습니다.`);
    this.queuePresentation('projectComplete', {
      owner: playerIndex,
      cardId: entry.cardId,
      sourceId: entry.instanceId,
      progress: goal,
      goal,
    });
    this.enqueueTrigger(entry, 'onProjectComplete');
    return true;
  }

  shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = this.randomInt(i + 1);
      [array[i], array[j]] = [array[j], array[i]];
    }
  }

  async present(type, payload = {}) {
    const event = { type, ...payload };
    this.recordReplayPresentation(event);
    await this.hooks.present(event);
  }

  emitAnalytics(type, payload = {}) {
    try {
      this.hooks.analytics?.({ type, turn: this.state?.turn || 0, ...payload });
    } catch (error) {
      console.warn('카드 통계 이벤트 처리 실패:', error);
    }
  }

  sourceCardId(source) {
    if (!source) return null;
    if (typeof source.cardId === 'string') return source.cardId;
    if (typeof source.instanceId !== 'string') return null;
    const boardUnit = this.findBoardUnit(source.instanceId);
    if (boardUnit?.cardId) return boardUnit.cardId;
    const located = this.locateCardInstance(source.instanceId);
    if (located?.entry?.cardId) return located.entry.cardId;
    const equipped = this.locateEquipmentInstance(source.instanceId);
    return equipped?.entry?.cardId || null;
  }

  queuePresentation(type, payload = {}) {
    const event = { type, ...payload };
    this.recordReplayPresentation(event);
    this.presentationQueue.push(event);
  }

  async flushPresentation() {
    while (this.presentationQueue.length) {
      await this.hooks.present(this.presentationQueue.shift());
    }
  }

  async withAction(action) {
    if (this.actionInProgress) return false;
    this.actionInProgress = true;
    this.processedEvents = 0;
    this.state.actionLocked = true;
    this.changed();
    try {
      return await action();
    } finally {
      if (!this.isGameOver() && this.state.phase === 'playing') await this.resolveForcedHandPlays(this.state.active);
      await this.flushPresentation();
      this.actionInProgress = false;
      this.state.actionLocked = false;
      this.changed();
    }
  }

  async start({ manualMulligan = false } = {}) {
    if (this.state.started) return false;
    return this.recordAction('start', { manualMulligan }, () => this.withAction(async () => {
      this.state.started = true;
      this.state.phase = 'mulligan';
      this.drawOpeningHand(this.startingPlayer, 3, { initialOffer: true });
      this.drawOpeningHand(1 - this.startingPlayer, 4, { initialOffer: true });
      this.log('시작 패를 확인합니다.');
      await this.present('mulliganStart', { label: '시작 패 교체' });
      if (!manualMulligan) {
        await this.resolveMulliganInternal(0, []);
        await this.resolveMulliganInternal(1, []);
      }
      this.changed();
      return true;
    }));
  }

  drawOpeningHand(playerIndex, amount, { initialOffer = false } = {}) {
    const p = this.player(playerIndex);
    let remaining = Math.max(0, Number(amount) || 0);

    // v31부터 프로젝트가 있는 덱은 시작 패 한 칸에 프로젝트 1장을 우선 제시한다.
    // 프로젝트는 공짜로 착수되지 않으며 일반 손패 카드처럼 비용을 내야 한다.
    // 필요하지 않다면 다른 카드와 똑같이 멀리건으로 덱에 돌려보낼 수 있다.
    if (initialOffer && this.engineRulesVersion >= 31 && remaining > 0) {
      let projectIndex = -1;
      for (let index = p.deck.length - 1; index >= 0; index -= 1) {
        if (this.card(p.deck[index]?.cardId)?.type === 'project') {
          projectIndex = index;
          break;
        }
      }
      if (projectIndex >= 0) {
        const [rawProject] = p.deck.splice(projectIndex, 1);
        const projectEntry = this.normalizeZoneEntry(rawProject, playerIndex, 'deck');
        projectEntry.zone = 'hand';
        p.hand.push(projectEntry);
        this.state.mulligan.projectOfferIds[playerIndex] = projectEntry.instanceId;
        this.emitAnalytics('mulliganOffered', {
          playerIndex,
          cardId: projectEntry.cardId,
          instanceId: projectEntry.instanceId,
          guaranteedProject: true,
        });
        remaining -= 1;
      }
    }

    for (let i = 0; i < remaining && p.deck.length; i++) {
      const entry = this.normalizeZoneEntry(p.deck.pop(), playerIndex, 'deck');
      entry.zone = 'hand';
      p.hand.push(entry);
      if (initialOffer) {
        this.emitAnalytics('mulliganOffered', { playerIndex, cardId: entry.cardId, instanceId: entry.instanceId });
      } else {
        this.emitAnalytics('cardEnteredHand', { playerIndex, cardId: entry.cardId, instanceId: entry.instanceId, acquisition: 'mulliganReplacement' });
      }
    }
  }

  chooseAiMulligan(playerIndex = 1) {
    return chooseStrategicMulligan(this, playerIndex);
  }

  async resolveMulligan(playerIndex, instanceIds = []) {
    return this.recordAction('mulligan', { playerIndex, instanceIds: [...instanceIds] },
      () => this.withAction(() => this.resolveMulliganInternal(playerIndex, instanceIds)));
  }

  async resolveMulliganInternal(playerIndex, instanceIds = []) {
    if (this.state.phase !== 'mulligan' || this.state.mulligan.resolved[playerIndex]) return false;
    const p = this.player(playerIndex);
    const selected = new Set(instanceIds);
    const availableIds = new Set(p.hand.map(entry => entry.instanceId));
    if ([...selected].some(id => !availableIds.has(id))) return false;

    const offered = [...p.hand];
    for (const entry of offered) {
      this.emitAnalytics('mulliganDecision', {
        playerIndex,
        cardId: entry.cardId,
        instanceId: entry.instanceId,
        replaced: selected.has(entry.instanceId),
      });
    }
    const returned = [];
    p.hand = p.hand.filter(entry => {
      if (!selected.has(entry.instanceId)) return true;
      returned.push(entry);
      return false;
    });
    this.drawOpeningHand(playerIndex, returned.length);
    for (const entry of returned) {
      entry.zone = 'deck';
      p.deck.push(entry);
    }
    if (returned.length) this.shuffle(p.deck);
    if (this.engineRulesVersion >= 31 && selected.has(this.state.mulligan.projectOfferIds?.[playerIndex])) {
      this.state.mulligan.projectOfferIds[playerIndex] = null;
    }
    this.state.mulligan.resolved[playerIndex] = true;
    this.state.mulligan.replaced[playerIndex] = returned.length;
    this.log(`${p.name}이 시작 패 ${returned.length}장을 교체했습니다.`);
    await this.present('mulligan', { owner: playerIndex, count: returned.length, label: `${p.name} · ${returned.length}장 교체` });

    if (this.state.mulligan.resolved.every(Boolean)) {
      if (this.engineRulesVersion >= 31) this.state.mulligan.projectOfferIds = [null, null];
      await this.applySecondPlayerBonus();
      this.state.phase = 'playing';
      this.log('대전이 시작되었습니다.');
      await this.beginTurn(this.startingPlayer);
    }
    this.changed();
    return true;
  }

  secondPlayerBonusLabel(mode = this.state.secondPlayerBonus?.mode) {
    return ({
      none: '없음',
      manaToken: '마나 결정 1장',
      heroPowerDiscount: '첫 영웅 능력 비용 -1',
      maxManaAdjustment: '첫 턴 최대 마나 +1',
    })[mode] || mode || '없음';
  }

  async applySecondPlayerBonus() {
    const bonus = this.state.secondPlayerBonus;
    if (!bonus || bonus.applied) return false;
    bonus.applied = true;
    const bonusOwner = Number(bonus.owner) === 1 ? 1 : 0;
    const p = this.player(bonusOwner);
    if (bonus.mode === 'manaToken') {
      const card = this.card('system-second-mana');
      if (!card) throw new Error('후공 보상 카드 system-second-mana가 존재하지 않습니다.');
      const entry = this.makeZoneCard(card.id, bonusOwner, undefined, 'hand', { generatedBy: 'secondPlayerBonus' });
      p.hand.push(entry);
      bonus.tokenInstanceId = entry.instanceId;
      this.log(`${p.name}이 후공 보상으로 「${card.name}」을 받았습니다.`);
    } else if (bonus.mode === 'heroPowerDiscount') {
      bonus.heroPowerDiscountAvailable = true;
      this.log(`${p.name}의 첫 영웅 능력 비용이 1 감소합니다.`);
    } else if (bonus.mode === 'maxManaAdjustment') {
      bonus.maxManaBoostPending = true;
      this.log(`${p.name}은 첫 턴에 최대 마나를 1 더 얻습니다.`);
    }
    if (bonus.mode !== 'none') {
      await this.present('secondPlayerBonus', {
        owner: bonusOwner,
        mode: bonus.mode,
        label: `후공 보상 · ${this.secondPlayerBonusLabel(bonus.mode)}`,
      });
    }
    this.changed();
    return bonus.mode !== 'none';
  }

  effectiveHeroPowerCost(playerIndex) {
    const power = this.player(playerIndex)?.hero?.power;
    if (!power) return Infinity;
    let cost = power.cost;
    const bonus = this.state.secondPlayerBonus;
    if (playerIndex === bonus?.owner && bonus?.mode === 'heroPowerDiscount' && bonus.heroPowerDiscountAvailable) cost -= 1;
    return Math.max(0, Math.trunc(cost));
  }

  isGameOver() { return this.state.winner !== null; }

  resultReasonLabel(reason) {
    return ({
      'hero-defeated': '영웅의 생명력이 0이 되었습니다.',
      fatigue: '탈진 피해로 영웅이 쓰러졌습니다.',
      surrender: '항복으로 대전이 종료되었습니다.',
      'simultaneous-defeat': '양쪽 영웅이 동시에 쓰러졌습니다.',
      'turn-limit': '최대 전체 턴에 도달해 무승부가 되었습니다.',
      'gehenna-victory': '황금검 게헨나의 승리 조건을 달성했습니다.',
    })[reason] || '대전이 종료되었습니다.';
  }

  resultReasonType(reason, detail = null) {
    if (detail?.reasonType) return detail.reasonType;
    return ({
      fatigue: 'fatigue',
      surrender: 'surrender',
      'simultaneous-defeat': 'simultaneous-defeat',
      'turn-limit': 'turn-limit',
      'gehenna-victory': 'special-victory',
    })[reason] || 'hero-defeated';
  }

  resultPerspectiveLabel(result = this.state.result, viewerIndex = 0) {
    if (!result) return '';
    if (result.type === 'draw') {
      if (result.reasonType === 'simultaneous-defeat' || result.reason === 'simultaneous-defeat') {
        return '양쪽 영웅이 동시에 쓰러져 무승부로 종료되었습니다.';
      }
      if (result.reasonType === 'turn-limit' || result.reason === 'turn-limit') {
        return '최대 턴 수에 도달하여 무승부로 종료되었습니다.';
      }
      return this.resultReasonLabel(result.reason);
    }
    const lost = result.loser === viewerIndex;
    const outcome = lost ? '패배했습니다.' : '승리했습니다.';
    const opposing = lost ? '내' : '상대';
    const sourceName = result.sourceNameSnapshot || result.sourceName || null;
    const quotedSource = sourceName ? `「${sourceName}」` : null;
    const damage = Math.max(0, Number(result.damage) || 0);
    const reasonType = result.reasonType || this.resultReasonType(result.reason, result);
    if (reasonType === 'surrender') return lost ? '플레이어가 항복하여 패배했습니다.' : '상대가 항복하여 승리했습니다.';
    if (reasonType === 'fatigue') return lost ? '탈진 피해로 인해 패배했습니다.' : '상대가 탈진 피해로 쓰러져 승리했습니다.';
    if (reasonType === 'poison') return lost ? '중독 피해로 인해 패배했습니다.' : '상대가 중독 피해로 쓰러져 승리했습니다.';
    if (reasonType === 'special-victory') {
      if (lost) return `상대의 ${quotedSource || '특수 효과'} 승리 조건이 달성되어 패배했습니다.`;
      return `${quotedSource || '특수 효과'}의 승리 조건을 달성하여 승리했습니다.`;
    }
    if (reasonType === 'minion-attack') {
      return `${opposing} 영웅이 ${quotedSource || '하수인'}의 공격으로 ${damage} 피해를 입어 ${outcome}`;
    }
    if (reasonType === 'effect-damage') {
      return `${opposing} 영웅이 ${quotedSource || '효과'}에 ${damage} 피해를 입어 ${outcome}`;
    }
    if (result.reason === 'hero-defeated') return lost ? '내 영웅의 생명력이 0이 되어 패배했습니다.' : '상대 영웅의 생명력이 0이 되어 승리했습니다.';
    return lost ? `${this.resultReasonLabel(result.reason)} 패배했습니다.` : `${this.resultReasonLabel(result.reason)} 승리했습니다.`;
  }

  resultNeutralLogLabel(result = this.state.result) {
    if (!result) return '';
    if (result.type === 'draw') return this.resultPerspectiveLabel(result, 0);
    const loserName = Number.isInteger(result.loser) ? this.player(result.loser).name : '패배한 플레이어';
    const sourceName = result.sourceNameSnapshot || result.sourceName || null;
    const quotedSource = sourceName ? `「${sourceName}」` : null;
    const damage = Math.max(0, Number(result.damage) || 0);
    const reasonType = result.reasonType || this.resultReasonType(result.reason, result);
    if (reasonType === 'surrender') return `${loserName}이(가) 항복했습니다.`;
    if (reasonType === 'fatigue') return `${loserName}의 영웅이 탈진 피해로 쓰러졌습니다.`;
    if (reasonType === 'poison') return `${loserName}의 영웅이 중독 피해로 쓰러졌습니다.`;
    if (reasonType === 'special-victory') return `${quotedSource || '특수 효과'}의 승리 조건이 달성되었습니다.`;
    if (reasonType === 'minion-attack') return `${loserName}의 영웅이 ${quotedSource || '하수인'}의 공격으로 ${damage} 피해를 받아 쓰러졌습니다.`;
    if (reasonType === 'effect-damage') return `${loserName}의 영웅이 ${quotedSource || '효과'}에 ${damage} 피해를 받아 쓰러졌습니다.`;
    return this.resultReasonLabel(result.reason);
  }

  finishGame(winner, reason = 'hero-defeated', loser = null, detail = null) {
    if (this.isGameOver()) return false;
    if (this.engineRulesVersion < 41) {
      this.state.winner = winner;
      this.state.phase = 'finished';
      this.state.selectedAttacker = null;
      this.eventQueue.length = 0;
      this.state.result = {
        type: winner === -1 ? 'draw' : 'win',
        winner: winner === -1 ? null : winner,
        loser,
        reason,
        turn: this.state.turn,
      };
      if (winner === -1) this.log(reason === 'simultaneous-defeat'
        ? '양쪽 영웅이 동시에 쓰러져 무승부입니다.'
        : this.resultReasonLabel(reason));
      else this.log(`${this.player(winner).name}의 승리입니다.`);
      this.pendingHeroDefeats = [null, null];
      this.queuePresentation('gameEnd', { winner, reason, label: winner === -1 ? '무승부' : `${this.player(winner).name} 승리` });
      this.changed();
      return true;
    }
    this.state.winner = winner;
    this.state.phase = 'finished';
    this.state.selectedAttacker = null;
    this.eventQueue.length = 0;
    const normalizedDetail = detail && typeof detail === 'object' ? deepClone(detail) : {};
    this.state.result = {
      type: winner === -1 ? 'draw' : 'win',
      winner: winner === -1 ? null : winner,
      loser,
      reason,
      reasonType: this.resultReasonType(reason, normalizedDetail),
      turn: this.state.turn,
      ...normalizedDetail,
    };
    this.state.result.winner = winner === -1 ? null : winner;
    this.state.result.loser = loser;
    this.state.result.reason = reason;
    this.state.result.turn = this.state.turn;
    this.log(`[대전 종료] ${this.resultNeutralLogLabel(this.state.result)}`);
    if (winner !== -1) this.log(`${this.player(winner).name}의 승리입니다.`);
    this.pendingHeroDefeats = [null, null];
    this.queuePresentation('gameEnd', {
      winner,
      reason,
      reasonType: this.state.result.reasonType,
      label: winner === -1 ? '무승부' : `${this.player(winner).name} 승리`,
      result: deepClone(this.state.result),
    });
    this.changed();
    return true;
  }

  async checkGameResult(reason = 'hero-defeated') {
    if (this.isGameOver()) return true;
    const defeated = this.state.players.filter(player => player.hero.health <= 0).map(player => player.index);
    if (this.engineRulesVersion < 41) {
      if (!defeated.length) return false;
      if (defeated.length === 2) this.finishGame(-1, 'simultaneous-defeat');
      else this.finishGame(1 - defeated[0], reason, defeated[0]);
      await this.flushPresentation();
      return true;
    }
    for (const player of this.state.players) {
      if (player.hero.health > 0) this.pendingHeroDefeats[player.index] = null;
    }
    if (!defeated.length) return false;
    if (defeated.length === 2) {
      this.finishGame(-1, 'simultaneous-defeat', null, {
        reasonType: 'simultaneous-defeat',
        defeatedPlayers: defeated.map(index => ({ playerIndex: index, ...(deepClone(this.pendingHeroDefeats[index]) || {}) })),
      });
    } else {
      const loser = defeated[0];
      const detail = deepClone(this.pendingHeroDefeats[loser]) || {};
      const resolvedReason = detail.reasonType === 'fatigue' ? 'fatigue' : reason;
      this.finishGame(1 - loser, resolvedReason, loser, detail);
    }
    await this.flushPresentation();
    return true;
  }

  async surrender(playerIndex) {
    return this.recordAction('surrender', { playerIndex }, () => this.withAction(async () => {
      if (!this.state.started || this.isGameOver()) return false;
      this.finishGame(1 - playerIndex, 'surrender', playerIndex, { reasonType: 'surrender', sourceKind: 'player-action' });
      await this.flushPresentation();
      return true;
    }));
  }

  player(i = this.state.active) { return this.state.players[i]; }
  opponent(i = this.state.active) { return this.state.players[1 - i]; }
  card(cardId) { return this.cards.get(cardId); }
  cardIdOf(entry) { return typeof entry === 'string' ? entry : entry?.cardId; }

  makeZoneCard(cardId, owner, instanceId = null, zone = 'deck', extra = {}) {
    instanceId ||= this.nextId('card');
    return {
      instanceId,
      cardId,
      owner,
      zone,
      statuses: {},
      ...deepClone(extra),
    };
  }

  normalizeZoneEntry(entry, owner, zone) {
    if (typeof entry === 'string') return this.makeZoneCard(entry, owner, undefined, zone);
    entry.owner ??= owner;
    entry.zone = zone;
    entry.statuses = normalizeStatusStore(entry.statuses || {});
    entry.instanceId ||= this.nextId('card');
    return entry;
  }

  zoneEntries(owner, zone) {
    const p = this.player(owner);
    if (!['deck', 'hand', 'graveyard', 'exile'].includes(zone)) return [];
    p[zone] = p[zone].map(entry => this.normalizeZoneEntry(entry, owner, zone));
    return p[zone];
  }

  locateCardInstance(instanceId) {
    for (const p of this.state.players) {
      if (p.project?.instanceId === instanceId) return { owner: p.index, zone: 'project', index: 0, entry: p.project };
      for (const zone of ['deck', 'hand', 'graveyard', 'exile']) {
        const entries = this.zoneEntries(p.index, zone);
        const index = entries.findIndex(entry => entry.instanceId === instanceId);
        if (index >= 0) return { owner: p.index, zone, index, entry: entries[index] };
      }
    }
    return null;
  }

  locateEquipmentInstance(instanceId) {
    for (const player of this.state.players) {
      for (const host of player.board.filter(Boolean)) {
        this.ensureUnitLayers(host);
        const index = host.equipment.findIndex(entry => entry.instanceId === instanceId);
        if (index >= 0) return { owner: player.index, host, index, entry: host.equipment[index] };
      }
    }
    return null;
  }

  makeUnit(cardId, owner, instanceId = null) {
    instanceId ||= this.nextId('unit');
    const card = this.card(cardId);
    return {
      instanceId,
      cardId,
      owner,
      baseAttack: card.attack,
      baseHealth: card.health,
      attackBuff: 0,
      healthBuff: 0,
      temporaryAttackBuff: 0,
      temporaryHealthBuff: 0,
      temporaryGrantedTags: [],
      persistentGrantedTags: [],
      temporaryBonusExpiresTurn: null,
      equipmentAttachedBonusUsed: false,
      auraAttack: 0,
      auraHealth: 0,
      auraSetAttack: null,
      attack: card.attack,
      health: card.health,
      maxHealth: card.health,
      tags: [...(card.tags || [])],
      statuses: {},
      canAttack: (card.tags || []).some(tag => tag === 'charge' || tag === 'rush'),
      attacked: false,
      summonedTurn: this.state.turn,
      token: card.token === true,
      equipment: [],
      equipmentAttack: 0,
      equipmentHealth: 0,
      equipmentGrantedTags: [],
      auraGrantedTags: [],
      derivedAuraBonuses: [],
      links: [],
      lastDamageSourceOwner: null,
      zone: 'board',
    };
  }

  ensureUnitLayers(unit) {
    const card = this.card(unit.cardId);
    if (unit.baseAttack === undefined) unit.baseAttack = card?.attack ?? unit.attack ?? 0;
    if (unit.baseHealth === undefined) unit.baseHealth = card?.health ?? unit.maxHealth ?? unit.health ?? 1;
    if (unit.attackBuff === undefined) unit.attackBuff = (unit.attack ?? unit.baseAttack) - unit.baseAttack;
    if (unit.healthBuff === undefined) unit.healthBuff = (unit.maxHealth ?? unit.baseHealth) - unit.baseHealth;
    if (unit.absorbedAttackBuff === undefined) unit.absorbedAttackBuff = 0;
    if (unit.absorbedHealthBuff === undefined) unit.absorbedHealthBuff = 0;
    if (unit.temporaryAttackBuff === undefined) unit.temporaryAttackBuff = 0;
    if (unit.temporaryHealthBuff === undefined) unit.temporaryHealthBuff = 0;
    if (!Array.isArray(unit.temporaryGrantedTags)) unit.temporaryGrantedTags = [];
    if (!Array.isArray(unit.persistentGrantedTags)) unit.persistentGrantedTags = [];
    if (unit.temporaryBonusExpiresTurn === undefined) unit.temporaryBonusExpiresTurn = null;
    if (unit.equipmentAttachedBonusUsed === undefined) unit.equipmentAttachedBonusUsed = false;
    if (unit.auraAttack === undefined) unit.auraAttack = 0;
    if (unit.auraHealth === undefined) unit.auraHealth = 0;
    if (unit.auraSetAttack === undefined) unit.auraSetAttack = null;
    if (!Array.isArray(unit.equipment)) unit.equipment = [];
    if (unit.equipmentAttack === undefined) unit.equipmentAttack = 0;
    if (unit.equipmentHealth === undefined) unit.equipmentHealth = 0;
    if (!Array.isArray(unit.equipmentGrantedTags)) unit.equipmentGrantedTags = [];
    if (!Array.isArray(unit.auraGrantedTags)) unit.auraGrantedTags = [];
    if (!Array.isArray(unit.derivedAuraBonuses)) unit.derivedAuraBonuses = [];
    if (!Array.isArray(unit.links)) unit.links = [];
    unit.links = [...new Set(unit.links.filter(id => typeof id === 'string' && id !== unit.instanceId))];
  }

  findBoardUnit(instanceId) {
    for (const player of this.state.players) {
      const unit = player.board.find(candidate => candidate?.instanceId === instanceId);
      if (unit) return unit;
    }
    return null;
  }

  boardSlotOf(unit) {
    return this.player(unit.owner).board.findIndex(candidate => candidate?.instanceId === unit.instanceId);
  }

  canConnectUnits(first, second) {
    if (!first || !second || first.instanceId === second.instanceId || first.health <= 0 || second.health <= 0) return false;
    this.ensureUnitLayers(first);
    this.ensureUnitLayers(second);
    if (first.links.includes(second.instanceId) || second.links.includes(first.instanceId)) return false;
    if (this.engineRulesVersion < 2) return true;
    const limit = this.data.settings.maxLinksPerUnit || 2;
    return first.links.length < limit && second.links.length < limit;
  }

  connectUnits(first, second) {
    if (!this.canConnectUnits(first, second)) return false;
    first.links.push(second.instanceId);
    second.links.push(first.instanceId);
    this.log(`${this.card(first.cardId).name}과(와) ${this.card(second.cardId).name}이(가) 연결되었습니다.`);
    this.queuePresentation('connect', { sourceId: first.instanceId, targetId: second.instanceId });
    return true;
  }

  disconnectUnits(first, second, { silent = false } = {}) {
    if (!first || !second) return false;
    this.ensureUnitLayers(first);
    this.ensureUnitLayers(second);
    const before = first.links.length + second.links.length;
    first.links = first.links.filter(id => id !== second.instanceId);
    second.links = second.links.filter(id => id !== first.instanceId);
    const changed = before !== first.links.length + second.links.length;
    if (changed && !silent) {
      this.log(`${this.card(first.cardId).name}과(와) ${this.card(second.cardId).name}의 연결이 끊어졌습니다.`);
      this.queuePresentation('disconnect', { sourceId: first.instanceId, targetId: second.instanceId });
    }
    return changed;
  }

  disconnectAllConnections(unit, { silent = true } = {}) {
    if (!unit) return 0;
    this.ensureUnitLayers(unit);
    let removed = 0;
    for (const linkedId of [...unit.links]) {
      const linked = this.findBoardUnit(linkedId);
      if (linked && this.disconnectUnits(unit, linked, { silent })) removed += 1;
    }
    unit.links = [];
    return removed;
  }

  directLinkedUnits(unit, owner = null) {
    if (!unit) return [];
    this.ensureUnitLayers(unit);
    return unit.links
      .map(id => this.findBoardUnit(id))
      .filter(linked => linked && linked.health > 0 && (owner === null || linked.owner === owner));
  }

  connectedFriendlyUnits(unit) {
    if (!unit) return [];
    if (this.engineRulesVersion < 2) {
      const owner = unit.owner;
      const visited = new Set([unit.instanceId]);
      const queue = [{ unit, distance: 0 }];
      const found = [];
      while (queue.length) {
        const current = queue.shift();
        for (const linked of this.directLinkedUnits(current.unit, owner)) {
          if (visited.has(linked.instanceId)) continue;
          visited.add(linked.instanceId);
          const distance = current.distance + 1;
          found.push({ unit: linked, distance });
          queue.push({ unit: linked, distance });
        }
      }
      return found.sort((a, b) => a.distance - b.distance || this.boardSlotOf(a.unit) - this.boardSlotOf(b.unit) || a.unit.instanceId.localeCompare(b.unit.instanceId));
    }
    return this.directLinkedUnits(unit, unit.owner)
      .map(linked => ({ unit: linked, distance: 1 }))
      .sort((a, b) => this.boardSlotOf(a.unit) - this.boardSlotOf(b.unit) || a.unit.instanceId.localeCompare(b.unit.instanceId));
  }

  connectionSpreadPlan(unit, amount) {
    if (!unit || amount <= 0 || unit.health <= 0 || unit.tags.includes('shield')) return null;
    const candidates = this.connectedFriendlyUnits(unit).slice(0, amount);
    if (!candidates.length) return null;
    const remaining = amount - candidates.length;
    if (remaining >= unit.health) return null;
    return { recipients: candidates.map(item => item.unit), remaining };
  }

  previewSingleUnitDamage(unit, amount, { primary = false } = {}) {
    const requested = Math.max(0, Math.trunc(amount || 0));
    const card = this.card(unit.cardId);
    const event = {
      kind: 'unit', unitId: unit.instanceId, owner: unit.owner, name: card?.name || unit.cardId,
      before: unit.health, after: unit.health, requested, applied: 0, preventedReason: null,
      shieldConsumed: false, primary,
    };
    if (requested <= 0 || unit.health <= 0) {
      event.preventedReason = 'no-health';
      return event;
    }
    if (unit.tags.includes('shield')) {
      event.preventedReason = 'shield';
      event.shieldConsumed = true;
      return event;
    }
    event.applied = Math.min(requested, unit.health);
    event.after = Math.max(0, unit.health - event.applied);
    return event;
  }

  previewDamagePlan(unit, amount) {
    const spread = this.connectionSpreadPlan(unit, Math.max(0, Math.trunc(amount || 0)));
    const impacts = [];
    if (spread) {
      for (const recipient of spread.recipients) impacts.push(this.previewSingleUnitDamage(recipient, 1));
      if (spread.remaining > 0) impacts.push(this.previewSingleUnitDamage(unit, spread.remaining, { primary: true }));
    } else impacts.push(this.previewSingleUnitDamage(unit, amount, { primary: true }));
    return { impacts, totalApplied: impacts.reduce((sum, event) => sum + event.applied, 0), spread: Boolean(spread) };
  }

  previewAttack(attackerOrId, targetRef) {
    const attacker = typeof attackerOrId === 'string' ? this.findBoardUnit(attackerOrId) : attackerOrId;
    if (!attacker || !targetRef) return { valid: false, reason: '공격자 또는 대상이 없습니다.' };
    const legal = this.legalAttackTargets(attacker).some(target => target.id === targetRef.id);
    if (!legal) return { valid: false, reason: '현재 공격할 수 없는 대상입니다.' };
    const attackerCard = this.card(attacker.cardId);
    const result = {
      valid: true,
      attackerId: attacker.instanceId,
      attackerName: attackerCard?.name || attacker.cardId,
      targetId: targetRef.id,
      targetName: targetRef.label,
      impacts: [], heroChanges: [], deaths: [], notes: [], lethal: false,
    };
    const heroAfter = new Map(this.state.players.map(player => [player.index, player.hero.health]));
    const addHeroChange = (owner, delta, reason) => {
      const before = heroAfter.get(owner) ?? this.player(owner).hero.health;
      const maxHealth = this.player(owner).hero.maxHealth;
      const after = Math.max(0, Math.min(maxHealth, before + delta));
      heroAfter.set(owner, after);
      result.heroChanges.push({ owner, before, after, delta: after - before, reason });
    };
    const applyLifesteal = (source, applied) => {
      if (applied <= 0 || !source?.tags?.includes('lifesteal')) return;
      addHeroChange(source.owner, applied, `${this.card(source.cardId)?.name || '하수인'}의 흡혈`);
    };

    if (targetRef.kind === 'hero') {
      const before = heroAfter.get(targetRef.owner);
      const dealt = Math.min(attacker.attack, before);
      addHeroChange(targetRef.owner, -dealt, `${result.attackerName}의 공격`);
      applyLifesteal(attacker, dealt);
    } else {
      const defender = targetRef.unit;
      const attackPlan = this.previewDamagePlan(defender, attacker.attack);
      const preventsRetaliation = (attacker.equipment || []).some(entry => this.card(entry.cardId)?.preventAttackRetaliation === true);
      const retaliationPlan = preventsRetaliation ? { impacts: [], totalApplied: 0 } : this.previewDamagePlan(attacker, defender.attack);
      result.impacts.push(...attackPlan.impacts, ...retaliationPlan.impacts);
      applyLifesteal(attacker, attackPlan.totalApplied);
      if (this.engineRulesVersion < 43) applyLifesteal(defender, retaliationPlan.totalApplied);
      if (preventsRetaliation) result.notes.push('라비앙 로즈로 공격 중 반격 피해를 받지 않습니다.');
    }

    const deathById = new Map();
    for (const impact of result.impacts) {
      if (impact.after <= 0 && impact.before > 0) deathById.set(impact.unitId, impact);
      if (impact.preventedReason === 'shield') result.notes.push(`${impact.name}의 보호막이 소모됩니다.`);
      if (impact.preventedReason === 'immune') result.notes.push(`${impact.name}은(는) 면역으로 피해를 받지 않습니다.`);
    }
    for (const impact of deathById.values()) {
      const unit = this.findBoardUnit(impact.unitId);
      result.deaths.push({ unitId: impact.unitId, owner: impact.owner, name: impact.name });
      const poison = this.statusStacks(unit?.statuses, 'poison');
      if (unit && this.statusStacks(unit.statuses, 'explosivePoison') > 0 && poison > 0) {
        addHeroChange(unit.owner, -poison, `${impact.name}의 폭독`);
      }
      const onDeath = (this.card(unit?.cardId)?.effects || []).some(effect => effect.trigger === 'onDeath');
      if (onDeath) result.notes.push(`${impact.name}의 사망 효과가 발동할 예정입니다.`);
    }
    const uncertain = result.impacts.some(impact => {
      const unit = this.findBoardUnit(impact.unitId);
      const effects = this.card(unit?.cardId)?.effects || [];
      return effects.some(effect => ['onTakeDamage', 'onDealDamage'].includes(effect.trigger));
    });
    if (uncertain) result.notes.push('피해 반응 효과 때문에 최종 결과가 달라질 수 있습니다.');
    result.heroAfter = Object.fromEntries(heroAfter);
    result.lethal = [...heroAfter.values()].some(health => health <= 0);
    return result;
  }

  async draw(playerIndex, amount = 1, { triggerDraw = true, logDraw = true, drawReason = null } = {}) {
    const p = this.player(playerIndex);
    let fatigueOccurred = false;
    for (let i = 0; i < amount; i++) {
      if (!p.deck.length) {
        p.fatigue += 1;
        fatigueOccurred = true;
        this.dealDamage(this.targetRefForHero(playerIndex), p.fatigue, null, { damageType: 'fatigue' });
        this.log(`${p.name}이 탈진 피해 ${p.fatigue}를 받았습니다.`);
        continue;
      }
      const entry = this.normalizeZoneEntry(p.deck.pop(), playerIndex, 'deck');
      const card = this.card(entry.cardId);
      if (p.hand.length >= 10) {
        entry.zone = 'graveyard';
        p.graveyard.push(entry);
        this.log(`${p.name}의 손이 가득 차 ${card.name}이(가) 무덤으로 보내졌습니다.`);
        this.queuePresentation('draw', { owner: playerIndex, cardId: card.id, cardName: card.name, burned: true, drawReason });
        continue;
      }
      entry.zone = 'hand';
      p.hand.push(entry);
      this.queuePresentation('draw', { owner: playerIndex, cardId: card.id, cardName: card.name, burned: false, drawReason });
      this.emitAnalytics('cardEnteredHand', { playerIndex, cardId: entry.cardId, instanceId: entry.instanceId, acquisition: 'draw' });
      p.stats.cardsDrawn += 1;
      if (logDraw) this.log(`${p.name}이 ${card.name}을(를) 뽑았습니다.`);
      if (triggerDraw) this.enqueueTrigger(entry, 'onDraw');
    }
    await this.flushPresentation();
    if (fatigueOccurred && await this.checkGameResult('fatigue')) {
      this.changed();
      return;
    }
    await this.processEventQueue();
    await this.resolveDeaths();
    await this.checkGameResult('hero-defeated');
    this.changed();
  }

  controllerRelativeAdjacentSlots(owner, slotIndex) {
    if (!Number.isInteger(slotIndex)) return { left: -1, right: -1 };
    return owner === 1
      ? { left: slotIndex + 1, right: slotIndex - 1 }
      : { left: slotIndex - 1, right: slotIndex + 1 };
  }

  controllerSlotNumber(owner, slotIndex) {
    const slots = this.player(owner)?.board?.length || this.data.settings.boardSlots || 6;
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= slots) return null;
    return owner === 1 ? slots - slotIndex : slotIndex + 1;
  }

  actualSlotForControllerNumber(owner, slotNumber) {
    const slots = this.player(owner)?.board?.length || this.data.settings.boardSlots || 6;
    if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > slots) return -1;
    return owner === 1 ? slots - slotNumber : slotNumber - 1;
  }

  isEngineerHeartCard(cardOrId) {
    const card = typeof cardOrId === 'string' ? this.card(cardOrId) : cardOrId;
    return Boolean(card && (card.tags || []).includes('engineer-heart'));
  }

  engineerHeartDesignatedSlot(cardOrUnit) {
    const card = cardOrUnit?.cardId ? this.card(cardOrUnit.cardId) : (typeof cardOrUnit === 'string' ? this.card(cardOrUnit) : cardOrUnit);
    return Number.isInteger(card?.engineerHeartSlot) ? card.engineerHeartSlot : null;
  }

  isEngineerHeartInCorrectSlot(unit) {
    if (!unit || !this.isEngineerHeartCard(unit.cardId)) return false;
    const designated = this.engineerHeartDesignatedSlot(unit);
    if (!designated) return false;
    const actual = this.boardSlotOf(unit);
    return this.controllerSlotNumber(unit.owner, actual) === designated;
  }

  correctEngineerHearts(owner) {
    return this.player(owner).board.filter(unit => unit && this.isEngineerHeartInCorrectSlot(unit));
  }

  recordEngineerHeartCorrectSummon(unit) {
    if (this.engineRulesVersion < 37 || !unit || !this.isEngineerHeartInCorrectSlot(unit)) return false;
    const player = this.player(unit.owner);
    const project = player.project;
    const projectCard = project ? this.card(project.cardId) : null;
    if (!project || project.completed || projectCard?.project?.engineerHeartProject !== true) return false;

    project.engineerHeartMembers ||= [];
    const newMember = !project.engineerHeartMembers.includes(unit.cardId);
    if (newMember) project.engineerHeartMembers.push(unit.cardId);
    player.stats.engineerHeartFormation = project.engineerHeartMembers.length;

    if ((this.engineRulesVersion < 44 || newMember) && project.engineerHeartTechRaisedTurn !== this.state.turn) {
      const before = this.statusStacks(player.hero.statuses, 'technologyProgress');
      applyStatusState(player.hero.statuses, 'technologyProgress', {
        stacks: 1,
        duration: null,
        applierPlayer: unit.owner,
        sourceInstanceId: project.instanceId,
      });
      const after = this.statusStacks(player.hero.statuses, 'technologyProgress');
      const gained = Math.max(0, after - before);
      if (gained > 0) {
        player.stats.technologyProgressGained = (Number(player.stats.technologyProgressGained) || 0) + gained;
        this.log(`${projectCard.name}의 준비가 진행되어 기술 단계가 ${after}이 되었습니다.`);
      }
      project.engineerHeartTechRaisedTurn = this.state.turn;
    }
    this.refreshProjectProgress(unit.owner);
    return true;
  }

  missionaryJoshuaSlotScore(playerIndex, slot) {
    const player = this.player(playerIndex);
    const board = player?.board || [];
    if (!Number.isInteger(slot) || slot < 0 || slot >= board.length || board[slot] !== null) return Number.NEGATIVE_INFINITY;
    const enemyBoard = this.player(1 - playerIndex)?.board || [];
    const { left, right } = this.controllerRelativeAdjacentSlots(playerIndex, slot);
    const leftUnit = board[left] || null;
    const rightUnit = board[right] || null;
    const frontUnit = enemyBoard[slot] || null;
    const printedValue = unit => {
      if (!unit) return 0;
      const definition = this.card(unit.cardId);
      return Math.max(0, Number(unit.attack || 0)) * 1.5
        + Math.max(0, Number(unit.health || 0)) * 0.9
        + Math.max(0, Number(definition?.cost || 0)) * 0.45
        + Number(definition?.effects?.length || 0) * 1.2;
    };
    let score = 0;
    if (leftUnit && !(leftUnit.tags || []).includes('immune')) {
      const definition = this.card(leftUnit.cardId);
      score += 8 + Math.max(0, Number(leftUnit.attack || 0)) * 0.55 + printedValue(leftUnit) * 0.12;
      if ((leftUnit.tags || []).includes('shield')) score -= 3.5;
      if (['principia-engineer-heart-beat', 'principia-engineer-heart-spark'].includes(definition?.id)) score += 3.5;
      if (leftUnit.attacked !== true && this.canUnitAttack(leftUnit)) score += 1.5;
    } else score -= leftUnit ? 7 : 6;

    if (rightUnit && !(rightUnit.tags || []).includes('immune')) {
      const definition = this.card(rightUnit.cardId);
      score += 8.5 + printedValue(rightUnit) * 0.15;
      if ((rightUnit.tags || []).includes('taunt')) score -= 3;
      if (['principia-engineer-heart-rose', 'principia-engineer-heart-code', 'principia-engineer-heart-anchor'].includes(definition?.id)) score += 3.5;
    } else score -= rightUnit ? 7 : 6;

    if (frontUnit && !(frontUnit.tags || []).includes('immune')) {
      score += 3.5 + Math.max(0, Number(frontUnit.attack || 0)) * 0.9 + printedValue(frontUnit) * 0.08;
      if (this.canUnitAttack(frontUnit)) score += 2.5;
    }

    const formation = Number(player.stats?.engineerHeartFormation || 0);
    const activeStage = player.project?.cardId === 'principia-engineer-heart-stage';
    const stageIncomplete = activeStage && player.project?.completed !== true;
    if (formation >= 4 || player.project?.completed === true) score += 4;
    if (stageIncomplete && formation < 4) {
      score -= 22;
      const controllerNumber = this.controllerSlotNumber(playerIndex, slot);
      const missingMemberAtSlot = [...player.hand, ...player.deck, ...player.graveyard].some(entry => {
        const definition = this.card(entry.cardId);
        return Number(definition?.engineerHeartSlot) === controllerNumber;
      });
      if (missingMemberAtSlot) score -= 12;
    }
    if (!leftUnit && !rightUnit) score -= 10;
    return score;
  }

  engineerHeartUnitedStarSlotScore(playerIndex, slot) {
    const player = this.player(playerIndex);
    const enemy = this.player(1 - playerIndex);
    const board = player?.board || [];
    if (!Number.isInteger(slot) || slot < 0 || slot >= board.length || board[slot] !== null) return Number.NEGATIVE_INFINITY;
    const slotNumber = this.controllerSlotNumber(playerIndex, slot);
    const cardValue = definition => Math.max(0, Number(definition?.attack || 0)) * 1.55
      + Math.max(0, Number(definition?.health || 0)) * 0.95
      + Math.max(0, Number(definition?.cost || 0)) * 0.45
      + Number(definition?.effects?.length || 0) * 1.25;
    const unitValue = unit => {
      if (!unit) return 0;
      const definition = this.card(unit.cardId);
      return Math.max(0, Number(unit.attack || 0)) * 1.65
        + Math.max(0, Number(unit.health || 0)) * 1.05
        + Math.max(0, Number(definition?.cost || 0)) * 0.5
        + Number(definition?.effects?.length || 0) * 1.3;
    };

    if (slotNumber === 1) {
      const candidatesBySlot = new Map();
      for (const entry of player.deck) {
        const definition = this.card(entry.cardId);
        const designated = this.engineerHeartDesignatedSlot(definition);
        if (!designated) continue;
        const targetSlot = this.actualSlotForControllerNumber(playerIndex, designated);
        if (targetSlot < 0 || targetSlot === slot || board[targetSlot] !== null) continue;
        const value = cardValue(definition);
        if (!candidatesBySlot.has(designated) || candidatesBySlot.get(designated).value < value) {
          candidatesBySlot.set(designated, { definition, value });
        }
      }
      const picks = [...candidatesBySlot.values()].sort((a, b) => b.value - a.value).slice(0, 2);
      let score = picks.reduce((sum, pick) => sum + pick.value * 0.72 + 4, 0);
      const recorded = new Set(player.project?.engineerHeartMembers || []);
      score += picks.filter(pick => !recorded.has(pick.definition.id)).length * 3.5;
      return score - (picks.length === 0 ? 12 : 0);
    }
    if (slotNumber === 2) {
      const targets = enemy.board.filter(Boolean);
      if (!targets.length) return -8;
      return Math.max(...targets.map(unit => {
        const shield = (unit.tags || []).includes('shield');
        const kills = !shield && Number(unit.health || 0) <= 8;
        return unitValue(unit) * (kills ? 0.95 : 0.38) + (kills ? 9 : shield ? 4 : 2);
      }));
    }
    if (slotNumber === 3) {
      const friendly = [...board.filter(Boolean), { cardId: 'principia-engineer-heart-united-star', attack: 7, health: 8, tags: [] }];
      const newShields = friendly.filter(unit => !(unit.tags || []).includes('shield') && !(unit.tags || []).includes('immune')).length;
      const missingHealth = Math.max(0, Number(player.hero.maxHealth || 0) - Number(player.hero.health || 0));
      const defensePressure = enemy.board.filter(Boolean).reduce((sum, unit) => sum + Math.max(0, Number(unit.attack || 0)), 0);
      return newShields * 4.6 + Math.min(5, missingHealth) * 1.7 + Math.min(8, defensePressure * 0.45);
    }
    if (slotNumber === 4) {
      const targets = enemy.board.filter(Boolean);
      if (!targets.length) return -6;
      return targets.reduce((sum, unit) => {
        const shield = (unit.tags || []).includes('shield');
        const kills = !shield && Number(unit.health || 0) <= 4;
        return sum + (shield ? 3.5 : Math.min(4, Math.max(0, Number(unit.health || 0))) * 1.15)
          + (kills ? unitValue(unit) * 0.5 + 4 : 0);
      }, 0);
    }
    if (slotNumber === 5) {
      const room = Math.max(0, 10 - player.hand.length);
      const actualDraws = Math.min(3, room, player.deck.length);
      return actualDraws * 6 - Math.max(0, 3 - room) * 4.5 - (player.deck.length <= 3 ? 3 : 0);
    }
    if (slotNumber === 6) {
      const hearts = board.filter(unit => unit && this.isEngineerHeartCard(unit.cardId));
      const refreshed = hearts.filter(unit => unit.attacked === true);
      const buffValue = (hearts.length + 1) * 4.6;
      const refreshValue = refreshed.reduce((sum, unit) => sum + Math.max(0, Number(unit.attack || 0) + 2) * 1.25, 0);
      const enemyHasTaunt = enemy.board.some(unit => unit && this.hasActiveTaunt(unit));
      const immediateDamage = enemyHasTaunt ? 0 : 9 + refreshed.reduce((sum, unit) => sum + Math.max(0, Number(unit.attack || 0) + 2), 0);
      const lethalBonus = immediateDamage >= Number(enemy.hero.health || 0) ? 1000 : immediateDamage * 0.55;
      return buffValue + refreshValue + lethalBonus;
    }
    return -20;
  }

  automatedSummonSlot(playerIndex, card) {
    const board = this.player(playerIndex)?.board || [];
    const empty = board.map((unit, index) => unit === null ? index : -1).filter(index => index >= 0);
    if (!empty.length) return null;
    if (Number.isInteger(card?.engineerHeartSlot)) {
      const designated = this.actualSlotForControllerNumber(playerIndex, card.engineerHeartSlot);
      if (designated >= 0 && board[designated] === null) return designated;
    }
    if (card?.id === 'principia-engineer-heart-united-star') {
      return empty.reduce((best, slot) => {
        const score = this.engineerHeartUnitedStarSlotScore(playerIndex, slot);
        if (!best || score > best.score) return { slot, score };
        return best;
      }, null)?.slot ?? empty[0];
    }
    if (card?.id === 'principia-missionary-joshua') {
      return empty.reduce((best, slot) => {
        const score = this.missionaryJoshuaSlotScore(playerIndex, slot);
        if (!best || score > best.score) return { slot, score };
        return best;
      }, null)?.slot ?? empty[0];
    }
    return empty[0];
  }

  forcedHandPlayIndex(playerIndex) {
    if (this.isGameOver() || this.state.phase !== 'playing' || playerIndex !== this.state.active) return -1;
    const player = this.player(playerIndex);
    if (!player || this.boardSummonCapacity(playerIndex) <= 0) return -1;
    return player.hand.findIndex(entry => {
      const card = this.card(entry.cardId);
      if (!card?.forcedPlayFromHand || card.type !== 'unit') return false;
      return this.effectiveCardCost(playerIndex, entry) <= player.mana
        && this.cardPlayConditionsMet(card, this.makeCardSource(playerIndex, entry, card));
    });
  }

  async resolveForcedHandPlays(playerIndex = this.state.active) {
    if (this.resolvingForcedHandPlays || this.isGameOver() || this.state.phase !== 'playing' || playerIndex !== this.state.active) return false;
    this.resolvingForcedHandPlays = true;
    let playedAny = false;
    try {
      while (!this.isGameOver()) {
        const handIndex = this.forcedHandPlayIndex(playerIndex);
        if (handIndex < 0) break;
        const entry = this.player(playerIndex).hand[handIndex];
        const card = this.card(entry?.cardId);
        const emptySlots = this.player(playerIndex).board
          .map((unit, index) => unit === null ? index : -1)
          .filter(index => index >= 0);
        if (!entry || !card || !emptySlots.length) break;
        const slot = emptySlots[this.randomInt(emptySlots.length)];
        this.log(`【통제 이탈】 ${card.name}이(가) 마나를 빼앗아 제멋대로 출전합니다.`);
        await this.present('effect', {
          effectType: 'forcedPlayFromHand', owner: playerIndex,
          sourceId: entry.instanceId, sourceCardId: card.id, sourceCardName: card.name,
          targetIds: [], amount: null,
        });
        const played = await this.playCardInternal(playerIndex, handIndex, true, { summonSlot: slot, forced: true });
        if (!played) break;
        playedAny = true;
      }
    } finally {
      this.resolvingForcedHandPlays = false;
    }
    return playedAny;
  }

  async beginTurn(playerIndex) {
    if (this.isGameOver() || this.state.phase === 'mulligan') return;
    const maxMatchTurns = Math.max(0, Math.trunc(Number(this.data.settings.maxMatchTurns) || 0));
    if (maxMatchTurns > 0 && this.state.turn >= maxMatchTurns) {
      this.finishGame(-1, 'turn-limit');
      await this.flushPresentation();
      return;
    }
    this.state.active = playerIndex;
    this.state.turn += 1;
    const p = this.player(playerIndex);
    const previousMana = Math.max(0, Number(p.mana) || 0);
    const previousMaxMana = Math.max(0, Number(p.maxMana) || 0);
    const bonus = this.state.secondPlayerBonus;
    if (playerIndex === bonus?.owner && bonus?.mode === 'maxManaAdjustment' && bonus.maxManaBoostPending) {
      p.maxMana = clamp(p.maxMana + 2, 0, 10);
      bonus.maxManaBoostPending = false;
      bonus.manaGrowthSkipPending = true;
      this.log(`${p.name}이 후공 보상으로 이번 턴 최대 마나 +1을 얻습니다.`);
    } else if (playerIndex === bonus?.owner && bonus?.mode === 'maxManaAdjustment' && bonus.manaGrowthSkipPending) {
      bonus.manaGrowthSkipPending = false;
    } else {
      p.maxMana = clamp(p.maxMana + 1, 0, 10);
    }
    p.mana = p.maxMana;
    p.hero.powerUsed = false;
    if (this.engineRulesVersion >= 6) p.stats.attacksThisTurn = 0;
    if (this.engineRulesVersion >= 7) p.stats.eternalFlamesThisTurn = 0;
    if (this.engineRulesVersion >= 13) p.stats.spellsThisTurn = 0;
    if (this.engineRulesVersion >= 23) p.stats.clueRecordsThisTurn = 0;
    for (const unit of p.board.filter(Boolean)) { unit.canAttack = true; unit.attacked = false; }
    this.log(`${p.name}의 ${this.state.turn}번째 전체 턴입니다.`);
    this.changed();
    await this.present('turnStart', {
      owner: playerIndex,
      label: `${p.name}의 턴`,
      turn: this.state.turn,
      previousMana,
      previousMaxMana,
      mana: p.mana,
      maxMana: p.maxMana,
      manaGrowth: Math.max(0, p.maxMana - previousMaxMana),
      readyUnitIds: p.board.filter(unit => unit?.canAttack).map(unit => unit.instanceId),
    });
    await this.resolveForcedHandPlays(playerIndex);
    if (this.engineRulesVersion >= 16) await this.returnTemporaryExiles(playerIndex);
    await this.processPoison(playerIndex);
    if (this.isGameOver()) return;
    await this.triggerBoard(playerIndex, 'turnStart');
    if (this.isGameOver()) return;
    await this.draw(playerIndex, 1, { drawReason: 'turnStart' });
    await this.resolveForcedHandPlays(playerIndex);
    this.changed();
  }

  async endTurn({ reason = 'manual' } = {}) {
    const playerIndex = this.state.active;
    return this.recordAction('endTurn', { playerIndex, reason }, () => this.withAction(async () => {
      if (this.isGameOver() || this.state.phase === 'mulligan') return false;
      if (reason === 'timeout') {
        this.log(`${this.player(playerIndex).name}의 제한 시간이 끝나 턴이 자동 종료됩니다.`);
        await this.present('turnTimeout', { owner: playerIndex, label: '시간 초과 · 턴 종료' });
      } else {
        this.log(`${this.player(playerIndex).name}이 턴을 종료했습니다.`);
      }
      this.state.selectedAttacker = null;
      await this.triggerBoard(this.state.active, 'turnEnd');
      await this.clearExpiredTemporaryBonuses(this.state.turn);
      this.processCoolingEndTurn();
      if (!this.isGameOver()) await this.beginTurn(1 - this.state.active);
      return true;
    }));
  }

  statusState(store, statusId) { return getStatusState(store, statusId); }
  statusStacks(store, statusId) { return getStatusStacks(store, statusId); }

  statusSource(state, fallbackOwner = null) {
    if (!state) return null;
    const owner = Number.isInteger(state.applierPlayer) ? state.applierPlayer : fallbackOwner;
    if (!Number.isInteger(owner)) return null;
    const boardSource = this.player(owner).board.find(unit => unit?.instanceId === state.sourceInstanceId);
    return boardSource || {
      instanceId: state.sourceInstanceId || `status-${owner}`,
      owner,
      hero: true,
      statusSource: true,
    };
  }

  async processPoison(playerIndex) {
    const p = this.player(playerIndex);
    const targets = [this.targetRefForHero(playerIndex), ...p.board.filter(Boolean).map(unit => this.targetRefForUnit(unit))];
    for (const target of targets) {
      const statuses = this.statusContainer(target);
      const poison = this.statusState(statuses, 'poison');
      if (!poison) continue;
      const requested = poison.stacks * (STATUS_DEFINITIONS.poison.damagePerStack || 1);
      const source = this.statusSource(poison, 1 - playerIndex);
      const dealt = this.dealDamage(target, requested, source, { damageType: 'poison', status: 'poison' });
      if (dealt > 0) this.log(`${target.label}이(가) 중독 피해 ${dealt}을 받았습니다.`);
      tickStatusDuration(statuses, 'poison', 1);
    }
    await this.flushPresentation();
    await this.processEventQueue();
    this.recalculateAuras();
    await this.resolveDeaths();
    await this.checkGameResult('hero-defeated');
  }

  resolveLifestealPoison(target, dealt) {
    if (target.kind !== 'unit' || dealt <= 0) return 0;
    const marker = this.statusState(target.unit.statuses, 'lifestealPoison');
    if (!marker || !Number.isInteger(marker.applierPlayer)) return 0;
    const hero = this.player(marker.applierPlayer).hero;
    const before = hero.health;
    const source = this.statusSource(marker, marker.applierPlayer);
    this.heal(this.targetRefForHero(marker.applierPlayer), dealt, source, { healType: 'lifestealPoison' });
    const healed = hero.health - before;
    if (healed > 0) this.log(`${this.player(marker.applierPlayer).name}이 흡혈 중독으로 ${healed} 회복했습니다.`);
    return healed;
  }

  makeCardSource(playerIndex, handCard, card) {
    const entry = typeof handCard === 'string'
      ? this.makeZoneCard(handCard, playerIndex, undefined, 'hand')
      : { ...deepClone(handCard), owner: playerIndex, zone: 'hand', statuses: normalizeStatusStore(deepClone(handCard.statuses || {})) };
    if (card.type === 'unit') {
      const unit = this.makeUnit(card.id, playerIndex, entry.instanceId);
      unit.zone = 'pending';
      return unit;
    }
    return entry;
  }

  sideOwner(sourceOwner, side) { return side === 'enemy' ? 1 - sourceOwner : sourceOwner; }

  matchesUnitFilter(unit, filter = {}) {
    if (!unit) return false;
    const card = this.card(unit.cardId);
    if (filter.cardId && unit.cardId !== filter.cardId) return false;
    if (Number.isInteger(filter.minCost) && Number(card?.cost || 0) < filter.minCost) return false;
    if (Number.isInteger(filter.maxCost) && Number(card?.cost || 0) > filter.maxCost) return false;
    if (filter.tag && !unit.tags.includes(filter.tag)) return false;
    if (filter.status && this.statusStacks(unit.statuses, filter.status) < (filter.minStatus ?? 1)) return false;
    if (filter.damaged !== undefined && (unit.health < unit.maxHealth) !== filter.damaged) return false;
    if (filter.token !== undefined && ((unit.token === true || card?.token === true) !== filter.token)) return false;
    if (filter.equipped !== undefined && ((unit.equipment || []).length > 0) !== filter.equipped) return false;
    if (filter.connected !== undefined && (this.directLinkedUnits(unit).length > 0) !== filter.connected) return false;
    if (filter.linkedToEnemy !== undefined && (this.directLinkedUnits(unit, 1 - unit.owner).length > 0) !== filter.linkedToEnemy) return false;
    return true;
  }

  matchesCardFilter(card, filter = {}) {
    if (!card) return false;
    if (filter.cardId && card.id !== filter.cardId) return false;
    if (Number.isInteger(filter.minCost) && Number(card.cost || 0) < filter.minCost) return false;
    if (Number.isInteger(filter.maxCost) && Number(card.cost || 0) > filter.maxCost) return false;
    if (filter.excludeCardId && card.id === filter.excludeCardId) return false;
    if (filter.type && card.type !== filter.type) return false;
    if (filter.faction && card.faction !== filter.faction) return false;
    if (filter.tag && !(card.tags || []).includes(filter.tag)) return false;
    if (filter.excludeTag && (card.tags || []).includes(filter.excludeTag)) return false;
    if (filter.collectible !== undefined && ((card.collectible !== false) !== filter.collectible)) return false;
    return true;
  }

  discoverableCards(effect) {
    const ids = Array.isArray(effect?.cardIds) ? new Set(effect.cardIds) : null;
    return this.data.cards.filter(card => {
      if (card.collectible === false) return false;
      if (ids && !ids.has(card.id)) return false;
      if (effect?.filter && !this.matchesCardFilter(card, effect.filter)) return false;
      return Boolean(ids || effect?.filter);
    });
  }

  cardDraftValue(card) {
    if (!card) return 0;
    const tagValue = (card.tags || []).reduce((sum, tag) => sum + ({ unique: 2.5, taunt: 1.5, shield: 2, rush: 1, charge: 2, lifesteal: 1.5 }[tag] || 0), 0);
    if (card.type === 'unit') return (card.attack || 0) * 1.7 + (card.health || 0) * 1.1 + (card.cost || 0) * 0.45 + tagValue + (card.effects?.length || 0) * 0.8;
    if (card.type === 'equipment') return (card.equip?.attack || 0) * 2 + (card.equip?.health || 0) * 1.5 + (card.cost || 0) * 0.45 + (card.effects?.length || 0) * 0.9;
    return (card.cost || 0) * 0.55 + (card.effects?.length || 0) * 1.2 + tagValue;
  }

  discoverCandidates(effect) {
    const pool = [...this.discoverableCards(effect)];
    const count = Math.max(1, Math.min(pool.length, effect.offerCount || 3));
    const offered = [];
    while (pool.length && offered.length < count) {
      offered.push(pool.splice(this.randomInt(pool.length), 1)[0]);
    }
    return offered.map(card => ({
      kind: 'choice',
      id: `discover:${card.id}`,
      label: card.name,
      description: card.text || '',
      cardId: card.id,
      score: this.cardDraftValue(card),
    }));
  }

  activeCostModifierSources() {
    const sources = [];
    for (const player of this.state.players) {
      for (const unit of player.board.filter(Boolean)) {
        const unitCard = this.card(unit.cardId);
        for (const modifier of unitCard?.costModifiers || []) sources.push({ owner: unit.owner, source: unit, modifier });
        for (const entry of unit.equipment || []) {
          const equipmentCard = this.card(entry.cardId);
          for (const modifier of equipmentCard?.costModifiers || []) sources.push({ owner: entry.owner, source: entry, modifier });
        }
      }
    }
    return sources;
  }

  effectiveCardCostDetails(playerIndex, handEntryOrCard) {
    const card = handEntryOrCard?.cardId ? this.card(handEntryOrCard.cardId) : handEntryOrCard;
    if (!card) return { base: Infinity, total: Infinity, modifiers: [] };
    let cost = card.cost;
    const modifiers = [];
    const setModifiers = [];
    for (const { owner, source, modifier } of this.activeCostModifierSources()) {
      const affectedOwner = this.sideOwner(owner, modifier.side || 'friendly');
      if (affectedOwner !== playerIndex || !this.matchesCardFilter(card, modifier.filter || {})) continue;
      const sourceName = this.card(source?.cardId)?.name || source?.cardId || '지속 효과';
      if (modifier.operation === 'add') {
        cost += modifier.amount;
        modifiers.push({ operation: 'add', amount: modifier.amount, sourceName });
      }
      if (modifier.operation === 'set') setModifiers.push({ ...modifier, sourceName });
    }
    if (setModifiers.length) {
      setModifiers.sort((a, b) => (a.priority || 0) - (b.priority || 0));
      const chosen = setModifiers[setModifiers.length - 1];
      cost = chosen.amount;
      modifiers.push({ operation: 'set', amount: chosen.amount, sourceName: chosen.sourceName });
    }
    const entry = handEntryOrCard?.cardId ? handEntryOrCard : null;
    const instanceAdjustment = Number(entry?.costAdjustment || 0);
    if (Number.isFinite(instanceAdjustment) && instanceAdjustment !== 0) {
      cost += instanceAdjustment;
      modifiers.push({ operation: 'add', amount: instanceAdjustment, sourceName: '카드별 비용 조정' });
    }
    const permanentMinimumCost = Math.max(0, Math.trunc(Number(entry?.minimumCost || 0)));
    if (permanentMinimumCost > 0 && cost < permanentMinimumCost) {
      cost = permanentMinimumCost;
      modifiers.push({ operation: 'minimum', amount: permanentMinimumCost, sourceName: '최소 비용' });
    }
    const costBeforeNextUseDiscount = cost;
    const nextUseReduction = Math.max(0, Math.trunc(Number(entry?.nextUseCostReduction || 0)));
    if (nextUseReduction > 0) {
      cost -= nextUseReduction;
      modifiers.push({ operation: 'add', amount: -nextUseReduction, sourceName: '유폐 귀환 할인' });
    }
    const nextUseMinimumCost = Math.max(0, Math.trunc(Number(entry?.nextUseMinimumCost || 0)));
    const nextUseFloor = nextUseMinimumCost > 0 ? Math.min(costBeforeNextUseDiscount, nextUseMinimumCost) : 0;
    const finalMinimumCost = Math.max(permanentMinimumCost, nextUseFloor);
    if (finalMinimumCost > 0 && cost < finalMinimumCost) {
      cost = finalMinimumCost;
      modifiers.push({ operation: 'minimum', amount: finalMinimumCost, sourceName: '최소 비용' });
    }
    return { base: card.cost, total: Math.max(0, Math.trunc(cost)), modifiers };
  }

  effectiveCardCost(playerIndex, handEntryOrCard) {
    return this.effectiveCardCostDetails(playerIndex, handEntryOrCard).total;
  }

  unitStatBreakdown(unit) {
    if (!unit) return null;
    this.ensureUnitLayers(unit);
    const attackLines = [{ label: '기본 공격력', amount: unit.baseAttack }];
    const healthLines = [{ label: '기본 생명력', amount: unit.baseHealth }];
    if (unit.attackBuff) attackLines.push({ label: '영구 강화', amount: unit.attackBuff });
    if (unit.healthBuff) healthLines.push({ label: '영구 강화', amount: unit.healthBuff });
    if (unit.temporaryAttackBuff) attackLines.push({ label: '이번 턴', amount: unit.temporaryAttackBuff });
    if (unit.temporaryHealthBuff) healthLines.push({ label: '이번 턴', amount: unit.temporaryHealthBuff });
    for (const entry of unit.equipment || []) {
      const equipment = this.card(entry.cardId);
      if (!equipment?.equip) continue;
      if (equipment.equip.attack) attackLines.push({ label: equipment.name, amount: equipment.equip.attack });
      if (equipment.equip.health) healthLines.push({ label: equipment.name, amount: equipment.equip.health });
    }
    for (const player of this.state.players) {
      for (const source of player.board.filter(Boolean)) {
        const sourceCard = this.card(source.cardId);
        for (const aura of sourceCard?.auras || []) {
          if (!this.conditionsMet(aura.conditions, source)) continue;
          const affects = this.targetCandidates(aura.target, source)
            .some(target => target.kind === 'unit' && target.unit.instanceId === unit.instanceId && this.matchesUnitFilter(target.unit, aura.filter || {}));
          if (!affects) continue;
          if (aura.type === 'stat') {
            if (aura.attack) attackLines.push({ label: `${sourceCard.name} 오라`, amount: aura.attack });
            if (aura.health) healthLines.push({ label: `${sourceCard.name} 오라`, amount: aura.health });
          }
          if (aura.type === 'setAttackFromSource') {
            attackLines.push({ label: `${sourceCard.name} 공격력 복사`, setTo: Math.max(0, source.attack + (aura.offset || 0)) });
          }
        }
      }
    }
    for (const bonus of unit.derivedAuraBonuses || []) {
      const label = bonus.label || '조건부 지속 효과';
      if (bonus.attack) attackLines.push({ label, amount: bonus.attack });
      if (bonus.health) healthLines.push({ label, amount: bonus.health });
    }
    return {
      attack: unit.attack,
      health: unit.health,
      maxHealth: unit.maxHealth,
      damageTaken: Math.max(0, unit.maxHealth - unit.health),
      attackLines,
      healthLines,
    };
  }

  conditionMet(condition, source) {
    const owner = source.owner;
    let result = false;
    switch (condition.type) {
      case 'unitCount': {
        const units = this.allUnits(this.sideOwner(owner, condition.side));
        const count = units.filter(unit => this.matchesUnitFilter(unit, condition.filter || {})).length;
        result = count >= condition.min && (condition.max === undefined || count <= condition.max);
        break;
      }
      case 'heroStatus': {
        const hero = this.player(this.sideOwner(owner, condition.side)).hero;
        result = this.statusStacks(hero.statuses, condition.status) >= condition.min;
        break;
      }
      case 'gameStat': {
        const stats = this.player(this.sideOwner(owner, condition.side)).stats;
        const value = condition.stat === 'unitsSummoned' && condition.cardId
          ? Number(stats?.unitsSummonedByCard?.[condition.cardId]) || 0
          : Number(stats?.[condition.stat]) || 0;
        result = value >= condition.min;
        break;
      }
      case 'playerFaction': {
        result = this.player(owner)?.faction === condition.faction;
        break;
      }
      case 'projectStarted': {
        const project = this.player(this.sideOwner(owner, condition.side || 'friendly'))?.project;
        result = Boolean(project && project.cardId === condition.cardId);
        break;
      }
      case 'sourceStatus': {
        const statuses = source.hero ? this.player(owner).hero.statuses : (source.statuses || {});
        result = this.statusStacks(statuses, condition.status) >= condition.min;
        break;
      }
      case 'handCard': {
        const handOwner = this.sideOwner(owner, condition.side || 'friendly');
        const count = this.zoneEntries(handOwner, 'hand')
          .filter(entry => this.matchesCardFilter(this.card(entry.cardId), condition.filter || {})).length;
        result = count >= condition.min && (condition.max === undefined || count <= condition.max);
        break;
      }
      default:
        result = false;
    }
    return condition.not === true ? !result : result;
  }

  conditionsMet(conditions, source) {
    return (conditions || []).every(condition => this.conditionMet(condition, source));
  }

  conditionSubjectLabel(condition = {}) {
    const side = condition.side === 'enemy' ? '상대' : '내';
    const filter = condition.filter || {};
    if (condition.type === 'unitCount') {
      if (filter.cardId) return `${side} 전장의 「${this.card(filter.cardId)?.name || filter.cardId}」`;
      if (filter.tag === 'machine') return `${side} 전장의 기계 하수인`;
      if (filter.tag === 'association') return `${side} 전장의 협회 하수인`;
      if (filter.tag === 'engineer-heart') return `${side} 전장의 엔지니어 하트`;
      if (filter.tag) return `${side} 전장의 ${filter.tag} 하수인`;
      if (filter.equipped === true) return `${side} 전장의 장비를 장착한 하수인`;
      if (filter.damaged === true) return `${side} 전장의 상처 입은 하수인`;
      if (filter.connected === true) return `${side} 전장의 연결된 하수인`;
      if (filter.status) return `${side} 전장의 ${filter.status} 상태 하수인`;
      return `${side} 전장의 하수인`;
    }
    if (condition.type === 'handCard') {
      if (filter.cardId) return `${side} 손패의 「${this.card(filter.cardId)?.name || filter.cardId}」`;
      if (filter.tag === 'forbidden-magic') return `${side} 손패의 금단마도`;
      if (filter.tag === 'undying-ember') return `${side} 손패의 꺼지지 않는 불씨`;
      if (filter.tag) return `${side} 손패의 ${filter.tag} 카드`;
      if (filter.type) return `${side} 손패의 ${filter.type} 카드`;
      return `${side} 손패의 조건에 맞는 카드`;
    }
    return `${side} 조건`;
  }

  gameStatLabel(stat, cardId = null) {
    if (stat === 'unitsSummoned' && cardId) return `「${this.card(cardId)?.name || cardId}」 소환 횟수`;
    return ({
      cardsPlayed: '사용한 카드 수',
      associationCardsPlayed: '사용한 협회 카드 수',
      spellsPlayed: '사용한 주문 수',
      spellsThisTurn: '이번 턴 사용한 주문 수',
      spellManaSpent: '주문에 지불한 마나',
      unitsPlayed: '사용한 하수인 수',
      unitsSummoned: '소환한 하수인 수',
      unitsDestroyed: '파괴한 적 하수인 수',
      heroPowerUses: '영웅 능력 사용 횟수',
      attacksMade: '공격 횟수',
      attacksThisTurn: '이번 턴 공격 횟수',
      solitaryAttacks: '단독 공격 횟수',
      poisonApplied: '부여한 중독 수',
      heroHealingDone: '영웅을 회복한 생명력',
      projectsStarted: '착수한 프로젝트 수',
      technologyProgressGained: '획득한 기술 단계',
      cardsExiledByPlayer: '유폐한 카드 수',
      clueRecordsThisTurn: '이번 턴 사용한 단서 기록 수',
      clueRecordsUsed: '이번 게임에 사용한 단서 기록 수',
      eternalFlamesCast: '사용한 꺼지지 않는 불씨 수',
      eternalFlamesThisTurn: '이번 턴 사용한 꺼지지 않는 불씨 수',
    })[stat] || stat || '게임 기록';
  }

  conditionCurrentValue(condition, source) {
    const owner = source.owner;
    if (condition.type === 'unitCount') {
      return this.allUnits(this.sideOwner(owner, condition.side))
        .filter(unit => this.matchesUnitFilter(unit, condition.filter || {})).length;
    }
    if (condition.type === 'handCard') {
      const handOwner = this.sideOwner(owner, condition.side || 'friendly');
      return this.zoneEntries(handOwner, 'hand')
        .filter(entry => this.matchesCardFilter(this.card(entry.cardId), condition.filter || {})).length;
    }
    if (condition.type === 'heroStatus') {
      const hero = this.player(this.sideOwner(owner, condition.side)).hero;
      return this.statusStacks(hero.statuses, condition.status);
    }
    if (condition.type === 'sourceStatus') {
      const statuses = source.hero ? this.player(owner).hero.statuses : (source.statuses || {});
      return this.statusStacks(statuses, condition.status);
    }
    if (condition.type === 'gameStat') {
      const stats = this.player(this.sideOwner(owner, condition.side)).stats;
      return condition.stat === 'unitsSummoned' && condition.cardId
        ? Number(stats?.unitsSummonedByCard?.[condition.cardId]) || 0
        : Number(stats?.[condition.stat]) || 0;
    }
    return null;
  }

  conditionFailureReason(condition, source, { admission = false } = {}) {
    if (!condition || this.conditionMet(condition, source)) return null;
    const current = this.conditionCurrentValue(condition, source);
    const min = Number(condition.min || 0);
    const hasMax = condition.max !== undefined;
    const max = Number(condition.max);
    const prefix = admission ? '입회 조건: ' : '';
    if (condition.type === 'unitCount' || condition.type === 'handCard') {
      const subject = this.conditionSubjectLabel(condition);
      const counter = condition.type === 'unitCount' ? '체' : '장';
      if (condition.not === true) return `${prefix}${subject}: ${min}${counter} 미만이어야 합니다. 현재 ${current}${counter}입니다.`;
      if (current < min) return `${prefix}${subject}: ${min}${counter} 이상 필요합니다. 현재 ${current}${counter}입니다.`;
      if (hasMax && current > max) return `${prefix}${subject}: ${max}${counter} 이하여야 합니다. 현재 ${current}${counter}입니다.`;
    }
    if (condition.type === 'heroStatus' || condition.type === 'sourceStatus') {
      const label = condition.status === 'technologyProgress' ? '기술 레벨' : condition.status;
      if (condition.not === true) return `${prefix}${label}: ${min} 미만이어야 합니다. 현재 ${current}입니다.`;
      return `${prefix}${label}: ${min} 이상 필요합니다. 현재 ${current}입니다.`;
    }
    if (condition.type === 'gameStat') {
      const label = this.gameStatLabel(condition.stat, condition.cardId);
      if (condition.not === true) return `${prefix}${label}: ${min} 미만이어야 합니다. 현재 ${current}입니다.`;
      return `${prefix}${label}: ${min} 이상 필요합니다. 현재 ${current}입니다.`;
    }
    if (condition.type === 'projectStarted') {
      const projectName = this.card(condition.cardId)?.name || condition.cardId || '지정 프로젝트';
      return condition.not === true
        ? `${prefix}「${projectName}」에 착수하지 않은 상태여야 합니다.`
        : `${prefix}이번 게임에서 「${projectName}」에 착수해야 합니다.`;
    }
    if (condition.type === 'playerFaction') {
      return `${prefix}${condition.faction || '지정'} 세력 덱에서만 사용할 수 있습니다.`;
    }
    return `${prefix}사용 조건을 충족하지 못했습니다.`;
  }

  conditionFailureReasons(conditions, source, options = {}) {
    return (conditions || [])
      .map(condition => this.conditionFailureReason(condition, source, options))
      .filter(Boolean);
  }

  targetRequirementLabel(selector, effect = null) {
    const labels = {
      chosenFriendlyUnit: '선택할 아군 하수인',
      chosenOtherFriendlyUnit: '선택할 다른 아군 하수인',
      chosenPoisonedFriendlyUnit: '선택할 중독된 아군 하수인',
      chosenAfflictedFriendlyUnit: '선택할 중독 계열 상태의 아군 하수인',
      chosenRecoverableFriendlyUnit: '정화하거나 회복할 아군 하수인',
      chosenEnemyUnit: '선택할 적 하수인',
      chosenPoisonedEnemyUnit: '선택할 중독된 적 하수인',
      chosenEnemy: '선택할 적 하수인 또는 적 영웅',
      chosenEnemyUnitOrDamagedFriendlyHero: '선택할 적 하수인 또는 피해를 입은 내 영웅',
      chosenFriendlyGraveyardUnit: '내 무덤에서 선택할 하수인',
      chosenFriendlyExileCard: '내 유폐 공간에서 선택할 카드',
      chosenEquippedFriendlyUnit: '선택할 장비된 아군 하수인',
      chosenFriendlyEquipment: '선택할 내 장비',
      chosenEnemyEquipment: '선택할 적 장비',
      chosenUnit: '선택할 하수인',
      chosenConnectedUnit: '선택할 연결된 하수인',
      chosenConnectedEnemyUnit: '선택할 연결된 적 하수인',
      chosenOtherUnit: '선택할 다른 하수인',
      chosenDamagedFriendlyUnit: '선택할 상처 입은 아군 하수인',
      chosenConnectedFriendlyUnit: '선택할 연결된 아군 하수인',
      chosenFriendlyEmptySlot: '선택할 내 빈 전장 칸',
      randomEnemyUnit: '대상이 될 적 하수인',
      randomEnemy: '대상이 될 적 하수인 또는 적 영웅',
      randomFriendlyGraveyardUnit: '내 무덤의 하수인',
      randomFriendlyGraveyardCard: '내 무덤의 카드',
      randomFriendlyExileCard: '내 유폐 공간의 카드',
    };
    const base = labels[selector] || '효과를 적용할 선택 가능한 대상';
    if (effect?.filter?.tag === 'machine') return `${base.replace('하수인', '기계 하수인')}`;
    if (effect?.filter?.equipped === true && !base.includes('장비')) return `${base.replace('하수인', '장비된 하수인')}`;
    return base;
  }

  targetMissingReason(selector, effect = null) {
    const direct = {
      chosenFriendlyUnit: '선택할 아군 하수인이 없습니다.',
      chosenOtherFriendlyUnit: '선택할 다른 아군 하수인이 없습니다.',
      chosenPoisonedFriendlyUnit: '중독된 아군 하수인이 없습니다.',
      chosenAfflictedFriendlyUnit: '중독 계열 상태의 아군 하수인이 없습니다.',
      chosenRecoverableFriendlyUnit: '정화하거나 회복할 아군 하수인이 없습니다.',
      chosenEnemyUnit: '선택할 적 하수인이 없습니다.',
      chosenPoisonedEnemyUnit: '중독된 적 하수인이 없습니다.',
      chosenEnemy: '선택할 적 하수인이나 적 영웅이 없습니다.',
      chosenEnemyUnitOrDamagedFriendlyHero: '적 하수인도 없고 내 영웅도 피해를 입지 않았습니다.',
      chosenFriendlyGraveyardUnit: '내 무덤에 선택할 하수인이 없습니다.',
      chosenFriendlyExileCard: '내 유폐 공간에 선택할 카드가 없습니다.',
      chosenEquippedFriendlyUnit: '장비를 장착한 아군 하수인이 없습니다.',
      chosenFriendlyEquipment: '선택할 내 장비가 없습니다.',
      chosenEnemyEquipment: '선택할 적 장비가 없습니다.',
      chosenUnit: '선택할 하수인이 없습니다.',
      chosenConnectedUnit: '연결된 하수인이 없습니다.',
      chosenConnectedEnemyUnit: '연결된 적 하수인이 없습니다.',
      chosenOtherUnit: '선택할 다른 하수인이 없습니다.',
      chosenDamagedFriendlyUnit: '상처 입은 아군 하수인이 없습니다.',
      chosenConnectedFriendlyUnit: '연결된 아군 하수인이 없습니다.',
      chosenFriendlyEmptySlot: '내 전장에 빈 칸이 없습니다.',
      randomEnemyUnit: '대상이 될 적 하수인이 없습니다.',
      randomEnemy: '대상이 될 적 하수인이나 적 영웅이 없습니다.',
      randomFriendlyGraveyardUnit: '내 무덤에 하수인이 없습니다.',
      randomFriendlyGraveyardCard: '내 무덤에 카드가 없습니다.',
      randomFriendlyExileCard: '내 유폐 공간에 카드가 없습니다.',
    };
    if (effect?.filter?.tag === 'machine') {
      if (selector?.includes('Enemy')) return '조건에 맞는 적 기계 하수인이 없습니다.';
      return '조건에 맞는 아군 기계 하수인이 없습니다.';
    }
    return direct[selector] || '효과를 적용할 선택 가능한 대상이 없습니다.';
  }

  effectTargetFailureReasons(effects, trigger, source) {
    const issues = [];
    const cachedTargets = new Map();
    for (const effect of effects || []) {
      if (!this.effectMatchesTrigger(effect, trigger) || !this.conditionsMet(effect.conditions, source) || !this.effectUsageAvailable(effect, source)) continue;
      if (effect.type === 'randomEffect' || effect.type === 'chooseOne') {
        const legal = (effect.options || []).some(option => this.conditionsMet(option.conditions, source)
          && this.effectsHavePotentialTargets(option.effects || [], null, source));
        if (!legal) issues.push(effect.type === 'chooseOne' ? '현재 선택할 수 있는 효과가 없습니다.' : '현재 발동할 수 있는 무작위 효과가 없습니다.');
        continue;
      }
      if (effect.type === 'discoverCard') {
        if (!this.discoverableCards(effect).length) issues.push('현재 발견할 수 있는 카드가 없습니다.');
        continue;
      }
      if (effect.type === 'searchCard') {
        const ids = (Array.isArray(effect.cardIds) ? effect.cardIds : [effect.cardId]).filter(Boolean);
        const found = (effect.fromZones || []).some(zone => this.zoneEntries(source.owner, zone).some(entry => {
          const definition = this.card(entry.cardId);
          return (!ids.length || ids.includes(entry.cardId)) && (!effect.filter || this.matchesCardFilter(definition, effect.filter));
        }));
        if (!found && Number(effect.fallbackDraw || 0) <= 0) {
          const names = ids.map(id => `「${this.card(id)?.name || id}」`).join(' 또는 ');
          issues.push(`${names || '조건에 맞는 카드'}을(를) 지정된 영역에서 찾을 수 없습니다.`);
        } else if (found && effect.to === 'board' && this.boardSummonCapacity(source.owner) <= 0 && effect.replaceIfBoardFull !== true) {
          issues.push('찾은 하수인을 놓을 빈 전장 칸이 없습니다.');
        }
        continue;
      }
      if (effect.type === 'summon' && (this.engineRulesVersion >= 40 || !effect.target)) {
        const owner = effect.side === 'enemy' ? 1 - source.owner : source.owner;
        if (this.boardSummonCapacity(owner) <= 0 && effect.optionalTarget !== true) issues.push(owner === source.owner
          ? '소환할 아군 전장 칸이 없습니다.'
          : '소환할 상대 전장 칸이 없습니다.');
        continue;
      }
      let primaryCandidates;
      if (effect.targetKey && cachedTargets.has(effect.targetKey)) primaryCandidates = cachedTargets.get(effect.targetKey);
      else {
        primaryCandidates = this.effectCandidates(effect, this.targetCandidates(effect.target, source), source);
        if (effect.targetKey) cachedTargets.set(effect.targetKey, primaryCandidates);
      }
      if (effectRequiresAvailableTarget(effect) && primaryCandidates.length === 0 && !this.unitPlayEffectMayFizzle(effect, trigger, source)) {
        issues.push(this.targetMissingReason(effect.target, effect));
        continue;
      }
      if (!effect.secondaryTarget) continue;
      let secondaryCandidates;
      if (effect.secondaryTargetKey && cachedTargets.has(effect.secondaryTargetKey)) secondaryCandidates = cachedTargets.get(effect.secondaryTargetKey);
      else {
        secondaryCandidates = this.effectCandidates(effect, this.targetCandidates(effect.secondaryTarget, source), source);
        if (effect.secondaryTargetKey) cachedTargets.set(effect.secondaryTargetKey, secondaryCandidates);
      }
      if (effect.type === 'connect') {
        const primaryUnits = primaryCandidates.filter(target => target.kind === 'unit').map(target => target.unit);
        secondaryCandidates = secondaryCandidates.filter(target => target.kind === 'unit'
          && primaryUnits.some(first => this.canConnectUnits(first, target.unit)));
      }
      if (effect.distinctSecondaryTarget === true && effect.optionalSecondaryTarget !== true) {
        const hasDistinctPair = primaryCandidates.some(primary => secondaryCandidates.some(secondary => secondary.id !== primary.id));
        if (!hasDistinctPair && !this.unitPlayEffectMayFizzle(effect, trigger, source)) issues.push('서로 다른 두 선택 가능한 대상을 선택할 수 없습니다.');
      } else if (secondaryCandidates.length === 0 && effect.optionalSecondaryTarget !== true && !this.unitPlayEffectMayFizzle(effect, trigger, source)) {
        issues.push(this.targetMissingReason(effect.secondaryTarget, effect));
      }
    }
    return [...new Set(issues)];
  }

  effectUsageAvailable(effect, source) {
    const key = effect?.oncePerGameKey;
    if (!key) return true;
    const usage = this.player(source.owner).effectUsage || (this.player(source.owner).effectUsage = {});
    return usage[key] !== true;
  }

  consumeEffectUsage(effect, source) {
    const key = effect?.oncePerGameKey;
    if (!key) return;
    const player = this.player(source.owner);
    player.effectUsage ||= {};
    player.effectUsage[key] = true;
  }

  admissionConditionsMet(card, owner, instanceId = null) {
    if (!card?.admissionConditions?.length) return true;
    const source = this.makeUnit(card.id, owner, instanceId || `admission-${owner}-${card.id}`);
    source.zone = 'pending';
    return this.conditionsMet(card.admissionConditions, source);
  }

  cardPlayConditionsMet(card, source) {
    return this.conditionsMet(card?.conditions, source)
      && this.conditionsMet(card?.admissionConditions, source);
  }

  statusContainer(target) {
    if (!target) return null;
    if (target.kind === 'hero') {
      const hero = this.player(target.owner).hero;
      hero.statuses = normalizeStatusStore(hero.statuses || {});
      return hero.statuses;
    }
    if (!target.unit) return null;
    target.unit.statuses = normalizeStatusStore(target.unit.statuses || {});
    return target.unit.statuses;
  }

  canPayAdditionalCostTarget(cost, target) {
    if (!target) return false;
    if (cost.type === 'status') return this.statusStacks(this.statusContainer(target), cost.status) >= cost.amount;
    return false;
  }

  costTargetCandidates(cost, source) {
    return this.targetCandidates(cost.target, source).filter(target => this.canPayAdditionalCostTarget(cost, target));
  }

  equipmentTargetCandidates(definition, source) {
    const equip = definition?.equip || definition || {};
    return this.targetCandidates(equip.target, source)
      .filter(target => target?.kind === 'unit' && (!equip.filter || this.matchesUnitFilter(target.unit, equip.filter)));
  }

  additionalCostsHavePotentialTargets(costs, source) {
    const cache = new Map();
    const accumulated = new Map();
    for (const cost of costs || []) {
      if (cost.targetKey && cache.has(cost.targetKey)) {
        const key = `${cost.targetKey}:${cost.type}:${cost.status || ''}`;
        const total = (accumulated.get(key) || 0) + cost.amount;
        const candidates = cache.get(cost.targetKey).filter(target => {
          if (cost.type !== 'status') return this.canPayAdditionalCostTarget(cost, target);
          return this.statusStacks(this.statusContainer(target), cost.status) >= total;
        });
        if (!candidates.length) return false;
        cache.set(cost.targetKey, candidates);
        accumulated.set(key, total);
        continue;
      }
      const candidates = this.costTargetCandidates(cost, source);
      if (!candidates.length) return false;
      if (cost.targetKey) {
        cache.set(cost.targetKey, candidates);
        accumulated.set(`${cost.targetKey}:${cost.type}:${cost.status || ''}`, cost.amount);
      }
    }
    return true;
  }

  cardPlayIssues(playerIndex, handIndex) {
    const issues = [];
    if (this.state.phase === 'mulligan') issues.push('멀리건 중에는 카드를 사용할 수 없습니다.');
    if (this.isGameOver()) issues.push('이미 경기가 종료되었습니다.');
    if (this.state.actionLocked) issues.push('다른 효과를 처리하는 중입니다.');
    if (playerIndex !== this.state.active) issues.push('현재 내 턴이 아닙니다.');
    const p = this.player(playerIndex);
    const handCard = p?.hand?.[handIndex];
    if (!handCard) return [...issues, '손패에서 카드를 찾을 수 없습니다.'];
    const card = this.card(handCard.cardId);
    if (!card) return [...issues, '카드 정의를 찾을 수 없습니다.'];
    const cost = this.effectiveCardCost(playerIndex, handCard);
    if (cost > p.mana) issues.push(`마나가 부족합니다. 필요 ${cost}, 보유 ${p.mana}.`);
    if (card.type === 'unit' && this.boardSummonCapacity(playerIndex) <= 0) {
      issues.push(this.projectBoardUnitLimit(playerIndex) < p.board.length
        ? '프로젝트의 제약으로 아군 하수인을 더 소환할 수 없습니다.'
        : '아군 전장에 빈 소환 칸이 없습니다.');
    }
    if (card.type === 'project' && p.project) issues.push('이미 진행 중이거나 완료된 프로젝트가 있습니다.');
    if (card.type === 'project' && Number.isInteger(card.project?.boardUnitLimit)
      && this.boardUnitCount(playerIndex) > card.project.boardUnitLimit) {
      issues.push(`이 프로젝트를 시작하려면 아군 하수인을 ${card.project.boardUnitLimit}체 이하로 줄여야 합니다.`);
    }
    const source = this.makeCardSource(playerIndex, handCard, card);
    issues.push(...this.conditionFailureReasons(card.conditions, source));
    issues.push(...this.conditionFailureReasons(card.admissionConditions, source, { admission: true }));
    if (!this.additionalCostsHavePotentialTargets(card.additionalCosts, source)) {
      const beforeAdditionalCostIssues = issues.length;
      for (const cost of card.additionalCosts || []) {
        if (this.costTargetCandidates(cost, source).length) continue;
        const statusLabel = cost.status === 'technologyProgress' ? '기술 레벨' : (cost.status || '상태');
        issues.push(`${this.targetRequirementLabel(cost.target)}에게서 ${statusLabel} ${cost.amount || 0}을(를) 추가 비용으로 지불할 수 없습니다.`);
      }
      if (issues.length === beforeAdditionalCostIssues) issues.push('한 대상에게서 필요한 추가 비용을 모두 지불할 수 없습니다.');
    }
    if (card.type === 'equipment' && !this.equipmentTargetCandidates(card, source).length) issues.push('장착 조건을 충족하는 아군 하수인이 없습니다.');
    if (!this.effectsHavePotentialTargets(card.effects || [], 'onPlay', source)) {
      const targetIssues = this.effectTargetFailureReasons(card.effects || [], 'onPlay', source);
      issues.push(...(targetIssues.length ? targetIssues : ['효과를 적용할 수 있는 선택 가능한 대상이 없습니다.']));
    }
    return [...new Set(issues)];
  }

  canPlayCard(playerIndex, handIndex) {
    return this.cardPlayIssues(playerIndex, handIndex).length === 0;
  }

  async playCard(playerIndex, handIndex, automated = false, options = {}) {
    const handEntry = this.player(playerIndex)?.hand?.[handIndex] || null;
    const card = handEntry ? this.card(handEntry.cardId) : null;
    const summonSlot = Number.isInteger(options?.summonSlot) ? options.summonSlot : null;
    return this.recordAction('playCard', {
      playerIndex,
      instanceId: handEntry?.instanceId || null,
      cardId: handEntry?.cardId || null,
      cardName: card?.name || null,
      automated,
      ...(summonSlot !== null ? { summonSlot } : {}),
    }, () => this.withAction(() => this.playCardInternal(playerIndex, handIndex, automated, { summonSlot })));
  }

  async playCardInternal(playerIndex, handIndex, automated, { summonSlot = null, forced = false } = {}) {
    if (this.state.phase === 'mulligan' || this.isGameOver() || playerIndex !== this.state.active) return false;
    const p = this.player(playerIndex);
    const handCard = p.hand[handIndex];
    if (!handCard) return false;
    const card = this.card(handCard.cardId);
    const plannedManaCost = this.effectiveCardCost(playerIndex, handCard);
    if (!card || plannedManaCost > p.mana) return false;
    const requestedSummonSlot = card.type === 'unit' && Number.isInteger(summonSlot) ? summonSlot : null;
    const canSummonUnit = card.type !== 'unit' || this.boardSummonCapacity(playerIndex) > 0;
    const automatedSlot = card.type === 'unit' && canSummonUnit && requestedSummonSlot === null && automated
      ? this.automatedSummonSlot(playerIndex, card)
      : null;
    const resolvedSummonSlot = card.type === 'unit' && canSummonUnit
      ? (requestedSummonSlot !== null && requestedSummonSlot >= 0 && requestedSummonSlot < p.board.length && p.board[requestedSummonSlot] === null
        ? requestedSummonSlot
        : (Number.isInteger(automatedSlot) && p.board[automatedSlot] === null ? automatedSlot : p.board.indexOf(null)))
      : null;
    if (card.type === 'unit' && (!canSummonUnit || resolvedSummonSlot < 0)) return false;

    const source = this.makeCardSource(playerIndex, handCard, card);
    if (!this.cardPlayConditionsMet(card, source)) return false;
    if (this.engineRulesVersion >= 19 && !this.effectsHavePotentialTargets(card.effects || [], 'onPlay', source)) return false;
    const actionPlan = await this.planAction(card, card.effects || [], 'onPlay', source, automated);
    if (!actionPlan) {
      if (!automated) this.log(`${card.name} 사용을 취소했습니다.`);
      return false;
    }

    const currentIndex = p.hand.findIndex(h => h.instanceId === handCard.instanceId);
    if (
      currentIndex < 0
      || this.effectiveCardCost(playerIndex, handCard) > p.mana
      || (card.type === 'unit' && (resolvedSummonSlot < 0 || p.board[resolvedSummonSlot] !== null || this.boardSummonCapacity(playerIndex) <= 0))
      || (card.type === 'project' && p.project)
      || (card.type === 'project' && Number.isInteger(card.project?.boardUnitLimit) && this.boardUnitCount(playerIndex) > card.project.boardUnitLimit)
      || !this.cardPlayConditionsMet(card, source)
      || !this.costPlanStillPayable(actionPlan.costs)
    ) return false;

    const paidMana = this.effectiveCardCost(playerIndex, handCard);
    const costDetails = this.effectiveCardCostDetails(playerIndex, handCard);
    const isForbiddenMagic = (card.tags || []).includes('forbidden-magic');
    p.mana -= paidMana;
    this.payAdditionalCosts(actionPlan.costs);
    const [playedEntry] = p.hand.splice(currentIndex, 1);
    delete playedEntry.nextUseCostReduction;
    delete playedEntry.nextUseMinimumCost;
    delete source.nextUseCostReduction;
    delete source.nextUseMinimumCost;
    if (card.type === 'unit') {
      source.zone = 'board';
      p.board[resolvedSummonSlot] = source;
      this.log(`${p.name}이 ${card.name}을(를) 소환했습니다.`);
      p.stats.unitsPlayed += 1;
      this.recordUnitSummoned(playerIndex, card.id, { refresh: false });
      this.applyPendingHeavyMachineArmor(source);
      this.recalculateAuras();
      this.recordEngineerHeartCorrectSummon(source);
      this.enqueueTrigger(source, 'onEnter');
      if (this.engineRulesVersion >= 19) this.refreshProjectProgress(playerIndex);
    } else if (card.type === 'equipment') {
      const host = actionPlan.equipment?.target?.unit;
      if (!host || !this.attachEquipment(playedEntry, host, source)) return false;
      p.stats.equipmentPlayed += 1;
      this.log(`${p.name}이 ${card.name}을(를) ${this.card(host.cardId).name}에게 장착했습니다.`);
      this.applyEquipmentAttachedBonus(host);
      this.enqueueTrigger(source, 'onEquip', { host: this.targetRefForUnit(host) });
    } else if (card.type === 'project') {
      const definition = card.project || {};
      source.zone = 'project';
      source.progress = 0;
      source.completed = false;
      if (definition.engineerHeartProject === true) {
        source.engineerHeartMembers = [];
        source.engineerHeartTechRaisedTurn = null;
      }
      if (this.engineRulesVersion >= 4) source.startedTurn = this.state.turn;
      source.baseline = definition.retroactive === true ? 0 : this.projectProgressValue(playerIndex, definition);
      p.project = source;
      p.stats.projectsStarted = (Number(p.stats.projectsStarted) || 0) + 1;
      if (this.engineRulesVersion >= 33) this.recalculateAuras();
      this.log(`${p.name}이 프로젝트 「${card.name}」에 착수했습니다.`);
      this.refreshProjectProgress(playerIndex);
    } else {
      const graveEntry = this.normalizeZoneEntry(playedEntry, playerIndex, 'graveyard');
      p.graveyard.push(graveEntry);
      this.log(isForbiddenMagic
        ? `【금단마도 발동】 ${p.name} · ${card.name} · ${paidMana}마나`
        : `${p.name}이 ${card.name}을(를) 사용했습니다.`);
      p.stats.spellsPlayed += 1;
      if (this.engineRulesVersion >= 13) p.stats.spellsThisTurn = (Number(p.stats.spellsThisTurn) || 0) + 1;
      if (this.engineRulesVersion >= 10) this.addGameStat(playerIndex, 'spellManaSpent', paidMana);
    }
    p.stats.cardsPlayed += 1;
    if (this.engineRulesVersion >= 5 && (card.tags || []).includes('association')) {
      p.stats.associationCardsPlayed = (Number(p.stats.associationCardsPlayed) || 0) + 1;
    }
    if (this.engineRulesVersion >= 23 && card.id === 'neutral-clue-record') {
      this.addGameStat(playerIndex, 'clueRecordsThisTurn', 1);
      if (this.engineRulesVersion >= 39) this.addGameStat(playerIndex, 'clueRecordsUsed', 1);
    }
    if (this.engineRulesVersion >= 7 && (card.tags || []).includes('undying-ember')) {
      this.addGameStat(playerIndex, 'eternalFlamesCast', 1);
      this.addGameStat(playerIndex, 'eternalFlamesThisTurn', 1);
    }
    this.emitAnalytics('cardPlayed', {
      playerIndex, cardId: card.id, instanceId: playedEntry.instanceId, cardType: card.type, paidMana,
    });
    const analysisMessage = observePublicCard(this, playerIndex, playedEntry, card);
    if (analysisMessage && playerIndex !== 1) this.log(analysisMessage);
    this.recalculateAuras();
    this.changed();
    await this.present('cardPlay', {
      owner: playerIndex,
      cardId: card.id,
      cardName: card.name,
      cardType: card.type,
      paidMana,
      baseMana: costDetails.base,
      costModifiers: costDetails.modifiers,
      cinematicTier: isForbiddenMagic ? 'forbidden-magic' : null,
      targetId: card.type === 'unit' ? source.instanceId : actionPlan.equipment?.target?.id || null,
      sourceId: source.instanceId || null,
      ...(card.type === 'unit' ? { slotIndex: resolvedSummonSlot } : {}),
    });
    if (card.type === 'unit' || card.type === 'equipment' || card.type === 'project') await this.processEventQueue();
    if (!this.isGameOver()) await this.runPlannedEffects(actionPlan.effects, source, null, { automated: automated === true });
    if (card.type === 'spell') this.refreshProjectProgress(playerIndex);
    await this.processEventQueue();
    await this.resolveDeaths();
    this.changed();
    return true;
  }

  async debugRunCardTrigger(playerIndex, cardId, trigger = 'onPlay', { instanceId = null, automated = false } = {}) {
    if (!this.testMode) throw new Error('카드 효과 직접 실행은 테스트 보드에서만 사용할 수 있습니다.');
    const card = this.card(cardId);
    if (!card) throw new Error(`카드 ${cardId}을(를) 찾을 수 없습니다.`);
    if (!Number.isInteger(playerIndex) || playerIndex < 0 || playerIndex > 1) throw new Error('효과 출처 플레이어가 올바르지 않습니다.');
    return this.withAction(async () => {
      let source = instanceId ? this.findBoardUnit(instanceId) : null;
      if (!source && card.type === 'equipment' && instanceId) {
        const locatedEquipment = this.locateEquipmentInstance(instanceId);
        if (locatedEquipment) source = locatedEquipment.entry;
      }
      if (!source && card.type !== 'unit' && instanceId) {
        const locatedCard = this.locateCardInstance(instanceId);
        if (locatedCard) source = locatedCard.entry;
      }
      if (!source) {
        source = card.type === 'unit'
          ? this.makeUnit(card.id, playerIndex, instanceId || undefined)
          : this.makeZoneCard(card.id, playerIndex, instanceId || undefined, 'debug');
      }
      source.owner = playerIndex;
      source.cardId = card.id;
      source.zone ||= 'debug';
      const plan = await this.planEffects(card.effects || [], trigger, source, automated, true, new Map());
      if (!plan) {
        this.log(`테스트 실행 취소: ${card.name}의 ${trigger} 효과에 필요한 대상을 선택하지 못했습니다.`);
        return false;
      }
      this.log(`테스트 실행: ${card.name}의 ${trigger} 효과를 비용 없이 직접 실행합니다.`);
      await this.runPlannedEffects(plan, source);
      await this.processEventQueue();
      await this.resolveDeaths();
      await this.checkGameResult('hero-defeated');
      this.changed();
      return true;
    });
  }

  actionChoiceSelectors(definition, source) {
    if (!definition || !source) return [];
    const selectors = [];
    const addAvailableSelector = selector => {
      if (!SINGLE_CHOICE_SELECTORS.has(selector)) return;
      if (this.targetCandidates(selector, source).length > 0) selectors.push(selector);
    };
    if (definition.type === 'equipment' && this.equipmentTargetCandidates(definition, source).length > 0) selectors.push(definition.equip?.target);
    for (const effect of definition.effects || []) {
      if (!this.effectMatchesTrigger(effect, null) || !this.conditionsMet(effect.conditions, source) || !this.effectUsageAvailable(effect, source)) continue;
      addAvailableSelector(effect.target);
      addAvailableSelector(effect.secondaryTarget);
    }
    return selectors;
  }

  actionRequiresManualTarget(definition, source) {
    return this.actionChoiceSelectors(definition, source).length > 0;
  }

  actionAcceptsPreselectedTarget(definition, source, targetId) {
    if (!targetId) return false;
    if (definition?.type === 'equipment' && this.equipmentTargetCandidates(definition, source).some(candidate => candidate.id === targetId)) return true;
    return this.actionChoiceSelectors(definition, source).some(selector =>
      this.targetCandidates(selector, source).some(candidate => candidate.id === targetId));
  }

  heroPowerIssues(playerIndex) {
    const issues = [];
    if (this.state.phase === 'mulligan') issues.push('멀리건 중에는 영웅 능력을 사용할 수 없습니다.');
    if (this.isGameOver()) issues.push('이미 경기가 종료되었습니다.');
    if (this.state.actionLocked) issues.push('다른 효과를 처리하는 중입니다.');
    if (playerIndex !== this.state.active) issues.push('현재 내 턴이 아닙니다.');
    const p = this.player(playerIndex);
    const power = p?.hero?.power;
    if (!power) return [...issues, '사용할 영웅 능력이 없습니다.'];
    if (p.hero.powerUsed) issues.push('이번 턴에는 이미 영웅 능력을 사용했습니다.');
    const powerCost = this.effectiveHeroPowerCost(playerIndex);
    if (p.mana < powerCost) issues.push(`마나가 부족합니다. 필요 ${powerCost}, 보유 ${p.mana}.`);
    const source = { instanceId: `hero-${playerIndex}`, owner: playerIndex, hero: true };
    issues.push(...this.conditionFailureReasons(power.conditions, source));
    if (!this.additionalCostsHavePotentialTargets(power.additionalCosts, source)) {
      const beforeAdditionalCostIssues = issues.length;
      for (const cost of power.additionalCosts || []) {
        if (this.costTargetCandidates(cost, source).length) continue;
        const statusLabel = cost.status === 'technologyProgress' ? '기술 레벨' : (cost.status || '상태');
        issues.push(`${this.targetRequirementLabel(cost.target)}에게서 ${statusLabel} ${cost.amount || 0}을(를) 추가 비용으로 지불할 수 없습니다.`);
      }
      if (issues.length === beforeAdditionalCostIssues) issues.push('한 대상에게서 필요한 추가 비용을 모두 지불할 수 없습니다.');
    }
    if (!this.effectsHavePotentialTargets(power.effects || [], null, source)) {
      const targetIssues = this.effectTargetFailureReasons(power.effects || [], null, source);
      issues.push(...(targetIssues.length ? targetIssues : ['효과를 적용할 수 있는 선택 가능한 대상이 없습니다.']));
    } else if (!this.heroPowerHasMeaningfulOutcome(power.effects || [], source)) {
      const onlyHealing = (power.effects || []).filter(effect => this.effectMatchesTrigger(effect, null) && this.conditionsMet(effect.conditions, source))
        .every(effect => ['heal', 'repair', 'chooseOne'].includes(effect.type));
      issues.push(onlyHealing ? '회복하거나 봉합할 대상이 이미 최대 생명력입니다.' : '현재 상태에서는 영웅 능력이 아무 효과도 내지 않습니다.');
    }
    return [...new Set(issues)];
  }


  heroPowerHasMeaningfulOutcome(effects, source) {
    for (const effect of effects || []) {
      if (!this.effectMatchesTrigger(effect, null) || !this.conditionsMet(effect.conditions, source) || !this.effectUsageAvailable(effect, source)) continue;
      if (['chooseOne', 'randomEffect'].includes(effect.type)) {
        if ((effect.options || []).some(option => this.conditionsMet(option.conditions, source) && this.heroPowerHasMeaningfulOutcome(option.effects || [], source))) return true;
        continue;
      }
      if (effect.type === 'heal' || effect.type === 'repair') {
        const targets = this.effectCandidates(effect, this.targetCandidates(effect.target, source), source);
        if (targets.some(target => target.kind === 'hero'
          ? this.player(target.owner).hero.health < this.player(target.owner).hero.maxHealth
          : target.kind === 'unit' && target.unit.health < target.unit.maxHealth)) return true;
        continue;
      }
      return true;
    }
    return false;
  }

  canUseHeroPower(playerIndex) {
    return this.heroPowerIssues(playerIndex).length === 0;
  }

  async useHeroPower(playerIndex, automated = false, options = {}) {
    const power = this.player(playerIndex)?.hero?.power;
    const summonSlot = Number.isInteger(options?.summonSlot) ? options.summonSlot : null;
    return this.recordAction('heroPower', {
      playerIndex,
      powerName: power?.name || null,
      automated,
      ...(summonSlot !== null ? { summonSlot } : {}),
    }, () => this.withAction(() => this.useHeroPowerInternal(playerIndex, automated, { summonSlot })));
  }

  async useHeroPowerInternal(playerIndex, automated, { summonSlot = null } = {}) {
    if (this.state.phase === 'mulligan' || this.isGameOver() || playerIndex !== this.state.active) return false;
    const p = this.player(playerIndex);
    const power = p.hero.power;
    const plannedPowerCost = this.effectiveHeroPowerCost(playerIndex);
    if (!power || p.hero.powerUsed || p.mana < plannedPowerCost) return false;
    const source = { instanceId: `hero-${playerIndex}`, owner: playerIndex, hero: true };
    if (!this.heroPowerHasMeaningfulOutcome(power.effects || [], source)) return false;
    if (!this.conditionsMet(power.conditions, source)) return false;
    const requestedSummonSlot = Number.isInteger(summonSlot) ? summonSlot : null;
    if (requestedSummonSlot !== null) {
      if (requestedSummonSlot < 0 || requestedSummonSlot >= p.board.length || p.board[requestedSummonSlot] !== null) return false;
    }
    const actionPlan = await this.planAction(power, power.effects || [], null, source, automated);
    if (!actionPlan) {
      if (!automated) this.log(`영웅 능력 「${power.name}」 사용을 취소했습니다.`);
      return false;
    }
    if (requestedSummonSlot !== null) {
      const preferredSummon = actionPlan.effects.find(item => item?.effect?.type === 'summon'
        && !item.effect.target
        && item.effect.side !== 'enemy');
      if (!preferredSummon) return false;
      preferredSummon.targets = [this.targetRefForSlot(playerIndex, requestedSummonSlot)];
    }
    if (!this.conditionsMet(power.conditions, source) || !this.costPlanStillPayable(actionPlan.costs)) return false;
    const paidPowerCost = this.effectiveHeroPowerCost(playerIndex);
    if (paidPowerCost > p.mana) return false;
    p.mana -= paidPowerCost;
    this.payAdditionalCosts(actionPlan.costs);
    if (playerIndex === this.state.secondPlayerBonus?.owner && this.state.secondPlayerBonus?.mode === 'heroPowerDiscount'
      && this.state.secondPlayerBonus.heroPowerDiscountAvailable) {
      this.state.secondPlayerBonus.heroPowerDiscountAvailable = false;
    }
    p.hero.powerUsed = true;
    p.stats.heroPowerUses += 1;
    this.recalculateAuras();
    this.log(`${p.name}이 영웅 능력 「${power.name}」을 사용했습니다.`);
    this.changed();
    await this.present('cardPlay', {
      owner: playerIndex,
      cardId: `hero-power-${playerIndex}`,
      cardName: power.name,
      cardType: 'heroPower',
      paidMana: paidPowerCost,
    });
    await this.runPlannedEffects(actionPlan.effects, source, null, { automated: automated === true });
    this.refreshProjectProgress(playerIndex);
    await this.processEventQueue();
    await this.resolveDeaths();
    this.changed();
    return true;
  }

  async planAction(definition, effects, trigger, source, automated) {
    const targetCache = new Map();
    let equipment = null;
    if (definition.type === 'equipment') {
      const equip = definition.equip;
      let targets;
      if (equip.targetKey && targetCache.has(equip.targetKey)) targets = targetCache.get(equip.targetKey);
      else {
        const candidates = this.equipmentTargetCandidates(definition, source);
        targets = await this.resolveTargets(equip.target, source, automated, candidates, '장비를 장착할 아군 하수인을 선택하세요.', null, { kind: 'equipmentHost', definition: equip, card: definition });
        if (equip.targetKey) targetCache.set(equip.targetKey, targets);
      }
      if (!targets.length) return null;
      equipment = { definition: equip, target: targets[0] };
    }
    const costs = await this.planAdditionalCosts(definition.additionalCosts || [], source, automated, targetCache);
    if (!costs) return null;
    const plannedEffects = await this.planEffects(effects, trigger, source, automated, true, targetCache);
    if (!plannedEffects) return null;
    return { equipment, costs, effects: plannedEffects };
  }

  async planAdditionalCosts(costs, source, automated, targetCache = new Map()) {
    const plan = [];
    for (const cost of costs) {
      let targets;
      if (cost.targetKey && targetCache.has(cost.targetKey)) {
        targets = targetCache.get(cost.targetKey);
      } else {
        const candidates = this.costTargetCandidates(cost, source);
        targets = await this.resolveTargets(cost.target, source, automated, candidates, '추가 비용을 지불할 대상을 선택하세요.', null, { kind: 'additionalCost', cost });
        if (cost.targetKey) targetCache.set(cost.targetKey, targets);
      }
      if (!targets.length || !targets.every(target => this.canPayAdditionalCostTarget(cost, target))) return null;
      plan.push({ cost, targets });
      if (!this.costPlanStillPayable(plan)) return null;
    }
    return plan;
  }

  costPlanStillPayable(plan) {
    const totals = new Map();
    for (const { cost, targets } of plan || []) {
      for (const target of targets) {
        if (cost.type !== 'status') {
          if (!this.canPayAdditionalCostTarget(cost, target)) return false;
          continue;
        }
        const key = `${target.kind}:${target.id}:${cost.status}`;
        totals.set(key, (totals.get(key) || 0) + cost.amount);
        if (this.statusStacks(this.statusContainer(target), cost.status) < totals.get(key)) return false;
      }
    }
    return true;
  }

  payAdditionalCosts(plan) {
    for (const { cost, targets } of plan || []) {
      if (cost.type !== 'status') continue;
      for (const target of targets) {
        const statuses = this.statusContainer(target);
        const consumed = consumeStatusState(statuses, cost.status, cost.amount);
        this.log(`${target.label}의 ${cost.status} ${consumed}을(를) 추가 비용으로 소비했습니다.`);
      }
    }
  }

  async triggerBoard(playerIndex, trigger) {
    const units = [...this.player(playerIndex).board].filter(Boolean);
    for (const source of units) {
      this.enqueueTrigger(source, trigger);
      for (const equipment of source.equipment || []) this.enqueueTrigger(equipment, trigger, { host: this.targetRefForUnit(source) });
    }
    const project = this.player(playerIndex).project;
    if (project) this.enqueueTrigger(project, trigger);
    await this.processEventQueue();
    await this.resolveDeaths();
    await this.checkGameResult('hero-defeated');
  }

  enqueueTrigger(source, trigger, context = null) {
    const card = source && !source.hero ? this.card(source.cardId) : null;
    const effects = card?.effects || [];
    if (!effects.some(effect => this.effectMatchesTrigger(effect, trigger) && this.conditionsMet(effect.conditions, source) && this.effectUsageAvailable(effect, source))) return false;
    this.eventQueue.push({ type: 'trigger', trigger, source, effects, context });
    return true;
  }

  enqueueStatusHook(statusId, hook, payload) {
    this.eventQueue.push({ type: 'statusHook', statusId, hook, ...payload });
  }

  async runStatusHook(event) {
    if (event.hook !== 'onDeath') return;
    if (event.statusId === 'explosivePoison') {
      const explosive = getStatusState(event.statuses, 'explosivePoison');
      const poisonStacks = getStatusStacks(event.statuses, 'poison');
      if (!explosive || poisonStacks <= 0) return;
      const source = this.statusSource(explosive, 1 - event.owner);
      const target = this.targetRefForHero(event.owner);
      const dealt = this.dealDamage(target, poisonStacks, source, {
        damageType: 'status',
        status: 'explosivePoison',
      });
      if (dealt > 0) this.log(`${event.label}의 폭독이 폭발해 조종자에게 ${dealt} 피해를 주었습니다.`);
    }
  }

  async processEventQueue() {
    if (this.processingEvents) return;
    if (!this.actionInProgress) this.processedEvents = 0;
    this.processingEvents = true;
    try {
      while (this.eventQueue.length) {
        this.processedEvents += 1;
        if (this.processedEvents > this.maxEventsPerAction) {
          this.eventQueue.length = 0;
          throw new Error(`이벤트 처리 한도(${this.maxEventsPerAction})를 초과했습니다. 순환 효과를 확인하세요.`);
        }
        const event = this.eventQueue.shift();
        if (event.type === 'trigger') {
          // 대상·모드·소환 위치 선택이 있는 발동 효과는 그 카드의 조종자가 직접 처리한다.
          // 테스트 보드와 AI는 같은 요청을 자동 평가한다.
          const interactiveTrigger = (event.effects || []).some(effect =>
            this.effectMatchesTrigger(effect, event.trigger)
            && this.conditionsMet(effect.conditions, event.source)
            && this.effectNeedsInteractiveResolution(effect));
          const automated = interactiveTrigger ? (this.testMode || event.source.owner === 1) : true;
          const deferDeaths = event.trigger === 'onEnter' && this.engineRulesVersion >= 24;
          await this.runEffects(event.effects, event.trigger, event.source, automated, event.context, { deferDeaths });
          if (deferDeaths) await this.resolveDeaths();
        }
        if (event.type === 'statusHook') await this.runStatusHook(event);
        await this.flushPresentation();
      }
    } finally {
      this.processingEvents = false;
    }
    await this.resolveDeaths();
    await this.checkGameResult('hero-defeated');
  }

  effectNeedsInteractiveResolution(effect) {
    if (!effect || typeof effect !== 'object') return false;
    if (SINGLE_CHOICE_SELECTORS.has(effect.target) || SINGLE_CHOICE_SELECTORS.has(effect.secondaryTarget)) return true;
    if (['chooseOne', 'discoverCard', 'consumeHandFuelForDamage'].includes(effect.type)) return true;
    if (this.engineRulesVersion >= 40) {
      if (effect.type === 'summon') return true;
      if (effect.type === 'moveCard' && effect.to === 'board') return true;
      if (effect.type === 'searchCard' && effect.to === 'board') return true;
    }
    return (effect.options || []).some(option => (option.effects || []).some(nested => this.effectNeedsInteractiveResolution(nested)));
  }

  effectMatchesTrigger(effect, trigger) {
    if (trigger === 'onEnter') return effect.trigger === 'onEnter' || effect.trigger === 'onSummon';
    if (trigger) return effect.trigger === trigger;
    return !effect.trigger || effect.trigger === 'onPlay';
  }

  unitPlayEffectMayFizzle(effect, trigger, source) {
    if (trigger !== 'onPlay' || !source?.cardId) return false;
    const sourceCard = this.card(source.cardId);
    if (sourceCard?.type !== 'unit') return false;
    return Boolean(effect?.target || effect?.secondaryTarget);
  }

  effectCandidates(effect, candidates, source) {
    let filtered = [...(candidates || [])];
    if (effect?.filter) {
      filtered = filtered.filter(target => {
        if (target?.kind === 'unit') return this.matchesUnitFilter(target.unit, effect.filter);
        if (target?.kind === 'card') return this.matchesCardFilter(this.card(target.entry?.cardId), effect.filter);
        return true;
      });
    }
    if (effect?.type !== 'moveCard' || effect.to !== 'board') return filtered;
    const sourceCard = source?.cardId ? this.card(source.cardId) : null;
    const reservedForPendingSource = source?.zone === 'pending' && sourceCard?.type === 'unit' ? 1 : 0;
    if (this.boardSummonCapacity(source.owner, null, reservedForPendingSource) <= 0) return [];
    return filtered.filter(target => {
      const cardId = target?.entry?.cardId || target?.unit?.cardId;
      const card = cardId ? this.card(cardId) : null;
      return card?.type === 'unit' && this.admissionConditionsMet(card, source.owner, target.id);
    });
  }

  effectsHavePotentialTargets(effects, trigger, source) {
    const cachedTargets = new Map();
    for (const effect of effects) {
      if (!this.effectMatchesTrigger(effect, trigger) || !this.conditionsMet(effect.conditions, source) || !this.effectUsageAvailable(effect, source)) continue;
      if (effect.type === 'randomEffect') {
        const legalOptions = (effect.options || []).filter(option =>
          this.conditionsMet(option.conditions, source)
          && this.effectsHavePotentialTargets(option.effects || [], null, source));
        if (!legalOptions.length) return false;
        continue;
      }
      if (effect.type === 'chooseOne') {
        const legalOptions = (effect.options || []).filter(option =>
          this.conditionsMet(option.conditions, source)
          && this.effectsHavePotentialTargets(option.effects || [], null, source));
        if (!legalOptions.length) return false;
        continue;
      }
      if (effect.type === 'discoverCard') {
        if (!this.discoverableCards(effect).length) return false;
        continue;
      }
      if (effect.type === 'searchCard') {
        const ids = (Array.isArray(effect.cardIds) ? effect.cardIds : [effect.cardId]).filter(Boolean);
        const found = (effect.fromZones || []).some(zone => this.zoneEntries(source.owner, zone).some(entry => {
          const definition = this.card(entry.cardId);
          const idMatches = ids.length === 0 || ids.includes(entry.cardId);
          return idMatches && (!effect.filter || this.matchesCardFilter(definition, effect.filter));
        }));
        if (!found && Number(effect.fallbackDraw || 0) <= 0) return false;
        if (found && effect.to === 'board' && this.boardSummonCapacity(source.owner) <= 0 && effect.replaceIfBoardFull !== true) return false;
        continue;
      }
      if (effect.type === 'summon' && (this.engineRulesVersion >= 40 || !effect.target)) {
        const owner = effect.side === 'enemy' ? 1 - source.owner : source.owner;
        if (this.boardSummonCapacity(owner) <= 0 && effect.optionalTarget !== true) return false;
        continue;
      }
      let primaryCandidates;
      if (effect.targetKey && cachedTargets.has(effect.targetKey)) primaryCandidates = cachedTargets.get(effect.targetKey);
      else {
        primaryCandidates = this.effectCandidates(effect, this.targetCandidates(effect.target, source), source);
        if (effect.targetKey) cachedTargets.set(effect.targetKey, primaryCandidates);
      }
      if (effectRequiresAvailableTarget(effect) && primaryCandidates.length === 0) {
        if (this.unitPlayEffectMayFizzle(effect, trigger, source)) continue;
        return false;
      }

      if (effect.secondaryTarget) {
        let secondaryCandidates;
        if (effect.secondaryTargetKey && cachedTargets.has(effect.secondaryTargetKey)) secondaryCandidates = cachedTargets.get(effect.secondaryTargetKey);
        else {
          secondaryCandidates = this.effectCandidates(effect, this.targetCandidates(effect.secondaryTarget, source), source);
          if (effect.secondaryTargetKey) cachedTargets.set(effect.secondaryTargetKey, secondaryCandidates);
        }
        if (effect.type === 'connect') {
          const primaryUnits = primaryCandidates.filter(target => target.kind === 'unit').map(target => target.unit);
          secondaryCandidates = secondaryCandidates.filter(target => target.kind === 'unit'
            && primaryUnits.some(first => this.canConnectUnits(first, target.unit)));
        }
        if (effect.distinctSecondaryTarget === true && effect.optionalSecondaryTarget !== true) {
          const hasDistinctPair = primaryCandidates.some(primary => secondaryCandidates.some(secondary => secondary.id !== primary.id));
          if (!hasDistinctPair) {
            if (this.unitPlayEffectMayFizzle(effect, trigger, source)) continue;
            return false;
          }
        }
        if (secondaryCandidates.length === 0 && effect.optionalSecondaryTarget !== true) {
          if (this.unitPlayEffectMayFizzle(effect, trigger, source)) continue;
          return false;
        }
      }
    }
    return true;
  }

  handFuelChoices(effect, source) {
    const cardIds = [...new Set((effect.cardIds || []).filter(Boolean))];
    const counts = cardIds.map(cardId => this.player(source.owner).hand.filter(entry => entry.cardId === cardId).length);
    const choices = [];
    const current = Array(cardIds.length).fill(0);
    const build = index => {
      if (index >= cardIds.length) {
        const total = current.reduce((sum, count) => sum + count, 0);
        const damage = Math.max(0, Number(effect.baseAmount || 0) + total * Number(effect.perCard || 0));
        const fuelCounts = Object.fromEntries(cardIds.map((cardId, cardIndex) => [cardId, current[cardIndex]]));
        const parts = cardIds.map((cardId, cardIndex) => current[cardIndex] > 0 ? `${this.card(cardId)?.name || cardId} ${current[cardIndex]}장` : null).filter(Boolean);
        choices.push({
          kind: 'choice',
          id: `fuel:${source.instanceId || source.cardId}:${current.join('-')}`,
          label: total > 0 ? parts.join(' + ') : '소모하지 않음',
          description: `총 ${total}장 소모 · ${damage} 피해`,
          fuelCounts,
          fuelTotal: total,
          damage,
          score: 0,
        });
        return;
      }
      for (let amount = 0; amount <= counts[index]; amount += 1) {
        current[index] = amount;
        build(index + 1);
      }
    };
    build(0);
    return choices;
  }

  async planEffects(effects, trigger, source, automated, abortOnUnresolved = false, targetCache = new Map(), context = null) {
    const plan = [];
    for (const effect of effects) {
      if (!this.effectMatchesTrigger(effect, trigger) || !this.effectUsageAvailable(effect, source)) continue;
      const conditionsMetNow = this.conditionsMet(effect.conditions, source);
      if (effect.requiresTargetKey) {
        const requiredTargets = targetCache.get(effect.requiresTargetKey);
        if (!Array.isArray(requiredTargets) || requiredTargets.length === 0) continue;
      }
      // 앞선 효과가 통계나 상태를 갱신해 뒤의 무대상 조건부 효과를 활성화할 수 있다.
      // 대상 선택이 필요한 효과는 사전 계획이 불가능하므로 기존처럼 즉시 조건을 검사한다.
      const canDeferConditionCheck = !effect.target && !effect.secondaryTarget && !['chooseOne', 'discoverCard'].includes(effect.type);
      if (!conditionsMetNow && !canDeferConditionCheck) continue;
      if (effect.type === 'consumeHandFuelForDamage') {
        const fuelCandidates = this.handFuelChoices(effect, source);
        const chosenFuel = await this.choose(fuelCandidates, automated, effect.prompt || '소모할 카드를 선택하세요.', {
          source,
          choiceContext: { kind: 'handFuel', effect },
        });
        if (!chosenFuel.length) {
          if (abortOnUnresolved) return null;
          continue;
        }
        const selected = chosenFuel[0];
        const plannedEffect = {
          ...effect,
          selectedFuelCounts: { ...(selected.fuelCounts || {}) },
          selectedFuelCount: Number(selected.fuelTotal || 0),
          resolvedAmount: Number(selected.damage || effect.baseAmount || 0),
        };
        const candidates = this.effectCandidates(plannedEffect, this.targetCandidates(plannedEffect.target, source, context), source);
        const targets = await this.resolveTargets(plannedEffect.target, source, automated, candidates, null, context, { kind: 'effect', effect: plannedEffect });
        if (effectRequiresAvailableTarget(plannedEffect) && targets.length === 0) {
          if (abortOnUnresolved) return null;
          continue;
        }
        plan.push({ effect: plannedEffect, targets, secondaryTargets: [], fuelChoice: selected });
        continue;
      }
      if (effect.type === 'chooseOne') {
        const legalOptions = (effect.options || []).filter(option =>
          this.conditionsMet(option.conditions, source)
          && this.effectsHavePotentialTargets(option.effects || [], null, source));
        const candidates = legalOptions.map((option, index) => ({
          kind: 'choice',
          id: `choice:${effect.choiceId || source.cardId || source.instanceId}:${option.id}`,
          label: option.label,
          description: option.description || '',
          option,
          optionIndex: index,
          score: Number(option.aiScore || 0),
        }));
        const chosen = await this.choose(candidates, automated, effect.prompt || '하나를 선택하세요.', {
          source,
          choiceContext: { kind: 'chooseOne', effect },
        });
        if (!chosen.length) {
          if (abortOnUnresolved) return null;
          continue;
        }
        const nestedEffects = await this.planEffects(chosen[0].option.effects || [], null, source, automated, true, targetCache, context);
        if (!nestedEffects) {
          if (abortOnUnresolved) return null;
          continue;
        }
        plan.push({ effect, targets: chosen, secondaryTargets: [], nestedEffects });
        continue;
      }
      if (effect.type === 'discoverCard') {
        const candidates = this.discoverCandidates(effect);
        const chosen = await this.choose(candidates, automated, effect.prompt || '발견한 카드 중 하나를 선택하세요.', {
          source,
          choiceContext: { kind: 'discoverCard', effect },
        });
        if (!chosen.length) {
          if (abortOnUnresolved) return null;
          continue;
        }
        plan.push({ effect, targets: chosen, secondaryTargets: [] });
        continue;
      }
      if (this.engineRulesVersion >= 40 && effect.type === 'summon') {
        const summonOwner = this.sideOwner(source.owner, effect.side || 'friendly');
        if (this.boardSummonCapacity(summonOwner) <= 0) {
          if (effect.optionalTarget === true) continue;
          if (abortOnUnresolved) return null;
          continue;
        }
        // v40부터 소환 위치는 카드 사용 확정 후 하수인마다 정확히 선택한다.
        // 과거의 chosenFriendlyEmptySlot은 '시작 칸' 앵커였으므로 사전 대상 계획에서 제외한다.
        plan.push({ effect, targets: [], secondaryTargets: [] });
        continue;
      }
      let targets;
      if (effect.targetKey && targetCache.has(effect.targetKey)) {
        targets = targetCache.get(effect.targetKey);
      } else {
        const candidates = this.effectCandidates(effect, this.targetCandidates(effect.target, source, context), source);
        if (effectRequiresAvailableTarget(effect) && candidates.length === 0 && this.unitPlayEffectMayFizzle(effect, trigger, source)) {
          if (effect.targetKey) targetCache.set(effect.targetKey, []);
          continue;
        }
        targets = await this.resolveTargets(effect.target, source, automated, candidates, null, context, { kind: 'effect', effect });
        if (effect.targetKey) targetCache.set(effect.targetKey, targets);
      }
      if (effectRequiresAvailableTarget(effect) && targets.length === 0) {
        if (abortOnUnresolved) return null;
        continue;
      }

      let secondaryTargets = [];
      if (effect.secondaryTarget) {
        const primaryIds = new Set(targets.map(target => target.id));
        const primaryUnits = targets.filter(target => target.kind === 'unit').map(target => target.unit);
        const acceptsSecondary = target => {
          if (effect.distinctSecondaryTarget === true && primaryIds.has(target.id)) return false;
          if (effect.type === 'connect') {
            return !primaryIds.has(target.id)
              && target.kind === 'unit'
              && primaryUnits.some(first => this.canConnectUnits(first, target.unit));
          }
          return true;
        };
        if (effect.secondaryTargetKey && targetCache.has(effect.secondaryTargetKey)) {
          secondaryTargets = targetCache.get(effect.secondaryTargetKey).filter(acceptsSecondary);
        } else {
          const candidates = this.effectCandidates(effect, this.targetCandidates(effect.secondaryTarget, source, context), source)
            .filter(acceptsSecondary);
          const secondaryMessage = effect.type === 'connect'
            ? '연결할 두 번째 하수인을 선택하세요.'
            : effect.type === 'exile'
              ? '두 번째로 임시 유폐할 적 하수인을 선택하세요.'
              : '두 번째 대상을 선택하세요.';
          if (candidates.length === 0 && effect.optionalSecondaryTarget !== true && this.unitPlayEffectMayFizzle(effect, trigger, source)) {
            if (effect.secondaryTargetKey) targetCache.set(effect.secondaryTargetKey, []);
            continue;
          }
          secondaryTargets = await this.resolveTargets(effect.secondaryTarget, source, automated, candidates, secondaryMessage, context, { kind: 'effect', effect, secondary: true });
          if (effect.secondaryTargetKey) targetCache.set(effect.secondaryTargetKey, secondaryTargets);
        }
        if (!secondaryTargets.length && effect.optionalSecondaryTarget !== true) {
          if (abortOnUnresolved) return null;
          continue;
        }
      }
      plan.push({ effect, targets, secondaryTargets });
    }
    return plan;
  }

  async runEffects(effects, trigger, source, automated, context = null, resolutionOptions = {}) {
    const plan = await this.planEffects(effects, trigger, source, automated, false, new Map(), context);
    await this.runPlannedEffects(plan || [], source, context, { ...resolutionOptions, automated: automated === true });
    return true;
  }

  effectResolutionStep(effect = {}) {
    return {
      type: effect.type || 'effect',
      amount: Number.isFinite(Number(effect.resolvedAmount ?? effect.amount)) ? Number(effect.resolvedAmount ?? effect.amount) : null,
      attack: Number.isFinite(Number(effect.attack)) ? Number(effect.attack) : null,
      health: Number.isFinite(Number(effect.health)) ? Number(effect.health) : null,
      status: effect.status || null,
      to: effect.to || null,
      cardId: effect.cardId || null,
      conditional: Array.isArray(effect.conditions) && effect.conditions.length > 0,
    };
  }

  async runPlannedEffects(plan, source, context = null, resolutionOptions = {}) {
    const deferDeaths = resolutionOptions.deferDeaths === true;
    const sourceCardName = this.card(source.cardId)?.name || (source.hero ? this.player(source.owner)?.hero?.power?.name : null) || '효과';
    const resolutionSteps = (plan || []).map(({ effect }) => this.effectResolutionStep(effect));
    const resolutionId = resolutionSteps.length > 1
      ? `effect-${this.state.turn}-${++this.effectResolutionSequence}`
      : null;
    const resolutionFor = currentIndex => resolutionId ? {
      id: resolutionId,
      sourceCardId: source.cardId || null,
      sourceCardName,
      currentIndex,
      total: resolutionSteps.length,
      steps: resolutionSteps,
    } : null;

    for (let planIndex = 0; planIndex < plan.length; planIndex += 1) {
      const { effect, targets, secondaryTargets = [], nestedEffects = [], fuelChoice = null } = plan[planIndex];
      if (!this.conditionsMet(effect.conditions, source) || !this.effectUsageAvailable(effect, source)) continue;
      // 앞선 소환이 마지막 빈 칸을 사용했다면 뒤의 소환은 선택·연출 단계에 올리지 않는다.
      // 지그문트처럼 서로 다른 하수인을 연속 소환하는 효과가 빈 칸 없는 선택 상태에 남는 것을 막는다.
      if (this.engineRulesVersion >= 40 && effect.type === 'summon') {
        const summonOwner = this.sideOwner(source.owner, effect.side || 'friendly');
        if (this.boardSummonCapacity(summonOwner) <= 0) continue;
      }
      const effectResolution = resolutionFor(planIndex);
      this.consumeEffectUsage(effect, source);
      if (fuelChoice) {
        this.log(`${sourceCardName}: ${fuelChoice.label}을(를) 연료로 선택했습니다.`);
        await this.present('choice', {
          effectType: effect.type,
          owner: source.owner,
          sourceId: source.instanceId || null,
          sourceCardId: source.cardId || null,
          choiceId: fuelChoice.id,
          choiceLabel: fuelChoice.label,
          effectResolution,
        });
      }
      if (effect.type === 'chooseOne') {
        const choice = targets?.[0];
        if (choice) this.log(`${sourceCardName}: 「${choice.label}」을(를) 선택했습니다.`);
        await this.present('choice', {
          effectType: effect.type,
          owner: source.owner,
          sourceId: source.instanceId || null,
          sourceCardId: source.cardId || null,
          choiceId: choice?.id || null,
          choiceLabel: choice?.label || null,
          effectResolution,
        });
        await this.runPlannedEffects(nestedEffects, source, context, resolutionOptions);
        if (!deferDeaths) await this.resolveDeaths();
        if (!this.processingEvents) await this.checkGameResult('hero-defeated');
        if (this.isGameOver()) break;
        continue;
      }
      await this.present('effect', {
        effectType: effect.type,
        owner: source.owner,
        sourceId: source.instanceId || null,
        sourceCardId: source.cardId || null,
        sourceCardName,
        targetIds: [...targets, ...secondaryTargets].map(target => target.id),
        amount: effect.resolvedAmount ?? effect.amount ?? null,
        attack: effect.attack ?? null,
        health: effect.health ?? null,
        status: effect.status || null,
        to: effect.to || null,
        cardId: effect.cardId || null,
        cardIds: effect.cardIds || null,
        fromZones: effect.fromZones || null,
        replaceIfBoardFull: effect.replaceIfBoardFull === true,
        randomSequence: context?.randomSequence || null,
        effectResolution,
      });
      await this.applyEffect(effect, source, targets, context, secondaryTargets, {
        automated: resolutionOptions.automated === true,
      });
      if (!deferDeaths) await this.resolveDeaths();
      if (!this.processingEvents) await this.checkGameResult('hero-defeated');
      if (this.isGameOver()) break;
    }
    if (resolutionId && !this.isGameOver()) {
      await this.present('effectSequenceEnd', {
        owner: source.owner,
        sourceId: source.instanceId || null,
        sourceCardId: source.cardId || null,
        effectResolution: {
          id: resolutionId,
          sourceCardId: source.cardId || null,
          sourceCardName,
          currentIndex: resolutionSteps.length - 1,
          total: resolutionSteps.length,
          steps: resolutionSteps,
          complete: true,
        },
      });
    }
  }

  allUnits(playerIndex) { return this.player(playerIndex).board.filter(Boolean); }

  targetRefForUnit(unit) { return { kind: 'unit', owner: unit.owner, id: unit.instanceId, label: this.card(unit.cardId).name, unit }; }
  targetRefForHero(owner) { return { kind: 'hero', owner, id: `hero-${owner}`, label: this.player(owner).hero.name }; }
  targetRefForSlot(owner, slotIndex) {
    return { kind: 'slot', owner, slotIndex, id: `slot-${owner}-${slotIndex}`, label: `${slotIndex + 1}번 소환 칸` };
  }
  targetRefForEquipment(entry, host) {
    return {
      kind: 'equipment',
      owner: entry.owner,
      id: entry.instanceId,
      label: `${this.card(entry.cardId).name} (${this.card(host.cardId).name} 장착)`,
      entry,
      host,
    };
  }
  targetRefForCard(entry, zone = entry.zone, owner = entry.owner) {
    return {
      kind: 'card',
      owner,
      zone,
      id: entry.instanceId,
      label: `${this.card(entry.cardId).name} (${this.zoneLabel(zone)})`,
      entry,
    };
  }

  zoneLabel(zone) {
    return { deck: '덱', hand: '손패', graveyard: '무덤', exile: '유폐 공간', board: '전장', equipment: '장비', project: '프로젝트 슬롯' }[zone] || zone;
  }

  cardEntries(owner, zone, predicate = () => true) {
    return this.zoneEntries(owner, zone).filter(entry => predicate(this.card(entry.cardId), entry));
  }

  targetCandidates(selector, source, context = null) {
    if (!selector) return [];
    const owner = source.owner;
    const sourceCard = source.cardId ? this.card(source.cardId) : null;
    const sourceOnBoard = !source.hero && this.player(owner).board.some(unit => unit?.instanceId === source.instanceId);
    const friendly = this.allUnits(owner);
    // 사용 전 검사 중인 하수인만 소환 시 효과의 아군 대상으로 취급한다.
    if (!source.hero && sourceCard?.type === 'unit' && source.zone === 'pending' && !sourceOnBoard) friendly.push(source);
    const enemy = this.allUnits(1 - owner);
    const acceptsCardEffect = unit => unit.instanceId === source.instanceId || !(unit.tags || []).includes('immune');
    const effectableRef = ref => ref?.kind !== 'unit' || acceptsCardEffect(ref.unit);
    const friendlyEffectable = friendly.filter(acceptsCardEffect);
    // 손에서 사용 준비 중인 하수인은 전체 아군 효과에는 포함될 수 있지만,
    // 아직 전장에 놓이지 않았으므로 '선택한 아군 하수인'의 직접 선택 후보가 될 수 없다.
    const chosenFriendlyEffectable = friendlyEffectable.filter(unit => sourceOnBoard || source.zone !== 'pending' || unit.instanceId !== source.instanceId);
    const enemyEffectable = enemy.filter(acceptsCardEffect);
    const mapUnits = units => units.map(unit => this.targetRefForUnit(unit));
    const friendlyEquipment = friendlyEffectable.flatMap(host => (host.equipment || []).map(entry => this.targetRefForEquipment(entry, host)));
    const enemyEquipment = enemyEffectable.flatMap(host => (host.equipment || []).map(entry => this.targetRefForEquipment(entry, host)));
    const graveUnits = this.cardEntries(owner, 'graveyard', card => card?.type === 'unit');
    const graveCards = this.cardEntries(owner, 'graveyard');
    const exileCards = this.cardEntries(owner, 'exile');
    const selectors = {
      self: () => {
        if (source.hero) return [this.targetRefForHero(owner)];
        if (sourceCard?.type === 'unit') return [this.targetRefForUnit(source)];
        if (sourceCard?.type === 'equipment') {
          const located = source.instanceId ? this.locateEquipmentInstance(source.instanceId) : null;
          return located ? [this.targetRefForEquipment(located.entry, located.host)] : [];
        }
        return [];
      },
      equippedHost: () => {
        const located = source.instanceId ? this.locateEquipmentInstance(source.instanceId) : null;
        if (located) return [this.targetRefForUnit(located.host)];
        return context?.host ? [context.host] : [];
      },
      selfCard: () => {
        const located = source.instanceId ? this.locateCardInstance(source.instanceId) : null;
        if (located) return [this.targetRefForCard(located.entry, located.zone, located.owner)];
        const equipped = source.instanceId ? this.locateEquipmentInstance(source.instanceId) : null;
        return equipped ? [this.targetRefForEquipment(equipped.entry, equipped.host)] : [];
      },
      eventSource: () => context?.damageEvent?.sourceRef && effectableRef(context.damageEvent.sourceRef) ? [context.damageEvent.sourceRef] : [],
      eventSourceUnit: () => context?.damageEvent?.sourceRef?.kind === 'unit' && effectableRef(context.damageEvent.sourceRef) ? [context.damageEvent.sourceRef] : [],
      eventTarget: () => context?.damageEvent?.targetRef && effectableRef(context.damageEvent.targetRef) ? [context.damageEvent.targetRef] : [],
      deathSourceUnit: () => {
        const sourceId = context?.deathRecord?.deathSourceInstanceId;
        const sourceUnit = sourceId ? this.findBoardUnit(sourceId) : null;
        return sourceUnit && !sourceUnit.tags.includes('immune') ? [this.targetRefForUnit(sourceUnit)] : [];
      },
      friendlyHero: () => [this.targetRefForHero(owner)],
      branchTarget: () => context?.branchTarget ? [context.branchTarget] : [],
      damagedFriendlyHero: () => {
        const hero = this.player(owner).hero;
        return hero.health < hero.maxHealth ? [this.targetRefForHero(owner)] : [];
      },
      enemyHero: () => [this.targetRefForHero(1 - owner)],
      allFriendlyUnits: () => mapUnits(friendlyEffectable),
      allOtherFriendlyUnits: () => mapUnits(friendlyEffectable.filter(unit => unit.instanceId !== source.instanceId)),
      allEnemyUnits: () => mapUnits(enemyEffectable),
      randomEnemyUnit: () => mapUnits(enemyEffectable),
      randomEnemy: () => [...mapUnits(enemyEffectable), this.targetRefForHero(1 - owner)],
      chosenFriendlyUnit: () => mapUnits(chosenFriendlyEffectable),
      chosenOtherFriendlyUnit: () => mapUnits(chosenFriendlyEffectable.filter(unit => unit.instanceId !== source.instanceId)),
      chosenPoisonedFriendlyUnit: () => mapUnits(chosenFriendlyEffectable.filter(unit => this.statusStacks(unit.statuses, 'poison') > 0)),
      chosenAfflictedFriendlyUnit: () => mapUnits(chosenFriendlyEffectable.filter(unit => hasNegativeStatus(unit.statuses))),
      chosenRecoverableFriendlyUnit: () => mapUnits(chosenFriendlyEffectable.filter(unit => unit.health < unit.maxHealth || hasNegativeStatus(unit.statuses))),
      chosenEquippedFriendlyUnit: () => mapUnits(chosenFriendlyEffectable.filter(unit => (unit.equipment || []).length > 0)),
      chosenEnemyUnit: () => mapUnits(enemyEffectable.filter(unit => !unit.tags.includes('stealth'))),
      chosenPoisonedEnemyUnit: () => mapUnits(enemyEffectable.filter(unit => !unit.tags.includes('stealth') && this.statusStacks(unit.statuses, 'poison') > 0)),
      chosenEnemy: () => [...mapUnits(enemyEffectable.filter(unit => !unit.tags.includes('stealth'))), this.targetRefForHero(1 - owner)],
      chosenEnemyUnitOrDamagedFriendlyHero: () => [
        ...mapUnits(enemyEffectable.filter(unit => !unit.tags.includes('stealth'))),
        ...(this.player(owner).hero.health < this.player(owner).hero.maxHealth ? [this.targetRefForHero(owner)] : []),
      ],
      chosenFriendlyGraveyardUnit: () => graveUnits.map(entry => this.targetRefForCard(entry, 'graveyard', owner)),
      randomFriendlyGraveyardUnit: () => graveUnits.map(entry => this.targetRefForCard(entry, 'graveyard', owner)),
      randomFriendlyGraveyardCard: () => graveCards.map(entry => this.targetRefForCard(entry, 'graveyard', owner)),
      allFriendlyGraveyardUnits: () => graveUnits.map(entry => this.targetRefForCard(entry, 'graveyard', owner)),
      chosenFriendlyExileCard: () => exileCards.map(entry => this.targetRefForCard(entry, 'exile', owner)),
      randomFriendlyExileCard: () => exileCards.map(entry => this.targetRefForCard(entry, 'exile', owner)),
      chosenFriendlyEquipment: () => friendlyEquipment,
      chosenEnemyEquipment: () => enemyEquipment,
      allFriendlyEquipment: () => friendlyEquipment,
      allEnemyEquipment: () => enemyEquipment,
      chosenUnit: () => [...mapUnits(chosenFriendlyEffectable), ...mapUnits(enemyEffectable.filter(unit => !unit.tags.includes('stealth')))],
      chosenConnectedUnit: () => [...mapUnits(chosenFriendlyEffectable.filter(unit => (unit.links || []).length > 0)), ...mapUnits(enemyEffectable.filter(unit => (unit.links || []).length > 0 && !unit.tags.includes('stealth')))],
      chosenConnectedEnemyUnit: () => mapUnits(enemyEffectable.filter(unit => (unit.links || []).length > 0 && !unit.tags.includes('stealth'))),
      chosenOtherUnit: () => [...mapUnits(chosenFriendlyEffectable.filter(unit => unit.instanceId !== source.instanceId)), ...mapUnits(enemyEffectable.filter(unit => unit.instanceId !== source.instanceId && !unit.tags.includes('stealth')))],
      chosenDamagedFriendlyUnit: () => mapUnits(chosenFriendlyEffectable.filter(unit => unit.health < unit.maxHealth)),
      allDamagedFriendlyUnits: () => mapUnits(friendlyEffectable.filter(unit => unit.health < unit.maxHealth)),
      chosenConnectedFriendlyUnit: () => mapUnits(chosenFriendlyEffectable.filter(unit => (unit.links || []).length > 0)),
      allConnectedFriendlyUnits: () => mapUnits(sourceCard?.type === 'unit' ? this.connectedFriendlyUnits(source).map(item => item.unit).filter(acceptsCardEffect) : []),
      chosenFriendlyEmptySlot: () => this.boardSummonCapacity(owner) > 0
        ? this.player(owner).board
          .map((unit, slotIndex) => unit === null ? this.targetRefForSlot(owner, slotIndex) : null)
          .filter(Boolean)
        : [],
    };
    return selectors[selector] ? selectors[selector]() : [];
  }

  async resolveTargets(selector, source, automated, candidatesOverride = null, messageOverride = null, context = null, choiceContext = null) {
    if (!selector) return [];
    const candidates = candidatesOverride || this.targetCandidates(selector, source, context);
    if (SINGLE_CHOICE_SELECTORS.has(selector)) return this.choose(candidates, automated, messageOverride || this.targetMessage(selector), { selector, source, context, choiceContext });
    if (RANDOM_SINGLE_SELECTORS.has(selector)) return this.randomOne(candidates);
    return candidates;
  }

  targetMessage(selector) {
    return {
      chosenFriendlyUnit: '아군 하수인을 선택하세요.',
      chosenPoisonedFriendlyUnit: '중독된 아군 하수인을 선택하세요.',
      chosenAfflictedFriendlyUnit: '부정적 상태에 걸린 아군 하수인을 선택하세요.',
      chosenRecoverableFriendlyUnit: '부정적 상태를 제거하거나 회복할 아군 하수인을 선택하세요.',
      chosenEnemyUnit: '적 하수인을 선택하세요.',
      chosenPoisonedEnemyUnit: '중독된 적 하수인을 선택하세요.',
      chosenEnemy: '적 대상을 선택하세요.',
      chosenEnemyUnitOrDamagedFriendlyHero: '피해를 줄 적 하수인 또는 회복할 내 영웅을 선택하세요.',
      chosenFriendlyGraveyardUnit: '부활시킬 아군 하수인을 선택하세요.',
      chosenFriendlyExileCard: '유폐 공간의 카드를 선택하세요.',
      chosenEquippedFriendlyUnit: '장비가 장착된 아군 하수인을 선택하세요.',
      chosenFriendlyEquipment: '파괴할 아군 장비를 선택하세요.',
      chosenEnemyEquipment: '파괴할 적 장비를 선택하세요.',
      chosenUnit: '하수인을 선택하세요.',
      chosenConnectedUnit: '연결된 하수인을 선택하세요.',
      chosenConnectedEnemyUnit: '연결된 적 하수인을 선택하세요.',
      chosenOtherUnit: '다른 하수인을 선택하세요.',
      chosenDamagedFriendlyUnit: '봉합할 상처 입은 아군 하수인을 선택하세요.',
      chosenConnectedFriendlyUnit: '연결된 아군 하수인을 선택하세요.',
      chosenFriendlyEmptySlot: '소환을 시작할 빈 칸을 선택하세요.',
    }[selector] || '대상을 선택하세요.';
  }

  randomOne(items) { return items.length ? [items[this.randomInt(items.length)]] : []; }

  async choose(candidates, automated, message, metadata = {}) {
    if (!candidates.length) return [];
    if (this.replayTargetIds) {
      const expectedId = this.replayTargetIds[this.replayTargetCursor++];
      // 구버전 자동 대상 선택과 개선된 평가 AI 모두 대상 선택마다 RNG를 한 번 소비한다.
      // 리플레이에서는 기록된 대상을 사용하고 상태 해시로 변조 여부를 검증한다.
      if (automated) this.randomInt(candidates.length);
      const replayChoice = candidates.find(candidate => candidate.id === expectedId);
      return replayChoice ? [replayChoice] : [];
    }
    let chosen = null;
    if (automated) {
      chosen = chooseAutomatedTarget(this, candidates, metadata);
    } else {
      const request = createActionRequest({
        id: `engine-action-${++this.actionRequestSequence}`,
        candidates,
        message,
        metadata,
        source: metadata?.source,
      });
      this.pendingActionRequest = request;
      this.hooks.onActionState?.({ stage: 'awaiting-choice', request });
      try {
        chosen = typeof this.hooks.requestAction === 'function'
          ? await this.hooks.requestAction(request)
          : await this.hooks.requestTarget(candidates, message, metadata);
      } finally {
        this.pendingActionRequest = null;
        this.hooks.onActionState?.({ stage: 'choice-resolved', request, choice: chosen || null });
      }
    }
    if (chosen && this.currentRecordedAction) this.currentRecordedAction.targets.push({ id: chosen.id, kind: chosen.kind, owner: chosen.owner });
    return chosen ? [chosen] : [];
  }

  actionStateSnapshot() {
    return {
      protocolVersion: this.actionProtocolVersion,
      actionInProgress: Boolean(this.actionInProgress || this.state?.actionLocked),
      request: this.pendingActionRequest || null,
    };
  }

  applyPermanentBuff(unit, attack = 0, health = 0) {
    this.ensureUnitLayers(unit);
    unit.attackBuff += attack;
    unit.healthBuff += health;
  }

  applyTemporaryTurnBuff(unit, { attack = 0, health = 0, grantTags = [] } = {}) {
    if (!unit) return false;
    this.ensureUnitLayers(unit);
    unit.temporaryAttackBuff += Number(attack) || 0;
    unit.temporaryHealthBuff += Number(health) || 0;
    for (const tag of grantTags || []) {
      if (typeof tag !== 'string' || !tag) continue;
      if (!unit.temporaryGrantedTags.includes(tag)) unit.temporaryGrantedTags.push(tag);
      if (!unit.tags.includes(tag)) unit.tags.push(tag);
    }
    unit.temporaryBonusExpiresTurn = this.state.turn;
    if ((grantTags || []).some(tag => tag === 'charge' || tag === 'rush') && unit.attacked !== true) unit.canAttack = true;
    this.recalculateAuras();
    return true;
  }

  async clearExpiredTemporaryBonuses(turn = this.state.turn) {
    let changed = false;
    for (const player of this.state.players) {
      for (const unit of player.board.filter(Boolean)) {
        this.ensureUnitLayers(unit);
        if (!Number.isInteger(unit.temporaryBonusExpiresTurn) || unit.temporaryBonusExpiresTurn > turn) continue;
        const nativeTags = new Set(this.card(unit.cardId)?.tags || []);
        const equipmentTags = new Set(unit.equipmentGrantedTags || []);
        const auraTags = new Set(unit.auraGrantedTags || []);
        const persistentTags = new Set(unit.persistentGrantedTags || []);
        for (const tag of unit.temporaryGrantedTags || []) {
          if (!nativeTags.has(tag) && !equipmentTags.has(tag) && !auraTags.has(tag) && !persistentTags.has(tag)) unit.tags = unit.tags.filter(current => current !== tag);
        }
        unit.temporaryAttackBuff = 0;
        unit.temporaryHealthBuff = 0;
        unit.temporaryGrantedTags = [];
        unit.temporaryBonusExpiresTurn = null;
        changed = true;
      }
    }
    if (!changed) return false;
    this.recalculateAuras();
    await this.resolveDeaths();
    return true;
  }

  applyEquipmentAttachedBonus(host) {
    if (!host) return false;
    const card = this.card(host.cardId);
    const bonus = card?.equipmentAttachedBuff;
    if (!bonus || (bonus.once === true && host.equipmentAttachedBonusUsed === true)) return false;
    this.applyPermanentBuff(host, Number(bonus.attack) || 0, Number(bonus.health) || 0);
    if (bonus.once === true) host.equipmentAttachedBonusUsed = true;
    this.recalculateAuras();
    this.log(`${card.name}이(가) 장비를 받아 ${bonus.attack ? `공격력 +${bonus.attack}` : ''}${bonus.attack && bonus.health ? ', ' : ''}${bonus.health ? `생명력 +${bonus.health}` : ''}을 얻었습니다.`);
    return true;
  }

  applyPendingHeavyMachineArmor(unit) {
    if (!unit || this.engineRulesVersion < 24) return 0;
    const card = this.card(unit.cardId);
    const player = this.player(unit.owner);
    const reserve = Math.max(0, Number(player.stats?.heavyMachineArmorReserve) || 0);
    if (reserve <= 0 || Number(card?.cost || 0) < 5 || !(card?.tags || []).includes('machine')) return 0;
    player.stats.heavyMachineArmorReserve = 0;
    this.applyPermanentBuff(unit, 0, reserve);
    this.log(`${card.name}이(가) 비축된 선행 장갑을 이어받아 생명력 +${reserve}을 얻었습니다.`);
    return reserve;
  }

  entryResolutionOrder(units = []) {
    const active = this.state.active;
    return [...units].filter(Boolean).sort((a, b) => {
      const ownerA = a.owner === active ? 0 : 1;
      const ownerB = b.owner === active ? 0 : 1;
      if (ownerA !== ownerB) return ownerA - ownerB;
      const slotA = this.boardSlotOf(a);
      const slotB = this.boardSlotOf(b);
      if (slotA !== slotB) return slotA - slotB;
      return String(a.instanceId).localeCompare(String(b.instanceId));
    });
  }

  async finalizeEntryBatch(units = []) {
    const present = units.filter(unit => unit && this.findBoardUnit(unit.instanceId));
    if (!present.length) return [];
    this.recalculateAuras();
    const owners = new Set();
    for (const unit of this.entryResolutionOrder(present)) {
      owners.add(unit.owner);
      this.enqueueTrigger(unit, 'onEnter', { simultaneousEntry: present.map(entry => entry.instanceId) });
    }
    if (this.engineRulesVersion >= 19) for (const owner of owners) this.refreshProjectProgress(owner);
    await this.processEventQueue();
    return present;
  }

  cardEntryFromUnit(unit, zone) {
    return this.makeZoneCard(unit.cardId, unit.owner, unit.instanceId, zone, {
      statuses: deepClone(unit.statuses || {}),
      lastKnownState: {
        attack: unit.attack,
        health: unit.health,
        maxHealth: unit.maxHealth,
        tags: [...(unit.tags || [])],
        token: unit.token === true,
        equipment: (unit.equipment || []).map(entry => entry.cardId),
        links: [...(unit.links || [])],
      },
    });
  }

  attachEquipment(handEntry, host, source = null) {
    if (!handEntry || !host || host.health <= 0) return null;
    const card = this.card(handEntry.cardId);
    if (!card || card.type !== 'equipment') return null;
    this.ensureUnitLayers(host);
    const limit = this.engineRulesVersion >= 2 ? (this.data.settings.maxEquipmentPerUnit || 1) : Number.POSITIVE_INFINITY;
    while (host.equipment.length >= limit) {
      const replaced = host.equipment[0];
      this.log(`${this.card(replaced.cardId).name}이(가) 새 장비로 교체됩니다.`);
      this.detachEquipment(replaced, host, { destroyed: true, reason: 'replaced' });
    }
    const entry = this.normalizeZoneEntry(handEntry, handEntry.owner, 'equipment');
    entry.zone = 'equipment';
    entry.hostInstanceId = host.instanceId;
    host.equipment.push(entry);
    if (source) Object.assign(source, deepClone(entry));
    this.recalculateAuras();
    return entry;
  }

  detachEquipment(entry, host, { destroyed = true, reason = 'destroyed', toGraveyard = true } = {}) {
    if (!entry || !host) return false;
    this.ensureUnitLayers(host);
    const index = host.equipment.findIndex(item => item.instanceId === entry.instanceId);
    if (index < 0) return false;
    const [removed] = host.equipment.splice(index, 1);
    removed.zone = toGraveyard ? 'graveyard' : 'detached';
    delete removed.hostInstanceId;
    if (toGraveyard) this.player(removed.owner).graveyard.push(removed);
    if (destroyed) this.player(removed.owner).stats.equipmentDestroyed += 1;
    const card = this.card(removed.cardId);
    this.log(`${card.name}이(가) ${this.card(host.cardId).name}에게서 해제${toGraveyard ? '되어 무덤으로 갔' : '되었'}습니다.`);
    this.enqueueTrigger({ ...removed, zone: 'graveyard' }, 'onUnequip', {
      host: this.targetRefForUnit(host),
      reason,
    });
    this.recalculateAuras();
    return true;
  }

  detachAllEquipment(host, reason = 'host-left') {
    for (const entry of [...(host.equipment || [])]) this.detachEquipment(entry, host, { destroyed: true, reason });
  }

  orderedSummonSlots(owner, preferredSlot = null) {
    const board = this.player(owner).board;
    if (!Number.isInteger(preferredSlot) || preferredSlot < 0 || preferredSlot >= board.length) {
      return board.map((_, index) => index);
    }
    const order = [preferredSlot];
    for (let distance = 1; distance < board.length; distance += 1) {
      const left = preferredSlot - distance;
      const right = preferredSlot + distance;
      if (left >= 0) order.push(left);
      if (right < board.length) order.push(right);
    }
    return order;
  }

  summonPlacementCandidates(owner, { allowOccupied = false, excludeCardId = null } = {}) {
    const board = this.player(owner)?.board || [];
    return board.map((unit, slotIndex) => {
      if (!allowOccupied && unit !== null) return null;
      if (allowOccupied && (!unit || (excludeCardId && unit.cardId === excludeCardId))) return null;
      const ref = this.targetRefForSlot(owner, slotIndex);
      if (!unit) return ref;
      const name = this.card(unit.cardId)?.name || unit.cardId;
      return {
        ...ref,
        occupiedUnitId: unit.instanceId,
        occupiedCardId: unit.cardId,
        description: `${name}을(를) 희생하고 이 칸을 사용합니다.`,
      };
    }).filter(Boolean);
  }

  summonPlacementAutomated(source, automated = false) {
    return automated === true || this.testMode || source?.owner === 1;
  }

  async chooseSummonPlacement(owner, source, automated = false, {
    cardId = null,
    ordinal = 1,
    total = 1,
    allowOccupied = false,
    excludeCardId = null,
    message = null,
  } = {}) {
    const card = this.card(cardId);
    if (!allowOccupied && Number.isInteger(card?.engineerHeartSlot)) {
      const fixedSlot = this.actualSlotForControllerNumber(owner, card.engineerHeartSlot);
      return fixedSlot >= 0 && this.player(owner)?.board?.[fixedSlot] === null
        ? this.targetRefForSlot(owner, fixedSlot)
        : null;
    }
    const candidates = this.summonPlacementCandidates(owner, { allowOccupied, excludeCardId });
    if (!candidates.length) return null;
    const cardName = card?.name || '하수인';
    const orderText = total > 1 ? ` (${ordinal}/${total})` : '';
    const chosen = await this.choose(
      candidates,
      this.summonPlacementAutomated(source, automated),
      message || `${cardName}${orderText}의 소환 위치를 선택하세요.`,
      {
        source,
        cancelable: false,
        choiceContext: {
          kind: 'summonPlacement',
          effect: { type: 'summon', cardId, side: owner === source?.owner ? 'friendly' : 'enemy' },
          cardId,
          summonOwner: owner,
          ordinal,
          total,
          allowOccupied,
        },
      },
    );
    return chosen[0] || null;
  }

  transformUnitIntoTarget(sourceUnit, targetUnit) {
    if (!sourceUnit || !targetUnit) return false;
    const sourceLocation = this.findBoardUnit(sourceUnit.instanceId);
    const targetCard = this.card(targetUnit.cardId);
    if (!sourceLocation || !targetCard || targetCard.type !== 'unit') return false;
    const owner = sourceUnit.owner;
    const slot = this.player(owner).board.findIndex(unit => unit?.instanceId === sourceUnit.instanceId);
    if (slot < 0) return false;

    const previousCard = this.card(sourceUnit.cardId);
    const preserved = {
      instanceId: sourceUnit.instanceId,
      owner,
      summonedTurn: sourceUnit.summonedTurn,
      attacked: sourceUnit.attacked === true,
      wasAttackReady: sourceUnit.canAttack === true,
    };
    this.disconnectAllConnections(sourceUnit, { silent: true });
    this.detachAllEquipment(sourceUnit, 'transform');

    const transformed = this.makeUnit(targetUnit.cardId, owner, preserved.instanceId);
    transformed.summonedTurn = preserved.summonedTurn;
    transformed.attacked = preserved.attacked;
    transformed.canAttack = !transformed.attacked && (preserved.wasAttackReady || transformed.canAttack);
    transformed.transformedFromCardId = previousCard?.id || sourceUnit.cardId;
    transformed.transformedByCopyingCardId = targetUnit.cardId;

    for (const key of Object.keys(sourceUnit)) delete sourceUnit[key];
    Object.assign(sourceUnit, transformed);
    this.player(owner).board[slot] = sourceUnit;
    this.recalculateAuras();
    this.log(`${previousCard?.name || '하수인'}이(가) ${targetCard.name}(으)로 변신했습니다.`);
    return true;
  }

  applySummonTransform(unit, transform = null) {
    if (!unit || !transform || typeof transform !== 'object') return unit;
    if (Number.isInteger(transform.baseAttack) && transform.baseAttack >= 0) {
      unit.baseAttack = transform.baseAttack;
      unit.attack = transform.baseAttack;
    }
    if (Number.isInteger(transform.baseHealth) && transform.baseHealth >= 1) {
      unit.baseHealth = transform.baseHealth;
      unit.health = transform.baseHealth;
      unit.maxHealth = transform.baseHealth;
    }
    for (const tag of transform.grantTags || []) {
      if (typeof tag === 'string' && tag && !unit.tags.includes(tag)) unit.tags.push(tag);
    }
    if (transform.suppressIntrinsicAuras === true) unit.suppressIntrinsicAuras = true;
    if (unit.tags.some(tag => tag === 'charge' || tag === 'rush')) unit.canAttack = true;
    return unit;
  }

  async summonUnit(cardId, owner, {
    instanceId,
    fromZone = null,
    bypassAdmission = false,
    preferredSlot = null,
    strictSlot = false,
    summonTransform = null,
    entryBatch = null,
    suppressEntryTriggers = false,
    countAsSummon = true,
  } = {}) {
    const p = this.player(owner);
    const card = this.card(cardId);
    const candidateSlots = strictSlot === true
      ? (Number.isInteger(preferredSlot) ? [preferredSlot] : [])
      : this.orderedSummonSlots(owner, preferredSlot);
    const slot = this.boardSummonCapacity(owner) > 0
      ? (candidateSlots.find(index => index >= 0 && index < p.board.length && p.board[index] === null) ?? -1)
      : -1;
    if (!card || card.type !== 'unit' || slot < 0) return null;
    if (!bypassAdmission && !this.admissionConditionsMet(card, owner, instanceId)) return null;
    const unit = this.applySummonTransform(this.makeUnit(cardId, owner, instanceId), summonTransform);
    p.board[slot] = unit;
    if (countAsSummon) this.recordUnitSummoned(owner, cardId, { refresh: false });
    if (fromZone === 'graveyard') p.stats.unitsResurrected += 1;
    if (countAsSummon) this.applyPendingHeavyMachineArmor(unit);
    if (fromZone === 'exile' && card.returnFromExileTemporaryBuff) {
      this.applyTemporaryTurnBuff(unit, card.returnFromExileTemporaryBuff);
    }
    if (countAsSummon) this.recordEngineerHeartCorrectSummon(unit);
    if (!suppressEntryTriggers) this.log(`${p.name}의 전장에 ${card.name}이(가) 소환되었습니다.`);
    if (suppressEntryTriggers) {
      this.recalculateAuras();
      return unit;
    }
    if (Array.isArray(entryBatch)) {
      entryBatch.push(unit);
      return unit;
    }
    await this.finalizeEntryBatch([unit]);
    return unit;
  }

  async createCardInZone(cardId, owner, zone, { shuffle = false, costReduction = 0, minimumCost = 0, overflowZone = 'graveyard' } = {}) {
    const p = this.player(owner);
    const card = this.card(cardId);
    if (!card || !['deck', 'hand', 'graveyard', 'exile'].includes(zone)) return null;
    const entry = this.makeZoneCard(cardId, owner, undefined, zone, { created: true });
    const reduction = Math.max(0, Math.trunc(Number(costReduction) || 0));
    const minimum = Math.max(0, Math.trunc(Number(minimumCost) || 0));
    if (reduction > 0) entry.costAdjustment = (Number(entry.costAdjustment) || 0) - reduction;
    if (minimum > 0) entry.minimumCost = Math.max(Number(entry.minimumCost) || 0, minimum);
    if (zone === 'hand' && p.hand.length >= 10) {
      const destination = overflowZone === 'exile' ? 'exile' : 'graveyard';
      entry.zone = destination;
      p[destination].push(entry);
      this.log(destination === 'exile'
        ? `${p.name}의 손이 가득 차 생성된 ${card.name}이(가) 유폐되었습니다.`
        : `${p.name}의 손이 가득 차 생성된 ${card.name}이(가) 무덤으로 보내졌습니다.`);
    } else {
      p[zone].push(entry);
      if (zone === 'hand') this.emitAnalytics('cardEnteredHand', { playerIndex: owner, cardId, instanceId: entry.instanceId, acquisition: 'generated' });
      if (zone === 'deck' && shuffle) this.shuffle(p.deck);
      this.log(`${card.name}이(가) ${p.name}의 ${this.zoneLabel(zone)}에 생성되었습니다.`);
    }
    p.stats.cardsCreated += 1;
    return entry;
  }

  removeTargetFromZone(target) {
    if (target.kind === 'unit') {
      const p = this.player(target.owner);
      const index = p.board.findIndex(unit => unit?.instanceId === target.id);
      if (index < 0) return null;
      const [unit] = p.board.splice(index, 1, null);
      this.disconnectAllConnections(unit, { silent: true });
      this.detachAllEquipment(unit, 'host-left');
      return { entry: this.cardEntryFromUnit(unit, 'board'), fromZone: 'board', fromSlot: index, unit };
    }
    if (target.kind === 'equipment') {
      const located = this.locateEquipmentInstance(target.id);
      if (!located) return null;
      const { host, entry } = located;
      this.detachEquipment(entry, host, { destroyed: false, reason: 'move', toGraveyard: false });
      return { entry, fromZone: 'equipment', unit: null };
    }
    if (target.kind === 'card') {
      const located = this.locateCardInstance(target.id);
      if (!located) return null;
      const [entry] = this.player(located.owner)[located.zone].splice(located.index, 1);
      return { entry: this.normalizeZoneEntry(entry, located.owner, located.zone), fromZone: located.zone, unit: null };
    }
    return null;
  }

  async moveTargetToZone(target, to, { shuffle = false, cause = 'effect', allowExileRecovery = false, effectOwner = null, effectSource = null, nextUseCostReduction = 0, nextUseMinimumCost = 0, temporaryExile = false, preferredSlot = null, strictSlot = false, summonTransform = null, entryBatch = null } = {}) {
    if (!target || !['deck', 'hand', 'graveyard', 'exile', 'board'].includes(to)) return false;
    const cardId = target.kind === 'unit' ? target.unit.cardId : target.entry?.cardId;
    const card = this.card(cardId);
    const owner = target.owner;
    const p = this.player(owner);
    const current = target.kind === 'unit'
      ? 'board'
      : target.kind === 'equipment'
        ? 'equipment'
        : this.locateCardInstance(target.id)?.zone;
    if (!card || !current || current === to) return false;
    if (this.engineRulesVersion >= 2 && current === 'exile' && to !== 'exile' && !this.data.settings.allowExileRecovery && allowExileRecovery !== true) {
      this.log(`${card.name}은(는) 유폐 공간에서 회수할 수 없습니다.`);
      return false;
    }
    if (
      current === 'board'
      && to === 'exile'
      && target.kind === 'unit'
      && card.exileReplacement === 'destroy'
      && Number.isInteger(effectOwner)
      && effectOwner !== owner
    ) {
      const unit = target.unit;
      unit.health = 0;
      unit.lastDamageSourceOwner = effectOwner;
      const sourceCardId = this.sourceCardId(effectSource);
      if (sourceCardId) this.damageAttribution.set(unit.instanceId, {
        sourceOwner: effectOwner,
        sourceInstanceId: effectSource?.instanceId || null,
        sourceCardId,
      });
      this.log(`${card.name}의 유폐 내성이 발동했습니다.`);
      await this.resolveDeaths();
      return true;
    }
    if (to === 'board' && (card.type !== 'unit' || this.boardSummonCapacity(owner) <= 0)) return false;
    if (to === 'hand' && p.hand.length >= 10) return false;

    const removed = this.removeTargetFromZone(target);
    if (!removed) return false;
    const { entry, fromZone, fromSlot = null, unit } = removed;

    if (to === 'board') {
      const summoned = await this.summonUnit(cardId, owner, {
        instanceId: entry.instanceId,
        fromZone,
        bypassAdmission: cause === 'temporary-return',
        preferredSlot,
        strictSlot,
        summonTransform,
        entryBatch,
        suppressEntryTriggers: cause === 'temporary-return',
        countAsSummon: cause !== 'temporary-return',
      });
      if (!summoned) {
        if (fromZone === 'equipment') {
          const host = target.host || this.findBoardUnit(target.entry?.hostInstanceId);
          if (host) this.attachEquipment(entry, host);
          else { entry.zone = 'graveyard'; p.graveyard.push(entry); }
        } else {
          entry.zone = fromZone;
          p[fromZone].push(entry);
        }
        return false;
      }
      if (cause === 'temporary-return') {
        // 임시 유폐 복귀는 이번 턴에 새로 출전한 것으로 보지 않는다.
        // 속공의 '소환 턴에는 적 영웅 공격 불가' 제한이 다시 붙지 않도록 한다.
        summoned.summonedTurn = this.state.turn - 1;
        summoned.canAttack = true;
        summoned.attacked = false;
      }
      delete entry.temporaryExile;
      return true;
    }

    if (current === 'exile' && to !== 'exile') delete entry.temporaryExile;
    entry.zone = to;
    if (to === 'hand') {
      const reduction = Math.max(0, Math.trunc(Number(nextUseCostReduction) || 0));
      const minimum = Math.max(0, Math.trunc(Number(nextUseMinimumCost) || 0));
      if (reduction > 0) entry.nextUseCostReduction = Math.max(Number(entry.nextUseCostReduction) || 0, reduction);
      if (minimum > 0) entry.nextUseMinimumCost = Math.max(Number(entry.nextUseMinimumCost) || 0, minimum);
    }
    if (to === 'exile' && temporaryExile === true) {
      entry.temporaryExile = {
        returnAfterTurn: this.state.turn + (this.engineRulesVersion >= 17 ? 2 : 1),
        originalSlot: Number.isInteger(fromSlot) ? fromSlot : null,
      };
    }
    p[to].push(entry);
    if (to === 'hand') this.emitAnalytics('cardEnteredHand', { playerIndex: owner, cardId, instanceId: entry.instanceId, acquisition: 'moved' });
    if (to === 'deck' && shuffle) this.shuffle(p.deck);
    if (to === 'exile') {
      p.stats.cardsExiled += 1;
      if (this.engineRulesVersion >= 7 && Number.isInteger(effectOwner)) this.addGameStat(effectOwner, 'cardsExiledByPlayer', 1);
      this.log(`${card.name}이(가) 유폐 공간으로 보내졌습니다.`);
      const exileSource = unit || entry;
      exileSource.zone = 'exile';
      this.enqueueTrigger(exileSource, 'onExile');
      await this.processEventQueue();
    } else {
      this.log(`${card.name}이(가) ${this.zoneLabel(fromZone)}에서 ${this.zoneLabel(to)}으로 이동했습니다.`);
    }
    this.recalculateAuras();
    await this.processEventQueue();
    return true;
  }

  async returnTemporaryExiles(owner) {
    const p = this.player(owner);
    const entryBatch = [];
    const pending = this.zoneEntries(owner, 'exile')
      .filter(entry => entry?.temporaryExile && Number(entry.temporaryExile.returnAfterTurn || 0) <= this.state.turn)
      .map(entry => entry.instanceId);
    for (const instanceId of pending) {
      const located = this.locateCardInstance(instanceId);
      if (!located || located.owner !== owner || located.zone !== 'exile') continue;
      const card = this.card(located.entry.cardId);
      if (!card || card.type !== 'unit') {
        delete located.entry.temporaryExile;
        continue;
      }
      const target = this.targetRefForCard(located.entry, 'exile', owner);
      const originalSlot = Number.isInteger(located.entry.temporaryExile?.originalSlot) ? located.entry.temporaryExile.originalSlot : null;
      if (this.boardSummonCapacity(owner) > 0) {
        const moved = await this.moveTargetToZone(target, 'board', {
          allowExileRecovery: true,
          cause: 'temporary-return',
          preferredSlot: originalSlot,
          entryBatch,
        });
        if (moved) this.log(`${card.name}이(가) 임시 유폐에서 전장로 돌아왔습니다.`);
        continue;
      }
      delete located.entry.temporaryExile;
      located.entry.zone = 'exile';
      this.log(`${card.name}이(가) 돌아올 자리를 찾지 못해 영구 유폐되었습니다.`);
    }
    await this.finalizeEntryBatch(entryBatch);
    this.recalculateAuras();
    await this.processEventQueue();
  }

  async searchCard(owner, cardQuery, fromZones, to, {
    fallbackDraw = 0,
    replaceIfBoardFull = false,
    filter = null,
    costReduction = 0,
    minimumCost = 0,
    allowExileRecovery = false,
    summonTransform = null,
    choosePlacement = false,
    placementAutomated = false,
    placementSource = null,
  } = {}) {
    const p = this.player(owner);
    const cardIds = [...new Set((Array.isArray(cardQuery) ? cardQuery : [cardQuery]).filter(Boolean))];
    for (const zone of fromZones || []) {
      const entries = this.zoneEntries(owner, zone);
      const matches = entries.filter(candidate => {
        const definition = this.card(candidate.cardId);
        const idMatches = cardIds.length === 0 || cardIds.includes(candidate.cardId);
        const filterMatches = !filter || this.matchesCardFilter(definition, filter);
        return idMatches && filterMatches;
      });
      if (!matches.length) continue;
      const entry = matches.length === 1 ? matches[0] : matches[this.randomInt(matches.length)];
      const searchedCardId = entry.cardId;
      const searchedInstanceId = entry.instanceId;

      let preferredSlot = null;
      if (to === 'board' && choosePlacement === true && this.engineRulesVersion >= 40) {
        const source = placementSource || { owner, hero: true, instanceId: `hero-${owner}` };
        if (this.boardSummonCapacity(owner) > 0) {
          const placement = await this.chooseSummonPlacement(owner, source, placementAutomated, { cardId: searchedCardId });
          preferredSlot = placement?.slotIndex ?? null;
          if (!Number.isInteger(preferredSlot)) {
            if (fallbackDraw > 0) await this.draw(owner, fallbackDraw);
            return false;
          }
        } else if (replaceIfBoardFull) {
          const placement = await this.chooseSummonPlacement(owner, source, placementAutomated, {
            cardId: searchedCardId,
            allowOccupied: true,
            excludeCardId: searchedCardId,
            message: `${this.card(searchedCardId)?.name || searchedCardId}의 소환 위치를 선택하세요. 선택한 칸의 하수인은 희생됩니다.`,
          });
          preferredSlot = placement?.slotIndex ?? null;
          const sacrifice = Number.isInteger(preferredSlot) ? p.board[preferredSlot] : null;
          if (!sacrifice) {
            if (fallbackDraw > 0) await this.draw(owner, fallbackDraw);
            return false;
          }
          this.log(`${this.card(sacrifice.cardId).name}이(가) ${this.card(searchedCardId).name}의 자리를 위해 희생되었습니다.`);
          sacrifice.health = 0;
          sacrifice.lastDamageSourceOwner = null;
          await this.resolveDeaths();
          if (p.board[preferredSlot] !== null) {
            const replacement = await this.chooseSummonPlacement(owner, source, placementAutomated, { cardId: searchedCardId });
            preferredSlot = replacement?.slotIndex ?? null;
            if (!Number.isInteger(preferredSlot)) {
              if (fallbackDraw > 0) await this.draw(owner, fallbackDraw);
              return false;
            }
          }
        }
      } else if (to === 'board' && this.boardSummonCapacity(owner) <= 0 && replaceIfBoardFull) {
        const sacrifice = p.board
          .filter(unit => unit && unit.cardId !== searchedCardId)
          .sort((a, b) => (a.attack + a.health) - (b.attack + b.health)
            || (this.card(a.cardId)?.cost || 0) - (this.card(b.cardId)?.cost || 0)
            || a.instanceId.localeCompare(b.instanceId))[0];
        if (sacrifice) {
          this.log(`${this.card(sacrifice.cardId).name}이(가) ${this.card(searchedCardId).name}의 자리를 위해 희생되었습니다.`);
          sacrifice.health = 0;
          sacrifice.lastDamageSourceOwner = null;
          await this.resolveDeaths();
        }
      }

      const relocated = this.locateCardInstance(searchedInstanceId);
      if (!relocated || relocated.owner !== owner) continue;
      const target = this.targetRefForCard(relocated.entry, relocated.zone, owner);
      const moved = await this.moveTargetToZone(target, to, {
        allowExileRecovery,
        summonTransform,
        preferredSlot,
        strictSlot: Number.isInteger(preferredSlot),
      });
      if (moved) {
        if (costReduction > 0) relocated.entry.costAdjustment = (Number(relocated.entry.costAdjustment) || 0) - costReduction;
        if (minimumCost > 0) relocated.entry.minimumCost = Math.max(Number(relocated.entry.minimumCost) || 0, minimumCost);
        this.emitAnalytics('cardSearched', { playerIndex: owner, cardId: searchedCardId, instanceId: searchedInstanceId, fromZone: zone, to });
        this.log(`${this.player(owner).name}이 ${this.card(searchedCardId).name}을(를) ${this.zoneLabel(zone)}에서 찾아 ${this.zoneLabel(to)}으로 가져왔습니다.`);
        return true;
      }
    }
    if (fallbackDraw > 0) await this.draw(owner, fallbackDraw);
    return false;
  }

  grantPersistentTag(unit, tag) {
    if (!unit || typeof tag !== 'string' || !tag) return false;
    this.ensureUnitLayers(unit);
    if (!unit.persistentGrantedTags.includes(tag)) unit.persistentGrantedTags.push(tag);
    if (!unit.tags.includes(tag)) unit.tags.push(tag);
    if ((tag === 'charge' || tag === 'rush') && unit.summonedTurn === this.state.turn && unit.attacked !== true) unit.canAttack = true;
    return true;
  }

  removePersistentTag(unit, tag) {
    if (!unit || typeof tag !== 'string' || !tag) return false;
    this.ensureUnitLayers(unit);
    unit.persistentGrantedTags = unit.persistentGrantedTags.filter(current => current !== tag);
    return true;
  }

  safeAbsorptionStats(unit) {
    this.ensureUnitLayers(unit);
    const permanentAttack = Number(unit.attackBuff || 0) - Number(unit.absorbedAttackBuff || 0);
    const permanentHealth = Number(unit.healthBuff || 0) - Number(unit.absorbedHealthBuff || 0);
    const attack = Math.max(0, Math.trunc(Number(unit.baseAttack || 0) + permanentAttack + Number(unit.equipmentAttack || 0)));
    const maxHealth = Math.max(1, Math.trunc(Number(unit.baseHealth || 1) + permanentHealth + Number(unit.equipmentHealth || 0)));
    const health = Math.max(0, Math.min(maxHealth, Math.trunc(Number(unit.health || 0))));
    return { attack, health };
  }

  strongerAbsorbedStatus(statusId, left, right) {
    if (!left) return right ? deepClone(right) : null;
    if (!right) return deepClone(left);
    const score = state => {
      const stacks = Math.max(0, Number(state?.stacks) || 0);
      const duration = state?.duration === null ? 1000000 : Math.max(1, Number(state?.duration) || 1);
      if (statusId === 'poison') return stacks * duration;
      if (statusId === 'cooling') return duration * 100 + stacks;
      return stacks * 100 + duration;
    };
    const leftScore = score(left);
    const rightScore = score(right);
    if (rightScore > leftScore) return deepClone(right);
    if (rightScore < leftScore) return deepClone(left);
    const leftDuration = left.duration === null ? Number.POSITIVE_INFINITY : Number(left.duration || 0);
    const rightDuration = right.duration === null ? Number.POSITIVE_INFINITY : Number(right.duration || 0);
    return deepClone(rightDuration > leftDuration ? right : left);
  }

  async absorbFriendlyUnits(source) {
    const host = source?.hostInstanceId ? this.findBoardUnit(source.hostInstanceId) : null;
    if (!host || host.owner !== source.owner || host.health <= 0) return false;
    const player = this.player(host.owner);
    const candidates = player.board.filter(unit => unit && unit.instanceId !== host.instanceId && unit.health > 0 && !unit.tags.includes('immune'));
    if (!candidates.length) {
      this.log(`${this.card(host.cardId)?.name || '장착 하수인'}이 흡수할 수 있는 다른 아군 하수인이 없습니다.`);
      return false;
    }

    // 순서에 따라 조건부 능력치나 면역 여부가 달라지지 않도록 모든 값을 먼저 고정한다.
    const snapshots = candidates.map(unit => ({
      unit,
      stats: this.safeAbsorptionStats(unit),
      tags: [...new Set((unit.tags || []).filter(tag => ABSORBABLE_COMBAT_TAGS.has(tag)))],
      statuses: normalizeStatusStore(deepClone(unit.statuses || {})),
    }));
    const totalAttack = snapshots.reduce((sum, snapshot) => sum + snapshot.stats.attack, 0);
    const totalHealth = snapshots.reduce((sum, snapshot) => sum + snapshot.stats.health, 0);
    const inheritedTags = new Set();
    const inheritedStatuses = normalizeStatusStore(deepClone(host.statuses || {}));
    for (const snapshot of snapshots) {
      for (const tag of snapshot.tags) inheritedTags.add(tag);
      for (const [statusId, state] of Object.entries(snapshot.statuses)) {
        inheritedStatuses[statusId] = this.strongerAbsorbedStatus(statusId, inheritedStatuses[statusId], state);
      }
    }

    for (const snapshot of snapshots) {
      const unit = snapshot.unit;
      const slot = this.boardSlotOf(unit);
      if (slot < 0 || player.board[slot]?.instanceId !== unit.instanceId) continue;
      player.board[slot] = null;
      this.disconnectAllConnections(unit, { silent: true });
      this.detachAllEquipment(unit, 'absorbed');
      unit.zone = 'graveyard';
      player.graveyard.push(this.cardEntryFromUnit(unit, 'graveyard'));
      this.damageAttribution.delete(unit.instanceId);
      this.log(`${this.card(unit.cardId)?.name || unit.cardId}이(가) 노블리스 오블리주에 흡수되어 무덤으로 갔습니다.`);
      this.queuePresentation('death', { owner: host.owner, sourceOwner: host.owner, targetOwner: unit.owner, targetId: unit.instanceId, cardId: unit.cardId, cardName: this.card(unit.cardId)?.name || unit.cardId, destination: 'graveyard', absorbed: true });
    }

    this.ensureUnitLayers(host);
    host.attackBuff += totalAttack;
    host.healthBuff += totalHealth;
    host.absorbedAttackBuff += totalAttack;
    host.absorbedHealthBuff += totalHealth;
    host.statuses = inheritedStatuses;
    for (const tag of inheritedTags) this.grantPersistentTag(host, tag);
    this.recalculateAuras();
    this.log(`${this.card(host.cardId)?.name || host.cardId}이(가) ${snapshots.length}체를 흡수해 +${totalAttack}/+${totalHealth}을 얻었습니다.`);
    await this.flushPresentation();
    return true;
  }

  async summonEngineerHeartEntryAtSlot(owner, entry, fromZone, slot, {
    entryBatch = null,
    cannotAttackThisTurn = false,
  } = {}) {
    const player = this.player(owner);
    if (!entry || !['deck', 'graveyard'].includes(fromZone) || player.board[slot] !== null) return null;
    const index = player[fromZone].findIndex(candidate => candidate.instanceId === entry.instanceId);
    if (index < 0) return null;
    const [removed] = player[fromZone].splice(index, 1);
    const card = this.card(removed.cardId);
    if (!card || card.type !== 'unit' || !this.isEngineerHeartCard(card)) return null;
    const unit = this.makeUnit(card.id, owner, removed.instanceId);
    player.board[slot] = unit;
    this.recordUnitSummoned(owner, card.id, { refresh: false });
    if (fromZone === 'graveyard') player.stats.unitsResurrected += 1;
    if (cannotAttackThisTurn) {
      unit.attacked = true;
      unit.canAttack = false;
    }
    this.recordEngineerHeartCorrectSummon(unit);
    if (Array.isArray(entryBatch)) entryBatch.push(unit);
    this.log(`${card.name}이(가) ${this.controllerSlotNumber(owner, slot)}번 칸에 소환되었습니다.`);
    return unit;
  }

  async reviveEngineerHearts(owner, amount = 3) {
    const player = this.player(owner);
    const entryBatch = [];
    const selectedCardIds = new Set();
    for (let count = 0; count < Math.max(1, amount); count += 1) {
      const candidates = player.graveyard.filter(entry => {
        const card = this.card(entry.cardId);
        const slotNumber = this.engineerHeartDesignatedSlot(card);
        if (!slotNumber || selectedCardIds.has(card.id)) return false;
        const slot = this.actualSlotForControllerNumber(owner, slotNumber);
        return this.isEngineerHeartCard(card) && slot >= 0 && player.board[slot] === null;
      }).map(entry => ({
        ...this.targetRefForCard(entry, 'graveyard', owner),
        score: Number(this.card(entry.cardId)?.cost || 0) * 2,
      }));
      if (!candidates.length) break;
      if (count > 0) candidates.push({ kind: 'choice', id: `engineer-heart-reunion-stop-${count}`, label: '선택 종료', score: -1, stop: true });
      const chosen = await this.choose(candidates, owner !== 0, `부활시킬 엔지니어 하트 ${count + 1}체째를 선택하세요.`, {
        choiceContext: { kind: 'engineerHeartReunion', count },
      });
      if (!chosen.length || chosen[0].stop) break;
      const entry = player.graveyard.find(candidate => candidate.instanceId === chosen[0].id);
      if (!entry) break;
      const card = this.card(entry.cardId);
      const slot = this.actualSlotForControllerNumber(owner, this.engineerHeartDesignatedSlot(card));
      const summoned = await this.summonEngineerHeartEntryAtSlot(owner, entry, 'graveyard', slot, {
        entryBatch,
        cannotAttackThisTurn: true,
      });
      if (summoned) selectedCardIds.add(card.id);
    }
    await this.finalizeEntryBatch(entryBatch);
    return entryBatch.length;
  }

  async engineerHeartCodeCycle(source) {
    const unit = source?.instanceId ? this.findBoardUnit(source.instanceId) : null;
    if (!unit || unit.cardId !== 'principia-engineer-heart-code' || !this.isEngineerHeartInCorrectSlot(unit)) return false;
    const requiredHearts = this.engineRulesVersion >= 44 ? 3 : 2;
    if (this.correctEngineerHearts(unit.owner).length < requiredHearts) return false;
    await this.draw(unit.owner, 2);
    const technology = this.statusStacks(this.player(unit.owner).hero.statuses, 'technologyProgress');
    if ((this.engineRulesVersion < 44 && technology >= 3) || this.player(unit.owner).hand.length === 0) return true;
    const candidates = this.player(unit.owner).hand.map(entry => ({
      ...this.targetRefForCard(entry, 'hand', unit.owner),
      score: -(Number(this.card(entry.cardId)?.cost || 0)),
    }));
    const chosen = await this.choose(candidates, source.owner !== 0, '버릴 카드 1장을 선택하세요.', {
      source,
      choiceContext: { kind: 'engineerHeartCodeDiscard' },
    });
    if (!chosen.length) return true;
    const index = this.player(unit.owner).hand.findIndex(entry => entry.instanceId === chosen[0].id);
    if (index >= 0) {
      const [discarded] = this.player(unit.owner).hand.splice(index, 1);
      discarded.zone = 'graveyard';
      this.player(unit.owner).graveyard.push(discarded);
      this.log(`${this.card(discarded.cardId).name}을(를) 코드의 연산으로 버렸습니다.`);
    }
    return true;
  }

  async resolveEngineerHeartUnitedStar(source) {
    const unit = source?.instanceId ? this.findBoardUnit(source.instanceId) : null;
    if (!unit) return false;
    const owner = unit.owner;
    const slot = this.boardSlotOf(unit);
    const slotNumber = this.controllerSlotNumber(owner, slot);
    const player = this.player(owner);
    const sourceName = this.card(unit.cardId)?.name || '하나된 별 엔지니어 하트';

    if (slotNumber === 1) {
      const entryBatch = [];
      for (let index = 0; index < 2; index += 1) {
        const candidates = player.deck.filter(entry => {
          const card = this.card(entry.cardId);
          const designated = this.engineerHeartDesignatedSlot(card);
          if (!designated) return false;
          const targetSlot = this.actualSlotForControllerNumber(owner, designated);
          return this.isEngineerHeartCard(card) && player.board[targetSlot] === null;
        });
        if (!candidates.length) break;
        const entry = candidates[this.randomInt(candidates.length)];
        const targetSlot = this.actualSlotForControllerNumber(owner, this.engineerHeartDesignatedSlot(entry.cardId));
        await this.summonEngineerHeartEntryAtSlot(owner, entry, 'deck', targetSlot, { entryBatch });
      }
      await this.finalizeEntryBatch(entryBatch);
      return true;
    }
    if (slotNumber === 2) {
      const candidates = this.player(1 - owner).board.filter(Boolean).map(target => this.targetRefForUnit(target));
      if (!candidates.length) return true;
      const chosen = await this.choose(candidates, owner !== 0, '피해를 줄 적 하수인을 선택하세요.', {
        source,
        choiceContext: { kind: 'engineerHeartUnitedStarDamage' },
      });
      if (chosen.length) this.dealDamage(chosen[0], 8, unit, { damageType: 'effect' });
      return true;
    }
    if (slotNumber === 3) {
      for (const target of player.board.filter(Boolean)) this.grantPersistentTag(target, 'shield');
      const healed = this.heal(this.targetRefForHero(owner), 5, unit, { healType: 'effect' });
      if (healed > 0) this.log(`${sourceName}의 방호 공연으로 영웅이 ${healed} 회복했습니다.`);
      this.recalculateAuras();
      return true;
    }
    if (slotNumber === 4) {
      for (const target of this.player(1 - owner).board.filter(Boolean)) {
        this.dealDamage(this.targetRefForUnit(target), 4, unit, { damageType: 'effect', skipConnectionDistribution: true });
      }
      return true;
    }
    if (slotNumber === 5) {
      await this.draw(owner, 3);
      return true;
    }
    if (slotNumber === 6) {
      for (const target of player.board.filter(candidate => candidate && this.isEngineerHeartCard(candidate.cardId))) {
        this.applyPermanentBuff(target, 2, 2);
        if (target.attacked === true) {
          target.attacked = false;
          target.canAttack = true;
        }
      }
      this.grantPersistentTag(unit, 'charge');
      unit.canAttack = true;
      this.recalculateAuras();
      return true;
    }
    return false;
  }

  async temporaryExileFacingEngineerHearts(source) {
    const owner = source.owner;
    const friendlyBoard = this.player(owner).board;
    const enemyBoard = this.player(1 - owner).board;
    const targets = [];
    for (let slot = 0; slot < friendlyBoard.length; slot += 1) {
      const heart = friendlyBoard[slot];
      const enemy = enemyBoard[slot];
      if (!heart || !enemy || !this.isEngineerHeartCard(heart.cardId)) continue;
      if ((enemy.tags || []).includes('immune')) {
        this.log(`${this.card(enemy.cardId).name}은(는) 면역으로 유폐를 무시했습니다.`);
        continue;
      }
      if (!targets.some(unit => unit.instanceId === enemy.instanceId)) targets.push(enemy);
    }
    for (const unit of targets) {
      const current = this.findBoardUnit(unit.instanceId);
      if (!current) continue;
      await this.moveTargetToZone(this.targetRefForUnit(current), 'exile', {
        effectOwner: owner,
        effectSource: source,
        temporaryExile: true,
      });
    }
    return targets.length;
  }

  async applyEffect(effect, source, targets, context = null, secondaryTargets = [], resolutionMeta = {}) {
    const owner = source.owner;
    const ignoresEffect = target => target?.kind === 'unit'
      && target.unit?.instanceId !== source.instanceId
      && (target.unit?.tags || []).includes('immune');
    const ignoredTargets = [...targets, ...secondaryTargets].filter(ignoresEffect);
    if (ignoredTargets.length) {
      for (const target of ignoredTargets) this.log(`${target.label}은(는) 면역으로 ${this.card(source.cardId)?.name || '다른 카드'}의 효과를 무시했습니다.`);
      targets = targets.filter(target => !ignoresEffect(target));
      secondaryTargets = secondaryTargets.filter(target => !ignoresEffect(target));
    }
    switch (effect.type) {
      case 'engineerHeartUnitedStar':
        await this.resolveEngineerHeartUnitedStar(source);
        break;
      case 'engineerHeartCodeCycle':
        await this.engineerHeartCodeCycle(source);
        break;
      case 'reviveEngineerHearts':
        await this.reviveEngineerHearts(owner, Number(effect.amount) || 3);
        break;
      case 'buffAllByEngineerHeartCount': {
        if (this.engineRulesVersion >= 44) {
          const targets = this.player(owner).board.filter(unit => unit && this.isEngineerHeartCard(unit.cardId));
          if (!targets.length) break;
          for (const unit of targets) this.applyPermanentBuff(unit, 2, 2);
          this.recalculateAuras();
          this.log(`${this.card(source.cardId)?.name || '효과'}로 모든 아군 엔지니어 하트가 +2/+2를 얻었습니다.`);
          break;
        }
        const count = this.player(owner).board.filter(unit => unit && this.isEngineerHeartCard(unit.cardId)).length;
        if (count <= 0) break;
        for (const unit of this.player(owner).board.filter(Boolean)) this.applyPermanentBuff(unit, count, count);
        this.recalculateAuras();
        this.log(`${this.card(source.cardId)?.name || '효과'}로 모든 아군 하수인이 +${count}/+${count}을 얻었습니다.`);
        break;
      }
      case 'temporaryExileFacingEngineerHearts':
        await this.temporaryExileFacingEngineerHearts(source);
        break;
      case 'branchByTargetKind': {
        for (const target of targets) {
          const branch = (effect.branches || []).find(candidate => {
            if (candidate?.kind !== target.kind) return false;
            if (candidate.side === 'friendly' && target.owner !== owner) return false;
            if (candidate.side === 'enemy' && target.owner === owner) return false;
            return true;
          });
          if (!branch) continue;
          await this.runEffects(branch.effects || [], null, source, resolutionMeta.automated === true, { ...(context || {}), branchTarget: target });
        }
        break;
      }
      case 'directionalBlessing': {
        const sourceUnit = source?.instanceId ? this.findBoardUnit(source.instanceId) : null;
        if (!sourceUnit) break;
        const friendlyBoard = this.player(owner).board;
        const sourceSlot = friendlyBoard.findIndex(unit => unit?.instanceId === sourceUnit.instanceId);
        if (sourceSlot < 0) break;
        const { left, right } = this.controllerRelativeAdjacentSlots(owner, sourceSlot);
        const leftUnit = friendlyBoard[left] || null;
        const rightUnit = friendlyBoard[right] || null;
        const frontUnit = this.player(1 - owner).board[sourceSlot] || null;
        const sourceName = this.card(source.cardId)?.name || '선교사 조슈아';
        const applyFriendlyBlessing = (unit, attack, health, tag, label) => {
          if (!unit) return;
          const name = this.card(unit.cardId)?.name || '하수인';
          if ((unit.tags || []).includes('immune')) {
            this.log(`${name}은(는) 면역으로 ${sourceName}의 ${label}을 무시했습니다.`);
            return;
          }
          this.applyPermanentBuff(unit, attack, health);
          this.grantPersistentTag(unit, tag);
          this.log(`${sourceName}이(가) ${name}에게 ${label}을 내렸습니다.`);
        };
        applyFriendlyBlessing(leftUnit, Number(effect.leftAttack) || 0, 0, 'shield', '왼쪽 축복');
        applyFriendlyBlessing(rightUnit, 0, Number(effect.rightHealth) || 0, 'taunt', '오른쪽 축복');
        if (frontUnit) {
          const frontName = this.card(frontUnit.cardId)?.name || '하수인';
          if ((frontUnit.tags || []).includes('immune')) {
            this.log(`${frontName}은(는) 면역으로 ${sourceName}의 냉각을 무시했습니다.`);
          } else {
            applyStatusState(frontUnit.statuses, 'cooling', {
              stacks: 1,
              duration: Math.max(1, Number(effect.coolingDuration) || 2),
              durationMode: 'max',
              applierPlayer: owner,
              sourceInstanceId: source.instanceId,
            });
            if (this.state.selectedAttacker === frontUnit.instanceId) this.state.selectedAttacker = null;
            this.log(`${frontName}이(가) 냉각되었습니다.`);
          }
        }
        this.recalculateAuras();
        break;
      }
      case 'randomEffect': {
        const options = effect.options || [];
        const rolls = Math.max(1, Number(effect.amount) || 1);
        for (let index = 0; index < rolls && options.length && !this.isGameOver(); index += 1) {
          const option = options[this.randomInt(options.length)];
          const sourceName = this.card(source.cardId)?.name || '무작위 효과';
          this.log(`【${sourceName} ${index + 1}/${rolls}회차】 「${option.label}」`);
          await this.present('choice', {
            effectType: 'randomEffect', owner, sourceId: source.instanceId || null, sourceCardId: source.cardId || null,
            sourceCardName: sourceName,
            choiceId: option.id, choiceLabel: option.label, roll: index + 1, rolls,
          });
          await this.runEffects(option.effects || [], null, source, resolutionMeta.automated === true, {
            ...(context || {}),
            randomSequence: {
              sourceCardId: source.cardId || null,
              sourceCardName: sourceName,
              choiceId: option.id,
              choiceLabel: option.label,
              roll: index + 1,
              rolls,
            },
          });
          await this.resolveDeaths();
          if (!this.processingEvents) await this.checkGameResult('hero-defeated');
        }
        break;
      }
      case 'damage': {
        const skipConnectionDistribution = this.isAreaUnitDamageEffect(effect);
        for (const target of targets) this.dealDamage(target, effect.amount || 0, source, {
          damageType: effect.damageType || 'effect',
          status: effect.status || null,
          skipConnectionDistribution,
        });
        await this.flushPresentation();
        await this.processEventQueue();
        break;
      }
      case 'damageFromStatus': {
        const skipConnectionDistribution = this.isAreaUnitDamageEffect(effect);
        for (const target of targets) {
          const stacks = this.statusStacks(this.statusContainer(target), effect.status);
          this.dealDamage(target, stacks * (effect.multiplier || 1), source, {
            damageType: effect.damageType || 'effect',
            status: effect.status,
            skipConnectionDistribution,
          });
        }
        await this.flushPresentation();
        await this.processEventQueue();
        break;
      }
      case 'consumeHandFuelForDamage': {
        const player = this.player(owner);
        const requested = effect.selectedFuelCounts || {};
        const remaining = [];
        const consumed = [];
        const used = {};
        for (const entry of player.hand) {
          const allowed = Math.max(0, Number(requested[entry.cardId] || 0));
          const already = Number(used[entry.cardId] || 0);
          if (allowed > already) {
            consumed.push(entry);
            used[entry.cardId] = already + 1;
          } else remaining.push(entry);
        }
        player.hand = remaining;
        const amount = Math.max(0, Number(effect.baseAmount || 0) + consumed.length * Number(effect.perCard || 0));
        if (consumed.length) {
          const summary = Object.entries(used).filter(([, count]) => count > 0)
            .map(([cardId, count]) => `${this.card(cardId)?.name || cardId} ${count}장`).join(', ');
          this.log(`${this.card(source.cardId)?.name || '효과'}이(가) ${summary}을(를) 완전히 소모했습니다.`);
        }
        this.emitAnalytics('handCardsConsumed', {
          playerIndex: owner,
          cardId: this.sourceCardId(source),
          sourceCardId: this.sourceCardId(source),
          sourceInstanceId: source.instanceId || null,
          consumedCardIds: Object.keys(used),
          consumedInstanceIds: consumed.map(entry => entry.instanceId),
          consumedCount: consumed.length,
          resultingDamage: amount,
        });
        for (const target of targets) this.dealDamage(target, amount, source, { damageType: effect.damageType || 'effect' });
        await this.flushPresentation();
        await this.processEventQueue();
        break;
      }
      case 'consumeHandCardsForDamage': {
        const player = this.player(owner);
        const consumed = player.hand.filter(entry => entry.cardId === effect.cardId);
        if (consumed.length) player.hand = player.hand.filter(entry => entry.cardId !== effect.cardId);
        const amount = Math.max(0, Number(effect.baseAmount || 0) + consumed.length * Number(effect.perCard || 0));
        if (consumed.length) {
          this.log(`${this.card(source.cardId)?.name || '효과'}이(가) ${this.card(effect.cardId)?.name || effect.cardId} ${consumed.length}장을 연료로 소모했습니다.`);
        }
        this.emitAnalytics('handCardsConsumed', {
          playerIndex: owner,
          cardId: this.sourceCardId(source),
          sourceCardId: this.sourceCardId(source),
          sourceInstanceId: source.instanceId || null,
          consumedCardId: effect.cardId,
          consumedInstanceIds: consumed.map(entry => entry.instanceId),
          consumedCount: consumed.length,
          resultingDamage: amount,
        });
        for (const target of targets) this.dealDamage(target, amount, source, {
          damageType: effect.damageType || 'effect',
        });
        await this.flushPresentation();
        await this.processEventQueue();
        break;
      }
      case 'consumeHandCard': {
        const player = this.player(owner);
        const requested = Math.max(1, Number(effect.amount || 1));
        const consumed = [];
        const remaining = [];
        for (const entry of player.hand) {
          if (entry.cardId === effect.cardId && consumed.length < requested) consumed.push(entry);
          else remaining.push(entry);
        }
        player.hand = remaining;
        if (consumed.length) {
          this.log(`${this.card(source.cardId)?.name || '효과'}이(가) ${this.card(effect.cardId)?.name || effect.cardId} ${consumed.length}장을 소모했습니다.`);
          this.emitAnalytics('handCardsConsumed', {
            playerIndex: owner,
            cardId: this.sourceCardId(source),
            sourceCardId: this.sourceCardId(source),
            sourceInstanceId: source.instanceId || null,
            consumedCardId: effect.cardId,
            consumedInstanceIds: consumed.map(entry => entry.instanceId),
            consumedCount: consumed.length,
          });
        }
        break;
      }
      case 'consumeSourceCard': {
        const located = source.instanceId ? this.locateCardInstance(source.instanceId) : null;
        if (located && ['deck', 'hand', 'graveyard', 'exile'].includes(located.zone)) {
          const [consumed] = this.player(located.owner)[located.zone].splice(located.index, 1);
          this.log(`${this.card(consumed?.cardId)?.name || this.card(source.cardId)?.name || '카드'}이(가) 완전히 소모되었습니다.`);
          this.emitAnalytics('sourceCardConsumed', {
            playerIndex: owner,
            cardId: this.sourceCardId(source),
            sourceCardId: this.sourceCardId(source),
            sourceInstanceId: source.instanceId || null,
            fromZone: located.zone,
          });
        }
        break;
      }
      case 'transformSelfIntoTarget': {
        const target = targets.find(candidate => candidate.kind === 'unit');
        if (target && source?.instanceId) this.transformUnitIntoTarget(source, target.unit);
        break;
      }
      case 'transformZoneCards': {
        const player = this.player(owner);
        const destination = this.card(effect.toCardId);
        if (!destination) break;
        let transformedCount = 0;
        for (const zone of effect.fromZones || []) {
          if (!['hand', 'deck'].includes(zone)) continue;
          player[zone] = this.zoneEntries(owner, zone).map(entry => {
            const original = this.card(entry.cardId);
            if (!original || !this.matchesCardFilter(original, effect.filter || {})) return entry;
            transformedCount += 1;
            return this.makeZoneCard(destination.id, owner, entry.instanceId, zone, {
              transformedFromCardId: original.id,
              transformedByCardId: this.sourceCardId(source),
            });
          });
        }
        if (transformedCount > 0) {
          this.log(`${this.card(source.cardId)?.name || '효과'}이(가) 패와 덱의 하수인 ${transformedCount}장을 ${destination.name}(으)로 변신시켰습니다.`);
          this.emitAnalytics('zoneCardsTransformed', {
            playerIndex: owner,
            cardId: this.sourceCardId(source),
            sourceCardId: this.sourceCardId(source),
            sourceInstanceId: source.instanceId || null,
            toCardId: destination.id,
            transformedCount,
            fromZones: [...(effect.fromZones || [])],
          });
        }
        break;
      }
      case 'heal':
        for (const target of targets) {
          const healed = this.heal(target, effect.amount || 0, source, { healType: 'effect' });
          if (healed > 0) this.queuePresentation('heal', { owner, sourceOwner: owner, sourceCardId: this.sourceCardId(source), targetOwner: target.owner, targetId: target.id, targetName: target.label, amount: healed });
        }
        await this.flushPresentation();
        break;
      case 'repair': {
        let totalRepaired = 0;
        for (const target of targets.filter(target => target.kind === 'unit')) {
          const healed = this.heal(target, effect.amount || 0, source, { healType: 'repair' });
          if (healed > 0) {
            totalRepaired += healed;
            this.log(`${target.label}을(를) ${healed} 봉합했습니다.`);
            this.player(owner).stats.repairsPerformed += healed;
            this.queuePresentation('repair', { owner, sourceOwner: owner, sourceCardId: this.sourceCardId(source), targetOwner: target.owner, targetId: target.id, targetName: target.label, amount: healed });
          }
        }
        await this.flushPresentation();
        if (totalRepaired > 0 && Number(effect.drawOnSuccess || 0) > 0) {
          await this.draw(owner, Number(effect.drawOnSuccess));
        }
        break;
      }
      case 'draw':
        await this.draw(owner, effect.amount || 1);
        break;
      case 'drawToHandLimit': {
        const missing = Math.max(0, 10 - this.player(owner).hand.length);
        if (missing > 0) await this.draw(owner, missing);
        break;
      }
      case 'revealEnemyHand':
        this.player(owner).opponentHandRevealed = true;
        this.log(`${this.player(owner).name}이 이번 대전 동안 상대의 손패를 간파합니다.`);
        break;
      case 'absorbFriendlyUnits':
        await this.absorbFriendlyUnits(source);
        break;
      case 'reduceRandomHandCost': {
        const player = this.player(owner);
        if (!player.hand.length) break;
        const entry = player.hand[this.randomInt(player.hand.length)];
        const card = this.card(entry.cardId);
        const amount = Math.max(1, Math.trunc(Number(effect.amount) || 1));
        const minimumCost = Math.max(0, Math.trunc(Number(effect.minimumCost) || 0));
        const currentCost = this.effectiveCardCost(owner, entry);
        const reduction = Math.min(amount, Math.max(0, currentCost - minimumCost));
        if (reduction <= 0) {
          this.log(`${card?.name || '카드'}의 비용은 더 낮아지지 않았습니다.`);
          break;
        }
        entry.costAdjustment = (Number(entry.costAdjustment) || 0) - reduction;
        if (minimumCost > 0) entry.minimumCost = Math.max(Number(entry.minimumCost) || 0, minimumCost);
        this.log(`${card?.name || '카드'}의 비용이 ${reduction} 감소했습니다.`);
        this.emitAnalytics('cardCostReduced', {
          playerIndex: owner,
          cardId: this.sourceCardId(source),
          sourceCardId: this.sourceCardId(source),
          sourceInstanceId: source.instanceId || null,
          targetCardId: entry.cardId,
          targetInstanceId: entry.instanceId,
          amount: reduction,
        });
        break;
      }
      case 'searchCard':
        await this.searchCard(owner, effect.cardIds || effect.cardId, effect.fromZones, effect.to, {
          fallbackDraw: effect.fallbackDraw || 0,
          replaceIfBoardFull: effect.replaceIfBoardFull === true,
          filter: effect.filter || null,
          costReduction: effect.costReduction || 0,
          minimumCost: effect.minimumCost || 0,
          allowExileRecovery: effect.allowExileRecovery === true,
          summonTransform: effect.summonTransform || null,
          choosePlacement: this.engineRulesVersion >= 40 && effect.to === 'board',
          placementAutomated: resolutionMeta.automated === true,
          placementSource: source,
        });
        break;
      case 'gainMana':
        this.player(owner).mana = clamp(this.player(owner).mana + (effect.amount || 0), 0, 10);
        break;
      case 'grantTag': {
        for (const target of targets.filter(target => target.kind === 'unit')) {
          if (effect.onlyIfEquipped === true && !(target.unit.equipment || []).length) continue;
          this.grantPersistentTag(target.unit, effect.tag);
        }
        this.recalculateAuras();
        break;
      }
      case 'createCardIfTargetSurvives': {
        const targetOwner = this.sideOwner(owner, effect.side || 'friendly');
        const survived = targets.some(target => target.kind === 'unit'
          && target.unit.health > 0
          && Boolean(this.findBoardUnit(target.unit.instanceId)));
        if (survived) {
          for (let i = 0; i < (effect.amount || 1); i++) {
            await this.createCardInZone(effect.cardId, targetOwner, effect.zone, {
              overflowZone: effect.overflowZone || 'graveyard',
            });
          }
        }
        break;
      }
      case 'buff': {
        let equippedTargets = 0;
        for (const target of targets.filter(target => target.kind === 'unit')) {
          if ((target.unit.equipment || []).length > 0) equippedTargets += 1;
          this.applyPermanentBuff(target.unit, effect.attack || 0, effect.health || 0);
        }
        this.recalculateAuras();
        if (equippedTargets > 0 && Number(effect.drawIfTargetEquipped || 0) > 0) {
          await this.draw(owner, Number(effect.drawIfTargetEquipped));
        }
        break;
      }
      case 'applyStatus': {
        let drawForExistingStatus = 0;
        for (const target of targets) {
          const statuses = this.statusContainer(target);
          if (!statuses) continue;
          const conditionalRule = effect.ifTargetHasStatus;
          const useConditionalStatus = Boolean(
            conditionalRule
            && typeof conditionalRule.status === 'string'
            && this.statusStacks(statuses, conditionalRule.status) > 0
          );
          const appliedStatus = useConditionalStatus ? conditionalRule.applyStatus : effect.status;
          const appliedStacks = useConditionalStatus ? conditionalRule.stacks : effect.stacks;
          const appliedDuration = useConditionalStatus ? conditionalRule.duration : effect.duration;
          const appliedDurationMode = useConditionalStatus ? conditionalRule.durationMode : effect.durationMode;
          if (!appliedStatus) continue;
          const beforeStacks = this.statusStacks(statuses, appliedStatus);
          const existingStatusRule = effect.drawIfTargetAlreadyHasStatus;
          if (existingStatusRule && this.statusStacks(statuses, existingStatusRule.status) > 0) {
            drawForExistingStatus = Math.max(drawForExistingStatus, Number(existingStatusRule.amount || 0));
          }
          applyStatusState(statuses, appliedStatus, {
            stacks: appliedStacks,
            duration: appliedDuration,
            durationMode: appliedDurationMode,
            applierPlayer: effect.applierSide ? this.sideOwner(owner, effect.applierSide) : owner,
            sourceInstanceId: source.instanceId,
          });
          const afterStacks = this.statusStacks(statuses, appliedStatus);
          if (afterStacks > beforeStacks) {
            const added = afterStacks - beforeStacks;
            this.emitAnalytics('statusApplied', {
              playerIndex: owner,
              cardId: this.sourceCardId(source),
              sourceCardId: this.sourceCardId(source),
              sourceInstanceId: source.instanceId || null,
              targetOwner: target.owner,
              targetKind: target.kind,
              status: appliedStatus,
              stacksAdded: added,
            });
            if (appliedStatus === 'poison' && target.owner !== owner) this.addGameStat(owner, 'poisonApplied', added);
            if (appliedStatus === 'technologyProgress' && target.kind === 'hero' && target.owner === owner) {
              this.addGameStat(owner, 'technologyProgressGained', added);
            }
          }
          if (appliedStatus === 'cooling' && target.kind === 'unit') {
            if (this.state.selectedAttacker === target.unit.instanceId) this.state.selectedAttacker = null;
            const duration = this.statusState(statuses, 'cooling')?.duration ?? 2;
            this.log(`${target.label}이(가) 냉각되었습니다. 남은 턴 종료 ${duration}회.`);
          }
        }
        this.recalculateAuras();
        if (drawForExistingStatus > 0) await this.draw(owner, drawForExistingStatus);
        break;
      }
      case 'removeStatus':
        for (const target of targets) removeStatusState(this.statusContainer(target), effect.status);
        this.recalculateAuras();
        break;
      case 'removeNegativeStatuses':
        for (const target of targets) removeNegativeStatusStates(this.statusContainer(target));
        this.recalculateAuras();
        break;
      case 'consumeStatus':
        for (const target of targets) consumeStatusState(this.statusContainer(target), effect.status, effect.amount || 1);
        this.recalculateAuras();
        break;
      case 'extendStatus':
        for (const target of targets) extendStatusState(this.statusContainer(target), effect.status, effect.duration || 1);
        this.recalculateAuras();
        break;
      case 'setStatusStacks':
        for (const target of targets) setStatusStacksState(this.statusContainer(target), effect.status, effect.stacks || 0);
        this.recalculateAuras();
        break;
      case 'summon': {
        const summonOwner = this.sideOwner(owner, effect.side || 'friendly');
        const preselectedSlots = targets.filter(target => target.kind === 'slot');
        if (this.engineRulesVersion < 40) {
          const slotTarget = preselectedSlots[0] || null;
          if (effect.target && !slotTarget && effect.optionalTarget === true) break;
          const preferredSlot = slotTarget?.slotIndex ?? null;
          const entryBatch = [];
          for (let i = 0; i < (effect.amount || 1); i++) {
            if (!await this.summonUnit(effect.cardId, summonOwner, {
              bypassAdmission: effect.bypassAdmission === true,
              preferredSlot,
              summonTransform: effect.summonTransform || null,
              entryBatch,
            })) break;
          }
          await this.finalizeEntryBatch(entryBatch);
          break;
        }

        const total = Math.max(1, Number(effect.amount) || 1);
        const entryBatch = [];
        for (let i = 0; i < total; i++) {
          if (this.boardSummonCapacity(summonOwner) <= 0) break;
          const preset = preselectedSlots[i] || null;
          const placement = preset && this.player(summonOwner).board[preset.slotIndex] === null
            ? preset
            : await this.chooseSummonPlacement(summonOwner, source, resolutionMeta.automated === true, {
              cardId: effect.cardId,
              ordinal: i + 1,
              total,
            });
          if (!placement) break;
          if (!await this.summonUnit(effect.cardId, summonOwner, {
            bypassAdmission: effect.bypassAdmission === true,
            preferredSlot: placement.slotIndex,
            strictSlot: true,
            summonTransform: effect.summonTransform || null,
            entryBatch,
          })) break;
        }
        await this.finalizeEntryBatch(entryBatch);
        break;
      }
      case 'discoverCard': {
        const cardId = targets.find(target => target.kind === 'choice')?.cardId;
        if (cardId) {
          await this.createCardInZone(cardId, owner, 'hand');
          this.log(`${this.player(owner).name}이 ${this.card(cardId)?.name || cardId}을(를) 발견했습니다.`);
        }
        break;
      }
      case 'createCard': {
        const targetOwner = this.sideOwner(owner, effect.side || 'friendly');
        for (let i = 0; i < (effect.amount || 1); i++) {
          await this.createCardInZone(effect.cardId, targetOwner, effect.zone, {
            shuffle: effect.shuffle === true,
            costReduction: effect.costReduction || 0,
            minimumCost: effect.minimumCost || 0,
            overflowZone: effect.overflowZone || 'graveyard',
          });
        }
        break;
      }
      case 'moveCard': {
        const boardMoves = effect.to === 'board' ? targets.filter(target => {
          const cardId = target.kind === 'unit' ? target.unit?.cardId : target.entry?.cardId;
          return this.card(cardId)?.type === 'unit';
        }) : [];
        const entryBatch = effect.to === 'board' && targets.length > 1 ? [] : null;
        let boardMoveIndex = 0;
        for (const target of targets) {
          let preferredSlot = null;
          if (this.engineRulesVersion >= 40 && effect.to === 'board') {
            const cardId = target.kind === 'unit' ? target.unit?.cardId : target.entry?.cardId;
            const targetOwner = target.owner;
            if (this.boardSummonCapacity(targetOwner) <= 0) break;
            const placement = await this.chooseSummonPlacement(targetOwner, source, resolutionMeta.automated === true, {
              cardId,
              ordinal: boardMoveIndex + 1,
              total: Math.max(1, boardMoves.length),
            });
            if (!placement) break;
            preferredSlot = placement.slotIndex;
            boardMoveIndex += 1;
          }
          await this.moveTargetToZone(target, effect.to, {
            shuffle: effect.shuffle === true,
            allowExileRecovery: effect.allowExileRecovery === true,
            effectOwner: owner,
            effectSource: source,
            nextUseCostReduction: effect.nextUseCostReduction || 0,
            nextUseMinimumCost: effect.nextUseMinimumCost || 0,
            preferredSlot,
            strictSlot: Number.isInteger(preferredSlot),
            summonTransform: effect.summonTransform || null,
            entryBatch,
          });
        }
        if (entryBatch) await this.finalizeEntryBatch(entryBatch);
        break;
      }
      case 'exile':
        for (const target of [...targets, ...secondaryTargets].filter(target => target.kind === 'unit')) {
          await this.moveTargetToZone(target, 'exile', {
            effectOwner: owner,
            effectSource: source,
            temporaryExile: effect.temporaryExile === true,
          });
        }
        break;
      case 'sacrificeUnit': {
        for (const target of targets.filter(target => target.kind === 'unit')) {
          const unit = target.unit;
          if (!unit || unit.health <= 0) continue;
          this.log(`${this.card(unit.cardId)?.name || '아군 하수인'}이(가) 제물로 희생되었습니다.`);
          unit.health = 0;
          unit.lastDamageSourceOwner = null;
          unit.lastDamageSourceInstanceId = null;
        }
        await this.resolveDeaths();
        break;
      }
      case 'destroyEquipment':
        for (const target of targets.filter(target => target.kind === 'equipment')) {
          const located = this.locateEquipmentInstance(target.id);
          if (located) {
            this.emitAnalytics('equipmentDestroyed', {
              playerIndex: owner,
              cardId: this.sourceCardId(source),
              sourceCardId: this.sourceCardId(source),
              sourceInstanceId: source.instanceId || null,
              targetOwner: located.entry.owner,
              targetCardId: located.entry.cardId,
            });
            this.detachEquipment(located.entry, located.host, { destroyed: true, reason: 'effect' });
          }
        }
        await this.processEventQueue();
        this.recalculateAuras();
        break;
      case 'connect': {
        const firstUnits = targets.filter(target => target.kind === 'unit').map(target => target.unit);
        const secondUnits = secondaryTargets.filter(target => target.kind === 'unit').map(target => target.unit);
        for (const first of firstUnits) {
          for (const second of secondUnits) {
            if (this.connectUnits(first, second)) this.addGameStat(owner, 'linksCreated', 1);
          }
        }
        await this.flushPresentation();
        break;
      }
      case 'disconnect': {
        const firstUnits = targets.filter(target => target.kind === 'unit').map(target => target.unit);
        const secondUnits = secondaryTargets.filter(target => target.kind === 'unit').map(target => target.unit);
        for (const first of firstUnits) {
          if (secondUnits.length) {
            for (const second of secondUnits) this.disconnectUnits(first, second);
          } else {
            this.disconnectAllConnections(first, { silent: false });
          }
        }
        await this.flushPresentation();
        break;
      }
      default:
        throw new Error(`알 수 없는 효과: ${effect.type}`);
    }
  }

  assertNoActiveAttackCopyAuraCycles(auraSources) {
    const graph = new Map();
    const units = this.state.players.flatMap(player => player.board.filter(Boolean));
    for (const unit of units) graph.set(unit.instanceId, []);
    for (const { source, aura } of auraSources) {
      if (aura.type !== 'setAttackFromSource') continue;
      const targets = this.targetCandidates(aura.target, source)
        .filter(target => target.kind === 'unit' && this.matchesUnitFilter(target.unit, aura.filter || {}));
      for (const target of targets) graph.get(source.instanceId)?.push(target.unit.instanceId);
    }

    const color = new Map();
    const stack = [];
    const stackIndex = new Map();
    const describe = instanceId => {
      const unit = units.find(candidate => candidate.instanceId === instanceId);
      const card = unit ? this.card(unit.cardId) : null;
      return unit ? `${card?.name || unit.cardId}[${unit.instanceId}]` : instanceId;
    };
    const visit = node => {
      color.set(node, 1);
      stackIndex.set(node, stack.length);
      stack.push(node);
      for (const next of graph.get(node) || []) {
        if ((color.get(next) || 0) === 0) visit(next);
        else if (color.get(next) === 1) {
          const start = stackIndex.get(next);
          const cycle = [...stack.slice(start), next].map(describe);
          throw new Error(`활성 공격력 복사 오라 순환 참조: ${cycle.join(' → ')}`);
        }
      }
      stack.pop();
      stackIndex.delete(node);
      color.set(node, 2);
    };
    for (const node of graph.keys()) if ((color.get(node) || 0) === 0) visit(node);
  }

  equipmentGrantTags(cardOrEntry) {
    const card = cardOrEntry?.equip ? cardOrEntry : this.card(cardOrEntry?.cardId);
    return [...new Set((card?.equip?.grantTags || []).filter(tag => typeof tag === 'string' && tag))];
  }

  syncEquipmentGrantedTags(unit) {
    if (!unit) return;
    this.ensureUnitLayers(unit);
    const previous = new Set(unit.equipmentGrantedTags || []);
    const next = new Set((unit.equipment || []).flatMap(entry => this.equipmentGrantTags(entry)));
    const nativeTags = new Set(this.card(unit.cardId)?.tags || []);
    const persistentTags = new Set(unit.persistentGrantedTags || []);
    const previouslyGrantedAttack = previous.has('charge') || previous.has('rush');
    const nextGrantsAttack = next.has('charge') || next.has('rush');

    for (const tag of previous) {
      if (!next.has(tag) && !nativeTags.has(tag) && !persistentTags.has(tag)) unit.tags = (unit.tags || []).filter(current => current !== tag);
    }
    for (const tag of next) {
      if (!(unit.tags || []).includes(tag)) unit.tags.push(tag);
    }
    unit.equipmentGrantedTags = [...next];

    if (unit.summonedTurn === this.state.turn && unit.attacked !== true) {
      if (!previouslyGrantedAttack && nextGrantsAttack) unit.canAttack = true;
      else if (previouslyGrantedAttack && !nextGrantsAttack) unit.canAttack = unit.tags.some(tag => tag === 'charge' || tag === 'rush');
    }
  }

  syncAuraGrantedTags(unit, tags = []) {
    if (!unit) return;
    this.ensureUnitLayers(unit);
    const previous = new Set(unit.auraGrantedTags || []);
    const next = new Set((tags || []).filter(tag => typeof tag === 'string' && tag));
    const nativeTags = new Set(this.card(unit.cardId)?.tags || []);
    const equipmentTags = new Set(unit.equipmentGrantedTags || []);
    const persistentTags = new Set(unit.persistentGrantedTags || []);
    const previouslyGrantedAttack = previous.has('charge') || previous.has('rush');
    const nextGrantsAttack = next.has('charge') || next.has('rush');

    for (const tag of previous) {
      if (!next.has(tag) && !nativeTags.has(tag) && !equipmentTags.has(tag) && !persistentTags.has(tag)) {
        unit.tags = (unit.tags || []).filter(current => current !== tag);
      }
    }
    for (const tag of next) {
      if (!(unit.tags || []).includes(tag)) unit.tags.push(tag);
    }
    unit.auraGrantedTags = [...next];

    if (unit.summonedTurn === this.state.turn && unit.attacked !== true) {
      if (!previouslyGrantedAttack && nextGrantsAttack) unit.canAttack = true;
      else if (previouslyGrantedAttack && !nextGrantsAttack) unit.canAttack = unit.tags.some(tag => tag === 'charge' || tag === 'rush');
    }
  }

  isAreaUnitDamageEffect(effect) {
    return this.engineRulesVersion >= 14 && AREA_UNIT_DAMAGE_SELECTORS.has(effect?.target);
  }

  recalculateAuras() {
    const units = this.state.players.flatMap(player => player.board.filter(Boolean));
    const damageTaken = new Map();
    for (const unit of units) {
      this.ensureUnitLayers(unit);
      this.syncEquipmentGrantedTags(unit);
      this.syncAuraGrantedTags(unit, []);
      damageTaken.set(unit.instanceId, Math.max(0, unit.maxHealth - unit.health));
      unit.auraAttack = 0;
      unit.auraHealth = 0;
      unit.auraSetAttack = null;
      unit.derivedAuraBonuses = [];
      unit.equipmentAttack = 0;
      unit.equipmentHealth = 0;
      for (const entry of unit.equipment) {
        const equipmentCard = this.card(entry.cardId);
        if (!equipmentCard?.equip) continue;
        unit.equipmentAttack += equipmentCard.equip.attack || 0;
        unit.equipmentHealth += equipmentCard.equip.health || 0;
      }
    }

    const auraSources = [];
    const auraTagsByUnit = new Map(units.map(unit => [unit.instanceId, new Set()]));
    for (const player of this.state.players) {
      for (const source of player.board.filter(Boolean)) {
        const card = this.card(source.cardId);
        if (source.suppressIntrinsicAuras === true) continue;
        for (const aura of card?.auras || []) {
          if (!this.conditionsMet(aura.conditions, source)) continue;
          auraSources.push({ source, aura });
          const targets = this.targetCandidates(aura.target, source)
            .filter(target => target.kind === 'unit' && this.matchesUnitFilter(target.unit, aura.filter || {}));
          if (aura.type === 'stat') {
            for (const target of targets) {
              target.unit.auraAttack += aura.attack || 0;
              target.unit.auraHealth += aura.health || 0;
            }
          }
          if (aura.type === 'grantTag') {
            for (const target of targets) auraTagsByUnit.get(target.unit.instanceId)?.add(aura.tag);
          }
        }
      }
    }
    if (this.engineRulesVersion >= 33) {
      for (const player of this.state.players) {
        const projectCard = player.project ? this.card(player.project.cardId) : null;
        const grantedTags = Array.isArray(projectCard?.project?.grantTagsToFriendlyUnits)
          ? projectCard.project.grantTagsToFriendlyUnits.filter(tag => typeof tag === 'string' && tag)
          : [];
        if (!grantedTags.length) continue;
        for (const unit of player.board.filter(Boolean)) {
          const tags = auraTagsByUnit.get(unit.instanceId);
          for (const tag of grantedTags) tags?.add(tag);
        }
      }
    }
    if (this.engineRulesVersion >= 37) {
      for (const player of this.state.players) {
        const technology = this.statusStacks(player.hero.statuses, 'technologyProgress');
        const board = player.board;
        for (const source of board.filter(Boolean)) {
          if (!this.isEngineerHeartInCorrectSlot(source)) continue;
          const card = this.card(source.cardId);
          if (card?.id === 'principia-engineer-heart-neon') {
            for (const target of board.filter(unit => unit && this.isEngineerHeartCard(unit.cardId))) {
              const sourceNumber = this.controllerSlotNumber(source.owner, this.boardSlotOf(source));
              const targetNumber = this.controllerSlotNumber(target.owner, this.boardSlotOf(target));
              if (targetNumber < sourceNumber) continue;
              target.auraAttack += 1;
              target.derivedAuraBonuses.push({ label: '네온의 출력 증폭', attack: 1, health: 0 });
            }
          }
          if (card?.id === 'principia-engineer-heart-spark') {
            source.auraAttack += 1;
            source.derivedAuraBonuses.push({ label: '스파크의 전용 위치', attack: 1, health: 0 });
            auraTagsByUnit.get(source.instanceId)?.add('rush');
          }
          if (card?.id === 'principia-engineer-heart-anchor') {
            auraTagsByUnit.get(source.instanceId)?.add('taunt');
          }
          if (card?.id === 'principia-engineer-heart-rose') {
            const amount = this.engineRulesVersion >= 44 ? 1 : (technology >= 3 ? 2 : 1);
            for (const target of board.filter(unit => unit && this.isEngineerHeartInCorrectSlot(unit))) {
              target.auraAttack += amount;
              target.auraHealth += amount;
              target.derivedAuraBonuses.push({ label: '로제의 합주 지휘', attack: amount, health: amount });
            }
          }
        }
      }
    }
    for (const unit of units) this.syncAuraGrantedTags(unit, [...(auraTagsByUnit.get(unit.instanceId) || [])]);

    this.assertNoActiveAttackCopyAuraCycles(auraSources);

    for (const unit of units) {
      unit.attack = Math.max(0, unit.baseAttack + unit.attackBuff + unit.temporaryAttackBuff + unit.equipmentAttack + unit.auraAttack);
      unit.maxHealth = Math.max(1, unit.baseHealth + unit.healthBuff + unit.temporaryHealthBuff + unit.equipmentHealth + unit.auraHealth);
      unit.health = Math.max(0, unit.maxHealth - damageTaken.get(unit.instanceId));
    }

    // 공격력 복사형 지속 효과는 다른 가감 오라가 계산된 뒤 적용한다.
    // 순환은 위에서 차단되므로 활성 하수인 수보다 긴 전파가 필요하면 데이터 오류다.
    const maxPasses = Math.max(1, units.length + 1);
    let stabilized = false;
    for (let pass = 0; pass < maxPasses; pass++) {
      let changed = false;
      for (const { source, aura } of auraSources) {
        if (aura.type !== 'setAttackFromSource') continue;
        const desired = Math.max(0, source.attack + (aura.offset || 0));
        const targets = this.targetCandidates(aura.target, source)
          .filter(target => target.kind === 'unit' && this.matchesUnitFilter(target.unit, aura.filter || {}));
        for (const target of targets) {
          if (target.unit.attack !== desired) changed = true;
          target.unit.auraSetAttack = desired;
          target.unit.attack = desired;
        }
      }
      if (!changed) {
        stabilized = true;
        break;
      }
    }
    if (!stabilized && auraSources.some(entry => entry.aura.type === 'setAttackFromSource')) {
      throw new Error('공격력 복사 오라가 허용된 계산 횟수 안에 안정화되지 않았습니다.');
    }

    // 단독 적 공격력 참조 보너스는 일반 가감·복사 오라가 계산된 직후의 공격력을
    // 스냅샷으로 사용한다. 양쪽 하란이 마주 서도 서로의 최종 보너스를 재귀 참조하지 않는다.
    const preDerivedAttack = new Map(units.map(unit => [unit.instanceId, unit.attack]));
    for (const { source, aura } of auraSources) {
      if (aura.type !== 'statFromSoleEnemyAttack') continue;
      const enemies = this.player(1 - source.owner).board.filter(Boolean);
      if (enemies.length !== 1) continue;
      const referencedAttack = Math.max(0, Number(preDerivedAttack.get(enemies[0].instanceId) || 0));
      const attackBonus = referencedAttack * Math.max(0, Number(aura.attackScale || 0));
      const healthBonus = referencedAttack * Math.max(0, Number(aura.healthScale || 0));
      const sourceCard = this.card(source.cardId);
      const targets = this.targetCandidates(aura.target, source)
        .filter(target => target.kind === 'unit' && this.matchesUnitFilter(target.unit, aura.filter || {}));
      for (const target of targets) {
        target.unit.attack = Math.max(0, target.unit.attack + attackBonus);
        target.unit.maxHealth = Math.max(1, target.unit.maxHealth + healthBonus);
        target.unit.health = Math.max(0, target.unit.maxHealth - damageTaken.get(target.unit.instanceId));
        target.unit.derivedAuraBonuses.push({
          sourceCardId: source.cardId,
          label: `${sourceCard?.name || '지속 효과'} 일기토`,
          attack: attackBonus,
          health: healthBonus,
          referencedUnitId: enemies[0].instanceId,
        });
      }
    }
  }

  sourceTargetRef(source) {
    if (!source || !Number.isInteger(source.owner)) return null;
    const card = source.cardId ? this.card(source.cardId) : null;
    if (source.hero || !card) return this.targetRefForHero(source.owner);
    if (card.type === 'equipment') {
      const located = this.locateEquipmentInstance(source.instanceId);
      return located ? this.targetRefForEquipment(located.entry, located.host) : this.targetRefForHero(source.owner);
    }
    if (card.type === 'project') return this.targetRefForCard(source, 'project', source.owner);
    if (card.type !== 'unit') return this.targetRefForHero(source.owner);
    return this.targetRefForUnit(source);
  }

  makeDamageEvent(target, amount, source = null, options = {}) {
    return {
      id: this.nextId('damage'),
      sourceInstanceId: source?.instanceId || null,
      sourceOwner: Number.isInteger(source?.owner) ? source.owner : null,
      targetInstanceId: target?.id || null,
      targetOwner: Number.isInteger(target?.owner) ? target.owner : null,
      requestedAmount: Math.max(0, Math.trunc(amount || 0)),
      appliedAmount: 0,
      damageType: options.damageType || 'effect',
      status: options.status || null,
      preventedReason: null,
      sourceRef: this.sourceTargetRef(source),
      targetRef: target || null,
    };
  }

  dealDamage(target, amount, source = null, options = {}) {
    if (amount <= 0 || !target) return 0;
    if (target.kind === 'unit' && options.skipConnectionDistribution !== true) {
      const spread = this.connectionSpreadPlan(target.unit, Math.max(0, Math.trunc(amount)));
      if (spread) {
        const recipientIds = spread.recipients.map(unit => unit.instanceId);
        this.log(`${target.label}의 연결망이 피해 ${spread.recipients.length}을 분산했습니다.`);
        this.queuePresentation('linkSpread', {
          targetId: target.id,
          recipientIds,
          amount: spread.recipients.length,
        });
        let totalApplied = 0;
        for (const recipient of spread.recipients) {
          totalApplied += this.dealDamage(this.targetRefForUnit(recipient), 1, source, {
            ...options,
            skipConnectionDistribution: true,
          });
        }
        if (spread.remaining > 0) {
          totalApplied += this.dealDamage(target, spread.remaining, source, {
            ...options,
            skipConnectionDistribution: true,
          });
        }
        return totalApplied;
      }
    }
    const event = this.makeDamageEvent(target, amount, source, options);
    const targetBeforeHealth = target.kind === 'hero'
      ? Math.max(0, this.player(target.owner).hero.health)
      : Math.max(0, target.unit?.health || 0);
    const targetTags = target.kind === 'unit' ? [...(target.unit?.tags || [])] : [];
    if (target.kind === 'hero') {
      event.appliedAmount = this.damageHero(target.owner, event.requestedAmount);
      if (event.appliedAmount === 0) event.preventedReason = 'no-health';
    } else {
      const result = this.applyDamageToUnit(target.unit, event.requestedAmount, source, { damageType: event.damageType });
      event.appliedAmount = result.appliedAmount;
      event.preventedReason = result.preventedReason;
    }
    const targetRemainingHealth = target.kind === 'hero'
      ? Math.max(0, this.player(target.owner).hero.health)
      : Math.max(0, target.unit?.health || 0);
    const lethal = targetBeforeHealth > 0 && targetRemainingHealth <= 0 && event.appliedAmount > 0;
    const overkillAmount = lethal ? Math.max(0, event.requestedAmount - targetBeforeHealth) : 0;
    const impactTier = damageImpactTier(event.appliedAmount, event.preventedReason);
    const resolvedSourceCardId = this.sourceCardId(source);
    const resolvedSourceCard = resolvedSourceCardId ? this.card(resolvedSourceCardId) : null;
    const resolvedSourceName = resolvedSourceCard?.name
      || (source?.hero ? this.player(source.owner)?.hero?.power?.name : null)
      || (event.damageType === 'fatigue' ? '탈진' : event.damageType === 'poison' ? '중독' : null);
    this.state.lastDamageEvent = event;
    if (target.kind === 'hero' && lethal) {
      const sourceCardId = resolvedSourceCardId;
      const sourceCard = resolvedSourceCard;
      let reasonType = 'effect-damage';
      let sourceKind = sourceCard?.type || (source?.hero ? 'heroPower' : 'rule');
      let sourceNameSnapshot = sourceCard?.name || null;
      if (event.damageType === 'fatigue') {
        reasonType = 'fatigue';
        sourceKind = 'rule';
        sourceNameSnapshot = '탈진';
      } else if (event.damageType === 'poison') {
        reasonType = 'poison';
        sourceKind = 'status';
        sourceNameSnapshot ||= '중독';
      } else if (event.damageType === 'combat') {
        reasonType = 'minion-attack';
        sourceKind = 'unit';
      } else if (source?.hero && !sourceCard) {
        sourceKind = 'heroPower';
        sourceNameSnapshot = this.player(source.owner)?.hero?.power?.name || '영웅 능력';
      }
      this.pendingHeroDefeats[target.owner] = {
        reasonType,
        sourceKind,
        sourceCardId: sourceCardId || null,
        sourceInstanceId: source?.instanceId || null,
        sourceOwner: Number.isInteger(source?.owner) ? source.owner : null,
        sourceNameSnapshot: sourceNameSnapshot || '효과',
        damage: event.appliedAmount,
        requestedDamage: event.requestedAmount,
        damageType: event.damageType,
        targetBeforeHealth,
        targetRemainingHealth,
      };
    }
    this.queuePresentation('damage', {
      targetId: event.targetInstanceId,
      targetName: target.label,
      targetKind: target.kind,
      targetTags,
      targetBeforeHealth,
      targetRemainingHealth,
      lethal,
      overkillAmount,
      impactTier,
      sourceId: event.sourceInstanceId,
      amount: event.appliedAmount,
      requestedAmount: event.requestedAmount,
      preventedReason: event.preventedReason,
      damageType: event.damageType,
      sourceKind: event.damageType === 'combat' ? 'combat' : event.damageType === 'poison' ? 'poison' : 'effect',
      owner: event.sourceOwner,
      sourceOwner: event.sourceOwner,
      sourceCardId: resolvedSourceCardId,
      sourceCardName: resolvedSourceName,
      targetOwner: event.targetOwner,
    });

    if (event.appliedAmount > 0 && Number.isInteger(event.sourceOwner)) {
      const sourceCardId = this.sourceCardId(source);
      if (sourceCardId) this.emitAnalytics('damageApplied', {
        playerIndex: event.sourceOwner,
        cardId: sourceCardId,
        sourceCardId,
        sourceInstanceId: event.sourceInstanceId,
        targetOwner: event.targetOwner,
        targetKind: target.kind,
        targetCardId: target.kind === 'unit' ? target.unit?.cardId || null : null,
        amount: event.appliedAmount,
        damageType: event.damageType,
      });
    }

    const lifestealEligible = this.engineRulesVersion < 43
      ? true
      : event.damageType === 'combat' && options.lifestealEligible === true;
    if (event.appliedAmount > 0 && lifestealEligible && source && !source.hero && source.tags?.includes('lifesteal')) {
      this.heal(this.targetRefForHero(source.owner), event.appliedAmount, source, { healType: 'lifesteal' });
    }
    if (event.appliedAmount > 0 && event.damageType === 'poison' && target.kind === 'unit') {
      this.resolveLifestealPoison(target, event.appliedAmount);
    }

    if (event.appliedAmount > 0) {
      const context = { damageEvent: event };
      if (target.kind === 'unit') {
        this.enqueueTrigger(target.unit, 'onTakeDamage', context);
        if (event.damageType === 'poison') this.enqueueTrigger(target.unit, 'onPoisonDamage', context);
      }
      if (source && !source.hero && source.cardId) this.enqueueTrigger(source, 'onDealDamage', context);
    }
    return event.appliedAmount;
  }

  damageHero(owner, amount) {
    if (amount <= 0) return 0;
    const hero = this.player(owner).hero;
    const before = Math.max(0, hero.health);
    const dealt = Math.min(amount, before);
    hero.health = Math.max(0, before - dealt);
    return dealt;
  }

  engineerHeartDamageReduction(unit) {
    if (this.engineRulesVersion < 37 || !unit || !this.isEngineerHeartCard(unit.cardId)) return 0;
    const board = this.player(unit.owner).board;
    const targetSlot = this.boardSlotOf(unit);
    if (targetSlot < 0) return 0;
    for (const anchor of board.filter(candidate => candidate?.cardId === 'principia-engineer-heart-anchor')) {
      if (!this.isEngineerHeartInCorrectSlot(anchor)) continue;
      const anchorSlot = this.boardSlotOf(anchor);
      const { left, right } = this.controllerRelativeAdjacentSlots(anchor.owner, anchorSlot);
      const protectedSlots = this.engineRulesVersion >= 44 ? [left, right] : [anchorSlot, left, right];
      if (protectedSlots.includes(targetSlot)) return 1;
    }
    return 0;
  }

  applyDamageToUnit(unit, amount, source = null, { damageType = 'effect' } = {}) {
    if (!unit || amount <= 0 || unit.health <= 0) return { appliedAmount: 0, preventedReason: 'no-health' };
    if (unit.tags.includes('immune') && damageType !== 'combat') return { appliedAmount: 0, preventedReason: 'immune' };
    if (unit.tags.includes('shield')) {
      unit.tags = unit.tags.filter(tag => tag !== 'shield');
      this.removePersistentTag(unit, 'shield');
      this.log(`${this.card(unit.cardId).name}의 보호막이 피해를 막았습니다.`);
      return { appliedAmount: 0, preventedReason: 'shield' };
    }
    const reduction = this.engineerHeartDamageReduction(unit);
    const reducedAmount = Math.max(0, amount - reduction);
    if (reduction > 0) this.log(`${this.card(unit.cardId).name}이(가) 앵커의 방호로 피해를 ${reduction} 줄였습니다.`);
    if (reducedAmount <= 0) return { appliedAmount: 0, preventedReason: 'damage-reduction' };
    const dealt = Math.min(reducedAmount, unit.health);
    unit.health -= dealt;
    if (dealt > 0 && source && Number.isInteger(source.owner)) {
      unit.lastDamageSourceOwner = source.owner;
      this.damageAttribution.set(unit.instanceId, {
        sourceOwner: source.owner,
        sourceInstanceId: source.instanceId || null,
        sourceCardId: this.sourceCardId(source),
      });
    }
    return { appliedAmount: dealt, preventedReason: null };
  }

  dealDamageToUnit(unit, amount, source = null, options = {}) {
    return this.dealDamage(this.targetRefForUnit(unit), amount, source, options);
  }

  heal(target, amount, source = null, options = {}) {
    if (!target || amount <= 0) return 0;
    let healed = 0;
    if (target.kind === 'hero') {
      const hero = this.player(target.owner).hero;
      const before = hero.health;
      hero.health = clamp(hero.health + amount, 0, hero.maxHealth);
      healed = hero.health - before;
    } else {
      const before = target.unit.health;
      target.unit.health = clamp(target.unit.health + amount, 0, target.unit.maxHealth);
      healed = target.unit.health - before;
    }
    if (healed > 0 && Number.isInteger(source?.owner)) {
      const sourceCardId = this.sourceCardId(source);
      if (sourceCardId) this.emitAnalytics('healingApplied', {
        playerIndex: source.owner,
        cardId: sourceCardId,
        sourceCardId,
        sourceInstanceId: source.instanceId || null,
        targetOwner: target.owner,
        targetKind: target.kind,
        amount: healed,
        healType: options.healType || 'effect',
      });
      if (target.owner === source.owner) {
        this.addGameStat(source.owner, 'healingDone', healed);
        if (this.engineRulesVersion >= 42 && target.kind === 'hero') this.addGameStat(source.owner, 'heroHealingDone', healed);
      }
    }
    return healed;
  }

  async exileUnit(unit) {
    return this.moveTargetToZone(this.targetRefForUnit(unit), 'exile');
  }

  tryPreventLethalWithEquipment(unit) {
    if (this.engineRulesVersion < 37 || !unit || unit.health > 0) return false;
    this.ensureUnitLayers(unit);
    const entry = (unit.equipment || []).find(item => this.card(item.cardId)?.preventLethalOnce === true);
    if (!entry) return false;
    const equipmentName = this.card(entry.cardId)?.name || '장비';
    this.detachEquipment(entry, unit, { destroyed: true, reason: 'prevented-lethal' });
    unit.health = 1;
    this.damageAttribution.delete(unit.instanceId);
    this.log(`${equipmentName}이(가) 파괴되며 ${this.card(unit.cardId).name}을(를) 생명력 1로 살렸습니다.`);
    this.queuePresentation('heal', {
      owner: unit.owner,
      sourceOwner: unit.owner,
      sourceCardId: entry.cardId,
      targetOwner: unit.owner,
      targetId: unit.instanceId,
      targetName: this.card(unit.cardId).name,
      amount: 1,
      preventedLethal: true,
    });
    return true;
  }

  async resolveDeaths() {
    let removedAny = false;
    while (true) {
      let preventedAny = false;
      for (const player of this.state.players) {
        for (const unit of player.board.filter(Boolean)) {
          if (unit.health <= 0 && this.tryPreventLethalWithEquipment(unit)) preventedAny = true;
        }
      }
      if (preventedAny) {
        this.recalculateAuras();
        await this.flushPresentation();
      }
      const dead = [];
      const deathOwnerOrder = [this.state.active, 1 - this.state.active];
      for (const owner of deathOwnerOrder) {
        const p = this.player(owner);
        for (let i = 0; i < p.board.length; i++) {
          const unit = p.board[i];
          if (unit && unit.health <= 0) {
            const attribution = this.damageAttribution.get(unit.instanceId) || null;
            const card = this.card(unit.cardId);
            dead.push({
              p,
              slot: i,
              unit,
              statuses: normalizeStatusStore(deepClone(unit.statuses || {})),
              label: card.name,
              destination: card.deathReplacement === 'exile' ? 'exile' : (card.evolvesOnDeathTo ? 'evolution' : 'graveyard'),
              evolvesOnDeathTo: card.evolvesOnDeathTo || null,
              deathSourceOwner: attribution?.sourceOwner ?? unit.lastDamageSourceOwner ?? null,
              deathSourceInstanceId: attribution?.sourceInstanceId || null,
              deathSourceCardId: attribution?.sourceCardId || null,
            });
          }
        }
      }
      if (!dead.length) break;
      removedAny = true;

      for (const record of dead) {
        const { p, slot, unit, destination } = record;
        if (p.board[slot]?.instanceId !== unit.instanceId) continue;
        p.board[slot] = null;
        this.disconnectAllConnections(unit, { silent: true });
        this.detachAllEquipment(unit, 'host-died');
        unit.zone = destination;
        if (destination === 'evolution') {
          const nextCard = this.card(record.evolvesOnDeathTo);
          if (nextCard) {
            const nextEntry = this.makeZoneCard(nextCard.id, unit.owner, unit.instanceId, 'hand', {
              evolvedFromCardId: unit.cardId,
            });
            if (p.hand.length < 10) {
              p.hand.push(nextEntry);
              this.emitAnalytics('cardEnteredHand', { playerIndex: unit.owner, cardId: nextEntry.cardId, instanceId: nextEntry.instanceId, acquisition: 'evolution' });
              this.log(`${this.card(unit.cardId).name}이(가) ${nextCard.name}(으)로 진화해 손으로 돌아왔습니다.`);
            } else {
              nextEntry.zone = 'exile';
              p.exile.push(nextEntry);
              p.stats.cardsExiled += 1;
              this.log(`손이 가득 차 ${nextCard.name}의 진화체가 유폐되었습니다.`);
            }
          }
        } else {
          p[destination].push(this.cardEntryFromUnit(unit, destination));
        }
        if (destination === 'exile') {
          p.stats.cardsExiled += 1;
          if (this.engineRulesVersion >= 7) this.addGameStat(unit.owner, 'cardsExiledByPlayer', 1);
        }
        if (record.deathSourceOwner !== null && record.deathSourceOwner !== unit.owner) {
          this.player(record.deathSourceOwner).stats.unitsDestroyed += 1;
          if (record.deathSourceCardId) this.emitAnalytics('unitDestroyed', {
            playerIndex: record.deathSourceOwner,
            cardId: record.deathSourceCardId,
            sourceCardId: record.deathSourceCardId,
            sourceInstanceId: record.deathSourceInstanceId,
            targetOwner: unit.owner,
            targetCardId: unit.cardId,
          });
        }
        this.damageAttribution.delete(unit.instanceId);
        if (destination === 'exile') this.log(`${this.card(unit.cardId).name}이(가) 파괴되어 유폐되었습니다.`);
        else if (destination !== 'evolution') this.log(`${this.card(unit.cardId).name}이(가) 파괴되었습니다.`);
        this.queuePresentation('death', { owner: record.deathSourceOwner, sourceOwner: record.deathSourceOwner, targetOwner: unit.owner, targetId: unit.instanceId, cardId: unit.cardId, cardName: this.card(unit.cardId).name, destination: destination === 'evolution' ? 'hand' : destination });
        const reserve = Math.max(0, Number(this.card(unit.cardId)?.heavyMachineArmorReserveOnDeath) || 0);
        if (reserve > 0 && this.engineRulesVersion >= 24) {
          p.stats.heavyMachineArmorReserve = (Number(p.stats.heavyMachineArmorReserve) || 0) + reserve;
          this.log(`${this.card(unit.cardId).name}의 장갑이 비축되었습니다. 다음 비용 5 이상 기계 생명력 +${p.stats.heavyMachineArmorReserve}.`);
        }
      }
      this.recalculateAuras();
      await this.flushPresentation();
      for (const record of dead) {
        if (this.statusStacks(record.statuses, 'explosivePoison') > 0) {
          this.enqueueStatusHook('explosivePoison', 'onDeath', {
            owner: record.unit.owner,
            unit: record.unit,
            statuses: record.statuses,
            label: record.label,
          });
        }
        this.enqueueTrigger(record.unit, 'onDeath', { deathRecord: record });
        if (record.destination === 'exile') this.enqueueTrigger(record.unit, 'onExile', { deathRecord: record });
      }
      if (!this.processingEvents) await this.processEventQueue();
      if (!this.processingEvents && this.state.phase === 'playing') await this.resolveForcedHandPlays(this.state.active);
    }
    if (removedAny) this.changed();
    return removedAny;
  }

  unitHasActionLock(unit) {
    if (!unit) return false;
    return this.statusStacks(unit.statuses, 'cooling') > 0;
  }

  canUnitAttack(unit) {
    return Boolean(unit)
      && unit.canAttack === true
      && unit.attacked !== true
      && Number(unit.attack || 0) > 0
      && !this.unitHasActionLock(unit);
  }

  processCoolingEndTurn() {
    for (const player of this.state.players) {
      for (const unit of player.board.filter(Boolean)) {
        const before = this.statusState(unit.statuses, 'cooling');
        if (!before) continue;
        const thawed = tickStatusDuration(unit.statuses, 'cooling', 1) === null;
        if (thawed) this.log(`${this.card(unit.cardId).name}의 냉각이 풀렸습니다.`);
      }
    }
    this.recalculateAuras();
    this.changed();
  }

  triggerEngineerHeartBeatAfterAttack(attacker) {
    if (this.engineRulesVersion < 37 || !attacker || !this.isEngineerHeartCard(attacker.cardId)) return 0;
    const owner = attacker.owner;
    const attackerSlot = this.boardSlotOf(attacker);
    if (attackerSlot < 0) return 0;
    const enemy = this.player(1 - owner).board[attackerSlot] || null;
    if (!enemy) return 0;
    let triggered = 0;
    const technology = this.statusStacks(this.player(owner).hero.statuses, 'technologyProgress');
    const limit = this.engineRulesVersion >= 44
      ? (technology >= 2 ? 2 : 1)
      : (technology >= 2 ? 3 : 2);
    for (const beat of this.player(owner).board.filter(unit => unit?.cardId === 'principia-engineer-heart-beat')) {
      if (!this.isEngineerHeartInCorrectSlot(beat)) continue;
      if (beat.engineerHeartBeatTurn !== this.state.turn) {
        beat.engineerHeartBeatTurn = this.state.turn;
        beat.engineerHeartBeatTriggers = 0;
      }
      if (Number(beat.engineerHeartBeatTriggers || 0) >= limit) continue;
      beat.engineerHeartBeatTriggers = Number(beat.engineerHeartBeatTriggers || 0) + 1;
      this.dealDamage(this.targetRefForUnit(enemy), 2, beat, { damageType: 'effect' });
      this.log(`${this.card(beat.cardId).name}이(가) 합주 포격으로 ${this.card(enemy.cardId).name}에게 피해를 주었습니다.`);
      triggered += 1;
    }
    return triggered;
  }

  hasActiveTaunt(unit) {
    if (!unit?.tags?.includes('taunt')) return false;
    // v38부터 은신 중에는 도발이 발동하지 않는다. 은신이 해제되면 즉시 다시 활성화된다.
    if (this.engineRulesVersion >= 38 && unit.tags.includes('stealth')) return false;
    return true;
  }

  isVisibleAttackTarget(unit) {
    if (!unit) return false;
    if (!unit.tags?.includes('stealth')) return true;
    // v37 이하 리플레이는 기존의 '은신+도발은 공격 가능' 판정을 보존한다.
    return this.engineRulesVersion < 38 && unit.tags?.includes('taunt');
  }

  legalAttackTargets(attacker) {
    const enemy = this.opponent(attacker.owner);
    const linkedEnemies = this.directLinkedUnits(attacker, 1 - attacker.owner);
    if (linkedEnemies.length) return linkedEnemies.map(unit => this.targetRefForUnit(unit));
    const visibleUnits = enemy.board.filter(unit => this.isVisibleAttackTarget(unit));
    const taunts = visibleUnits.filter(unit => this.hasActiveTaunt(unit));
    const unitTargets = (taunts.length ? taunts : visibleUnits).map(unit => this.targetRefForUnit(unit));
    if (taunts.length) return unitTargets;
    const freshRush = attacker.tags.includes('rush') && !attacker.tags.includes('charge') && attacker.summonedTurn === this.state.turn;
    return freshRush ? unitTargets : [...unitTargets, this.targetRefForHero(1 - attacker.owner)];
  }

  selectAttacker(playerIndex, instanceId) {
    if (this.state.phase === 'mulligan' || playerIndex !== this.state.active || this.isGameOver() || this.state.actionLocked) return false;
    const unit = this.player(playerIndex).board.find(boardUnit => boardUnit?.instanceId === instanceId);
    if (!this.canUnitAttack(unit)) return false;
    this.state.selectedAttacker = instanceId;
    this.changed();
    return true;
  }

  cancelAttackerSelection(playerIndex = null) {
    const selectedId = this.state.selectedAttacker;
    if (!selectedId) return false;
    const selected = this.findBoardUnit(selectedId);
    if (Number.isInteger(playerIndex) && selected?.owner !== playerIndex) return false;
    this.state.selectedAttacker = null;
    this.changed();
    return true;
  }

  async attack(playerIndex, targetRef) {
    const attackerId = this.state.selectedAttacker;
    const attacker = this.findBoardUnit(attackerId);
    return this.recordAction('attack', {
      playerIndex,
      attackerId,
      attackerName: attacker?.name || this.card(attacker?.cardId)?.name || null,
      targetId: targetRef?.id || null,
      targetLabel: targetRef?.label || null,
    }, () => this.withAction(() => this.attackInternal(playerIndex, targetRef)));
  }

  async attackInternal(playerIndex, targetRef) {
    if (this.state.phase === 'mulligan' || playerIndex !== this.state.active || this.isGameOver()) return false;
    const attacker = this.player(playerIndex).board.find(unit => unit?.instanceId === this.state.selectedAttacker);
    if (!this.canUnitAttack(attacker)) return false;
    const legal = this.legalAttackTargets(attacker);
    if (!legal.some(target => target.id === targetRef.id)) return false;
    if (attacker.tags.includes('rush') && !attacker.tags.includes('charge') && targetRef.kind === 'hero' && attacker.summonedTurn === this.state.turn) return false;

    const priorFriendlyAttacks = Number(this.player(playerIndex).stats?.attacksThisTurn || 0);
    const comboAttackBonus = priorFriendlyAttacks >= 1
      ? Math.max(0, Number(this.card(attacker.cardId)?.comboAttackBonus) || 0)
      : 0;
    attacker.attacked = true;
    attacker.canAttack = false;
    this.addGameStat(playerIndex, 'attacksMade', 1);
    if (this.engineRulesVersion >= 6) this.addGameStat(playerIndex, 'attacksThisTurn', 1);
    if (this.engineRulesVersion >= 8 && this.player(playerIndex).board.filter(Boolean).length === 1) this.addGameStat(playerIndex, 'solitaryAttacks', 1);
    if (attacker.tags.includes('stealth')) {
      attacker.tags = attacker.tags.filter(tag => tag !== 'stealth');
      this.removePersistentTag(attacker, 'stealth');
    }
    this.state.selectedAttacker = null;
    this.changed();
    const attackPower = Math.max(0, (attacker.attack || 0) + comboAttackBonus);
    const roseEntry = (attacker.equipment || []).find(entry => this.card(entry.cardId)?.preventAttackRetaliation === true) || null;
    const gehennaEntry = (attacker.equipment || []).find(entry => Number(this.card(entry.cardId)?.heroAttackWinGoal || 0) > 0) || null;
    let directCombatKill = false;
    if (comboAttackBonus > 0) this.log(`${this.card(attacker.cardId).name}의 연계가 발동해 이번 전투 동안 공격력 +${comboAttackBonus}.`);
    const targetHealth = targetRef.kind === 'hero'
      ? Math.max(0, this.player(targetRef.owner).hero.health)
      : Math.max(0, targetRef.unit?.health || 0);
    const targetHasShield = targetRef.kind === 'unit' && (targetRef.unit?.tags || []).includes('shield');
    const targetHasImmune = false; // 면역은 카드 효과만 무시하며 전투 피해에는 적용되지 않는다.
    await this.present('attack', {
      owner: playerIndex,
      attackerOwner: playerIndex,
      attackerId: attacker.instanceId,
      attackerCardId: attacker.cardId,
      attackerTags: [...(attacker.tags || [])],
      attackPower,
      impactTier: attackImpactTier(attackPower),
      targetId: targetRef.id,
      targetKind: targetRef.kind,
      targetHealth,
      targetHasShield,
      targetHasImmune,
      expectedLethal: !targetHasShield && attackPower >= targetHealth && targetHealth > 0,
      attackerName: this.card(attacker.cardId).name,
      targetName: targetRef.label,
    });
    if (targetRef.kind === 'hero') {
      const dealt = this.dealDamage(targetRef, attackPower, attacker, { damageType: 'combat', lifestealEligible: true });
      this.log(`${this.card(attacker.cardId).name}이 영웅에게 ${dealt} 피해를 주었습니다.`);
      if (gehennaEntry) {
        const equipmentCard = this.card(gehennaEntry.cardId);
        const goal = Math.max(1, Number(equipmentCard?.heroAttackWinGoal) || 3);
        gehennaEntry.heroAttackCount = Math.min(goal, Math.max(0, Number(gehennaEntry.heroAttackCount) || 0) + 1);
        this.log(`황금검 게헨나의 공격 기록 ${gehennaEntry.heroAttackCount}/${goal}.`);
        if (gehennaEntry.heroAttackCount >= goal) this.finishGame(playerIndex, 'gehenna-victory', 1 - playerIndex, {
          reasonType: 'special-victory',
          sourceKind: 'equipment',
          sourceCardId: gehennaEntry.cardId,
          sourceInstanceId: gehennaEntry.instanceId,
          sourceOwner: playerIndex,
          sourceNameSnapshot: equipmentCard?.name || '황금검 게헨나',
          specialConditionText: `영웅 직접 공격 ${goal}회`,
        });
      }
    } else {
      const defender = targetRef.unit;
      const attackerDamage = attackPower;
      const defenderDamage = defender.attack;
      this.dealDamage(this.targetRefForUnit(defender), attackerDamage, attacker, { damageType: 'combat', lifestealEligible: true });
      directCombatKill = defender.health <= 0;
      if (!roseEntry) this.dealDamage(this.targetRefForUnit(attacker), defenderDamage, defender, { damageType: 'combat' });
      else this.log(`${this.card(attacker.cardId).name}이 라비앙 로즈의 효과로 반격 피해를 받지 않았습니다.`);
      this.log(`${this.card(attacker.cardId).name}과(와) ${this.card(defender.cardId).name}이 전투했습니다.`);
    }
    this.triggerEngineerHeartBeatAfterAttack(attacker);
    await this.flushPresentation();
    await this.processEventQueue();
    await this.resolveDeaths();
    const survivingAttacker = this.findBoardUnit(attacker.instanceId);
    if (survivingAttacker?.cardId === 'principia-engineer-heart-spark' && this.isEngineerHeartInCorrectSlot(survivingAttacker)) {
      this.grantPersistentTag(survivingAttacker, 'shield');
      this.recalculateAuras();
      this.log(`${this.card(survivingAttacker.cardId).name}이(가) 공격 후 보호막을 얻었습니다.`);
    }
    if (!this.isGameOver() && directCombatKill && survivingAttacker) {
      const activeRose = (survivingAttacker.equipment || []).find(entry => this.card(entry.cardId)?.extraAttackOnCombatKill === true);
      if (activeRose && activeRose.extraAttackTriggeredTurn !== this.state.turn) {
        activeRose.extraAttackTriggeredTurn = this.state.turn;
        this.grantPersistentTag(survivingAttacker, 'stealth');
        survivingAttacker.attacked = false;
        survivingAttacker.canAttack = true;
        this.log(`${this.card(survivingAttacker.cardId).name}이 라비앙 로즈로 은신하고 다시 공격할 수 있습니다.`);
      }
    }
    await this.checkGameResult('hero-defeated');
    this.changed();
    return true;
  }

  async performAutomatedDescriptor(action, playerIndex) {
    if (!action) return false;
    const player = this.player(playerIndex);
    if (action.type === 'attack') {
      const attacker = player.board.find(unit => unit?.instanceId === action.attackerId);
      if (!attacker || !this.selectAttacker(playerIndex, attacker.instanceId)) return false;
      const target = this.legalAttackTargets(attacker).find(candidate => candidate.id === action.targetId);
      const acted = target ? await this.attack(playerIndex, target) : false;
      if (!acted) this.state.selectedAttacker = null;
      return acted;
    }
    if (action.type === 'heroPower') return this.useHeroPower(playerIndex, true);
    if (action.type === 'card') return this.playCard(playerIndex, action.index, true);
    return false;
  }

  createHellfirePlanningClone() {
    // 실제 경기 RNG의 미래값을 복사하지 않는다. 공개 상태에서 파생한 별도 계획용 난수를 사용한다.
    const planningSeed = normalizeSeed(`${this.seed}-hellfire-plan-${this.state.turn}-${this.state.match?.actionCount || 0}`);
    const clone = new GameEngine(this.data, this.deckSnapshots[0], this.deckSnapshots[1], {
      seed: planningSeed,
      recordActions: false,
      replayMode: false,
      testMode: true,
      aiDifficulty: 'hellfire',
      startingPlayer: this.startingPlayer,
      requestTarget: async candidates => candidates[0] || null,
      present: async () => {},
      onChange: () => {},
      analytics: () => {},
    });
    clone.state = deepClone(this.state);
    clone.state.actionLocked = false;
    clone.instanceSequence = this.instanceSequence;
    clone.actionLog = [];
    clone.replaySnapshots = [];
    clone.eventQueue = [];
    clone.presentationQueue = [];
    clone.damageAttribution = new Map();
    if (this.aiMemory) {
      clone.aiMemory = {
        observations: deepClone(this.aiMemory.observations || [[], []]),
        models: deepClone(this.aiMemory.models || [null, null]),
        announcedTraits: (this.aiMemory.announcedTraits || [new Set(), new Set()]).map(value => new Set([...(value || [])])),
      };
    }
    return clone;
  }

  async choosePlannedHellfireTurnAction(playerIndex) {
    const ranked = rankedHellfireTurnActions(this, playerIndex);
    const eligible = ranked.actions.filter(action => Number.isFinite(action.score) && (ranked.lethalMode || action.score >= ranked.threshold));
    if (eligible.length <= 1 || ranked.lethalMode) return eligible[0] || null;
    const baseline = scoreHellfireState(this, playerIndex);
    let best = null;
    for (const [order, action] of eligible.slice(0, 4).entries()) {
      const clone = this.createHellfirePlanningClone();
      const acted = await clone.performAutomatedDescriptor(action, playerIndex);
      if (!acted || clone.isGameOver() && clone.state.winner !== playerIndex) continue;
      const after = scoreHellfireState(clone, playerIndex);
      const nextRanked = clone.isGameOver() ? null : rankedHellfireTurnActions(clone, playerIndex);
      const next = nextRanked?.actions.find(candidate => Number.isFinite(candidate.score)
        && (nextRanked.lethalMode || candidate.score >= nextRanked.threshold));
      const nextValue = nextRanked?.lethalMode
        ? 50000
        : Math.max(-20, Math.min(120, Number(next?.score || 0))) * 0.3;
      const planScore = Number(action.score || 0) + (after - baseline) * 0.72 + nextValue - order * 0.0001;
      if (!best || planScore > best.planScore) best = { action, planScore };
    }
    return best?.action || chooseHellfireTurnAction(this, playerIndex);
  }

  async runAutomatedTurn(playerIndex = this.state.active) {
    if (this.state.phase === 'mulligan' || this.state.active !== playerIndex || this.isGameOver()) return false;
    const p = this.player(playerIndex);
    const difficultyLabel = ({ easy: '입문', normal: '표준', hard: '정예', hellfire: '지옥불' })[this.aiDifficulty] || '정예';
    const strategy = strategyProfileFor(this, playerIndex);
    await this.present('aiThink', { owner: playerIndex, label: `${p.name} · ${strategy.label} · ${difficultyLabel} AI가 전장을 계산하는 중…` });
    let automatedActions = 0;
    const hasPendingMartialCombo = () => p.hand.some((entry, index) => {
      const card = this.card(entry.cardId);
      if (!card || !this.canPlayCard(playerIndex, index)) return false;
      const containsTurnAttackCondition = value => {
        if (Array.isArray(value)) return value.some(containsTurnAttackCondition);
        if (!value || typeof value !== 'object') return false;
        if (value.type === 'gameStat' && value.stat === 'attacksThisTurn' && Number(value.min || 0) >= 1) return true;
        return Object.values(value).some(containsTurnAttackCondition);
      };
      return containsTurnAttackCondition(card.effects || []);
    });

    while (!this.isGameOver() && automatedActions < 100) {
      if (this.aiDifficulty === 'hellfire') {
        const action = await this.choosePlannedHellfireTurnAction(playerIndex);
        if (!action) break;
        await this.present('aiStep', { owner: playerIndex, label: `${p.name}의 지옥불 수읽기` });
        const acted = await this.performAutomatedDescriptor(action, playerIndex);
        if (!acted) break;
        automatedActions += 1;
        continue;
      }
      // 무인 덱은 카드를 모두 낸 뒤 공격하는 일반 AI 순서로는 연계 효과를 사용할 수 없다.
      // 연계 카드가 손에 있고 아직 공격하지 않았다면 준비된 하수인 하나로 먼저 공격한 뒤
      // 다시 카드 사용 단계로 돌아온다.
      if (strategy.id === 'empire-martial' && Number(p.stats?.attacksThisTurn || 0) < 1 && hasPendingMartialCombo()) {
        const ready = p.board.filter(unit => this.canUnitAttack(unit))
          .sort((a, b) => a.attack - b.attack || a.health - b.health);
        const opener = ready.find(unit => this.legalAttackTargets(unit).length > 0);
        if (opener && this.selectAttacker(playerIndex, opener.instanceId)) {
          const targets = this.legalAttackTargets(opener);
          const target = chooseAutomatedAttackTarget(this, opener, targets, { lethalMode: hasImmediateLethal(this, playerIndex), difficulty: this.aiDifficulty });
          if (target && await this.attack(playerIndex, target)) {
            automatedActions += 1;
            continue;
          }
          this.state.selectedAttacker = null;
        }
      }
      const action = chooseAutomatedAction(this, playerIndex, this.aiDifficulty);
      if (!action) break;
      await this.present('aiStep', { owner: playerIndex, label: `${p.name}의 다음 행동` });
      const acted = action.type === 'heroPower'
        ? await this.useHeroPower(playerIndex, true)
        : await this.playCard(playerIndex, action.index, true);
      if (!acted) break;
      automatedActions += 1;
    }

    if (automatedActions >= 100) this.log(`${p.name}의 자동 행동 한도에 도달해 턴을 마칩니다.`);

    // 공격은 매번 최신 전장을 다시 읽는다. 도발 제거 후 남은 하수인이 영웅을 공격할 수 있기 때문이다.
    const attempted = new Set();
    while (!this.isGameOver()) {
      const attackers = p.board.filter(unit => this.canUnitAttack(unit) && !attempted.has(unit.instanceId));
      if (!attackers.length) break;
      const lethalMode = hasImmediateLethal(this, playerIndex);
      // 공격력이 작은 하수인부터 보호막을 벗기고, 마무리 기회에서는 큰 공격력을 먼저 영웅에게 보낸다.
      if (this.aiDifficulty === 'easy' && !lethalMode && attackers.length > 1) {
        const randomIndex = this.randomInt(attackers.length);
        const [chosen] = attackers.splice(randomIndex, 1);
        attackers.unshift(chosen);
      } else {
        attackers.sort((a, b) => lethalMode ? b.attack - a.attack : a.attack - b.attack || a.health - b.health);
      }
      const unit = attackers[0];
      attempted.add(unit.instanceId);
      if (!this.selectAttacker(playerIndex, unit.instanceId)) continue;
      const targets = this.legalAttackTargets(unit);
      const target = chooseAutomatedAttackTarget(this, unit, targets, { lethalMode, difficulty: this.aiDifficulty });
      if (!target) {
        this.state.selectedAttacker = null;
        continue;
      }
      const targetScore = target.kind === 'hero' ? 1 : 0;
      // 명백히 손해인 자율 교환은 피하되, 도발·연결로 강제된 공격은 수행한다.
      const forced = !targets.some(candidate => candidate.kind === 'hero');
      if (!forced && !lethalMode && target.kind === 'unit') {
        const alternativeFace = targets.find(candidate => candidate.kind === 'hero');
        if (alternativeFace) {
          const better = chooseAttackTarget(this, unit, [target, alternativeFace], { lethalMode: false });
          if (better) {
            await this.present('aiStep', { owner: playerIndex, label: `${p.name}의 다음 행동` });
            await this.attack(playerIndex, better);
            continue;
          }
        }
      }
      if (targetScore >= 0 || forced) {
        await this.present('aiStep', { owner: playerIndex, label: `${p.name}의 다음 행동` });
        await this.attack(playerIndex, target);
      } else {
        this.state.selectedAttacker = null;
      }
    }

    if (!this.isGameOver()) await this.endTurn({ reason: 'automated' });
    return true;
  }

  async runAiTurn() {
    return this.runAutomatedTurn(1);
  }

  log(message) {
    this.state.log.unshift(message);
  }

  changed() { this.hooks.onChange(this.state); }
}
