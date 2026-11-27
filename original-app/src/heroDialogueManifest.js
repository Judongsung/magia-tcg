// 이 파일은 영웅 초상화 작업실의 대사 편집기에서 자동 생성합니다.
// 영웅 ID는 고정하며, 각 배열의 문자열 중 하나가 영웅 클릭 시 무작위로 표시됩니다.

export const HERO_DIALOGUES = Object.freeze({
  "hero-arakin": Object.freeze(["그걸 왜 저에게 물어보십니까?","알아서 하세요.","적당히 하시죠.","비밀입니다. 보안 등급이?","어허... 알 만한 사람이.","그만, 그만 그만!","억지 쓰지 마시죠."]),
  "hero-aurelio": Object.freeze(["뭘 쳐다봐, 잘생긴 소인 처음 봐?","아아, 좆됐네!","초조하면 일단 뭔가 만들어 보는 게 좋아.","변화는 저절로 일어나지 않아.","개좆됐네, 이거....","일단 질러버려. 그리고 생각해."]),
  "hero-emperor": Object.freeze(["개 좆같은 플레이로군.","네놈, 뇌가 부랄에 달려 있나?","맞서 싸워라.","더러운 마법사 놈들을 쳐부숴라.","네놈은 문관보다는 무관이 어울리겠군.","장원 급제다.","토막을 내 주지."]),
  "hero-huxley": Object.freeze(["아름다운... 싸움이기를!","좋은 데이터가 쌓였답니다?","아아. 늙는다는 건 슬프군요.","이제 그만 돌아가죠.","승산은.... 충분해.","가능성은 여전히 살아있군.","이런, 이런."]),
  "hero-moses": Object.freeze(["지는 싸움은 시작하지 않는 것이 최선.","오만하다는 건 결과를 책임지지 못할 때에나 하는 말이지.","집중해.","너의 감각을 믿어.","이대로라면....","전투에서 즐거움을 느낀 적은 한 번도 없다.","숨통을 끊어."]),
  "hero-pyeonggang": Object.freeze(["좋은 승부란 서로 존경하는 것부터 시작한다오.","소녀, 평강이라 하오.","그대, 시시콜콜한 장난이나 치고.... 정말.","검이 힘줄을 끊을 때의 감각은 좋아하지 않소.","견고한 수비야말로 곧 효과적인 공격.","얼굴에 뭔가 묻었소?","가끔은 들판의 바람을 맞으며 생각을 정리하는 것도 좋지.","호오...."]),
  "hero-seria-weaver": Object.freeze(["생사결의 희열이란, 정사의 환희와도 같지요.","오오, 나의 사랑....","사랑스러운 한 수로군.","실수라고? 아니, 아직 세상이 그대를 이해하지 못했을 뿐.","숨통을 조이자고.","자, 이제 다시 돌아가볼까."]),
  "hero-serpentia": Object.freeze(["아아, 어떻게 해 볼까나....","에잇.","무작위라, 이 얼마나 달콤한 말인가!","미안, 미안. 너에게는 아무런 흥미도 없어.","날 즐겁게 해 줄래?","그 아이를 보는 것 같군....","이런 결말은 용납할 수 없어."]),
  "hero-sigmund": Object.freeze(["각하.","반려.","이런... 씹.....","다시 생각해.","하... 다시.","최선인가?","훌륭하다.","휴가라도 갔다 오는 게 좋겠군."]),
  "hero-virgil": Object.freeze(["모르겠으면, 져야죠.","천천히 생각해요.","우아하고 확실하게.","검거하죠.","증거가 확실해요.","으음?","어라..... 이럴 리가."]),
});

export function normalizeHeroDialogues(value) {
  const seen = new Set();
  const lines = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const line = String(entry || '').trim().replace(/\s+/g, ' ');
    if (!line || seen.has(line)) continue;
    seen.add(line);
    lines.push(line.slice(0, 160));
    if (lines.length >= 40) break;
  }
  return lines;
}

export function applyHeroDialogueManifest(target) {
  const heroes = Array.isArray(target) ? target : target?.heroes;
  if (!Array.isArray(heroes)) return target;
  for (const hero of heroes) {
    const lines = normalizeHeroDialogues(HERO_DIALOGUES[String(hero?.id || '')]);
    hero.dialogues = [...lines];
  }
  return target;
}
