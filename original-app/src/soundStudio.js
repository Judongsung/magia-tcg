import {
  SOUND_EVENT_CATEGORIES,
  SFX_EVENT_DEFINITIONS,
  SOUND_LIBRARY_LIMITS,
  MUSIC_LIBRARY_LIMITS,
  MUSIC_SLOT_CATEGORIES,
  MUSIC_SLOT_DEFINITIONS,
  exportSoundPack,
  importSoundFiles,
  importSoundPack,
  exportMusicPack,
  importMusicFiles,
  importMusicPack,
  loadSoundLibrarySnapshot,
  loadMusicLibrarySnapshot,
  removeSoundFile,
  removeMusicFile,
  resetAllCustomSounds,
  resetAllCustomMusic,
  resetSoundEvent,
  resetMusicSlot,
  setSoundEventVolume,
  setMusicFileEnabled,
  setMusicSlotVolume,
  soundEventDefinition,
  musicSlotDefinition,
  soundLibrarySupported,
} from './soundLibrary.js';

const CATEGORY_LABELS = Object.fromEntries(SOUND_EVENT_CATEGORIES.map(category => [category.id, category.label]));

function formatBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes >= 10240 ? 0 : 1)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)}MB`;
}

function todayStamp() {
  const date = new Date();
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

async function saveDistributionAudioPack(kind, pack) {
  const endpoint = kind === 'music' ? '/api/audio-pack/music' : kind === 'sound' ? '/api/audio-pack/sound' : '';
  if (!endpoint) throw new Error('알 수 없는 배포 팩 종류입니다.');
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json;charset=utf-8' },
      body: JSON.stringify(pack),
    });
  } catch (error) {
    throw new Error(`로컬 서버에 연결하지 못했습니다. RUN_GAME.bat으로 실행했는지 확인하십시오. (${error?.message || error})`);
  }
  let result = null;
  try { result = await response.json(); }
  catch { result = null; }
  if (!response.ok || !result?.ok) throw new Error(result?.error || `배포 팩 저장에 실패했습니다. HTTP ${response.status}`);
  return result;
}

export function createSoundStudioState() {
  return {
    mode: 'sfx',
    selectedEventId: SFX_EVENT_DEFINITIONS[0]?.id || 'card',
    selectedMusicSlotId: MUSIC_SLOT_DEFINITIONS[0]?.id || 'lobby',
    category: 'all',
    search: '',
    snapshot: null,
    musicSnapshot: null,
    loading: false,
    busy: false,
    message: null,
    loadError: null,
  };
}

async function refreshSoundStudio(ui, state, { quiet = false } = {}) {
  if (state.loading) return state.snapshot;
  state.loading = true;
  if (!quiet) state.loadError = null;
  try {
    [state.snapshot, state.musicSnapshot] = await Promise.all([loadSoundLibrarySnapshot(), loadMusicLibrarySnapshot()]);
    state.loadError = null;
  } catch (error) {
    state.loadError = error?.message || String(error);
    state.snapshot = { available: false, files: [], mappings: [], totalBytes: 0 };
    state.musicSnapshot = { available: false, files: [], mappings: [], totalBytes: 0 };
  } finally {
    state.loading = false;
  }
  ui.render();
  return state.snapshot;
}

function ensureSoundStudioLoaded(ui, state) {
  if (!state.snapshot && !state.loading) void refreshSoundStudio(ui, state, { quiet: true });
}

function snapshotIndex(snapshot) {
  const filesById = new Map((snapshot?.files || []).map(file => [file.id, file]));
  const mappingsByEvent = new Map((snapshot?.mappings || []).map(mapping => [mapping.eventId, mapping]));
  return { filesById, mappingsByEvent };
}

function setMessage(state, type, text) {
  state.message = { type, text };
}

async function refreshRuntimeAudio(ui) {
  try {
    await Promise.allSettled([ui.audio?.refreshCustomSfx?.({ force: true }), ui.audio?.refreshCustomMusic?.({ force: true })]);
  } catch {}
}

async function withBusy(ui, state, operation) {
  if (state.busy) return;
  state.busy = true;
  ui.render();
  try {
    await operation();
  } catch (error) {
    setMessage(state, 'error', error?.message || String(error));
  } finally {
    state.busy = false;
    try {
      [state.snapshot, state.musicSnapshot] = await Promise.all([loadSoundLibrarySnapshot(), loadMusicLibrarySnapshot()]);
      state.loadError = null;
    } catch (error) {
      state.loadError = error?.message || String(error);
    }
    ui.render();
  }
}

function eventFiles(index, eventId) {
  const mapping = index.mappingsByEvent.get(eventId);
  if (!mapping) return [];
  return mapping.fileIds.map(fileId => index.filesById.get(fileId)).filter(Boolean);
}

function renderHeader(ui, state, snapshot) {
  const header = ui.el('section', 'panel sound-studio-header');
  const musicMode = state.mode === 'music';
  const assignedEvents = (snapshot?.mappings || []).filter(mapping => mapping.fileIds?.length).length;
  header.append(
    ui.el('span', 'section-eyebrow', '개발 기능 · 오디오'),
    ui.el('h2', '', '음향 연결 작업실'),
    ui.el('p', 'muted', '효과음과 배경음악을 게임 안에서 직접 연결합니다. 사용자 파일은 이 브라우저의 IndexedDB에 저장되며, 연결이 없으면 기존 음향 체계를 사용합니다.'),
  );
  const summary = ui.el('div', 'sound-studio-summary');
  const summaryCard = (label, value, note) => {
    const card = ui.el('article', 'sound-summary-card');
    card.append(ui.el('span', '', label), ui.el('strong', '', value), ui.el('small', 'muted', note));
    return card;
  };
  summary.append(
    summaryCard(musicMode ? '설정된 위치' : '연결된 이벤트', `${assignedEvents}/${musicMode ? MUSIC_SLOT_DEFINITIONS.length : SFX_EVENT_DEFINITIONS.length}`, musicMode ? '로비·메뉴·대전 음악' : '이벤트별 사용자 효과음'),
    summaryCard('저장 파일', `${snapshot?.files?.length || 0}개`, musicMode ? `위치당 최대 ${MUSIC_LIBRARY_LIMITS.maxSlotFiles}곡` : `이벤트당 최대 ${SOUND_LIBRARY_LIMITS.maxEventFiles}개`),
    summaryCard('사용 용량', formatBytes(snapshot?.totalBytes || 0), `파일당 최대 ${formatBytes(musicMode ? MUSIC_LIBRARY_LIMITS.maxFileBytes : SOUND_LIBRARY_LIMITS.maxFileBytes)}`),
  );
  header.append(summary);
  const toolbar = ui.el('div', 'toolbar sound-studio-header-actions');
  toolbar.append(
    ui.button('제작 도구로 돌아가기', () => ui.navigate('dev')),
    ui.button('새로고침', () => void refreshSoundStudio(ui, state), 'button'),
  );
  header.append(toolbar);
  return header;
}


function renderStudioModeTabs(ui, state) {
  const panel = ui.el('section', 'panel sound-studio-mode-tabs');
  panel.append(
    ui.button('효과음 연결', () => { state.mode = 'sfx'; state.message = null; ui.render(); }, state.mode === 'sfx' ? 'button primary' : 'button'),
    ui.button('음악 연결', () => { state.mode = 'music'; state.message = null; ui.render(); }, state.mode === 'music' ? 'button primary' : 'button'),
  );
  return panel;
}

function musicSnapshotIndex(snapshot) {
  return {
    filesById: new Map((snapshot?.files || []).map(file => [file.id, file])),
    mappingsBySlot: new Map((snapshot?.mappings || []).map(mapping => [mapping.slotId, mapping])),
  };
}

function musicSlotFiles(index, slotId) {
  const mapping = index.mappingsBySlot.get(slotId);
  return (mapping?.fileIds || []).map(fileId => index.filesById.get(fileId)).filter(Boolean);
}

function renderMusicSlotList(ui, state, snapshot, index) {
  const panel = ui.el('section', 'panel sound-event-list-panel');
  panel.append(ui.el('h3', '', '음악 재생 위치'));
  const list = ui.el('div', 'sound-event-list');
  for (const category of MUSIC_SLOT_CATEGORIES) {
    list.append(ui.el('div', 'sound-music-category-label', category.label));
    for (const definition of MUSIC_SLOT_DEFINITIONS.filter(item => item.category === category.id)) {
      const mapping = index.mappingsBySlot.get(definition.id);
      const files = musicSlotFiles(index, definition.id);
      const enabled = (mapping?.enabledFileIds || []).filter(fileId => index.filesById.has(fileId)).length;
      const row = ui.el('button', `sound-event-row ${state.selectedMusicSlotId === definition.id ? 'selected' : ''} ${enabled ? 'configured' : ''}`);
      row.type = 'button';
      row.onclick = () => { state.selectedMusicSlotId = definition.id; state.message = null; ui.render(); };
      const title = ui.el('span', 'sound-event-row-title');
      title.append(ui.el('strong', '', definition.label), ui.el('small', '', definition.mode === 'pool' ? '무작위 재생 목록' : '단일 음악'));
      row.append(title, ui.el('span', 'sound-event-row-count', files.length ? `${enabled}/${files.length}곡` : (definition.fallbackSlot ? '로비 사용' : '기본값')));
      list.append(row);
    }
  }
  panel.append(list);
  return panel;
}

function createMusicFileInput(ui, state, definition) {
  const input = ui.el('input');
  input.type = 'file'; input.multiple = true; input.accept = '.ogg,.mp3,.wav,audio/ogg,audio/mpeg,audio/wav'; input.hidden = true;
  input.onchange = () => {
    const files = Array.from(input.files || []); input.value = ''; if (!files.length) return;
    void withBusy(ui, state, async () => {
      const imported = await importMusicFiles(definition.id, files);
      await refreshRuntimeAudio(ui);
      setMessage(state, 'success', `${definition.label}에 음악 ${imported.length}곡을 연결했습니다.`);
    });
  };
  return input;
}

function renderMusicSlotDetail(ui, state, snapshot, index) {
  const definition = musicSlotDefinition(state.selectedMusicSlotId) || MUSIC_SLOT_DEFINITIONS[0];
  const panel = ui.el('section', 'panel sound-event-detail-panel');
  if (!definition) return panel;
  const mapping = index.mappingsBySlot.get(definition.id) || { slotId: definition.id, fileIds: [], enabledFileIds: [], volume: 1 };
  const files = musicSlotFiles(index, definition.id);
  const enabledSet = new Set(mapping.enabledFileIds || []);
  const heading = ui.el('div', 'sound-event-detail-heading');
  const text = ui.el('div');
  text.append(ui.el('span', 'section-eyebrow', definition.category === 'situation' ? '대전 상황별 음악' : definition.category === 'battle' ? '대전 음악' : '로비·메뉴 음악'), ui.el('h3', '', definition.label), ui.el('p', 'muted', definition.description));
  heading.append(text, ui.el('span', `sound-event-status ${enabledSet.size ? 'custom' : 'fallback'}`, enabledSet.size ? `활성 ${enabledSet.size}곡` : (definition.fallbackSlot ? '로비 음악 사용' : '기존 음악 사용')));
  panel.append(heading);
  if (state.message) panel.append(ui.el('p', `sound-studio-message ${state.message.type || ''}`, state.message.text));
  const actions = ui.el('div', 'toolbar sound-event-actions');
  const input = createMusicFileInput(ui, state, definition);
  const add = ui.button(files.length >= MUSIC_LIBRARY_LIMITS.maxSlotFiles ? '최대 개수 도달' : '음악 파일 추가', () => input.click(), 'button primary');
  add.disabled = state.busy || files.length >= MUSIC_LIBRARY_LIMITS.maxSlotFiles || !snapshot?.available;
  const preview = ui.button('현재 설정 미리듣기', () => {
    void withBusy(ui, state, async () => {
      const unlocked = await ui.audio?.unlock?.();
      if (!unlocked) throw new Error('브라우저가 오디오 재생을 허용하지 않았습니다.');
      await ui.audio?.refreshCustomMusic?.();
      const played = ui.audio?.previewCustomMusic?.(definition.id);
      if (!played) throw new Error(enabledSet.size ? '음악 파일을 재생하지 못했습니다.' : '활성화된 사용자 음악이 없습니다.');
      setMessage(state, 'success', `${definition.label} 미리듣기를 시작했습니다.`);
    });
  });
  preview.disabled = state.busy || !enabledSet.size;
  const reset = ui.button('이 위치 기본값 복원', () => {
    if (!files.length) return;
    if (typeof confirm === 'function' && !confirm(`${definition.label}에 연결한 음악을 모두 제거할까요?`)) return;
    void withBusy(ui, state, async () => { const removed = await resetMusicSlot(definition.id); await refreshRuntimeAudio(ui); setMessage(state, 'success', `음악 ${removed}곡을 제거했습니다.`); });
  }, 'button danger');
  reset.disabled = state.busy || !files.length;
  actions.append(input, add, preview, reset); panel.append(actions);

  const volumeValue = Number.isFinite(Number(mapping.volume)) ? Number(mapping.volume) : 1;
  const volumeBox = ui.el('div', 'sound-event-volume');
  const label = ui.el('strong', '', `위치별 음량 · ${Math.round(volumeValue * 100)}%`);
  const volume = ui.el('input'); volume.type = 'range'; volume.min = '0'; volume.max = '1.5'; volume.step = '0.05'; volume.value = String(volumeValue);
  volume.oninput = event => { label.textContent = `위치별 음량 · ${Math.round(Number(event.target.value) * 100)}%`; };
  volume.onchange = event => void withBusy(ui, state, async () => { await setMusicSlotVolume(definition.id, Number(event.target.value)); await refreshRuntimeAudio(ui); setMessage(state, 'success', `${definition.label} 음량을 저장했습니다.`); });
  volumeBox.append(label, volume, ui.el('small', 'muted', '설정의 마스터 음악 음량에 곱해집니다.'));
  panel.append(volumeBox);

  const fileSection = ui.el('section', 'sound-file-section');
  fileSection.append(ui.el('h4', '', definition.mode === 'pool' ? '곡 목록 · 체크된 곡만 무작위 재생' : '연결된 음악 · 한 곡만 활성화'));
  if (!files.length) {
    fileSection.append(ui.el('div', 'sound-file-empty', definition.fallbackSlot ? '별도 음악이 없어 로비 음악을 사용합니다.' : '사용자 음악이 없어 기존 게임 음악을 사용합니다.'));
  } else {
    const list = ui.el('div', 'sound-file-list');
    for (const file of files) {
      const row = ui.el('article', 'sound-file-row music-file-row');
      const toggle = ui.el('input'); toggle.type = definition.mode === 'single' ? 'radio' : 'checkbox'; toggle.name = `music-slot-${definition.id}`; toggle.checked = enabledSet.has(file.id);
      toggle.onchange = event => void withBusy(ui, state, async () => { await setMusicFileEnabled(definition.id, file.id, event.target.checked); await refreshRuntimeAudio(ui); setMessage(state, 'success', `${file.name} ${event.target.checked ? '활성화' : '비활성화'}했습니다.`); });
      const metadata = ui.el('div', 'sound-file-metadata'); metadata.append(ui.el('strong', '', file.name), ui.el('small', 'muted', `${file.type || '오디오'} · ${formatBytes(file.size)}`));
      const tools = ui.el('div', 'toolbar sound-file-tools');
      const play = ui.button('미리듣기', () => void withBusy(ui, state, async () => { const unlocked = await ui.audio?.unlock?.(); if (!unlocked) throw new Error('오디오 재생을 시작하지 못했습니다.'); await ui.audio?.refreshCustomMusic?.(); if (!ui.audio?.previewCustomMusic?.(definition.id, file.id)) throw new Error('선택한 음악을 재생하지 못했습니다.'); setMessage(state, 'success', `${file.name} 미리듣기를 시작했습니다.`); }));
      const remove = ui.button('삭제', () => { if (typeof confirm === 'function' && !confirm(`${file.name}을(를) 제거할까요?`)) return; void withBusy(ui, state, async () => { await removeMusicFile(definition.id, file.id); await refreshRuntimeAudio(ui); setMessage(state, 'success', `${file.name}을(를) 제거했습니다.`); }); }, 'button danger');
      tools.append(play, remove); row.append(toggle, metadata, tools); list.append(row);
    }
    fileSection.append(list);
  }
  panel.append(fileSection);
  return panel;
}

function renderMusicPackManager(ui, state, snapshot) {
  const panel = ui.el('section', 'panel sound-pack-panel');
  panel.append(ui.el('h3', '', '음악 팩 백업·배포'), ui.el('p', 'muted', '일반 내보내기로 JSON을 백업하거나, 배포 적용 버튼으로 게임 폴더의 기본 음악 팩을 바로 갱신합니다.'));
  const input = ui.el('input'); input.type = 'file'; input.accept = '.json,application/json'; input.hidden = true;
  input.onchange = () => { const file = input.files?.[0]; input.value = ''; if (!file) return; if (typeof confirm === 'function' && !confirm('현재 사용자 음악을 지우고 이 음악 팩으로 교체할까요?')) return; void withBusy(ui, state, async () => { let pack; try { pack = JSON.parse(await file.text()); } catch { throw new Error('JSON 파일을 읽지 못했습니다.'); } const result = await importMusicPack(pack, { replace: true }); await refreshRuntimeAudio(ui); setMessage(state, 'success', `음악 팩을 불러왔습니다: 위치 ${result.slots}개, 파일 ${result.files}개.`); }); };
  const toolbar = ui.el('div', 'toolbar sound-pack-actions');
  const exportButton = ui.button('음악 팩 내보내기', () => void withBusy(ui, state, async () => { const pack = await exportMusicPack(); downloadJson(`magia-tcg-music-pack-${todayStamp()}.json`, pack); setMessage(state, 'success', `사용자 음악 ${pack.files.length}곡을 내보냈습니다.`); }), 'button primary'); exportButton.disabled = state.busy || !(snapshot?.files?.length);
  const applyButton = ui.button('배포 음악 팩에 바로 적용', () => {
    if (typeof confirm === 'function' && !confirm('현재 사용자 음악 설정으로 assets/audio/music-pack.json을 덮어쓸까요?')) return;
    void withBusy(ui, state, async () => {
      const pack = await exportMusicPack();
      const result = await saveDistributionAudioPack('music', pack);
      await ui.audio?.refreshCustomMusic?.({ force: true });
      setMessage(state, 'success', `${result.path}에 음악 ${pack.files.length}곡을 저장했습니다. 이 게임 폴더를 그대로 압축하면 배포본에 적용됩니다.`);
    });
  }, 'button primary');
  applyButton.disabled = state.busy || !(snapshot?.files?.length);
  const importButton = ui.button('음악 팩 불러오기', () => input.click()); importButton.disabled = state.busy || !snapshot?.available;
  const clear = ui.button('사용자 음악 전체 삭제', () => { if (!snapshot?.files?.length) return; if (typeof confirm === 'function' && !confirm('모든 사용자 음악을 삭제하고 기존 음악 체계로 돌아갈까요?')) return; void withBusy(ui, state, async () => { await resetAllCustomMusic(); await refreshRuntimeAudio(ui); setMessage(state, 'success', '사용자 음악을 모두 삭제했습니다.'); }); }, 'button danger'); clear.disabled = state.busy || !(snapshot?.files?.length);
  toolbar.append(input, exportButton, applyButton, importButton, clear); panel.append(toolbar, ui.el('small', 'muted', `배포 적용 버튼은 게임 폴더의 assets/audio/music-pack.json을 바로 덮어씁니다. · 허용 형식: OGG·MP3·WAV · 곡당 ${formatBytes(MUSIC_LIBRARY_LIMITS.maxFileBytes)} 이하 · 위치당 최대 ${MUSIC_LIBRARY_LIMITS.maxSlotFiles}곡`));
  return panel;
}

function renderFilters(ui, state) {
  const panel = ui.el('section', 'panel sound-event-filter-panel');
  const search = ui.el('input', 'sound-event-search');
  search.type = 'search';
  search.placeholder = '효과음 이벤트 검색';
  search.value = state.search;
  search.oninput = event => {
    state.search = event.target.value;
    ui.render();
  };
  const tabs = ui.el('div', 'sound-category-tabs');
  const categories = [{ id: 'all', label: '전체' }, ...SOUND_EVENT_CATEGORIES];
  for (const category of categories) {
    const button = ui.button(category.label, () => {
      state.category = category.id;
      ui.render();
    }, state.category === category.id ? 'button primary' : 'button');
    tabs.append(button);
  }
  panel.append(search, tabs);
  return panel;
}

function renderEventList(ui, state, snapshot, index) {
  const listPanel = ui.el('section', 'panel sound-event-list-panel');
  listPanel.append(ui.el('h3', '', '효과음 이벤트'));
  const query = state.search.trim().toLowerCase();
  const definitions = SFX_EVENT_DEFINITIONS.filter(definition => {
    if (state.category !== 'all' && definition.category !== state.category) return false;
    if (!query) return true;
    return `${definition.label} ${definition.description} ${CATEGORY_LABELS[definition.category] || ''}`.toLowerCase().includes(query);
  });
  const list = ui.el('div', 'sound-event-list');
  for (const definition of definitions) {
    const files = eventFiles(index, definition.id);
    const row = ui.el('button', `sound-event-row ${state.selectedEventId === definition.id ? 'selected' : ''} ${files.length ? 'configured' : ''}`);
    row.type = 'button';
    row.onclick = () => {
      state.selectedEventId = definition.id;
      state.message = null;
      ui.render();
    };
    const title = ui.el('span', 'sound-event-row-title');
    title.append(ui.el('strong', '', definition.label), ui.el('small', '', CATEGORY_LABELS[definition.category] || ''));
    row.append(title, ui.el('span', 'sound-event-row-count', files.length ? `${files.length}개` : '기본음'));
    list.append(row);
  }
  if (!definitions.length) list.append(ui.el('p', 'muted sound-event-empty', '검색 조건에 맞는 이벤트가 없습니다.'));
  listPanel.append(list);
  return listPanel;
}

function createAudioFileInput(ui, state, definition) {
  const input = ui.el('input', 'sound-file-input');
  input.type = 'file';
  input.multiple = true;
  input.accept = '.ogg,.mp3,.wav,audio/ogg,audio/mpeg,audio/wav';
  input.hidden = true;
  input.onchange = () => {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    void withBusy(ui, state, async () => {
      const imported = await importSoundFiles(definition.id, files);
      await refreshRuntimeAudio(ui);
      setMessage(state, 'success', `${definition.label}에 효과음 ${imported.length}개를 연결했습니다.`);
    });
  };
  return input;
}

function renderEventDetail(ui, state, snapshot, index) {
  const definition = soundEventDefinition(state.selectedEventId) || SFX_EVENT_DEFINITIONS[0];
  const panel = ui.el('section', 'panel sound-event-detail-panel');
  if (!definition) return panel;
  const mapping = index.mappingsByEvent.get(definition.id) || { eventId: definition.id, fileIds: [], volume: 1 };
  const mappingVolume = Number.isFinite(Number(mapping.volume)) ? Number(mapping.volume) : 1;
  const files = eventFiles(index, definition.id);
  const heading = ui.el('div', 'sound-event-detail-heading');
  const text = ui.el('div');
  text.append(ui.el('span', 'section-eyebrow', CATEGORY_LABELS[definition.category] || ''), ui.el('h3', '', definition.label), ui.el('p', 'muted', definition.description));
  const status = ui.el('span', `sound-event-status ${files.length ? 'custom' : 'fallback'}`, files.length ? `사용자 효과음 ${files.length}개` : '기존 합성음 사용');
  heading.append(text, status);
  panel.append(heading);

  if (state.message) panel.append(ui.el('p', `sound-studio-message ${state.message.type || ''}`, state.message.text));

  const actions = ui.el('div', 'toolbar sound-event-actions');
  const fileInput = createAudioFileInput(ui, state, definition);
  const add = ui.button(files.length >= SOUND_LIBRARY_LIMITS.maxEventFiles ? '최대 개수 도달' : '효과음 파일 추가', () => fileInput.click(), 'button primary');
  add.disabled = state.busy || files.length >= SOUND_LIBRARY_LIMITS.maxEventFiles || !snapshot?.available;
  const preview = ui.button('현재 설정 미리듣기', () => {
    void withBusy(ui, state, async () => {
      const unlocked = await ui.audio?.unlock?.();
      if (!unlocked) throw new Error('브라우저가 오디오 재생을 허용하지 않았습니다. 화면을 한 번 클릭한 뒤 다시 시도하십시오.');
      await ui.audio?.refreshCustomSfx?.();
      const played = ui.audio?.previewSfxEvent?.(definition.id);
      if (!played) throw new Error('효과음을 재생하지 못했습니다.');
      setMessage(state, 'success', files.length ? '사용자 효과음을 재생했습니다.' : '연결된 파일이 없어 기존 합성음을 재생했습니다.');
    });
  });
  preview.disabled = state.busy;
  const reset = ui.button('이 이벤트 기본값 복원', () => {
    if (!files.length) return;
    if (typeof confirm === 'function' && !confirm(`${definition.label}에 연결한 사용자 효과음을 모두 제거할까요?`)) return;
    void withBusy(ui, state, async () => {
      const removed = await resetSoundEvent(definition.id);
      await refreshRuntimeAudio(ui);
      setMessage(state, 'success', `${definition.label}의 사용자 효과음 ${removed}개를 제거했습니다.`);
    });
  }, 'button danger');
  reset.disabled = state.busy || !files.length;
  actions.append(fileInput, add, preview, reset);
  panel.append(actions);

  const volumeSection = ui.el('div', 'sound-event-volume');
  const volumeLabel = ui.el('strong', '', `이벤트 음량 · ${Math.round(mappingVolume * 100)}%`);
  const volume = ui.el('input');
  volume.type = 'range';
  volume.min = '0';
  volume.max = '1.5';
  volume.step = '0.05';
  volume.value = String(mappingVolume);
  volume.disabled = state.busy || !snapshot?.available;
  volume.oninput = event => { volumeLabel.textContent = `이벤트 음량 · ${Math.round(Number(event.target.value) * 100)}%`; };
  volume.onchange = event => {
    const next = Number(event.target.value);
    void withBusy(ui, state, async () => {
      await setSoundEventVolume(definition.id, next);
      await refreshRuntimeAudio(ui);
      setMessage(state, 'success', `${definition.label} 음량을 ${Math.round(next * 100)}%로 저장했습니다.`);
    });
  };
  volumeSection.append(volumeLabel, volume, ui.el('small', 'muted', '마스터 효과음 음량에 곱해집니다. 100%가 원본 크기이며 최대 150%까지 설정할 수 있습니다.'));
  panel.append(volumeSection);

  const fileSection = ui.el('section', 'sound-file-section');
  fileSection.append(ui.el('h4', '', '연결된 파일'));
  if (!files.length) {
    const empty = ui.el('div', 'sound-file-empty');
    empty.append(ui.el('strong', '', '사용자 효과음이 없습니다.'), ui.el('span', 'muted', '파일을 추가하기 전에는 현재 게임의 합성 효과음이 그대로 재생됩니다.'));
    fileSection.append(empty);
  } else {
    const fileList = ui.el('div', 'sound-file-list');
    for (const file of files) {
      const row = ui.el('article', 'sound-file-row');
      const metadata = ui.el('div', 'sound-file-metadata');
      metadata.append(ui.el('strong', '', file.name), ui.el('small', 'muted', `${file.type || '오디오'} · ${formatBytes(file.size)}`));
      const tools = ui.el('div', 'toolbar sound-file-tools');
      const play = ui.button('미리듣기', () => {
        void withBusy(ui, state, async () => {
          const unlocked = await ui.audio?.unlock?.();
          if (!unlocked) throw new Error('오디오 재생을 시작하지 못했습니다.');
          await ui.audio?.refreshCustomSfx?.();
          const played = ui.audio?.playCustomSfx?.(definition.id, { preferredFileId: file.id });
          if (!played) throw new Error('선택한 파일을 재생하지 못했습니다. 파일 형식이나 인코딩을 확인하십시오.');
          setMessage(state, 'success', `${file.name} 미리듣기를 재생했습니다.`);
        });
      });
      const remove = ui.button('연결 해제', () => {
        if (typeof confirm === 'function' && !confirm(`${file.name}을(를) 제거할까요?`)) return;
        void withBusy(ui, state, async () => {
          await removeSoundFile(definition.id, file.id);
          await refreshRuntimeAudio(ui);
          setMessage(state, 'success', `${file.name}을(를) 제거했습니다.`);
        });
      }, 'button danger');
      play.disabled = state.busy;
      remove.disabled = state.busy;
      tools.append(play, remove);
      row.append(metadata, tools);
      fileList.append(row);
    }
    fileSection.append(fileList, ui.el('p', 'muted sound-random-note', '파일이 여러 개 연결된 이벤트는 같은 파일이 연속으로 반복되지 않도록 무작위로 재생됩니다.'));
  }
  panel.append(fileSection);
  return panel;
}

function renderPackManager(ui, state, snapshot) {
  const panel = ui.el('section', 'panel sound-pack-panel');
  panel.append(
    ui.el('h3', '', '사운드 팩 백업·배포'),
    ui.el('p', 'muted', '일반 내보내기로 JSON을 백업하거나, 배포 적용 버튼으로 게임 폴더의 기본 효과음 팩을 바로 갱신합니다. 오디오는 Base64로 포함됩니다.'),
  );
  const importInput = ui.el('input');
  importInput.type = 'file';
  importInput.accept = '.json,application/json';
  importInput.hidden = true;
  importInput.onchange = () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    if (!file) return;
    if (typeof confirm === 'function' && !confirm('현재 사용자 효과음을 지우고 이 사운드 팩으로 교체할까요?')) return;
    void withBusy(ui, state, async () => {
      let pack;
      try { pack = JSON.parse(await file.text()); }
      catch { throw new Error('JSON 파일을 읽지 못했습니다.'); }
      const result = await importSoundPack(pack, { replace: true });
      await refreshRuntimeAudio(ui);
      setMessage(state, 'success', `사운드 팩을 불러왔습니다: 이벤트 ${result.events}개, 파일 ${result.files}개, ${formatBytes(result.totalBytes)}.`);
    });
  };
  const toolbar = ui.el('div', 'toolbar sound-pack-actions');
  const exportButton = ui.button('사운드 팩 내보내기', () => {
    void withBusy(ui, state, async () => {
      const pack = await exportSoundPack();
      downloadJson(`magia-tcg-sound-pack-${todayStamp()}.json`, pack);
      setMessage(state, 'success', `사용자 효과음 ${pack.files.length}개가 포함된 사운드 팩을 내보냈습니다.`);
    });
  }, 'button primary');
  exportButton.disabled = state.busy || !(snapshot?.files?.length);
  const applyButton = ui.button('배포 사운드 팩에 바로 적용', () => {
    if (typeof confirm === 'function' && !confirm('현재 사용자 효과음 설정으로 assets/audio/sound-pack.json을 덮어쓸까요?')) return;
    void withBusy(ui, state, async () => {
      const pack = await exportSoundPack();
      const result = await saveDistributionAudioPack('sound', pack);
      await ui.audio?.refreshCustomSfx?.({ force: true });
      setMessage(state, 'success', `${result.path}에 효과음 ${pack.files.length}개를 저장했습니다. 이 게임 폴더를 그대로 압축하면 배포본에 적용됩니다.`);
    });
  }, 'button primary');
  applyButton.disabled = state.busy || !(snapshot?.files?.length);
  const importButton = ui.button('사운드 팩 불러오기', () => importInput.click());
  importButton.disabled = state.busy || !snapshot?.available;
  const clearButton = ui.button('사용자 효과음 전체 삭제', () => {
    if (!snapshot?.files?.length) return;
    if (typeof confirm === 'function' && !confirm('모든 이벤트의 사용자 효과음을 삭제하고 합성 효과음으로 되돌릴까요?')) return;
    void withBusy(ui, state, async () => {
      await resetAllCustomSounds();
      await refreshRuntimeAudio(ui);
      setMessage(state, 'success', '사용자 효과음을 모두 삭제하고 기존 합성 효과음으로 복원했습니다.');
    });
  }, 'button danger');
  clearButton.disabled = state.busy || !(snapshot?.files?.length);
  toolbar.append(importInput, exportButton, applyButton, importButton, clearButton);
  panel.append(toolbar, ui.el('small', 'muted', `배포 적용 버튼은 게임 폴더의 assets/audio/sound-pack.json을 바로 덮어씁니다. · 허용 형식: OGG·MP3·WAV · 파일당 ${formatBytes(SOUND_LIBRARY_LIMITS.maxFileBytes)} 이하 · 사운드 팩 ${formatBytes(SOUND_LIBRARY_LIMITS.maxPackBytes)} 이하`));
  return panel;
}

export function renderSoundStudioView(ui) {
  if (!ui.soundStudio) ui.soundStudio = createSoundStudioState();
  const state = ui.soundStudio;
  ensureSoundStudioLoaded(ui, state);
  const shell = ui.el('section', 'sound-studio-shell');
  const snapshot = state.snapshot || { available: soundLibrarySupported(), files: [], mappings: [], totalBytes: 0 };
  const musicSnapshot = state.musicSnapshot || { available: soundLibrarySupported(), files: [], mappings: [], totalBytes: 0 };
  shell.append(renderHeader(ui, state, state.mode === 'music' ? musicSnapshot : snapshot), renderStudioModeTabs(ui, state));
  const activeSnapshot = state.mode === 'music' ? musicSnapshot : snapshot;
  if (!activeSnapshot.available || state.loadError) {
    const error = ui.el('section', 'panel sound-studio-unavailable');
    error.append(
      ui.el('h3', '', '사용자 음향 저장소를 열지 못했습니다.'),
      ui.el('p', 'muted', state.loadError || '이 브라우저에서는 IndexedDB를 사용할 수 없습니다. 게임을 localhost로 실행했는지 확인하십시오.'),
      ui.button('다시 시도', () => void refreshSoundStudio(ui, state), 'button primary'),
    );
    shell.append(error);
    ui.root.append(shell);
    return;
  }
  if (state.loading && !state.snapshot) {
    shell.append(ui.el('section', 'panel sound-studio-loading', '음향 연결 정보를 불러오는 중…'));
    ui.root.append(shell);
    return;
  }
  if (state.mode === 'music') {
    const index = musicSnapshotIndex(musicSnapshot);
    const workspace = ui.el('div', 'sound-studio-workspace');
    workspace.append(renderMusicSlotList(ui, state, musicSnapshot, index), renderMusicSlotDetail(ui, state, musicSnapshot, index));
    shell.append(workspace, renderMusicPackManager(ui, state, musicSnapshot));
  } else {
    const index = snapshotIndex(snapshot);
    shell.append(renderFilters(ui, state));
    const workspace = ui.el('div', 'sound-studio-workspace');
    workspace.append(renderEventList(ui, state, snapshot, index), renderEventDetail(ui, state, snapshot, index));
    shell.append(workspace, renderPackManager(ui, state, snapshot));
  }
  ui.root.append(shell);
}
