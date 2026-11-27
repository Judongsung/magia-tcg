export const TUTORIAL_VERSION = 2;

export const TUTORIAL_CHAPTERS = Object.freeze([
  Object.freeze({
    id: 'mana', number: 1, title: '손패와 마나', subtitle: '마나 결정을 사용하고 하수인을 소환합니다.',
    steps: Object.freeze([
      Object.freeze({ id: 'token', title: '마나 결정 사용', text: '0마나인 「마나 결정」을 사용해 이번 턴의 마나를 1 늘리세요.', action: 'playCard', cardId: 'system-second-mana', highlight: 'hand-card:system-second-mana' }),
      Object.freeze({ id: 'summon', title: '하수인 소환', text: '늘어난 2마나로 「황실 친위대」를 빈 전장 칸에 소환하세요.', action: 'playCard', cardId: 'emp-guard', highlight: 'hand-card:emp-guard' }),
      Object.freeze({ id: 'end', title: '턴 종료', text: '이번 턴에 할 일을 마쳤습니다. 턴 종료 버튼을 누르세요.', action: 'endTurn', highlight: 'end-turn' }),
    ]),
  }),
  Object.freeze({
    id: 'combat', number: 2, title: '전투와 주문', subtitle: '도발을 제거하고 영웅 능력과 공격을 사용합니다.',
    steps: Object.freeze([
      Object.freeze({ id: 'remove-taunt', title: '도발 제거', text: '도발 하수인이 영웅을 지키고 있습니다. 「응용마법: 충격」으로 황실 친위대를 제거하세요.', action: 'playCard', cardId: 'tower-spark', target: 'enemy-unit', highlight: 'hand-card:tower-spark' }),
      Object.freeze({ id: 'power', title: '영웅 능력 사용', text: '앞서 주문을 사용했으므로 버질의 「관측 기록」으로 연구 메모를 만들고 마나 1을 되돌려 받으세요.', action: 'heroPower', highlight: 'hero-power' }),
      Object.freeze({ id: 'attack', title: '영웅 공격', text: '공격 가능한 견습생을 선택한 뒤 상대 영웅을 공격하세요.', action: 'attack', target: 'enemy-hero', highlight: 'friendly-attacker' }),
    ]),
  }),
  Object.freeze({
    id: 'lethal', number: 3, title: '승리 계산', subtitle: '남은 마나와 공격력을 합쳐 이번 턴에 승리합니다.',
    steps: Object.freeze([
      Object.freeze({ id: 'buff', title: '공격력 강화', text: '상대 영웅의 생명력은 6입니다. 「인척의 권각」으로 원하는 아군 하나의 공격력을 2 높이세요.', action: 'playCard', cardId: 'emp-incheok-fist', target: 'friendly-unit', highlight: 'hand-card:emp-incheok-fist' }),
      Object.freeze({ id: 'lethal-attacks', title: '승리 계산', text: '두 하수인을 원하는 순서로 상대 영웅에게 공격시켜 합계 6 이상의 피해를 주세요.', action: 'win', target: 'enemy-hero', highlight: 'friendly-attacker' }),
    ]),
  }),
]);

export function tutorialChapter(chapterId) {
  return TUTORIAL_CHAPTERS.find(chapter => chapter.id === chapterId) || TUTORIAL_CHAPTERS[0];
}

function clearPlayer(engine, index) {
  const player = engine.player(index);
  player.deck = [];
  player.hand = [];
  player.board = Array(engine.data.settings.boardSlots).fill(null);
  player.project = null;
  player.graveyard = [];
  player.exile = [];
  player.mana = 0;
  player.maxMana = 0;
  player.fatigue = 0;
  player.hero.health = player.hero.maxHealth;
  player.hero.powerUsed = false;
  player.hero.statuses = {};
  for (const key of Object.keys(player.stats || {})) player.stats[key] = 0;
  return player;
}

function readyUnit(engine, cardId, owner, instanceId) {
  const unit = engine.makeUnit(cardId, owner, instanceId);
  unit.canAttack = true;
  unit.attacked = false;
  unit.summonedTurn = Math.max(0, engine.state.turn - 1);
  return unit;
}

export function prepareTutorialScenario(engine, chapterId, nickname = '플레이어') {
  const chapter = tutorialChapter(chapterId);
  const player = clearPlayer(engine, 0);
  const enemy = clearPlayer(engine, 1);
  player.name = nickname;
  enemy.name = '훈련 자동인형';
  engine.state.started = true;
  engine.state.phase = 'playing';
  engine.state.active = 0;
  engine.state.startingPlayer = 1;
  engine.state.turn = chapter.number;
  engine.state.selectedAttacker = null;
  engine.state.actionLocked = false;
  engine.state.winner = null;
  engine.state.result = null;
  engine.state.log = [`기초 훈련 제${chapter.number}장 · ${chapter.title}`];
  engine.state.secondPlayerBonus = { mode: 'manaToken', owner: 0, applied: true, heroPowerDiscountAvailable: false, maxManaBoostPending: false, manaGrowthSkipPending: false, tokenInstanceId: null };

  if (chapter.id === 'mana') {
    player.maxMana = 1;
    player.mana = 1;
    const token = engine.makeZoneCard('system-second-mana', 0, 'tutorial-mana-token', 'hand', { generatedBy: 'tutorial' });
    const guard = engine.makeZoneCard('emp-guard', 0, 'tutorial-guard-card', 'hand', { generatedBy: 'tutorial' });
    player.hand.push(token, guard);
    engine.state.secondPlayerBonus.tokenInstanceId = token.instanceId;
  } else if (chapter.id === 'combat') {
    player.maxMana = 3;
    player.mana = 3;
    player.hand.push(engine.makeZoneCard('tower-spark', 0, 'tutorial-spark-card', 'hand', { generatedBy: 'tutorial' }));
    player.board[2] = readyUnit(engine, 'tower-apprentice', 0, 'tutorial-apprentice');
    const guard = engine.makeUnit('emp-guard', 1, 'tutorial-enemy-guard');
    guard.baseHealth = 2;
    guard.health = 2;
    guard.maxHealth = 2;
    enemy.board[2] = guard;
    enemy.hero.health = 20;
  } else if (chapter.id === 'lethal') {
    player.maxMana = 2;
    player.mana = 2;
    player.hand.push(engine.makeZoneCard('emp-incheok-fist', 0, 'tutorial-buff-card', 'hand', { generatedBy: 'tutorial' }));
    player.board[1] = readyUnit(engine, 'emp-rider', 0, 'tutorial-rider');
    player.board[3] = readyUnit(engine, 'tower-apprentice', 0, 'tutorial-lethal-apprentice');
    enemy.hero.health = 6;
    enemy.hero.maxHealth = Math.max(enemy.hero.maxHealth, 6);
  }

  engine.initialStateHash = engine.stateHash();
  engine.changed();
  return chapter;
}
