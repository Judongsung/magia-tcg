import {
  createDefaultTestScenario,
  createTestEngine,
  deleteStoredTestScenario,
  diagnoseCardPlay,
  diffTestStates,
  normalizeTestScenario,
  savedTestScenarios,
  scenarioFromTestEngine,
  storeTestScenario,
  testStateSnapshot,
} from './testLab.js';

const STATUS_IDS = ['poison', 'explosivePoison', 'lifestealPoison', 'cooling', 'technologyProgress'];
const TAG_IDS = ['taunt', 'shield', 'stealth', 'charge', 'rush', 'lifesteal', 'immune'];
const TRIGGERS = ['onPlay', 'onEnter', 'onSummon', 'onDeath', 'onDraw', 'onEquip', 'onExile', 'turnStart', 'turnEnd', 'onTakeDamage', 'onDealDamage'];
const ZONE_LABELS = { hand: '손패', deck: '덱 위', graveyard: '무덤', exile: '유폐', board: '전장' };

const numberInput = (ui, value, min, max, onChange) => {
  const input = ui.el('input');
  input.type = 'number';
  input.min = String(min);
  input.max = String(max);
  input.value = String(value);
  input.onchange = event => onChange(Math.max(min, Math.min(max, Math.trunc(Number(event.target.value) || 0))));
  return input;
};

const selectInput = (ui, options, value, onChange) => {
  const select = ui.el('select');
  for (const [optionValue, label] of options) {
    const option = ui.el('option', '', label);
    option.value = optionValue;
    option.selected = String(optionValue) === String(value);
    select.append(option);
  }
  select.onchange = event => onChange(event.target.value);
  return select;
};

function targetOptions(engine) {
  const options = [['', '자동 또는 선택 안 함']];
  for (const player of engine.state.players) {
    options.push([`hero-${player.index}`, `${player.index === 0 ? '플레이어' : '상대'} 영웅 · ${player.hero.name}`]);
    for (let slot = 0; slot < player.board.length; slot++) {
      const unit = player.board[slot];
      if (unit) options.push([unit.instanceId, `${player.index === 0 ? '플레이어' : '상대'} 전장 ${slot + 1} · ${engine.card(unit.cardId).name}`]);
      for (const equipment of unit?.equipment || []) options.push([equipment.instanceId, `${engine.card(equipment.cardId).name} · ${engine.card(unit.cardId).name} 장착`]);
    }
    for (const zone of ['graveyard', 'exile']) {
      for (const entry of player[zone]) options.push([entry.instanceId, `${player.index === 0 ? '플레이어' : '상대'} ${ZONE_LABELS[zone]} · ${engine.card(entry.cardId).name}`]);
    }
  }
  return options;
}

function sourceOptions(engine) {
  const options = [];
  for (const player of engine.state.players) {
    const prefix = player.index === 0 ? '플레이어' : '상대';
    options.push([`hero:${player.index}:hero-${player.index}`, `${prefix} 영웅 능력 · ${player.hero.power?.name || '없음'}`]);
    for (const entry of player.hand) options.push([`hand:${player.index}:${entry.instanceId}`, `${prefix} 손패 · ${engine.card(entry.cardId).name}`]);
    for (let slot = 0; slot < player.board.length; slot++) {
      const unit = player.board[slot];
      if (unit) options.push([`unit:${player.index}:${unit.instanceId}`, `${prefix} 전장 ${slot + 1} · ${engine.card(unit.cardId).name}`]);
    }
  }
  return options;
}

function parseSource(value) {
  const [kind, owner, instanceId] = String(value || '').split(':');
  return { kind, owner: Number(owner), instanceId };
}

function cardIdForSource(engine, source) {
  if (source.kind === 'hero') return null;
  if (source.kind === 'unit') return engine.findBoardUnit(source.instanceId)?.cardId || null;
  if (source.kind === 'hand') return engine.locateCardInstance(source.instanceId)?.entry?.cardId || null;
  return null;
}

function findTargetRef(engine, targetId, attacker = null) {
  if (!targetId) return null;
  if (targetId.startsWith('hero-')) return engine.targetRefForHero(Number(targetId.slice(5)));
  const unit = engine.findBoardUnit(targetId);
  if (unit) return engine.targetRefForUnit(unit);
  const equipment = engine.locateEquipmentInstance(targetId);
  if (equipment) return engine.targetRefForEquipment(equipment.entry, equipment.host);
  const card = engine.locateCardInstance(targetId);
  if (card) return engine.targetRefForCard(card.entry, card.zone, card.owner);
  if (attacker) return engine.legalAttackTargets(attacker).find(target => target.id === targetId) || null;
  return null;
}

export function resetTestLab(ui, scenario = null) {
  const base = normalizeTestScenario(ui.data, scenario || createDefaultTestScenario(ui.data));
  const events = [];
  const lab = ui.testLab || {};
  lab.name = base.name;
  lab.events = events;
  lab.autoTarget = lab.autoTarget !== false;
  lab.targetId = '';
  lab.sourceValue = '';
  lab.unitEditorId = '';
  lab.lastReport = null;
  lab.trigger = lab.trigger || 'onPlay';
  const built = createTestEngine(ui.data, base, {
    events,
    requestTarget: async candidates => {
      const selected = candidates.find(candidate => candidate.id === lab.targetId);
      return selected || (lab.autoTarget ? candidates[0] || null : null);
    },
  });
  lab.engine = built.engine;
  lab.scenario = built.scenario;
  lab.initialScenario = JSON.parse(JSON.stringify(built.scenario));
  ui.testLab = lab;
  return lab;
}

export function ensureTestLab(ui) {
  if (!ui.testLab?.engine) resetTestLab(ui);
  return ui.testLab;
}

function rerender(ui) {
  ui.renderNav();
  ui.render();
}

function addCard(ui, owner, cardId, zone) {
  const lab = ensureTestLab(ui);
  const engine = lab.engine;
  const player = engine.player(owner);
  const card = engine.card(cardId);
  if (!card) return;
  if (zone === 'board') {
    if (card.type !== 'unit') {
      lab.lastReport = { success: false, message: '전장에는 하수인 카드만 직접 배치할 수 있습니다.', diagnostics: [] };
      rerender(ui);
      return;
    }
    const slot = player.board.indexOf(null);
    if (slot < 0) {
      lab.lastReport = { success: false, message: '빈 전장 슬롯이 없습니다.', diagnostics: [] };
      rerender(ui);
      return;
    }
    player.board[slot] = engine.makeUnit(cardId, owner);
    engine.recalculateAuras();
  } else {
    if (zone === 'hand' && player.hand.length >= 10) {
      lab.lastReport = { success: false, message: '손패는 최대 10장입니다.', diagnostics: [] };
      rerender(ui);
      return;
    }
    const entry = engine.makeZoneCard(cardId, owner, undefined, zone);
    if (zone === 'deck') player.deck.push(entry);
    else player[zone].push(entry);
  }
  lab.lastReport = { success: true, message: `${card.name}을(를) ${ZONE_LABELS[zone]}에 배치했습니다.`, diagnostics: [] };
  rerender(ui);
}

function removeInstance(ui, owner, zone, instanceId) {
  const lab = ensureTestLab(ui);
  const engine = lab.engine;
  if (zone === 'board') {
    const player = engine.player(owner);
    const slot = player.board.findIndex(unit => unit?.instanceId === instanceId);
    if (slot >= 0) {
      const unit = player.board[slot];
      engine.disconnectAllConnections(unit, { silent: true });
      player.board[slot] = null;
      engine.recalculateAuras();
    }
  } else {
    const player = engine.player(owner);
    player[zone] = player[zone].filter(entry => entry.instanceId !== instanceId);
  }
  if (lab.sourceValue.endsWith(instanceId)) lab.sourceValue = '';
  if (lab.targetId === instanceId) lab.targetId = '';
  if (lab.unitEditorId === instanceId) lab.unitEditorId = '';
  rerender(ui);
}

async function executeAction(ui, mode) {
  const lab = ensureTestLab(ui);
  const engine = lab.engine;
  const source = parseSource(lab.sourceValue || sourceOptions(engine)[0]?.[0]);
  const before = testStateSnapshot(engine);
  const diagnostics = [];
  let success = false;
  let error = null;
  try {
    if (mode === 'normal') {
      if (source.kind === 'hand') {
        const located = engine.locateCardInstance(source.instanceId);
        const handIndex = located?.zone === 'hand' ? engine.player(source.owner).hand.findIndex(entry => entry.instanceId === source.instanceId) : -1;
        diagnostics.push(...diagnoseCardPlay(engine, source.owner, handIndex));
        success = await engine.playCard(source.owner, handIndex, false);
      } else if (source.kind === 'hero') {
        if (!engine.canUseHeroPower(source.owner)) diagnostics.push('영웅 능력을 사용할 수 없습니다. 마나·턴·사용 횟수·대상을 확인하세요.');
        success = await engine.useHeroPower(source.owner, false);
      } else if (source.kind === 'unit') {
        const attacker = engine.findBoardUnit(source.instanceId);
        const target = findTargetRef(engine, lab.targetId, attacker);
        if (!attacker) diagnostics.push('공격할 하수인을 찾을 수 없습니다.');
        if (!target) diagnostics.push('공격 대상을 선택하지 않았거나 올바르지 않습니다.');
        if (attacker && target) {
          if (!engine.selectAttacker(source.owner, attacker.instanceId)) diagnostics.push('하수인을 공격자로 선택할 수 없습니다. 공격 가능 상태와 현재 턴을 확인하세요.');
          else success = await engine.attack(source.owner, target);
        }
      } else diagnostics.push('실행 원천을 선택하세요.');
    } else {
      const cardId = cardIdForSource(engine, source);
      if (!cardId) diagnostics.push('효과를 직접 실행할 카드 원천을 선택하세요. 영웅 능력은 정상 실행만 지원합니다.');
      else {
        diagnostics.push('직접 효과 실행은 마나·추가 비용·카드 이동을 생략합니다.');
        success = await engine.debugRunCardTrigger(source.owner, cardId, lab.trigger, { instanceId: source.instanceId, automated: false });
      }
    }
  } catch (caught) {
    error = caught;
    const message = String(caught?.message || caught);
    if (message.includes('이벤트 처리 한도')) diagnostics.push('순환 효과 또는 무한 이벤트 가능성이 감지되었습니다.');
    else diagnostics.push(`실행 중 예외: ${message}`);
  }
  const after = testStateSnapshot(engine);
  const diff = diffTestStates(before, after);
  lab.lastReport = {
    success: success === true && !error,
    message: error ? `실행 실패: ${error.message || error}` : success ? '실행을 완료했습니다.' : '행동이 실행되지 않았습니다.',
    diagnostics,
    diff,
    before,
    after,
  };
  rerender(ui);
}

function renderZone(ui, owner, zone) {
  const lab = ensureTestLab(ui);
  const engine = lab.engine;
  const player = engine.player(owner);
  const list = ui.el('div', 'test-zone-list');
  const entries = zone === 'board' ? player.board.filter(Boolean) : player[zone];
  for (const entry of entries) {
    const card = engine.card(entry.cardId);
    const chip = ui.el('div', 'test-zone-chip');
    const detail = zone === 'board' ? `${entry.attack}/${entry.health}${entry.equipment?.length ? ` · 장비 ${entry.equipment.length}` : ''}` : entry.instanceId;
    chip.append(ui.el('span', '', `${card.name} · ${detail}`));
    const remove = ui.button('×', () => removeInstance(ui, owner, zone, entry.instanceId), 'button danger test-remove');
    remove.title = '이 인스턴스 제거';
    chip.append(remove);
    list.append(chip);
  }
  if (!entries.length) list.append(ui.el('span', 'muted', '비어 있음'));
  return list;
}

function renderPlayerEditor(ui, owner) {
  const lab = ensureTestLab(ui);
  const engine = lab.engine;
  const player = engine.player(owner);
  const panel = ui.el('section', 'panel test-player-panel');
  panel.append(ui.el('h3', '', owner === 0 ? '플레이어 상태' : '상대 상태'));
  const controls = ui.el('div', 'test-state-grid');
  const heroSelect = selectInput(ui, ui.data.heroes.map(hero => [hero.id, hero.name]), player.hero.id, heroId => {
    const scenario = scenarioFromTestEngine(engine, lab.name);
    const hero = ui.data.heroes.find(candidate => candidate.id === heroId);
    scenario.players[owner].heroId = heroId;
    scenario.players[owner].heroHealth = hero.maxHealth;
    resetTestLab(ui, scenario);
    rerender(ui);
  });
  controls.append(ui.labelWrap('영웅', heroSelect));
  controls.append(ui.labelWrap('영웅 생명력', numberInput(ui, player.hero.health, 0, player.hero.maxHealth, value => { player.hero.health = value; rerender(ui); })));
  controls.append(ui.labelWrap('현재 마나', numberInput(ui, player.mana, 0, 10, value => { player.mana = value; rerender(ui); })));
  controls.append(ui.labelWrap('최대 마나', numberInput(ui, player.maxMana, 0, 10, value => { player.maxMana = value; player.mana = Math.min(player.mana, value); rerender(ui); })));
  for (const [key, label] of [['cardsPlayed','카드 사용'], ['associationCardsPlayed','협회 카드 사용'], ['eternalFlamesCast','꺼지지 않는 불씨 사용'], ['cardsExiledByPlayer','유폐한 카드'], ['spellsPlayed','주문 사용'], ['heroPowerUses','영능 사용'], ['unitsDestroyed','적 처치']]) {
    controls.append(ui.labelWrap(label, numberInput(ui, player.stats[key], 0, 999, value => { player.stats[key] = value; rerender(ui); })));
  }
  panel.append(controls);

  const addTools = ui.el('div', 'test-add-grid');
  const cardSelect = selectInput(ui, ui.data.cards.map(card => [card.id, `${card.cost} · ${card.name} (${card.type})`]), ui.data.cards[0]?.id, () => {});
  const zoneSelect = selectInput(ui, Object.entries(ZONE_LABELS), 'hand', () => {});
  addTools.append(ui.labelWrap('배치할 카드', cardSelect), ui.labelWrap('영역', zoneSelect), ui.button('카드 배치', () => addCard(ui, owner, cardSelect.value, zoneSelect.value), 'button primary'));
  panel.append(addTools);
  for (const zone of ['hand', 'board', 'deck', 'graveyard', 'exile']) {
    const group = ui.el('div', 'test-zone-group');
    group.append(ui.el('strong', '', `${ZONE_LABELS[zone]} · ${zone === 'board' ? player.board.filter(Boolean).length : player[zone].length}`), renderZone(ui, owner, zone));
    panel.append(group);
  }
  return panel;
}

function renderUnitEditor(ui) {
  const lab = ensureTestLab(ui);
  const engine = lab.engine;
  const units = engine.state.players.flatMap(player => player.board.filter(Boolean));
  const panel = ui.el('section', 'panel');
  panel.append(ui.el('h3', '', '하수인 세부 설정'));
  const unitSelect = selectInput(ui, [['', '하수인 선택'], ...units.map(unit => [unit.instanceId, `${unit.owner === 0 ? '플레이어' : '상대'} · ${engine.card(unit.cardId).name}`])], lab.unitEditorId, value => { lab.unitEditorId = value; rerender(ui); });
  panel.append(ui.labelWrap('편집 대상', unitSelect));
  const unit = engine.findBoardUnit(lab.unitEditorId);
  if (!unit) {
    panel.append(ui.el('div', 'notice', '전장 하수인을 선택하면 능력치·상태·장비·연결을 수정할 수 있습니다.'));
    return panel;
  }
  const card = engine.card(unit.cardId);
  const grid = ui.el('div', 'test-state-grid');
  grid.append(ui.labelWrap('공격력', numberInput(ui, unit.attack, 0, 999, value => {
    unit.attackBuff += value - unit.attack;
    engine.recalculateAuras();
    rerender(ui);
  })));
  grid.append(ui.labelWrap('최대 생명력', numberInput(ui, unit.maxHealth, 1, 999, value => {
    const damage = Math.max(0, unit.maxHealth - unit.health);
    unit.healthBuff += value - unit.maxHealth;
    engine.recalculateAuras();
    unit.health = Math.max(0, unit.maxHealth - damage);
    rerender(ui);
  })));
  grid.append(ui.labelWrap('현재 생명력', numberInput(ui, unit.health, 0, unit.maxHealth, value => { unit.health = value; rerender(ui); })));
  const attackCheck = ui.el('input');
  attackCheck.type = 'checkbox';
  attackCheck.checked = unit.canAttack === true;
  attackCheck.onchange = event => { unit.canAttack = event.target.checked; unit.attacked = !event.target.checked; rerender(ui); };
  grid.append(ui.labelWrap('공격 가능', attackCheck));
  for (const status of STATUS_IDS) {
    grid.append(ui.labelWrap(status, numberInput(ui, engine.statusStacks(unit.statuses, status), 0, 99, value => {
      if (value <= 0) delete unit.statuses[status];
      else unit.statuses[status] = { stacks: value, duration: ['poison', 'cooling'].includes(status) ? 2 : null, applierPlayer: 1 - unit.owner, sourceInstanceId: null };
      rerender(ui);
    })));
  }
  panel.append(grid);
  const tags = ui.el('div', 'toolbar test-tag-tools');
  for (const tag of TAG_IDS) {
    const check = ui.el('input');
    check.type = 'checkbox';
    check.checked = unit.tags.includes(tag);
    check.onchange = event => {
      unit.tags = event.target.checked ? [...new Set([...unit.tags, tag])] : unit.tags.filter(value => value !== tag);
      rerender(ui);
    };
    tags.append(ui.labelWrap(tag, check));
  }
  panel.append(tags);
  const equipmentSelect = selectInput(ui, ui.data.cards.filter(candidate => candidate.type === 'equipment').map(candidate => [candidate.id, candidate.name]), '', () => {});
  const equipmentTools = ui.el('div', 'toolbar');
  equipmentTools.append(ui.labelWrap('장착할 장비', equipmentSelect), ui.button('장비 장착', () => {
    if (!equipmentSelect.value) return;
    engine.attachEquipment(engine.makeZoneCard(equipmentSelect.value, unit.owner, undefined, 'equipment'), unit);
    engine.recalculateAuras();
    rerender(ui);
  }), ui.button('장비 모두 제거', () => {
    engine.detachAllEquipment(unit, 'test-clear');
    engine.recalculateAuras();
    rerender(ui);
  }, 'button danger'));
  panel.append(equipmentTools);
  const otherUnits = units.filter(candidate => candidate.instanceId !== unit.instanceId);
  const connectionSelect = selectInput(ui, [['', '연결할 하수인 선택'], ...otherUnits.map(candidate => [candidate.instanceId, `${candidate.owner === 0 ? '플레이어' : '상대'} · ${engine.card(candidate.cardId).name}`])], '', () => {});
  const connectionTools = ui.el('div', 'toolbar');
  connectionTools.append(ui.labelWrap('연결 대상', connectionSelect), ui.button('연결 생성', () => {
    const other = engine.findBoardUnit(connectionSelect.value);
    if (!other || !engine.connectUnits(unit, other)) {
      lab.lastReport = { success: false, message: '연결을 생성할 수 없습니다. 같은 대상, 연결 한도, 기존 연결을 확인하세요.', diagnostics: [] };
    } else lab.lastReport = { success: true, message: '하수인 연결을 생성했습니다.', diagnostics: [] };
    rerender(ui);
  }), ui.button('모든 연결 해제', () => { engine.disconnectAllConnections(unit); rerender(ui); }, 'button danger'));
  panel.append(connectionTools, ui.el('div', 'notice', `${card.name} · ${unit.instanceId} · 연결 ${unit.links.length}개 · 장비 ${(unit.equipment || []).map(entry => engine.card(entry.cardId).name).join(', ') || '없음'}`));
  return panel;
}

function renderActionPanel(ui) {
  const lab = ensureTestLab(ui);
  const engine = lab.engine;
  const panel = ui.el('section', 'panel test-action-panel');
  panel.append(ui.el('h3', '', '효과 실행과 검증'));
  const sources = sourceOptions(engine);
  if (!lab.sourceValue || !sources.some(([value]) => value === lab.sourceValue)) lab.sourceValue = sources[0]?.[0] || '';
  const sourceSelect = selectInput(ui, sources, lab.sourceValue, value => { lab.sourceValue = value; rerender(ui); });
  const targetSelect = selectInput(ui, targetOptions(engine), lab.targetId, value => { lab.targetId = value; rerender(ui); });
  const triggerSelect = selectInput(ui, TRIGGERS.map(trigger => [trigger, trigger]), lab.trigger, value => { lab.trigger = value; rerender(ui); });
  const autoTarget = ui.el('input');
  autoTarget.type = 'checkbox';
  autoTarget.checked = lab.autoTarget;
  autoTarget.onchange = event => { lab.autoTarget = event.target.checked; rerender(ui); };
  const grid = ui.el('div', 'test-action-grid');
  grid.append(ui.labelWrap('실행 원천', sourceSelect), ui.labelWrap('우선 대상', targetSelect), ui.labelWrap('직접 실행 트리거', triggerSelect), ui.labelWrap('대상 미선택 시 첫 대상 자동 선택', autoTarget));
  panel.append(grid);
  const buttons = ui.el('div', 'toolbar');
  buttons.append(
    ui.button('정상 규칙으로 실행', () => executeAction(ui, 'normal'), 'button primary'),
    ui.button('효과만 1회 실행', () => executeAction(ui, 'effect')),
    ui.button('이벤트·로그 지우기', () => { lab.events.length = 0; engine.state.log.length = 0; lab.lastReport = null; rerender(ui); })
  );
  panel.append(buttons);
  if (lab.lastReport) {
    const report = ui.el('div', `notice ${lab.lastReport.success ? 'success' : 'error'}`);
    report.append(ui.el('strong', '', lab.lastReport.message));
    for (const diagnostic of lab.lastReport.diagnostics || []) report.append(ui.el('p', '', diagnostic));
    report.append(ui.el('p', '', `변경 항목 ${(lab.lastReport.diff || []).length}개`));
    panel.append(report);
    const diffList = ui.el('div', 'test-diff-list');
    for (const row of (lab.lastReport.diff || []).slice(0, 120)) {
      diffList.append(ui.el('div', 'test-diff-row', `${row.path}: ${JSON.stringify(row.before)} → ${JSON.stringify(row.after)}`));
    }
    if ((lab.lastReport.diff || []).length > 120) diffList.append(ui.el('div', 'muted', `나머지 ${(lab.lastReport.diff || []).length - 120}개 변경 생략`));
    panel.append(diffList);
  }
  return panel;
}

function renderEventLog(ui) {
  const lab = ensureTestLab(ui);
  const panel = ui.el('section', 'panel test-log-panel');
  panel.append(ui.el('h3', '', '이벤트·전투 로그'));
  const log = ui.el('div', 'test-event-log');
  lab.engine.state.log.forEach((message, index) => log.append(ui.el('p', '', `LOG ${index + 1} · ${message}`)));
  lab.events.forEach((event, index) => log.append(ui.el('p', '', `${event.channel.toUpperCase()} ${index + 1} · ${JSON.stringify(event)}`)));
  if (!lab.engine.state.log.length && !lab.events.length) log.append(ui.el('p', 'muted', '아직 기록된 이벤트가 없습니다.'));
  panel.append(log);
  return panel;
}

function importScenarioFile(ui) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json';
  input.onchange = async () => {
    if (!input.files?.[0]) return;
    try {
      const scenario = normalizeTestScenario(ui.data, JSON.parse(await input.files[0].text()));
      resetTestLab(ui, scenario);
      rerender(ui);
    } catch (error) {
      ensureTestLab(ui).lastReport = { success: false, message: `시나리오를 불러오지 못했습니다: ${error.message}`, diagnostics: [] };
      rerender(ui);
    }
  };
  input.click();
}

export function renderTestLabView(ui) {
  const lab = ensureTestLab(ui);
  const engine = lab.engine;
  const root = ui.el('section', 'grid test-lab');
  const header = ui.el('section', 'panel');
  header.innerHTML = '<h2>카드 테스트 보드</h2><p>실전 저장 데이터와 분리된 샌드박스입니다. 고정 시드로 전장·손패·무덤·유폐·영웅 상태를 구성하고 정상 카드 사용 또는 개별 트리거 효과를 재현합니다.</p>';
  const scenarioName = ui.el('input');
  scenarioName.value = lab.name;
  scenarioName.onchange = event => { lab.name = String(event.target.value || '카드 효과 테스트').slice(0, 100); };
  const seedInput = numberInput(ui, engine.seed, 1, 0xffffffff, value => {
    const scenario = scenarioFromTestEngine(engine, lab.name);
    scenario.seed = value;
    resetTestLab(ui, scenario);
    rerender(ui);
  });
  const activeSelect = selectInput(ui, [['0','플레이어'], ['1','상대']], engine.state.active, value => { engine.state.active = Number(value); rerender(ui); });
  const turnInput = numberInput(ui, engine.state.turn, 0, 100000, value => { engine.state.turn = value; rerender(ui); });
  const saved = savedTestScenarios();
  const savedSelect = selectInput(ui, [['','저장된 시나리오 선택'], ...saved.map(record => [record.id, `${record.scenario.name} · ${new Date(record.savedAt).toLocaleString()}`])], '', () => {});
  const tools = ui.el('div', 'test-header-grid');
  tools.append(ui.labelWrap('시나리오 이름', scenarioName), ui.labelWrap('고정 시드', seedInput), ui.labelWrap('현재 턴 주체', activeSelect), ui.labelWrap('전체 턴', turnInput), ui.labelWrap('저장 목록', savedSelect));
  header.append(tools);
  const buttons = ui.el('div', 'toolbar');
  buttons.append(
    ui.button('새 시나리오', () => { resetTestLab(ui); rerender(ui); }, 'button primary'),
    ui.button('적용 시점으로 되돌리기', () => { resetTestLab(ui, lab.initialScenario); rerender(ui); }),
    ui.button('현재 상태 저장', () => {
      const scenario = scenarioFromTestEngine(engine, scenarioName.value || lab.name);
      lab.name = scenario.name;
      storeTestScenario(scenario);
      lab.lastReport = { success: true, message: '브라우저에 테스트 시나리오를 저장했습니다.', diagnostics: [] };
      rerender(ui);
    }),
    ui.button('저장 시나리오 불러오기', () => {
      const record = savedTestScenarios().find(candidate => candidate.id === savedSelect.value);
      if (record) { resetTestLab(ui, record.scenario); rerender(ui); }
    }),
    ui.button('저장 시나리오 삭제', () => { if (savedSelect.value) { deleteStoredTestScenario(savedSelect.value); rerender(ui); } }, 'button danger'),
    ui.button('시나리오 파일 저장', () => {
      const scenario = scenarioFromTestEngine(engine, scenarioName.value || lab.name);
      const safeName = scenario.name.replace(/[^0-9A-Za-z가-힣_-]+/g, '-');
      ui.downloadTextFile(`magia-tcg-test-${safeName}.json`, JSON.stringify(scenario, null, 2));
    }),
    ui.button('시나리오 파일 불러오기', () => importScenarioFile(ui)),
    ui.button('진단 파일 저장', () => {
      const payload = { format: 'magia-tcg-test-report', reportVersion: 1, scenario: scenarioFromTestEngine(engine, scenarioName.value || lab.name), report: lab.lastReport, log: engine.state.log, events: lab.events };
      const safeName = String(scenarioName.value || lab.name).replace(/[^0-9A-Za-z가-힣_-]+/g, '-');
      ui.downloadTextFile(`magia-tcg-test-report-${safeName}.json`, JSON.stringify(payload, null, 2));
    }),
    ui.button('진단 JSON 복사', async () => {
      const payload = { format: 'magia-tcg-test-report', reportVersion: 1, scenario: scenarioFromTestEngine(engine, scenarioName.value || lab.name), report: lab.lastReport, log: engine.state.log, events: lab.events };
      await navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
      lab.lastReport = { success: true, message: '시나리오와 마지막 진단 결과를 클립보드에 복사했습니다.', diagnostics: [] };
      rerender(ui);
    })
  );
  header.append(buttons, ui.el('div', 'notice warning', '「효과만 1회 실행」은 효과 자체의 검증용입니다. 마나·추가 비용·카드 이동·소환 절차를 검증하려면 반드시 「정상 규칙으로 실행」을 사용하세요.'));
  root.append(header);

  const playerGrid = ui.el('div', 'grid two test-player-grid');
  playerGrid.append(renderPlayerEditor(ui, 0), renderPlayerEditor(ui, 1));
  root.append(playerGrid);

  const toolsGrid = ui.el('div', 'grid two');
  toolsGrid.append(renderUnitEditor(ui), renderActionPanel(ui));
  root.append(toolsGrid, renderEventLog(ui));
  ui.root.append(root);
}
