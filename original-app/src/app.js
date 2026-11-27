import { loadData } from './storage.js';
import { AppUI } from './ui.js';

const root = document.querySelector('#app');
const nav = document.querySelector('#main-nav');

function reportStartupError(error) {
  console.error('마기의 나라 TCG 시작 실패', error);
  const detail = String(error?.stack || error?.message || error || '알 수 없는 시작 오류');
  if (typeof globalThis.__MAGIA_TCG_STARTUP_ERROR__ === 'function') {
    globalThis.__MAGIA_TCG_STARTUP_ERROR__(detail);
    return;
  }
  if (!root) return;
  root.textContent = `게임 시작에 실패했습니다.\n${detail}`;
}

export let app = null;

try {
  app = new AppUI(root, nav, loadData());
  globalThis.__MAGIA_TCG_APP__ = app;
  globalThis.__MAGIA_TCG_BOOT_READY__ = true;
} catch (error) {
  reportStartupError(error);
}
