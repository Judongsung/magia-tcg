export const TITLE_SCREEN_VERSION = 'v0.86.12-HF1';

export function renderTitleScreen(ui) {
  const shell = ui.el('section', 'title-screen');
  const backdrop = ui.el('div', 'title-backdrop');
  backdrop.setAttribute?.('aria-hidden', 'true');
  const frame = ui.el('section', 'title-frame');
  frame.append(
    ui.el('span', 'title-kicker', 'OFFLINE SOLO TACTICAL CARD GAME'),
    ui.el('div', 'title-sigil', 'M'),
    ui.el('h1', 'title-logo', '마기의 나라'),
    ui.el('p', 'title-sublogo', 'TRADING CARD GAME'),
    ui.el('p', 'title-tagline', '마도와 신앙, 제국과 기술이 한 장의 전장에서 충돌한다.'),
  );
  const actions = ui.el('div', 'title-actions');
  actions.append(
    ui.button('게임 시작', () => ui.enterFromTitle(), 'button primary title-main-button'),
    ui.button('튜토리얼', () => ui.enterTutorialFromTitle()),
    ui.button('설정', () => { ui.settingsReturnView = 'title'; ui.navigate('settings'); }),
  );
  frame.append(actions);
  if (ui.startupRecoveryNotice) {
    const notice = ui.el('aside', 'title-recovery-notice');
    const copy = ui.el('div', 'title-recovery-copy');
    copy.append(ui.el('strong', '', '저장 데이터가 복구되었습니다'), ui.el('p', '', ui.startupRecoveryNotice.text));
    notice.append(copy, ui.button('확인', () => ui.dismissStartupRecoveryNotice(), 'button title-recovery-dismiss'));
    frame.append(notice);
  }
  frame.append(ui.el('small', 'title-version', `${TITLE_SCREEN_VERSION} · 1인용 게임`));
  shell.append(backdrop, frame);
  ui.root.append(shell);
}
