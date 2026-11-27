export const STATUS_DEFINITIONS = Object.freeze({
  poison: Object.freeze({
    id: 'poison',
    label: '중독',
    stackable: true,
    defaultStacks: 1,
    defaultDuration: 2,
    damagePerStack: 1,
    negative: true,
  }),
  explosivePoison: Object.freeze({
    id: 'explosivePoison',
    label: '폭독',
    stackable: false,
    defaultStacks: 1,
    defaultDuration: null,
    negative: true,
  }),
  lifestealPoison: Object.freeze({
    id: 'lifestealPoison',
    label: '흡혈 중독',
    stackable: false,
    defaultStacks: 1,
    defaultDuration: null,
    negative: true,
  }),
  cooling: Object.freeze({
    id: 'cooling',
    label: '냉각',
    stackable: false,
    defaultStacks: 1,
    defaultDuration: 2,
    negative: true,
    blocksActions: true,
    durationTiming: 'globalTurnEnd',
  }),
  technologyProgress: Object.freeze({
    id: 'technologyProgress',
    label: '기술 단계',
    stackable: true,
    maxStacks: 3,
    defaultStacks: 1,
    defaultDuration: null,
    negative: false,
  }),
});

export function statusDefinition(statusId) {
  return STATUS_DEFINITIONS[statusId] || {
    id: statusId,
    label: statusId,
    stackable: true,
    defaultStacks: 1,
    defaultDuration: null,
  };
}

export function normalizeStatusState(value, statusId) {
  if (value === undefined || value === null || value === false) return null;
  const definition = statusDefinition(statusId);
  if (typeof value === 'number') {
    return {
      stacks: Math.max(0, Math.trunc(value)),
      duration: definition.defaultDuration,
      applierPlayer: null,
      sourceInstanceId: null,
    };
  }
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  const stacks = Number.isInteger(value.stacks) ? Math.max(0, value.stacks) : definition.defaultStacks;
  const duration = value.duration === null || value.duration === undefined
    ? (value.duration === null ? null : definition.defaultDuration)
    : Math.max(0, Math.trunc(value.duration));
  return {
    stacks,
    duration,
    applierPlayer: Number.isInteger(value.applierPlayer) ? value.applierPlayer : null,
    sourceInstanceId: typeof value.sourceInstanceId === 'string' ? value.sourceInstanceId : null,
  };
}

export function normalizeStatusStore(store = {}) {
  if (!store || typeof store !== 'object' || Array.isArray(store)) return {};
  for (const [statusId, value] of Object.entries(store)) {
    const normalized = normalizeStatusState(value, statusId);
    if (!normalized || normalized.stacks <= 0 || normalized.duration === 0) delete store[statusId];
    else store[statusId] = normalized;
  }
  return store;
}

export function getStatusState(store, statusId) {
  if (!store || typeof store !== 'object') return null;
  const normalized = normalizeStatusState(store[statusId], statusId);
  if (!normalized || normalized.stacks <= 0 || normalized.duration === 0) {
    delete store[statusId];
    return null;
  }
  store[statusId] = normalized;
  return normalized;
}

export function getStatusStacks(store, statusId) {
  return getStatusState(store, statusId)?.stacks || 0;
}

export function getStatusDuration(store, statusId) {
  return getStatusState(store, statusId)?.duration ?? null;
}

export function applyStatusState(store, statusId, options = {}) {
  if (!store || typeof store !== 'object') return null;
  const definition = statusDefinition(statusId);
  const incomingStacks = Number.isInteger(options.stacks)
    ? Math.max(0, options.stacks)
    : definition.defaultStacks;
  const incomingDuration = options.duration === null
    ? null
    : Number.isInteger(options.duration)
      ? Math.max(0, options.duration)
      : definition.defaultDuration;
  if (incomingStacks <= 0 || incomingDuration === 0) return getStatusState(store, statusId);

  const current = getStatusState(store, statusId);
  const next = current || {
    stacks: 0,
    duration: incomingDuration,
    applierPlayer: null,
    sourceInstanceId: null,
  };

  if (definition.stackable) next.stacks += incomingStacks;
  else next.stacks = Math.max(next.stacks, incomingStacks, 1);
  if (Number.isInteger(definition.maxStacks)) next.stacks = Math.min(definition.maxStacks, next.stacks);

  const durationMode = options.durationMode || 'max';
  if (incomingDuration === null || next.duration === null) {
    next.duration = incomingDuration === null ? null : next.duration;
  } else if (durationMode === 'add') {
    next.duration = (next.duration || 0) + incomingDuration;
  } else if (durationMode === 'replace') {
    next.duration = incomingDuration;
  } else {
    next.duration = Math.max(next.duration || 0, incomingDuration);
  }

  if (Number.isInteger(options.applierPlayer)) next.applierPlayer = options.applierPlayer;
  if (typeof options.sourceInstanceId === 'string') next.sourceInstanceId = options.sourceInstanceId;
  store[statusId] = next;
  return next;
}

export function consumeStatusState(store, statusId, amount) {
  const state = getStatusState(store, statusId);
  if (!state || !Number.isInteger(amount) || amount <= 0) return 0;
  const consumed = Math.min(amount, state.stacks);
  state.stacks -= consumed;
  if (state.stacks <= 0) delete store[statusId];
  return consumed;
}

export function extendStatusState(store, statusId, duration) {
  const state = getStatusState(store, statusId);
  if (!state || !Number.isInteger(duration) || duration <= 0) return false;
  if (state.duration !== null) state.duration += duration;
  return true;
}

export function setStatusStacksState(store, statusId, stacks) {
  if (!Number.isInteger(stacks) || stacks < 0) return false;
  if (stacks === 0) {
    delete store[statusId];
    return true;
  }
  const state = getStatusState(store, statusId) || applyStatusState(store, statusId, { stacks });
  state.stacks = stacks;
  store[statusId] = state;
  return true;
}

export function removeStatusState(store, statusId) {
  if (!store || !Object.prototype.hasOwnProperty.call(store, statusId)) return false;
  delete store[statusId];
  return true;
}


export function isNegativeStatus(statusId) {
  return STATUS_DEFINITIONS[statusId]?.negative === true;
}

export function hasNegativeStatus(store) {
  if (!store || typeof store !== 'object') return false;
  return Object.keys(store).some(statusId => isNegativeStatus(statusId) && getStatusStacks(store, statusId) > 0);
}

export function removeNegativeStatusStates(store) {
  if (!store || typeof store !== 'object') return 0;
  let removed = 0;
  for (const statusId of Object.keys(store)) {
    if (!isNegativeStatus(statusId)) continue;
    if (removeStatusState(store, statusId)) removed += 1;
  }
  return removed;
}

export function tickStatusDuration(store, statusId, amount = 1) {
  const state = getStatusState(store, statusId);
  if (!state || state.duration === null) return state;
  state.duration = Math.max(0, state.duration - amount);
  if (state.duration <= 0) {
    delete store[statusId];
    return null;
  }
  return state;
}

export function formatStatus(statusId, value, { compact = true } = {}) {
  const state = normalizeStatusState(value, statusId);
  if (!state) return null;
  const definition = statusDefinition(statusId);
  if (statusId === 'cooling') {
    if (compact) return `❄냉각${state.duration === null ? '' : `·${state.duration}회`}`;
    return `냉각${state.duration === null ? '' : ` / 해제까지 턴 종료 ${state.duration}회`}`;
  }
  const duration = state.duration === null ? '' : compact ? `·${state.duration}T` : ` / ${state.duration}턴`;
  if (!compact) return `${definition.label} ${state.stacks}중첩${duration}`;
  if (statusId === 'poison') return `☠${state.stacks}${duration}`;
  if (statusId === 'explosivePoison') return '✹폭독';
  if (statusId === 'lifestealPoison') return '♥☠';
  if (statusId === 'technologyProgress') return `⚙${state.stacks}/3`;
  return `${definition.label}:${state.stacks}${duration}`;
}
