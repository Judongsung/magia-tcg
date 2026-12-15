# 전투 효과 개발 가이드

공식 카드의 효과는 공방에서 같은 규칙으로 재현할 수 있어야 한다. 카드별 수치와 효과 순서는 데이터에 두고, 전투 엔진은 사용 가능 여부와 실행 결과를 판정한다. 공방과 개발자 도구는 같은 편집 컴포넌트를 사용한다.

## 구현 범위 결정

먼저 **효과의 발동 시점, 대상, 다음 효과에 전달할 결과**를 명시한다. 대상이 없을 때 카드 사용 자체를 막을지, 해당 효과만 건너뛸지도 정한다. 이후 아래 순서로 구현 범위를 결정한다.

| 순서 | 판단 기준 | 작업 범위 |
|---|---|---|
| 1. 기존 효과 조합 | 기존 발동 시점, 대상, 조건, 결과 참조, 반복으로 규칙을 표현할 수 있다. | 카드 데이터와 문구를 작성한다. |
| 2. 기존 기능 확장 | 필요한 동작은 이미 있지만 대상 필터나 후속 효과에 전달할 값이 부족하다. | 해당 기능을 담당하는 공용 코드와 편집 항목을 확장한다. 기존 데이터에서 새 항목을 생략했을 때의 동작을 확인한다. |
| 3. 새 효과 추가 | 기존 동작을 조합해도 필요한 상태 변화를 만들 수 없다. | 새 동작의 입력과 결과를 정의하고 처리 함수를 등록한다. 다른 효과로 표현할 수 있는 후속 동작은 카드 데이터에 둔다. |

전선 용접기사는 상처 입은 하수인을 회복하고, 실제로 회복한 경우에만 카드를 뽑는다. 회복 효과는 실제 회복량을 기록한다. 드로우 효과는 이 값을 조건으로 사용한다. 같은 회복 결과를 피해량이나 강화 수치로 활용하는 카드도 회복 처리 함수를 그대로 쓸 수 있다. [전선 용접기사](../src/data/cards/principia/principia-field-welder.json)

## 효과 구성 기준

### 판정 시점과 대상

- **사용 조건과 발동 조건**을 구분한다. 하수인의 출전 조건은 카드를 내기 전 상태로 판정한다. 출전 후 아군 전체를 강화하면 실행 시점에 전장에 있는 자신도 대상에 포함될 수 있다. [출전 조건 판정](../src/game/battle/resolution/unitPlay.ts)
- **선택한 대상**을 다시 사용할 때는 선택 키를 공유한다. **실제로 이동하거나 소환된 카드**가 필요하면 앞선 효과의 결과를 참조한다. 같은 카드가 여러 장이면 개별 카드 ID(`instanceId`)로 구분한다. [무인 양성](../src/data/cards/empire/emp-martial-training.json)
- **복수 대상**은 지정 대상 효과의 `selection`에 최소 선택 수 `min`과 선택 사항인 최대 선택 수 `max`를 둔다. 대상이 있어도 선택을 생략할 수 있으면 `min`을 0으로 둔다. 최대를 생략하면 후보 수가 상한이다. 선택을 확정하면 영역 순서로 처리하되 소환은 전용 칸이 있는 하수인을 먼저 배치하고, 후속 효과는 실제 처리 결과를 참조한다. 드로우 뒤 버리기처럼 실행 시점에 후보가 바뀌면 `chooseMembers`를 사용한다. 함께 선택할 수 없는 사본은 같은 그룹으로 묶는다. [선택 규칙](../src/game/battle/resolution/multipleTargets.ts) · [취혼경](../src/data/cards/empire/emp-soul-harvest.json)
- **무작위 키워드 부여**는 `grantRandomTags`의 `tagPool`에 후보를 나열한다. 이미 가진 키워드를 제외하고 중복 없이 뽑으며, 후보가 소진되면 멈춘다. 부여할 개수는 `amount`에 지정하거나 앞선 효과의 실제 결과를 참조한다. [거짓된 신](../src/data/cards/cult/cult-false-god.json)
- **버리기**는 패에서 무덤으로 이동하는 데 성공한 사본마다 `cardsDiscarded`를 1 올리고 `onDiscard`를 발동한다. 대상 지정에는 `moveCard`를 쓰고, 별도로 고른 패의 카드는 [discardHandCard](../src/game/battle/board/zones.ts)로 같은 이동 처리를 거친다. 카드 사용, 소모, 패 초과는 버리기로 세지 않는다. 턴 종료 시 버리기와 그 반응은 다음 턴 시작 전에 처리한다.
- **패에서 다른 카드의 버리기에 반응**할 때는 `onDiscardWhileHeld`를 쓴다. 버리는 순간 내 패에 있는 다른 사본만 반응한다. 비용 감소에 `untilLeavesHand`를 지정하면 패를 떠날 때 그 할인만 사라진다. [종말의 예언](../src/data/cards/cult/cult-doomsday-prophecy.json)
- **턴 종료 시 버릴 카드**는 드로우(`draw`), 패로 생성(`createCard` 계열), 패로 이동(`searchCard`, `moveCard`) 효과에 `discardAtTurnEnd`를 설정한다. 해당 효과로 직접 패에 들어와 남아 있는 사본만 버린다. 추가 드로우 등 다른 효과로 얻은 카드는 포함하지 않는다. 해결 중인 주문 자체를 검색에서 빼려면 `excludeSource`를 지정한다. [부활 연극](../src/data/cards/cult/cult-staged-resurrection.json) · [광란의 축제](../src/data/cards/cult/cult-frenzied-festival.json)
- **지속 효과**는 적용 조건이 사라지는 시점까지 정한다. 전장에 있는 동안 부여하는 능력은 오라로, 특정 사건이 발생할 때 실행하는 동작은 해당 이벤트로 표현한다. 오라 갱신과 사망 처리는 공용 처리 순서를 따른다. 순서를 바꿀 때는 다음 효과가 읽는 능력치와 죽음 효과의 발동 순서를 함께 확인한다. [오라](../src/game/battle/board/auras.ts) · [이벤트](../src/game/battle/hooks.ts) · [효과 실행](../src/game/battle/resolution/runEffects.ts)
- **능력치 강화·약화**는 적용할 때마다 출처와 실제 증감량을 기록하고, 기한이 있으면 남은 턴 수도 기록한다. 오라처럼 전장 상태에 따라 달라지는 수치는 갱신할 때마다 기록을 쌓지 않고 현재 계산에서 출처를 확인한다. 같은 효과를 묶는 처리는 툴팁에서만 한다. [능력치 변경](../src/game/battle/board/statModifiers.ts) · [표시용 내역 조회](../src/game/battle/board/statBreakdown.ts)

### 이전 효과 결과와 반복

- `resultRefs`는 같은 효과 목록에서 발동 시점과 활성 영역이 같은 앞선 효과를 참조한다. `resultIndex`는 0부터 시작하는 정의 순번이다. JSON에서 순서를 바꿀 때 참조 위치도 확인한다. [참조 규칙](../src/game/cards/resultReferences.ts)
- **실행을 건너뛴 경우와 실행 결과가 0인 경우**를 구분한다. 참조한 효과가 실행되지 않으면 후속 효과도 건너뛴다. 황실 소집령은 탐색을 실행한 뒤 이동한 카드가 0장일 때만 카드를 뽑는다. [황실 소집령](../src/data/cards/empire/emp-royal-summons.json) · [결과 계산](../src/game/battle/resolution/resultReferences.ts)
- 매회 선택하거나 다시 추첨하는 동작은 `repeat` 안에 둔다. 고정 횟수 반복은 남은 횟수를 기준으로 진행한다. 조건부 반복은 첫 실행을 마친 뒤 계속할지 판정한다. 각 회차와 선택지 내부의 결과 목록은 독립적이다. [자동인형 ANN-7-77](../src/data/cards/principia/principia-automaton-ann-7-77.json) · [금단마도 개문](../src/data/cards/tower/tower-forbidden-opening.json) · [총동원령](../src/data/cards/empire/emp-total-war.json)

## 구현 및 검증 체크리스트

변경 범위에 해당하는 항목을 확인한다.

- [ ] **전투 규칙** — 새 식별자와 조정 가능한 수치에 이름을 부여한다. 허용할 입력과 거부할 조합을 정의하고, 처리 함수에서 카드명이나 모드별로 분기하는 부분이 있는지 검토한다. [효과 명세](../src/game/cards/effectSpecs.ts) · [검증](../src/game/cards/validateEffect.ts) · [처리 함수 등록](../src/game/battle/effects/registry.ts)
- [ ] **선택과 재개** — 엔진이 허용한 선택지만 UI에 표시한다. 대상 선택이나 소환 위치 지정 후 남은 효과가 한 번씩 실행되는지 확인한다. AI 미리보기가 원본 전투 상태를 바꾸지 않는지도 검사한다. [행동 처리](../src/game/battle/index.ts) · [결과 참조 테스트](../tests/battle/effect-results.test.mjs)
- [ ] **공방과 개발자 도구** — 공식 카드를 불러와 새 항목을 수정하고, 빈 초안에서도 같은 효과를 재현한다. 저장 후 다시 열어 대상, 조건, 수치, 중첩 효과를 비교한다. 참조한 효과를 이동하거나 삭제해 연결 상태를 확인한다. 저장 형식이 바뀌면 이전 저장본과 이미지 가져오기도 검사한다. [공용 편집기](../src/ui/workshop/effects/) · [저장 데이터 변환](../src/workshop/effects/migrateWorkshopEffects.ts)
- [ ] **문구** — 카드 본문과 선택지의 수치는 데이터에서 참조한다. 공방 자동 설명과 전투 중 표시값을 실제 판정과 대조한다. [텍스트 작성 지침](text-style-guide.md)
- [ ] **회귀 검사** — 정상 사례와 함께 패 초과, 빈 덱, 꽉 찬 전장, 대상 이탈, 면역 등 관련 경계를 재현한다. 무작위 효과를 이식할 때는 같은 초기 상태와 시드로 변경 전후의 전장, 패, 생명력, 난수 상태를 비교한다. 의도한 차이는 테스트에 명시한다. [반복 효과 테스트](../tests/battle/repeat.test.mjs)

## 검증 명령

| 목적 | 저장소 루트에서 실행할 명령 |
|---|---|
| 특정 규칙 재현 예시 | `node --test tests/battle/effect-results.test.mjs tests/battle/repeat.test.mjs` |
| 공식 카드의 공방 복원 차이, 검증 실패, 입력란 미반응 검사 | `npm run check:workshop:strict` |
| 린트, 전체 자동 테스트, 배포 빌드 | `npm run check` |
| 전체 자동 테스트 | `npm test` |
| 코드 린트 | `npm run lint` |
| 타입 검사, 번역 검증, 배포 빌드 | `npm run build` |

UI를 변경하면 브라우저에서 해당 편집 화면과 전투 조작을 확인한다. 저장·가져오기 검증에는 격리된 브라우저 데이터를 사용한다. 자동 검사 결과와 브라우저에서 확인한 동작을 구분해 기록한다.

효과에 입력을 추가할 때 수치·매개변수는 효과 명세에, 공방과 엔진이 공유하는 보정 옵션은 보정 필드 목록에 등록한다. 두 목록은 입력 검증에 자동 반영된다. 중첩 객체나 전용 필드를 추가하면 해당 효과의 허용 필드와 값 검사를 함께 갱신한다. [보정 필드](../src/game/cards/effectModifiers.ts) · [허용 필드](../src/game/cards/effectFields.ts) · [값 검증](../src/game/cards/validateEffect.ts)

설계 원칙이나 검증 절차가 바뀌면 해당 작업에서 가이드를 갱신한다. 개별 효과의 필드와 허용값은 효과 명세에서 관리하고, 카드별 판정은 실제 데이터와 재현 테스트로 확인한다.
