# 텍스트 작성 지침

카드, 영웅 능력, 키워드, 공방 자동 생성 문구, 전투 안내·로그, 모험·튜토리얼의 한국어 텍스트를 일관되게 작성하기 위한 기준이다. [카드 번역](../src/locales/ko/cards/) · [영웅 번역](../src/locales/ko/heroes.json) · [키워드 사전](../src/locales/ko/keywords.json) · [공방 문구](../src/locales/ko/workshopEffects.json) · [템플릿 치환](../src/locales/abilityTemplate.ts)

## 적용 범위와 문체

| 대상 | 파일 | 종결 어미 | 비고 |
| --- | --- | --- | --- |
| 카드 본문, 선택지 효과(`options.*.text`) | `src/locales/ko/cards/*.json` | 해라체 (`~한다.`) | 특수·NPC·시스템 카드 포함 |
| 영웅 능력 본문, 지속 능력, 선택지 효과 | `src/locales/ko/heroes.json` | 해라체 (`~한다.`) | 대사(`dialogues`)는 캐릭터 어투 유지 |
| 공방 자동 생성 효과·지속 능력 문구 | `src/locales/ko/workshopEffects.json` | 해라체 (`~한다.`) | 편집기 UI 라벨은 명사형·해요체 사용 |
| 선택창 안내(`effects.*.text`), 전투 조작 안내 | `src/locales/ko/cards/*.json`, `heroes.json`, `battle.json` | 해요체 명령형 (`~하세요.`) | 의문형(`~할까요?`) 사용 금지 |
| 키워드 설명, 모험·공방·튜토리얼 안내 | `keywords.json`, `adventure.json`, `workshop.json`, `tutorial.json` | 합쇼체 (`~입니다.` / `~합니다.`) | 튜토리얼 행동 지시는 `~하세요.` |

효과와 키워드가 없는 바닐라 하수인 및 토큰의 `text`는 빈 문자열(`""`)로 둔다. 카드 고유 이름은 기존 정체성을 보존한다.

## 핵심 용어와 단위

| 개념 | 표준 표기 | 지양 표현 |
| --- | --- | --- |
| 패 영역 | `패` (`내 패`, `상대 패`, `시작 패`) | `손`, `손패` |
| 체력 수치 | `생명력` (`시작 생명력`, `생명력 +N`) | `체력` |
| 매치 기간 | `이번 대전`, `대전 중`, `대전 내내` | `이번 게임`, `이번 전투` (단, 1회 교전 문맥은 `이번 전투 동안` 허용) |
| 비용과 자원 | 카드 수치·조건은 `비용`, 지불·회복·수정 문맥은 `마나` | `코스트`, `N마나인 카드` |
| 사망과 파괴 | 일반·전투 소멸은 `죽음` / `죽으면` / `죽을 때`, 효과 제거는 `파괴` | `사망`, `처치` |
| 세는 단위 | 카드와 전장 하수인 모두 `N장` | `N명`, `N마리`, `N기`, `N체` |
| 생명력 회복 | 영웅·하수인 모두 `{repair}` (`회복`) 키워드로 통일 | `{refit}`, 본문 내 `수복`·`봉합` (마나 회복은 평문 `회복한다` 유지) |
| 카드명 인용 | `‘카드명’` (템플릿 `:card` 포맷터 자동 출력) | 평문 카드명, 낫표(`「...」`), 이중 홑따옴표(`‘‘...’’`) |

## 표준 구문과 동적 수치 무조사 규칙

런타임에 숫자가 바뀔 수 있는 자리(`{...}` 치환 결과) 뒤에는 받침에 따라 형태가 달라지는 조사(`을/를`, `이/가`, `은/는`, `와/과`, `로/으로`)를 붙이지 않는다.

| 효과 유형 | 표준 구문 |
| --- | --- |
| 피해 | `{대상}에게 {amount} 피해를 준다.` |
| 드로우 | `카드를 {amount}장 뽑는다.` / `카드를 {amount}장 더 뽑는다.` |
| 영웅 회복 | `내 영웅을 {amount} {repair}한다.` |
| 하수인 회복 | `선택한 상처 입은 아군 하수인을 {amount} {repair}한다.` |
| 마나 회복 | `이번 턴에 사용할 수 있는 마나를 {amount} 회복한다.` |
| 카드 생성 | `내 패에 {cardId:card} {amount}장을 생성한다.` (대상 영역을 항상 명시) |
| 덱 섞어 넣기 | `내 덱에 {cardId:card} {amount}장을 섞어 넣는다.` |
| 하수인 소환 | `{cardId:card} {amount}장을 소환한다.` |
| 능력치 강화 (타 대상) | `{대상}에게 +{attack}/+{health} 부여한다.` / `공격력 +{attack} 부여한다.` / `생명력 +{health} 부여한다.` |
| 능력치 강화 (자신) | `+{attack}/+{health} 얻는다.` / `공격력 +{attack} 얻는다.` / `생명력 +{health} 얻는다.` |
| 지속 오라 | `다른 아군 기계는 공격력 +{attack} 얻는다.` / `~는 +{attack}/+{health} 얻는다.` |
| 능력치와 키워드 병기 | `{shield}과 공격력 +{attack} 얻는다.` (키워드를 앞에 두어 숫자 뒤 조사 제거) |
| 중독 부여 | `{대상}에게 {poison} {stacks}중첩을 부여한다.` |
| 비용 하한 | `최소 {minimumCost}.` |
| 수치 조건·생존 | `{technologyProgress} {min} 이상이면`, `{min}일 때`, `생명력 {n} 상태로 살아남는다.`, `{amount}만큼 더한다.` |

- **대상 지정**: 플레이어가 대상을 고르는 효과는 `선택한 적 하수인`, `선택한 아군 하수인`처럼 `선택한`을 명시한다. `선택한 적 하수인 하나`처럼 `하나`를 중복하지 않는다.
- **선택적 효과**: `optionalTarget`이 있거나 생략 가능한 효과는 `~할 수 있다.`로 통일한다.
- **수치 하드코딩 금지**: 카드·영웅 규칙 JSON에 존재하는 수치는 직접 숫자를 적지 않고 `{effects...}` 경로로 참조한다.

## 키워드, 카드명 참조, 줄바꿈

### 키워드와 카드명 참조
- 규칙 키워드는 `{taunt}`, `{shield}`, `{repair}`, `{poison}`, `{exile}`, `{discoverCard}`, `{transform}` 등 `src/locales/ko/keywords.json`의 키로 참조한다.
- 특정 카드를 언급할 때는 별도 카드 키워드를 만들지 않고 `:card` 포맷터(`{effects.summon.cardId:card}`, `{cards.<id>:card}` 등)로 연결한다. `:card`는 자동으로 `‘카드명’`으로 감싸고 호버 시 연관 카드 미리보기를 연동한다. [연관 카드 프리뷰](../src/ui/shared/cards/hover/CardHoverPreview.tsx)
- 트리거 키워드는 **키워드 + 콜론**으로 통일한다: `{onPlay}:`, `{onEnter}:`, `{onDeath}:`, `{turnStart}:`, `{turnEnd}:`, `{combo}:`, `{admission}:`, `{projectStart}:`, `{onProjectComplete}:`.
- 키워드가 없는 복합·특수 트리거(`피해를 받을 때`, `뽑을 때`, `하수인 전투에서 죽으면`, `죽거나 {exile}될 때` 등)는 가독성을 위해 자연스러운 문장형을 유지한다.

### 줄바꿈 (`\n`) 규칙
- 키워드 나열은 `{taunt}. {shield}.`처럼 마침표와 공백으로 잇고, 이어지는 본문과는 `\n`으로 분리한다.
- 서로 독립된 효과(사용 제한, 발동 효과, 별도 트리거, 지속 효과·오라) 사이도 `\n`으로 분리한다.

```text
{rush}.
{onPlay}: 장비가 장착된 아군 하수인이 있다면 공격력 +{effects.buff.attack} 얻는다.
{auras.stat.conditions.unitCount.filter.cardId:card}과 함께 전장에 있는 동안 +{auras.stat.attack}/+{auras.stat.health} 얻는다.
```

## 카드 유형별 서식

### 장비 카드
- `{onEquip}` 키워드와 `"선택한 아군 하수인에게 장착한다."` 안내 문장은 적지 않는다.
- 특정 대상 전용 장착 제한이 있으면 첫 줄에 둔다.
- 기본 능력치와 효과는 `장착한 하수인은 ...` 문장형으로 작성한다.

```text
{equip.filter.cardId:card}에게만 장착할 수 있다.
장착한 하수인은 {overwhelm}와 공격력 +{equip.attack} 얻는다.
턴마다 한 번, 공격으로 적 하수인을 죽이면 {stealth}을 얻고 다시 공격할 수 있다.
```

### 프로젝트 카드
- 착수 시 발동 효과가 있으면 첫 줄에 `{projectStart}: ...`로 적는다.
- 완료 조건과 보상은 `{projectStart} 후 {목표 조건}이면 {onProjectComplete}: {보상}.` 형식으로 통일한다.
- 착수 전 기록을 소급 인정하는 프로젝트는 `{projectStart} 후`를 쓰지 않고 소급 규칙을 명시한다.

### 공방 템플릿 (`workshopEffects.json` · `effectCopy.ts`)
- 편집기 드롭다운 라벨(`triggers`, `targets`, `names`)은 평문 한국어를 유지하고, 카드 텍스트를 조립하는 `effectCopy.ts`에서 키워드 트리거(`{onPlay}`, `{onEnter}`, `{onDeath}`, `{turnStart}`, `{turnEnd}`, `{onProjectComplete}`)를 토큰으로 변환한다. [공방 설명 생성기](../src/data/workshop/effects/effectCopy.ts)
- `effectCopy.ts`가 `{card}`, `{toCard}`에 `:card` 포맷터를 주입하므로 `workshopEffects.json` 템플릿에서 `{card}`를 `‘{card}’`로 다시 감싸지 않는다.

## 검증 절차

텍스트나 템플릿을 수정한 뒤에는 아래 검사를 모두 통과해야 한다. [번역 검증 스크립트](../scripts/check-locales.ts) · [템플릿 테스트](../tests/ui/ability-templates.test.mjs)

```bash
npm run check:locales
npm run lint
npm run build
npm test
```
