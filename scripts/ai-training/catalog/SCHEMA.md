# AI 대전 데이터베이스 명세

[학습과 검색 명령](../README.md#sqlite-대전-검색) · [기본 테이블](schema.sql) · [정책](policies.sql) · [좌석과 판단](decisions.sql) · [조회 뷰](views.sql) · [조회 조건](search.ts)

## 범위와 저장 원칙

기본 파일은 저장소 루트의 `datasets/catalog.sqlite`다. 로컬 파일과 `datasets/` 아래의 모든 자료는 Git에서 제외한다. 데이터베이스에는 원본의 위치와 식별값, 검색할 수 있는 관계와 수치를 저장한다. 대전 원본 JSONL, 전체 카드 정의, 신경망, NPY·NPZ 벡터 파일은 별도 보관한다. DB만 백업하면 대전을 다시 재생하거나 학습 입력을 복구할 수 없다.

- SQLite `application_id`는 `0x4D544347`, `user_version`은 2다. [연결 코드](database.ts)가 외래 키 검사를 켠다. 직접 쓰기 연결을 열 때도 `PRAGMA foreign_keys=ON`을 설정한다. 조회 전용 사용을 권장한다.
- [단일 정책 자가 대전](selfplay.ts)과 [혼합 정책 보관본](league.ts)을 지원한다. 원본 수집기가 별도로 예약한 검증·시험 대전과 사람 플레이 기록은 포함하지 않는다. 원본 학습 풀 안에서 다시 나눈 검증분이 DB의 `validation`이다.
- [수순 복원기](../reinforcement/preference/extraction/source.ts)는 수집 정책과 카드 카탈로그, 블록 해시, 선택 확률, 후보 순서와 실제 행동, 최종 전장 해시를 대조한다. [혼합 대전 복원기](leagueGames.ts)는 기록된 행동을 재생하고 당시의 행동 후보를 복원한다. 멀리건과 강제 진행은 `automatic_steps`에 보관하며 학습 판단 수에서 제외한다.
- 실제 전투를 복원한 양측의 패와 비공개 카드 정보가 포함된다. 상대의 비공개 정보와 경기 결과, 종료 직전 태그 등은 사후 분석용이다. 정책 입력으로 전달하지 않는다. 학습용 추출은 시드 목록만 전달하며 인게임 추론은 DB를 열지 않는다.
- 아래 표에서 PK는 기본 키, FK는 외래 키, UQ는 유일 키다. 수량과 좌석, 순번, 플래그는 정수이고 확률과 점수는 실수다. 플래그는 0 또는 1이다. 해시는 SHA-256이고 경로는 별도 표기가 없으면 저장소 루트 기준이다. 자동 부여되는 정수 ID는 해당 DB에서만 유효하다.

## 관계 개요

```text
datasets ─┬─ batches
          ├─ dataset_players ─ policies ─ beam_parameters
          ├─ league_runs
          └─ fixtures ─┬─ seats ─ decks ─ decklists ─ deck_cards
                       ├─ partitions
                       └─ matches ─┬─ game_rows ─ archives ─ artifacts
                                   ├─ automatic_steps
                                   └─ decisions ─┬─ positions ─ zones ─ zone_cards ─ card_states
                                                 │                                     ├─ keywords
                                                 │                                     ├─ statuses
                                                 │                                     └─ modifiers
                                                 ├─ candidates ─ moves ─ move_choices
                                                 └─ comparisons ─┬─ comparison_tags
                                                                 ├─ league_proposals
                                                                 └─ trials ─ repeat_seats
```

## 정책과 실제 행동 주체

| 테이블 | 식별과 관계 | 저장 내용 |
|---|---|---|
| `policies` | PK `id`, UQ `fingerprint` | 신경망(`neural`)은 본체와 선택적 보정망 해시, 빔(`beam`)은 탐색 종류·프리뷰 상한·정렬된 설정 및 평가 가중치로 식별한다. |
| `beam_parameters` | PK `(policy_id, section, name)`, FK `policy_id → policies` | `settings`와 `weights`의 실제 적용값을 항목별로 저장한다. |
| `dataset_players` | PK `id`, UQ `(dataset_id, alias)`, FK `dataset_id → datasets`, `policy_id → policies` | 수집 당시 이름과 배정 비중, 기준 교사 여부. 단일 정책은 배정 비중이 NULL이다. 해시를 확인한 E12-C 외에 이름이 없는 이전 정책은 본체 해시로 표시한다. |
| `league_runs` | PK·FK `dataset_id → datasets` | 보관본 명세와 생성 코드의 해시, 재대전 정책 교체 여부와 시험용 여부. 시험 자료는 별도 DB에만 등록한다. |
| `automatic_steps` | PK `(match_id,step)`, FK `match_id → matches` | 멀리건과 강제 행동의 턴, 담당 좌석, 행동 종류. |
| `league_proposals` | PK·FK `comparison_id → comparisons`, FK `proposer_id → dataset_players` | 대안 제안자와 보관본의 원래 `source_case`. |
| `repeat_seats` | PK `(comparison_id,round,seat)`, FK `(comparison_id,round) → trials`, `player_id → dataset_players` | 혼합 재대전에서 원래 행동과 대안 양쪽의 후속 수순을 맡은 두 좌석. 첫 반복은 DB 기준 1회차다. |

정책 이름은 각 묶음 안에서만 유일하다. 같은 이름으로 본체, 보정망이나 빔 설정을 바꾸면 별개의 정책으로 등록된다. 같은 정책을 다른 이름이나 배정 비중으로 재사용할 수 있다. 정책 번호는 DB 내부에서만 쓰며 다른 DB와 대조할 때는 `fingerprint`를 사용한다. 온도와 수집 프로그램 버전은 묶음별로 구분한다.

`match_players`는 경기별 양쪽 담당자, `action_policies`는 각 단계의 담당자를 제공한다. `match_id`는 DB 내부 번호이며, 원본과 대조할 때는 `dataset_id`와 `source_match`를 함께 쓴다. 대전 중에는 `owner`가 가리키는 좌석을 따른다. 상대 턴에 강제로 선택하는 경우에도 실제로 선택한 쪽이다. `datasets.policy_hash`는 단일 정책 대전에서는 두 플레이어가 공유하는 본체이고, 혼합 대전에서는 입력을 인코딩하는 교사 본체다.

### 버전 1에서 이전

쓰기 연결에서 버전 1을 열면 좌석·판단·후보 테이블을 한 트랜잭션으로 이전하고 외래 키를 대조한다. 읽기 전용 연결은 파일을 변경하지 않는다. 기존 DB를 백업하고 `npm.cmd run ai:catalog -- migrate`로 먼저 이전할 수 있다. 원본 없이도 모든 기존 판단의 담당자가 복원된다. `--restore-steps`를 붙이면 [원본 블록별 검증](automatic.ts) 후 기존 DB가 생략했던 멀리건과 강제 진행까지 별도 트랜잭션에서 보충한다. 이 작업은 반복 가능하다.

## 원본과 대진

| 테이블 | 식별과 관계 | 저장 내용 |
|---|---|---|
| `datasets` | PK `id`, UQ `folder`, UQ `schedule_hash` | 수집 폴더, 일정·정책·카탈로그 해시, 추첨 온도, DB 등록 시각(UTC) |
| `batches` | PK `(dataset_id, first_match)`, FK `dataset_id → datasets` | 블록 시작 경기 번호, 경기 수, 수집 폴더 안의 JSONL 상대 경로, 해당 파일 해시 |
| `decklists` | PK `id`, UQ `digest` | 카드 ID를 수량만큼 반복하고 정렬한 구성의 해시. 같은 카드 구성을 여러 영웅이 공유할 수 있다. |
| `deck_cards` | PK `(list_id, card_id)`, FK `list_id → decklists` | 카드별 수량 `copies`. 같은 카드 두 장은 한 행이다. |
| `decks` | PK `id`, FK `list_id → decklists` | 원본 덱 키, 덱 계열, 영웅, 세력, 카드 목록의 조합이 유일하다. `archetype`은 `strategyId`가 있으면 그 값, 없으면 원본 덱 ID다. |
| `fixtures` | PK `id`, FK `dataset_id → datasets` | 수집 묶음별로 `pair_no`와 `seed`가 각각 유일하다. `tier`는 덱 변형 수준이다. |
| `seats` | PK `(fixture_id, seat)`, FK `fixture_id → fixtures`, `deck_id → decks`, `player_id → dataset_players` | 두 좌석에 사용할 덱과 담당 AI를 한 번씩 등록한다. 좌석 번호와 선후공은 독립이다. |
| `matches` | PK `id`, FK `fixture_id → fixtures`, UQ `(fixture_id, starter)` | 시작 좌석, 승자 좌석(무승부는 NULL), 종료 사유, 최종 턴 및 상태 해시 |
| `partitions` | PK `(experiment, fixture_id)`, FK `fixture_id → fixtures` | 실험별 대진 분할. 기본 검색은 `dae`를 쓴다. 같은 시드의 두 시작 배치가 하나의 분할을 공유한다. |

한 대진은 덱 순서를 유지하고 시작 좌석만 바꾼 두 경기다. 확장 수집은 원본 대진표의 앞부분을 재등록하지 않는다. 원본 경기 번호는 `2 × pair_no + 1 + starter`다. 서로 다른 수집본의 경기 번호가 같을 수 있어 원본을 찾을 때 `folder` 또는 `schedule_hash`를 함께 쓴다.

`original`은 원본, `hero`는 영웅만 교체한 대진이다. `small`은 1~4장, `medium`은 5~7장, `large`는 8~10장을 교체한 대진이며 영웅도 바뀔 수 있다. [변형 규칙](../diversity/coverage.ts)

## 판단과 후보

| 테이블 | 식별과 관계 | 저장 내용 |
|---|---|---|
| `decisions` | PK `id`, FK `match_id → matches` | 경기별 `step`과 `decision_no`가 각각 유일하다. 전투 턴, 실제 선택자, 상대 턴 선택 여부, 후보 절단 여부, 선택·최고점 후보 번호, 추첨 분포의 엔트로피를 저장한다. |
| `candidates` | PK `(decision_id, ordinal)`, FK `decision_id → decisions`, `move_id → moves` | 당시 열거한 후보의 순번, 출처 그룹, 원점수와 수집 온도에서의 추첨 확률 |
| `moves` | PK `id` | 행동 종류, 출처 인스턴스와 카드 ID, 배치 칸, 공격 대상과 대상 카드 ID. 같은 경기에서 내용이 같은 행동은 재사용한다. |
| `move_choices` | PK `(move_id, path)`, FK `move_id → moves` | 효과 선택 키별 표시 종류와 원래 값. `value`는 엔진에서 전달한 정수 또는 문자열을 보존한다. 모든 숫자가 인스턴스 번호를 뜻하지는 않는다. |

- `step`은 멀리건·강제 진행을 포함한 원본 수순의 1부터 시작하는 번호다. `decision_no`는 모델 판단만 센 경기 내 0부터 시작하는 번호다. `owner`는 실제 선택한 좌석이며 상대 턴에 반응한 선택은 `off_turn=1`이다.
- `selected`와 `greedy`는 각각 `(id, 후보 번호) → candidates(decision_id, ordinal)`의 지연 외래 키다. 트랜잭션을 확정할 때 두 후보의 존재를 검사한다. 동점이면 원래 후보 순서상 첫 최고점을 쓴다.
- 혼합 보관본에 없는 원점수는 `score=NULL`로 둔다. 제안 단계에서 실제 선택 분포를 기록한 경우에만 확률, 최빈 후보, 엔트로피가 있다. 그 외에는 `probability`, `greedy`, `picked_top`, `entropy`도 NULL이다. 교사 점수로 채우지 않는다.
- `source_group`은 같은 카드나 공격자에서 나온 첫 후보의 번호다. `sampled=1`은 수집 시 가능한 모든 조합을 열거하지 못했다는 뜻이다. 확률은 [기록된 후보](../policy/actions.ts)에 대한 값이다.
- 공격 대상 `target`은 영웅이면 `hero`, 하수인이면 인스턴스 번호다. 효과의 복수 대상이나 옵션은 `move_choices`에서 찾는다. 카드 ID로만 매칭하면 복사본을 구별할 수 없다. `instance_id`의 유효 범위는 한 경기다.

## 판단 직전의 양측 상태

| 테이블 | 식별과 관계 | 저장 내용 |
|---|---|---|
| `positions` | PK `(decision_id, seat)`, FK `decision_id → decisions` | 각 좌석의 생명력·마나와 각각의 최대치, 남은 덱 수, 탈진 수치, 영웅 능력 사용 여부, 프로젝트와 진행도. `board`, `hand`, `graveyard`, `exile`은 각기 `zones.id`를 참조한다. |
| `zones` | PK `id` | 영역의 특정 시점에 대응한다. 같은 경기에서 내용이 그대로면 여러 판단이 같은 행을 참조한다. |
| `zone_cards` | PK `(zone_id, slot)`, FK `zone_id → zones`, `card_state_id → card_states` | 0부터 시작하는 칸 또는 영역 내 순서. 빈 전장 칸은 행을 만들지 않으며 뒤 카드의 실제 위치는 보존한다. |
| `card_states` | PK `id` | 인스턴스 번호, 카드 ID, 손패의 현재 비용, 하수인의 공격력·생명력·최대 생명력·공격 여부, 임시 유폐 복귀 턴. 해당하지 않는 수치는 NULL이다. |
| `keywords` | PK `(card_state_id, keyword)` | 전장 하수인의 `tags` 집합. 키워드와 카드군 등 내부 태그를 함께 보관한다. |
| `statuses` | PK `(card_state_id, status)` | 상태별 중첩, 지속 시간, 부여한 좌석과 출처 인스턴스 |
| `modifiers` | PK `(card_state_id, ordinal)` | 부여 순서, 공격력·생명력 보정, 잔여 턴, 출처 카드·인스턴스·좌석·효과 경로. 같은 카드가 두 번 강화해도 두 행으로 남긴다. |

[상태 추출기](positions.ts)가 조회에 필요한 수치를 저장한다. 전체 덱 순서, 장비별 상세 정보, 연결 관계, 처리 대기열까지 복구하려면 원본과 같은 버전의 전투 엔진으로 재생해야 한다. `zone_totals` 뷰는 영역에 들어 있는 카드 수와 공격력·생명력 합계를 계산한다. 한 하수인이 여러 칸을 차지해도 저장된 본체는 한 번 센다.

## 반사실 비교

[기존 보관본](../reinforcement/preference/dataset/format.ts), [한 경기의 여러 비교](../reinforcement/preference/multi/positions.ts), [클라우드 B의 단일 정책 묶음](batchComparisons.ts), [혼합 정책 자료](league.ts)를 같은 형식으로 원본 판단에 연결한다. 단일 정책 묶음은 대진표, 정책, 카탈로그와 원본 블록 해시를 먼저 대조한다. 시드와 실제 수순에서 비교 지점을 복원하고 최초 승점 차와 반복 결과, 최종 방향과 가중치를 확인한다.

| 테이블 | 식별과 관계 | 저장 내용 |
|---|---|---|
| `comparisons` | PK `id`, FK `decision_id → decisions` | 상태 해시와 순서에 무관한 두 행동으로 계산한 사례 식별자다. `original`과 `alternative`는 각각 `decision_id`와 함께 `candidates`를 참조한다. `kind`는 두 행동의 차이를 나타낸다. |
| `comparison_tags` | PK `(comparison_id, tag)`, FK `comparison_id → comparisons` | 한 비교에 붙은 여러 태그를 한 행씩 저장한다. 같은 국면이 두 보관본에 있으면 태그를 합친다. |
| `trials` | PK `(comparison_id, round)`, FK `comparison_id → comparisons` | 0은 최초 비교, 1부터는 별도 난수로 반복한 비교다. 각 경로에서 선택자 기준 승리 1점, 무승부 0.5점, 패배 0점이다. |

`alternative_points - original_points`가 양수이면 해당 회차에서 대안이 더 높은 승점을 얻었다. 두 후보 중 어느 쪽도 실제 선택이 아닐 수 있다. 실제 행동은 `decisions.selected`로 찾는다. 한 판단에 여러 비교가 있을 수 있으므로 판단 수는 `COUNT(DISTINCT decision_id)`로 센다. `search`와 `stats`는 같은 판단을 한 번만 반환한다.

`trial_search`에서 0회차는 원래 좌석으로 진행한 최초 비교다. 1회차부터는 해당 반복에서 선택자 쪽을 맡은 `follow_actor`와 상대인 `follow_opponent`를 사용한다. 이전 단일 정책 자료는 제안자 기록이 없어 `proposer`가 NULL이다. 혼합 자료의 `comparisons.id`는 일정 해시와 원본 사례 ID를 슬래시로 이어 해시한 값이다. 같은 사례를 고정군과 교체군에 모두 등록해도 회차별 결과가 섞이지 않는다.

`tag`와 `kind`는 비교가 등록된 판단에만 있다. 태그가 없는 판단이 그 상황을 겪지 않았다는 뜻은 아니다. [초기·중기·후기 태그](../reinforcement/preference/dataset/classify.ts)는 전투 전체 턴 1~4, 5~10, 11 이상이다. [전장 우열 변화와 종료 직전 태그](../reinforcement/preference/extraction/criteria.ts)는 후속 행동이나 최종 턴 정보도 참조한다. 승패를 예측하는 입력으로 사용하면 미래 정보가 섞인다.

## DAE 입력 위치

| 테이블 | 식별과 관계 | 저장 내용 |
|---|---|---|
| `archives` | PK `id`, UQ `folder`, UQ `digest` | DAE 폴더, `encoded/complete.json` 해시, 입력 열 수 |
| `artifacts` | PK `(archive_id, file)`, FK `archive_id → archives` | DAE 폴더 기준 파일 경로 및 파일 해시 |
| `game_rows` | PK `(archive_id, match_id)`, FK `match_id → matches` | 같은 기록 묶음 안에서 `game_index`와 `row_start`가 각각 유일하다. `row_count`는 해당 경기의 판단 수다. |

`game_index`는 `inputs/games.npz`의 경기 순서다. `row_start + decision_no`는 `inputs/centered.npy`의 0부터 시작하는 행 번호다. [연결 도구](link_dae.py)는 대진표와 블록 해시, 시드별 선후공·승패·분할, 각 판단의 선택자·턴·선택 번호·후보 절단 여부·상대 턴 여부를 대조한다. [학습용 추출](search.ts)에서는 조건을 만족하는 판단을 찾은 뒤 해당 시드의 두 경기를 통째로 유지한다. [학습기](../reinforcement/dae/dataset.py)는 원래 훈련 분할에 없는 시드, 중복, 빠진 시작 순서, 다른 묶음의 해시를 거부한다.

## 조회 예시

`decision_search` 뷰는 판단 한 건에 한 행이다. `deck`과 `opponent`는 덱 계열, `result`와 `goes_first`는 선택자 기준 결과와 선공 여부다. `turn`은 전투 턴이고 `own_turn`은 선택자에게 이미 시작된 턴 수다. 자기 첫 턴 전에 응답하면 0이다. `probability`는 당시 선택한 행동의 확률이며 승률과 무관하다. `source_match`와 `step`으로 원본 로그의 행동을 찾는다.

### 후공 8번째 자기 턴부터 덱이 빈 상태에서 내린 판단

```sql
SELECT p.split, count(*) AS decisions, count(DISTINCT d.match_id) AS games,
       count(DISTINCT d.fixture_id) AS fixtures
FROM decision_search d JOIN partitions p USING(fixture_id)
WHERE p.experiment='dae' AND goes_first=0 AND off_turn=0
  AND own_turn>=8 AND deck_left=0
GROUP BY p.split;
```

### 실제 행동 주체와 재대전의 정책 조합

```sql
SELECT actor, policy_id, count(*) AS steps, count(decision_id) AS decisions
FROM action_policies GROUP BY actor, policy_id;

SELECT dataset_id, source_match, source_case, actor, opponent_ai, proposer, round, follow_actor, follow_opponent,
       alternative_points - original_points AS gain
FROM trial_search WHERE proposer='E23' AND round>0
ORDER BY comparison_id, round LIMIT 20;
```

### 공격 대신 선택할 수 있었던 다른 행동

아래의 `:decision_id`에는 `search`로 찾은 판단 ID를 바인딩한다. 같은 공격자도 대상에 따라 다른 후보다.

```sql
SELECT c.ordinal, mv.action, mv.card_id, mv.slot, mv.target, mv.target_card,
       c.score, c.probability, c.ordinal=d.selected AS chosen
FROM decisions d JOIN candidates c ON c.decision_id=d.id
JOIN moves mv ON mv.id=c.move_id
WHERE d.id=:decision_id
ORDER BY c.score DESC, c.ordinal;
```

### 양쪽 전장 하수인의 현재 수치와 키워드

```sql
SELECT p.seat, z.slot, c.card_id, c.instance_id, c.attack, c.health,
       group_concat(k.keyword) AS keywords
FROM positions p JOIN zone_cards z ON z.zone_id=p.board
JOIN card_states c ON c.id=z.card_state_id
LEFT JOIN keywords k ON k.card_state_id=c.id
WHERE p.decision_id=:decision_id
GROUP BY p.seat, z.slot
ORDER BY p.seat, z.slot;
```

### 반복 재대전에서 대안 승점이 높았던 경우

```sql
SELECT c.decision_id, c.kind, c.id, count(*) AS repeats,
       avg(t.alternative_points - t.original_points) AS gain
FROM comparisons c JOIN trials t ON t.comparison_id=c.id
WHERE t.round>0
GROUP BY c.id
HAVING avg(t.alternative_points - t.original_points)>0
ORDER BY gain DESC, c.id LIMIT 10;
```
