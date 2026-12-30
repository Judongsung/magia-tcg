# AI 학습 실행 안내

명령은 저장소 루트에서 실행한다. 별도 표시가 없는 예시는 PowerShell 기준이다. 이 디렉토리는 오프라인 실험용이다. 학습 결과는 지정한 폴더에 저장하며 인게임 모델은 자동으로 교체하지 않는다.

## E36 베이스 모델 사전학습

[새 초기값 학습과 중간 저장·복구](pretraining/README.md)에 직접 플레이한 선택 분리, 기존 대진 제외, 전체 수순 학습, 두 후보 비교와 장애 복구 명령을 정리했다.

## 여러 정책으로 대전과 행동 비교 수집

[`npm run ai:league` 사용법](reinforcement/league/README.md)에 클라우드 B의 수집 이력 인계, 모델 구성, 대진 생성과 중단 후 재개, 쌍별 승패 확인 및 학습 입력 변환 절차를 정리했다. Node.js 24 CPU에서 실행하며, 기존 단일 정책 수집기와 검증 대진표는 유지한다.

## 준비

- Node.js 24와 프로젝트 의존성(`npm ci`)을 사용한다.
- 국면 균등 추출은 일반 Python 환경에서 `python -m pip install -r scripts/ai-training/requirements-selection.txt`로 준비한다. DirectML 학습 환경의 NumPy를 변경할 필요는 없다.
- GPU 경로는 Windows, Python 3.12, NumPy 1.26.4, PyTorch 2.4.1, torch-directml 0.2.5.dev240914에서 검증했다. 이 환경은 CPU 실험용 [requirements.txt](requirements.txt)와 별도로 관리한다.
- 객체 어텐션과 평균 풀링을 사용하는 사전학습 정책 JSON이 필요하다. 현재는 행동 간 어텐션이 없는 모델만 지원한다. E11-D의 검증 최적 체크포인트로 시작할 수 있다.
- 학습 결과와 원본 대전 기록은 저장소에 포함되지 않을 수 있다. 아래 경로는 로컬 예시다. `$model`과 `$py`를 실제 경로에 맞추고 실험마다 새 출력 폴더를 지정한다.

```powershell
$py = (Resolve-Path 'temp/batch256-56b0129/dml/Scripts/python.exe').Path
$model = Join-Path (Get-Content 'temp/e11-d-4800/output.txt' -Raw).Trim() 'best.json'
$rl = 'scripts/ai-training/reinforcement'
$root = 'temp/rl-original'
& $py -B -c "import torch_directml as d; print(d.device_name(0))"
```

## E12 객체 인코더

기존 정책 원본과 대전 로그에서 새 폴더로 입력을 다시 만든다. 아래 예시는 E11-D에서 시작해 원본 대전을 재사용한다. 입력 경로는 로컬에 보관한 자료에 맞춰 지정한다. 새 출력 폴더는 수집기가 생성한다.

```powershell
$source = 'temp/e11-d-4800/entities/policy'
$initial = 'datasets/reinforcement/e11-d-d96b071-critic-scale/policy.json'
$entities = 'temp/e12-objects'
node scripts/ai-training/policy/collectEntities.ts $entities $source --e12 --consequences --immediate-losses
& $py -B scripts/ai-training/train_policy.py "$entities/policy" --entities $entities --entity-method attention --entity-width 64 --width 64 --pool mean --e12 --initial-policy $initial --directml --batch-size 512 --micro-batch 16 --auxiliary turn --consequences "$entities/outcomes" --consequence-mode both --adamw 0.01 --cosine --rate 0.0001 --epochs 1
```

- 수집기의 `--e12`는 `--objects`를 포함한다. 순번이 달라지는 무덤·유폐·패 주소는 영역 이름으로 저장하고, 출처가 보이면 `effectSource`로 사본에 연결한다. 관측한 소유자·부여자 경로는 양쪽 범주를 모두 예약한다. 완전히 새로운 필드는 계속 별도 진단이 필요하다.
- `potentialModifier`는 사용 전의 수치 보정 효과를, `activeModifier`는 등록된 효과를 호환되는 카드 종류와 영웅 능력에 연결한다. 분기 실행, 대상 존재, 승률 이득까지 보장하는 표시는 아니다. 상대의 비공개 패와 덱은 열거하지 않는다.
- 학습기의 `--e12`는 독립된 두 번째 객체 어텐션과 영역별 잔차 풀링을 켠다. `--pool mean`은 행동 후보 평균에 적용된다. 영역 요약은 기존 평균에 헤드별 가중평균과 평균의 차이, 장수의 log1p, 헤드별 log-sum-exp를 투영해 더한다. 빈 영역은 0이다. 출처·배치·대상 입력은 유지한다.
- `--initial-policy`는 동일한 폭의 E11-D 정책과 정규화, 이름이 같은 입력·관계의 가중치를 복사한다. 새 층과 풀링의 잔차 출력은 0에서 시작한다. 같은 입력에서 원래 계산을 보존하지만 주소 표현과 관계가 바뀐 국면은 점수가 달라질 수 있다. 선택적으로 생략하면 처음부터 학습한다.
- PPO에서는 객체 인코더가 고정되므로 먼저 지도학습으로 학습한다. 승률 예측기 입력은 여전히 512차원이지만 새 정책으로 자료와 예측기를 다시 만들어야 한다. 기존 체크포인트와 인게임 AI를 덮어쓰지 않는다.

### 실제 플레이를 섞어 사전학습하기

위 예시의 `$source`, `$initial`, `$py`를 사용한다. 먼저 `node scripts/ai-training/human.ts`를 실행하고 출력된 폴더와 제외 기록을 확인한다. 아래 `$human`은 그때 출력된 경로로 바꾼다.

실제 플레이 추출은 기존 학습 시드를 유지한다. 나머지 기록은 대전에서 실제로 누가 먼저 시작했는지에 따라 검증과 시험 양쪽에 나눈다. 같은 시드의 기록은 항상 한쪽에 모은다. 각 추출 폴더의 `manifest.json`에서 `starts`로 선후공 경기 수를 확인한다.

추출 상위 폴더의 `human-holdouts.json`에 검증·시험 시드 배정을 보존한다. 기본 경로는 `temp/ai-policy/human-holdouts.json`이다. 기록을 추가할 때 같은 상위 폴더를 사용하고, 추출 위치를 옮길 때 이 파일도 함께 옮긴다. 기존 검증 기록 일부가 첫 재분할에서 시험으로 이동할 수 있으므로 이전에 확인한 경기와 새 시험 결과를 구분한다. 기존 AI 대전의 분할은 유지한다.

```powershell
$human = 'temp/ai-policy/<실제 플레이 추출 폴더>'
$entities = 'temp/e12-mixed'
node scripts/ai-training/policy/collectEntities.ts $entities $source $human --e12 --consequences --immediate-losses
& $py -B scripts/ai-training/train_policy.py "$entities/policy" --entities $entities --human "$entities/human" --human-share 0.10 --entity-method attention --entity-width 64 --width 64 --pool mean --e12 --initial-policy $initial --directml --batch-size 512 --micro-batch 16 --auxiliary turn --consequences "$entities/outcomes" --consequence-mode both --adamw 0.01 --cosine --rate 0.0001 --epochs 1
```

- 수집기는 실제 플레이의 학습 분할만 상대 위치 입력으로 다시 인코딩해 `$entities/human`에 저장한다. 원본 기록과 AI 분할은 그대로 유지한다. 검증과 시험은 기존 AI 분할을 사용한다.
- `--human-share`는 모방 손실에서 실제 플레이에 배정하는 비중이다. 기본값은 10%이며 0과 1 사이로 설정한다. 승패와 무관하게 직접 선택한 행동만 모방하며 각 출처 내에서는 한 경기의 총 가중치가 같도록 한다.
- AI 배치 수와 셔플 순서는 유지한다. 실제 플레이 판단은 별도로 섞어 각 업데이트에 나누고 판단 수가 업데이트 수보다 적을 때만 반복한다. 턴 결과, 행동 직후 변화, 즉시 패배 보조 학습에는 기존 AI 라벨과 가중치만 사용한다. `--paired` 비교는 AI 단독으로 실행한다.
- 같은 입력으로 AI 단독 비교군을 만들 때는 학습 명령에서 `--human`과 `--human-share`를 모두 뺀다. 실행 후 `report.json`의 `human`에서 학습 경기 수, 판단 수, 설정 비중과 데이터 해시를 확인한다.

### 전체 카드군을 포함한 추가 대전 수집

기존의 미학습 카드군 비교 실험과 구분하기 위해 별도 명령으로 실행한다. `$exclude`에는 기존 학습·검증·시험·실제 플레이의 시드 배열 `seeds`와 별도 평가에서 보호할 카드 구성 배열 `compositions`를 담은 JSON 파일을 지정한다. 구성은 [composition](diversity/pool.ts)으로 만든다. 수량만큼 카드 ID를 반복하고 정렬한 다음 `/`로 연결한 문자열이다. `$follow`는 후보 행동 이후의 턴을 진행할 고정 정책 파일이다.

```powershell
$run = 'temp/additional-games'
$exclude = 'temp/exclude.json'
$follow = 'temp/e10-df70141/follow.json'
node scripts/ai-training/diversity/collectCoverage.ts $run $exclude 2
node scripts/ai-training/diversity/auditCoverage.ts $run $exclude
node scripts/ai-training/policy/collectTransitions.ts "$run/recordings" $follow "$run/data"
node scripts/ai-training/policy/collectEntities.ts "$run/entities" "$run/data" --e12 --consequences --immediate-losses
```

- [일정 생성기](diversity/coverage.ts)는 일반 편성 규칙을 만족하는 30장 상대 덱을 지옥불 난이도로 사용한다. 승부행과 기술 진보를 포함하며 각 구간에서 원본 덱마다 출전 기회를 순환 배정한다. 양측에 같은 교체 구간을 적용한다. 같은 시드로 선후공을 바꿔 두 판씩 진행한다.
- 원본 560판, 영웅만 변경 280판, 카드 1~4장 변경 980판, 5~7장 변경 700판, 8~10장 변경 280판을 생성한다. 영웅만 변경하는 구간에는 교체 가능한 덱만 들어간다. 지옥불 전용 NPC 영웅은 유지한다. 카드 교체 덱은 영웅이 달라도 같은 카드 구성을 재사용하지 않는다.
- `validation.json`과 `test.json`은 각각 384판과 576판의 **평가 일정**이다. 카드 구성과 시드를 별도로 예약하며 이 명령으로 평가를 실행하지 않는다. 학습 대전은 `pairs`에 저장한다. 중단되면 같은 명령을 다시 실행해 완료된 대진을 재사용한다. 결과를 합친 `recordings`가 이미 있으면 덮어쓰지 않는다.
- [기록 검사](diversity/auditCoverage.ts)는 실제 출전과 일정, 선후공, 최종 상태 해시를 대조하고 `coverage.json`에 원본 계열·영웅별 출전과 공격 대상, 카드별 편성·손패 노출·사용 가능·사용·출처가 기록된 사건을 집계한다. `absent`는 편성 가능한데 시작 덱에 없었던 카드 목록이다. 사건 수는 효과 하나가 여러 사건을 만들거나 기록을 남기지 않을 수 있어 발동 횟수와 다르다.
- 기존 객체 자료에 추가할 때는 마지막 명령에 `--schema-from=기존객체폴더`를 붙인다. 카드 정의와 관계 종류가 일치하는지 확인하고 기존 상태 열 번호를 유지하면서 새 열을 뒤에 붙인다. 출력은 추가분만 포함한다. 기존 학습 파일은 수정하지 않는다.

## 전체 덱을 사용하는 승률 예측기

먼저 강화학습 정책 평가용 덱과 시드를 별도로 예약한다. `$exclude`는 위 추가 대전 수집과 같은 형식이다. 학습용 원본 및 영웅만 교체한 덱은 원본 카드 구성을 재사용한다. 검증과 시험에는 교체된 새 카드 구성만 들어간다.

```powershell
$value = 'datasets/selfplay/new-run/base'
$critic = 'temp/critic-coverage'
node scripts/ai-training/reinforcement/collectValue.ts $value $model $exclude --directml $py --games 4096 --smoke
node scripts/ai-training/reinforcement/collectValue.ts $value $model $exclude --directml $py --games 4096
& $py -B scripts/ai-training/reinforcement/cached_value.py $value $critic
```

- 양쪽이 같은 정책에서 온도 0.5로 행동을 뽑는다. 첫 32판은 모든 선택을 CPU로 재검증하고 GPU의 점수와 예측기 입력을 대조한다. 미등록 관측 열이 나타나면 확대 전에 원인을 확인한다.
- 두 번째 명령은 같은 일정과 모델로 검증된 구간을 재사용한다. 학습 판수는 256의 배수로 지정하고 검증·시험은 각각 512판이다. 이후 구간은 모든 대전을 재생하고 GPU 수치 검사는 100배치마다 수행한다. 미등록 열은 기존 정책과 동일하게 기여도 0으로 처리하며 이름과 발생 경기 수를 보고한다.
- [수집기](reinforcement/collectValue.ts)는 각 판단 직전의 영역 요약과 후보 문맥을 저장한다. [학습기](reinforcement/cached_value.py)는 경기·행동·좌석 번호로 연결하고 구간별 체크섬을 확인한다. 같은 초기화와 배치 순서로 드롭아웃 0%와 20%를 최대 5에포크씩 비교하고 검증 손실이 가장 낮은 후보만 시험한다.

기존 검증·시험 구성을 유지한 채 학습 경기만 늘리려면 새 폴더로 수집한다. 기존 일정과 모델이 일치해야 하며, 추가 수집 후에는 아래 `$extra/reserved.json`을 PPO 제외 목록으로 사용한다.

```powershell
$extra = 'datasets/selfplay/new-run/extra'
node scripts/ai-training/reinforcement/collectValue.ts $extra $model "$value/reserved.json" --directml $py --games 4096 --train-only --plan-seed 2026122501
& $py -B scripts/ai-training/reinforcement/cached_value.py $value 'temp/critic-coverage-8192' --extra $extra
```

연속 수집할 때는 매번 새 출력 폴더와 다른 양의 정수 `--plan-seed`를 사용해 덱 조합과 대진 순서를 바꾼다. 제외 목록에는 직전 묶음의 `reserved.json`을 전달한다. 중단한 묶음을 이어갈 때는 같은 출력 폴더와 원래 옵션, 원래 제외 목록을 그대로 사용한다.

첫 32판에서 미등록 관측 열이 발견되면 해당 경로를 확인한다. 같은 정책과 카드 버전에서 이미 확인한 항목은 `--reviewed-columns 파일경로`로 지정할 수 있다. JSON에는 수집 일정의 `policy`, `catalog` 해시와 확인한 경로의 문자열 배열 `unknown`을 넣는다. 목록 밖의 열은 첫 검사에서 계속 차단하며, 허용한 항목도 원본의 미등록 열 기록에 남는다.

## SQLite 대전 검색

[DB 명세와 SQL 예제](catalog/SCHEMA.md) · [기본 테이블](catalog/schema.sql) · [정책](catalog/policies.sql) · [좌석과 판단](catalog/decisions.sql) · [조회 뷰](catalog/views.sql)

기본 DB는 `datasets/catalog.sqlite`다. 원본 대전에서 판단 시점의 상태와 선택지를 검색하고, 비교 실험의 결과를 연결해 학습 대진을 고를 수 있다. 자료는 로컬에만 보관한다. 검색에는 Node.js 24의 `node:sqlite`를 사용한다. 별도 DB 서버나 GPU는 필요 없다. 아래 예시는 PowerShell에서 옵션을 그대로 넘기기 위해 `npm.cmd`로 실행한다. macOS와 Linux에서는 `npm`을 쓴다.

### 기존 DB 이전과 AI별 조회

버전 1 DB는 원본을 백업한 후 아래 명령으로 한 번만 이전한다. 좌석·판단·후보 테이블을 다시 쓰므로 다른 수집과 동시에 실행하지 않고 디스크에 여유를 둔다. `--restore-steps`는 기존 자가 대전 원본 블록을 해시로 확인하고 멀리건·강제 진행까지 보충한다. 원본이 없는 경우 이 옵션을 생략하면 기존 판단과 대진의 AI만 연결한다. 새 DB는 첫 등록 시 버전 2로 생성된다.

```powershell
npm.cmd run ai:catalog -- migrate --restore-steps
npm.cmd run ai:catalog -- policies
npm.cmd run ai:catalog -- search --actor E12-C --seat second --limit 3
```

혼합 정책은 수집 폴더 아래의 `archive`를 지정한다. 이미 수집한 원본만으로 등록할 수 있다. 같은 경로에 같은 자료를 다시 등록하면 이전 결과를 재사용한다. 수집 명령에서 직접 DB에 기록하는 방법은 [혼합 정책 수집 안내](reinforcement/league/README.md#sqlite-등록)를 따른다.

```powershell
npm.cmd run ai:catalog -- league temp/league-001/archive
npm.cmd run ai:catalog -- stats --actor E24 --opponent-ai beam
npm.cmd run ai:catalog -- search --proposer E23 --follow-actor E23 --follow-opponent E24 --limit 5
npm.cmd run ai:catalog -- check
```

### 이미 등록된 대전 조회

`search`는 판단 한 건을 JSON 한 줄로 출력한다. `stats`는 분할·덱 변형·선후공별 대진 수, 경기 수, 판단 수를 집계한다. 같은 대진에서 양쪽이 모두 조건을 만족할 수 있으므로 선후공별 경기 수를 합치면 중복될 수 있다.

```powershell
npm.cmd run ai:catalog -- stats
npm.cmd run ai:catalog -- search --card seria-grand-weaving --limit 1
npm.cmd run ai:catalog -- search --tag board-loss --limit 1
npm.cmd run ai:catalog -- search --split train --seat second --timing active --from-turn 8 --max-deck 0 --limit 1
npm.cmd run ai:catalog -- stats --split train --seat second --timing active --from-turn 8 --max-deck 0
```

| 옵션 | 의미 |
|---|---|
| `--split`, `--folder` | `train` 또는 `validation`, 원본 수집 폴더의 저장소 상대 경로 |
| `--seat`, `--timing` | 선택자가 선공이면 `first`, 후공이면 `second`다. 자기 턴은 `active`, 상대 턴 중 응답은 `reaction`이다. |
| `--from-turn`, `--to-turn` | 자기 턴 번호의 하한과 상한을 포함한다. `--min-turns`는 경기 전체의 마지막 턴 번호 하한이다. |
| `--deck`, `--opponent` | 양쪽 덱 계열 ID. 변형 덱도 원본 계열에 포함한다. |
| `--actor`, `--opponent-ai` | 실제 선택자와 상대 AI의 수집 당시 이름. 선공 여부와 독립이다. |
| `--policy-id`, `--opponent-policy-id` | `policies`에 표시되는 DB 내부 정책 번호. 별칭이 같은 다른 버전도 구분한다. |
| `--proposer` | 대안을 제안한 AI. 제안자가 기록되지 않은 비교는 제외한다. |
| `--follow-actor`, `--follow-opponent` | 최초 비교를 제외한 재대전에서 원래 선택자 좌석과 상대 좌석을 맡은 AI. 두 조건은 같은 회차에서 충족해야 한다. |
| `--proposer-policy-id`, `--follow-actor-policy-id`, `--follow-opponent-policy-id` | 대안 제안자와 재대전 양쪽 AI를 DB 내부 정책 번호로 검색한다. 별칭이 달라도 동일한 정책을 찾는다. |
| `--hero`, `--faction`, `--tier` | 선택자의 영웅·세력 ID, 대진 변형 단계 `original`, `hero`, `small`, `medium`, `large` |
| `--action`, `--card`, `--target-card` | 선택한 행동 종류, 출처 카드 ID, 공격 대상 하수인의 카드 ID |
| `--hand`, `--board`, `--enemy-board`, `--graveyard`, `--exile` | 판단 직전에 해당 영역에 있는 카드 ID. `--enemy-board` 외에는 선택자 영역이다. |
| `--max-health`, `--max-mana`, `--max-deck` | 선택자의 현재 생명력, 남은 마나, 덱에 남은 카드 수의 상한 |
| `--result`, `--reason` | 선택자 기준 `win`, `loss`, `draw`와 경기 종료 사유 |
| `--kind`, `--tag` | 비교 유형과 태그. 두 조건을 지정하면 같은 비교가 모두 만족해야 한다. |
| `--limit`, `--db` | `search`의 출력 건수(기본 20, 최대 1,000)와 사용할 SQLite 파일 경로 |

### 새 DB 구축과 추가 등록

`datasets/selfplay/` 아래에서 [자가 대전 수집기](reinforcement/collectValue.ts)가 전체 실행을 마치면 자동으로 원본을 등록한다. `--smoke`로 일부만 생성할 때는 건너뛴다. 수집과 등록을 분리하려면 수집기에 `--skip-catalog`를 준 뒤 아래 명령을 사용한다. 등록은 대전을 다시 재생하므로 시간이 걸린다.

```powershell
npm.cmd run ai:catalog -- import datasets/selfplay/e12-c/base datasets/selfplay/e12-c/extra-2048
```

- 원본별로 트랜잭션을 사용한다. 한 원본에서 실패하면 그 원본의 등록을 취소하고 이미 성공한 원본은 유지한다. 같은 일정과 로그로 재실행하면 기존 등록을 재사용한다. 카드 정의나 수순이 달라져 복원이 실패하면 수집 당시의 버전과 원본 해시를 확인한다.
- E12-C 예시에서 수집 당시 학습용으로 만든 6,144판을 등록한다. 그 안에서 DAE 훈련 4,926판과 내부 검증 1,218판을 구분한다. 별도로 예약한 검증·시험 대전은 가져오지 않는다.
- 클라우드 B에서 수집한 단일 정책 묶음은 압축을 풀고 `original/`과 `comparisons/`가 있는 폴더를 사용한다. 원본을 먼저 등록하고, 비교는 묶음 루트를 인자 하나로 넘긴다. 큰 자료는 한 묶음씩 처리한다.

```powershell
$batch = 'datasets/selfplay/batch-126'
npm.cmd run ai:catalog -- import "$batch/original"
npm.cmd run ai:catalog -- comparisons $batch
```

- E13 비교 결과와 DAE 입력은 원본을 등록한 뒤 필요한 쪽만 연결한다. 아래 경로에는 각 실험의 기존 자료가 있어야 한다. `$py`는 준비 단계의 Python이다.

```powershell
$prior = 'datasets/reinforcement/preferences/e13-expanded-2048-7afe696'
$positions = 'datasets/reinforcement/positions/e13-8535b4d'
$labels = 'datasets/reinforcement/labels/e13-multi-8535b4d'
npm.cmd run ai:catalog -- comparisons $prior $positions $labels

$data = 'datasets/dae/e12-c-6144'
& $py -B scripts/ai-training/catalog/link_dae.py $data
npm.cmd run ai:catalog -- check
```

`check`는 SQLite 무결성, 외래 키, 교사·플레이어·제안자·재대전 좌석 연결을 검사한다. 외부 파일을 검증하려면 원본 등록과 각 연결 명령을 다시 실행한다. 새로 만든 별도 DB를 쓰려면 각 명령에 같은 `--db 파일경로`를 지정한다.

### 검색한 대진으로 DAE 학습

`export`는 검색에 맞는 **훈련용 시드 목록**을 새 JSON 파일로 쓴다. 조건을 충족하는 판단이 하나라도 있는 대진의 선후공 두 판, 양측의 전체 판단을 함께 사용한다. 검증용 시드 지정은 거부한다. 기존 입력의 정규화 통계와 전체 내부 검증분을 유지하므로 학습 표본을 바꾼 효과를 비교할 수 있다.

```powershell
$data = 'datasets/dae/e12-c-6144'
$selection = 'temp/second-active.json'
npm.cmd run ai:catalog -- export $data $selection --seat second --timing active --from-turn 8 --max-deck 0
```

이 예시의 원본에서 후공 8번째 자기 턴부터 덱이 빈 판단 1,740건이 210경기에 분포한다. 같은 대진을 한 번만 세면 203개 시드다. 선후공 양쪽을 복원한 학습 범위는 406판, 판단 45,465건이다.

아래 명령을 실행하면 실제 학습이 시작된다. `--selection`을 빼면 전체 훈련분을 사용한다. 선택 파일과 학습 출력은 각각 새 경로를 지정한다.

```powershell
& $py -B scripts/ai-training/reinforcement/fit_dae.py "$data/encoded" "$data/inputs" 'temp/dae-selected/head' --selection $selection
```

실험 결과에 따라 대진을 고르면 표본 분포가 바뀐다. `--result`나 종료 직전 태그로 추출한 자료에서 얻은 성능은 별도 대진으로 확인한다.

## 기존 자가 대전에서 1·2순위 행동 비교

[오프라인 학습기](reinforcement/fit_pairs.py)는 위 `collectValue.ts`로 완성한 세 분할을 사용한다. 저장된 수순을 재생하고 원래 정책을 고정한다. 새 대전을 만들거나 실전 정책을 교체하지 않는다.

```powershell
$value = 'datasets/selfplay/e12-c/base'
$pairs = 'temp/e12-c-rl/offline-pairs'
& $py -B "$rl/fit_pairs.py" $value "$pairs/cache" --output "$pairs/run-01"
```

- `--output`을 생략하면 추출까지만 진행한다. 완료한 묶음은 원본 파일과 캐시의 체크섬을 확인한 뒤 재사용한다. 부분 추출 뒤 재생 코드가 변경됐다면 새 캐시 경로가 필요하다. 학습 결과는 매번 새 경로에 쓴다.
- [수순 복원](reinforcement/pairs/replay.ts)과 [특징 추출](reinforcement/pairs/data.py)은 시드와 덱 구성이 분할을 넘지 않는지, 추첨·후보·최종 상태가 기록과 같은지, 복원한 점수와 전장 벡터가 저장값과 일치하는지 확인한다. 내 턴의 미절단 후보 중 1·2순위 출처가 다르고 2순위 확률이 20% 이상, 두 확률 합계가 70% 이상인 판단을 사용한다. 출처는 카드 인스턴스, 공격자 또는 행동 종류 기준이다.
- [보정 모델](reinforcement/pairs/model.py)은 실제로 둘 중 하나를 선택한 판단에만 학습 손실을 적용한다. 승점 Y는 판단자의 승리 1, 무승부 0.5, 패배 0이다. 학습 대진을 시드별 네 묶음으로 나누고 다른 세 묶음만 학습한 모델로 국면의 기대 승점 m을 구한다. 검증·시험용 m은 전체 학습 분할로만 구한다.
- 2순위 선택 여부 T, 두 후보 안에서 정규화한 2순위 확률 p, 예측한 2순위와 1순위의 가치 차이 d에 대해 `(Y − m − (T − p) × d)²`를 최소화한다. 양쪽 후보에 공통 신경망을 적용해 점수 차이만 사용한다. 개별 점수가 승률로 보정되었다고 가정하지 않는다.
- 검증 손실로 에포크를 선택한 뒤 시험한다. [평가](reinforcement/pairs/estimate.py)는 d가 0.05를 초과할 때만 2순위로 바꾼다. 원래 3순위 이하를 고른 판단도 평가 대상에 포함한다. `gain`은 원래의 전체 후보 선택 확률을 이용한 AIPW 추정치, `ipsGain`은 보조 비교치, `atSwitch`는 선택을 바꾸는 국면만의 추정치다. 양수는 1순위보다 유리하다는 뜻이다. 시드별로 선후공과 모든 판단을 함께 1만 번 복원 추출한다.
- 위 지표는 **기존 분포에서 한 판단만 바꿔 본 기대 승점 차이**다. 기록된 확률로 선택됐고 이후 같은 정책이 계속된다는 전제가 필요하다. 한 판 내내 보정을 적용한 승률이나 개별 행동 정답률로 해석할 수 없다.
- `report.json`은 분할 통계, 오차, 에포크와 평가를 담는다. 검증과 시험 모두 차이를 0으로 둔 경우보다 손실이 낮고 시험 `gain`의 95% 구간 하한이 양수일 때만 `promising`이다. `pair-gap.npz`에는 보정망과 입력 정규화만 있다. 입력은 [고정 정책](reinforcement/parity.py)의 후보 문맥·영역 벡터와 해당 행동의 정규화 입력·출력 직전 벡터 순서다. 분할별 NPZ의 `keys`는 경기 번호, 행동 단계, 좌석, 1·2순위 인덱스다. `choice`는 1순위 0, 2순위 1, 그 외 −1이다.

## 모방 학습 기록의 국면 분포

[국면 분류기](reinforcement/preference/balance/inventory.ts)는 합쳐 둔 `policy/train.bin`과 `train.jsonl`을 원본 AI 대전 기록에 연결한다. 입력 폴더에는 `input-hashes.json`과 `policy`의 명세·검증·시험 기록이 있어야 한다. 출력은 새 폴더에 쓴다. 뒤에 붙인 대전 폴더의 순서가 결과의 `source` 번호가 된다.

```powershell
node scripts/ai-training/reinforcement/preference/balance/inventory.ts temp/e12-diverse/combined datasets/reinforcement/positions/example/inventory temp/e8-f717c3c/recordings temp/e10-df70141 temp/e12-diverse/recordings
```

- `decisions.jsonl`은 경기당 한 줄이다. `seats`에 덱과 [아키타입](reinforcement/preference/balance/archetypes.json)을, `decisions`에 각 판단자의 선후공·전장·영웅 생명력·시점·원본 행동 분류를 기록한다. 승패나 그 뒤의 수순은 분류에 쓰지 않는다.
- [분류 기준](reinforcement/preference/balance/strata.ts)에서 전장은 하수인 수·공격력 합·생명력 합 중 두 항목 이상 앞서면 우위, 두 항목 이상 뒤지면 열세다. 나머지는 경합이다. 영웅 생명력은 양측 현재값의 차이로 따로 분류한다. 초반은 1~4턴, 중반은 5~10턴, 후반은 11턴부터다. 하수인을 전개하면서 카드를 뽑는 행동은 전개로 센다.
- `manifest.json`의 `all`은 학습에 기록된 전체 판단, `pool`은 그중 재대전 후보로 쓸 수 있는 판단이다. 상대 턴의 응수, 후속 효과·소환 위치 선택, 한 출처의 후보 수가 상한에 닿은 판단을 순서대로 한 번씩 제외해 `excluded`에 센다. 상한에 정확히 맞는 경우도 제외하므로 실제 절단 수보다 많을 수 있다.
- 완료 전에 원본 카탈로그와 대전별 행동, 시드별 두 선공 배치와 덱 순서, 입력 해시와 건수를 확인한다. 분포가 의도와 맞는지 먼저 보고 모델 간 선택 비교와 재대전을 별도로 진행한다.

## 첫 모방 학습부터 덱 유형과 시점을 균등하게 맞추기

위 목록에서 [에포크별 추출 계획](imitation_sampling.py)을 만든다. 원본 훈련 분할의 판단 수와 업데이트 수를 유지한다. 한 판단에 속한 합법 후보, 선택한 행동과 그 행동의 부가 라벨은 함께 이동한다. 검증·시험 분할과 별도의 사람 플레이 자료는 그대로 둔다.

```powershell
$inventory = 'datasets/reinforcement/positions/example/inventory'
$sampling = 'datasets/reinforcement/positions/example/imitation'
python -B scripts/ai-training/imitation_sampling.py $inventory $sampling
# 기존 train_policy.py 학습 인자에 더할 옵션을 준비한다.
$samplingArgs = @('--imitation-plan', $sampling)
```

| 비교 조건 | 정책 학습기 인자 | 한 에포크의 구성 |
|---|---|---|
| 원본 재현 | 두 인자 생략 | 기존 순서와 경기별 가중치를 사용한다. |
| 가중치 균등 | `--imitation-plan $sampling --imitation-mode weighted` | 모든 판단을 한 번씩 유지하고 덱 유형과 시점 조합마다 손실 가중치 합을 같게 한다. |
| 균등 추출 | `--imitation-plan $sampling` | 조합별 건수를 최대 1개 차이로 배정하고 실제로 사용한 판단의 가중치 합도 조합별로 같게 한다. 새 표본의 기본 방식이다. |

- [모방 학습기](train_policy.py)의 기존 명령 끝에 `@samplingArgs`를 추가한다. 입력 경로는 위 목록을 만든 것과 같은 `policy` 폴더를 사용한다. 학습기의 기존 객체 입력, 보조 학습, DirectML 설정은 유지한다.
- 학습을 시작할 때 세 조건 모두 같은 초기 가중치와 비어 있는 옵티마이저 상태를 사용한다. 고정 인코더와 새 출력층을 조합했다면 인코더만 재사용한다. 원래 배분으로 학습을 마친 모델을 이어서 교정하면 최초 학습에서 배분이 미친 영향을 분리할 수 없다.
- 같은 조합 안에서는 원래 경기 가중치의 상대 비율을 유지한다. 적은 조합은 모든 판단을 한 번씩 소진한 뒤에만 반복하고, 많은 조합은 중복 없이 줄인다. 없는 조합은 보고하고 중단한다. `manifest.json`에서 고유 판단 수, 최대 반복 수, 각 시점·덱 유형 및 후공의 실제 손실 가중치 비율을 확인한다.
- 원본과 같은 입력으로 정규화를 끝낸 뒤 훈련 배치에만 적용한다. `imitation.npz`의 `remap`은 학습 순열의 각 위치에서 사용할 원본 판단 인덱스다. `weighted`와 `sampled`는 모두 원본 인덱스에 대응하는 가중치다. 추출 계획을 고정하면 여러 에포크에서도 구성은 같고 처리 순서만 섞인다. 다른 표본을 쓰려면 새 폴더에서 추출기의 `--seed`를 바꾼다.
- 별도의 캐시 학습기에서는 게임의 시드·선공·해시, 행동 순번·후보 수·정답 인덱스의 체크섬을 대조한다. 캐시가 다른 순서로 저장됐다면 가중치와 `remap`의 입력·출력 인덱스를 모두 변환한다. 원본을 재현할 때의 학습률 일정도 유지한다.

## 반사실 재대전용 국면을 균등하게 선정하기

새 학습용 국면은 대안을 고른 뒤 승패를 구하기 전에 [균등 추출기](reinforcement/select_uniform.py)로 선정한다. 검증·시험 대진과 원본 전체 기록은 그대로 둔다. 특정 전술의 부족분만 별도로 보충하는 조사와 구분한다.

- 덱 유형, 시점, **덱 유형과 시점의 조합**에 각각 같은 수를 배정한다. 나머지가 생기면 각 분류 안에서 최대 1개씩만 차이가 난다. 16개 유형에서 600개를 뽑으면 초·중·후반 각각 200개, 덱 유형당 37~38개, 유형별 각 시점에 12~13개다.
- 선후공과 선후공별 시점도 균등하게 맞춘다. 전장 분류가 있는 후보는 선후공별 전장 상황과 각 상황의 시점까지 함께 맞춘다. 같은 시드는 두 선공 배치를 합쳐 한 번만 뽑는다. 일부 조합에서 시드가 부족하면 오류를 확인하고 해당 조합의 후보를 더 확보한다.
- 입력은 아래의 여러 판단 추출 보관본 또는 재대전 전의 JSONL 후보 목록이다. 학습 분할만 허용한다. 변형 덱은 원본 전략의 [유형](reinforcement/preference/balance/archetypes.json)을 따르고 목록에 없는 전략은 독립 유형으로 센다. 카드 목록이나 결과에 따라 유형을 바꾸지 않는다.

```powershell
# 모델들이 서로 다른 수를 제안한 목록에서 재대전할 국면 ID를 선정한다.
python -B scripts/ai-training/reinforcement/select_uniform.py "$run/proposals.jsonl" "$run/plan.json" --budget 600
```

JSONL은 각 행 또는 행의 `proposal`에 `id`, `seed`, `split`, `strategy`, `phase`, `start`, `board`, `primary`, `atLimit`이 있어야 한다. 시점과 전장 등은 위의 국면 분류기에서 가져온다. `primary`가 참이고 `atLimit`이 거짓인 후보만 쓴다. 출력의 `ids`가 선정된 국면이며 `source`는 입력 파일의 SHA-256이다. 같은 후보 목록에서 다시 실행할 때는 새 출력 경로를 사용한다. 이전 배분과 비교하려면 승패 표시가 없는 기존 목록을 `--previous <index.jsonl>`로 지정한다. 균등 조건을 지키면서 비교 대상이 최대한 겹치게 한다.

## E13 반사실 행동 비교

E12-C의 점수에 작은 보정값을 더한다. 학습에는 같은 국면에서 한 수만 다르게 선택한 두 경로의 최종 승점을 사용한다. 기존 정책 전체를 고정하며 승률 예측기는 사용하지 않는다. 이 도구의 산출물은 실험용이다.

위의 `collectValue.ts`로 만든 원본과 [별도의 검증 대진표](diversity/coverage.ts)가 필요하다. 검증 파일은 `catalog`, `pool`, `schedule`을 포함하며 원본과 시드·덱 구성이 겹치지 않아야 한다.

```powershell
$value = 'datasets/selfplay/e12-c/base'
$validation = 'temp/e12-c-rl/validation.json'
$run = 'temp/e13-example'
node "$rl/preference/collect.ts" $value "$run/data" --pairs 1024 --directml $py
& $py -B "$rl/fit_preferences.py" "$run/data" "$run/head"
node "$rl/preference/duel.ts" $value "$run/head" $validation "$run/duel" --directml $py
& $py -B "$rl/preference/summarize.py" "$run/duel"
```

1. [국면 선택](reinforcement/preference/selection.ts)은 원본 학습 대진당 선후공 하나, 내부 학습·검증 분할, 1~14턴 중 기준 턴을 시드로 미리 정한다. 그 턴부터 내 턴에 후보 절단이 없고 2순위 선택 확률이 20% 이상이며 1·2순위 확률의 합이 70% 이상인 첫 유효 판단을 쓴다. 원래 수와 비교할 대안은 확률 5% 이상인 나머지 수 중 최고 순위로 고른다. 대진의 약 20%에서는 다음 순위도 우선 시도한다. 같은 카드의 대상·배치도 허용하며 보정망의 입력이 똑같은 대안은 건너뛴다.
2. [복원](reinforcement/preference/restore.ts)에서 원본의 모든 추첨, 최종 상태, 선택한 국면의 후보 순서와 점수를 대조한다. [재대전](reinforcement/preference/suffix.ts)은 원래 행동 직전의 전장과 그 행동을 추첨한 직후의 정책 난수부터 시작한다. 양쪽 모두 원래 모델과 온도로 진행한다. 수순이 달라지면 이후 난수의 쓰임도 달라질 수 있다. 처음 8개는 기존 행동으로도 끝까지 다시 진행해 원래 수순과 일치하는지 확인한다.
3. [학습](reinforcement/preference/fit.py)은 실제로 비교한 한 판단에만 순위 손실을 적용한다. 승패 차이는 1, 무승부와 승패 차이는 0.5로 반영한다. 동점은 전체 후보 분포의 변화를 제한하는 KL 항에만 기여한다. 기존 행동 입력에서 공통 열을 뺀 값과 마지막 은닉층을 사용하고, 전장·후보 문맥으로 각 후보의 보정량을 조절한다. [보정망](reinforcement/preference/head.py) 학습 전에는 모든 보정값이 0이다.
4. `head/report.json`의 `history[0]`은 학습 전 검증값이다. 이후 에포크 중 검증 손실이 가장 낮은 후보를 `head/head.json`으로 출력한다. `improved`는 내부 검증 손실만 비교한다. `preferred`는 승점이 더 높은 수의 점수도 더 높았던 비교 수이고 `switches`는 전체 후보의 1순위가 바뀐 판단 수다.
5. [직접 대전](reinforcement/preference/duel.ts)은 검증 대진마다 두 모델의 담당 덱과 선후공을 바꿔 4판씩 진행한다. 양쪽 모두 최고점 행동을 고른다. 처음 4판은 TypeScript로 선택까지 대조하고 전 경기를 재생한다. [집계](reinforcement/preference/summarize.py)는 덱 교체 구간별로 대진을 2만 번 복원 추출해 `duel/results.json`에 승점률과 95% 구간을 기록한다.

수집과 직접 대전은 동일 설정으로 재실행하면 체크섬이 일치하는 완료 묶음을 재사용한다. 학습 시에는 새 출력 폴더를 지정한다. 같은 국면의 두 경로를 한 번씩만 관측하므로 개별 승패가 해당 행동의 확정적인 우열을 보장하지 않는다.

### 승패가 갈린 행동 쌍 재검증

위의 `$value`와 `$run/data`를 사용한다. 보정망 학습 전에도 실행할 수 있다.

```powershell
node "$rl/preference/repeat.ts" $value "$run/data" "$run/repeat" --rounds 8 --directml $py
& $py -B "$rl/preference/reliability.py" "$run/repeat"
```

- [재검증](reinforcement/preference/repeat.ts)은 최초 두 수의 승점이 다른 **학습 국면**만 골라 원래 수순과 대안의 결과를 복원한다. 검증 분할과 최초 동점은 제외한다. 한 국면당 `2 × rounds`회 진행한다. 같은 명령으로 완료한 반복을 재사용할 수 있다.
- [난수 설정](reinforcement/preference/replicates.ts)은 매 반복에서 전투 효과와 후속 행동 표집에 새 난수를 지정한다. 같은 반복의 두 행동은 같은 난수에서 시작한다. 손패, 남은 덱 순서, 양측 정책, 온도는 원래대로 둔다. 서로 다른 수순에서는 난수 소비 시점도 달라질 수 있다.
- [집계](reinforcement/preference/reliability.py)는 최초로 이긴 행동을 기준으로 새 결과만 계산한다. `results.json`의 `pairs`는 반복별 결과, `positions`는 국면별 누적 승점의 방향이다. `agreement`는 새 결과에서 승점이 갈린 경우 중 최초 방향의 비율이다. `meanDelta`는 동점을 포함한 평균 승점 차이다. 95% 구간은 국면 단위로 2만 번 복원 추출한다.
- `noSignal`은 매번 두 행동이 동점인 국면의 수다. `bothDirections`는 양쪽이 각자 우세했던 반복이 있는 국면의 수다. 짝수 번 실행하면 `halves.cross`로 전반과 후반의 우세 방향도 비교한다. 어느 한쪽이라도 합계가 동점이면 `tied`로 센다. `cases.json`에는 국면별 행동과 반복별 승점 차이가 남는다.
- 이 결과는 한 번 승패가 갈린 국면의 진단이다. 전체 국면의 라벨 정확도나 모델의 승률로 해석하지 않는다. 기존 데이터와 모델을 갱신하지 않는다.

### 기존 재대전 기록으로 2쌍 가중치 학습

위 재검증을 2회 이상 완료했다면 후속 대전을 새로 만들지 않고 보정망을 다시 학습할 수 있다. 기존 모델과 비교할 때는 같은 검증 대진표와 별도의 출력 폴더를 사용한다.

```powershell
& $py -B "$rl/fit_preferences.py" "$run/data" "$run/head-two" --two-pair-repeats "$run/repeat"
node "$rl/preference/duel.ts" $value "$run/head-two" $validation "$run/duel-two" --directml $py
& $py -B "$rl/preference/summarize.py" "$run/duel-two"
```

- [학습 자료 로더](reinforcement/preference/examples.py)는 원본 데이터와 정책의 체크섬, 국면과 두 수의 순서를 확인한다. 재검증의 첫 두 반복만 읽는다. 최초 승패는 대상을 선별할 때만 쓰고 투표에서 제외한다. 원래 내부 검증 분할은 유지한다.
- 한 쌍에서 더 높은 승점을 얻은 수가 한 표를 얻는다. 두 쌍이 같은 수를 지지하면 가중치 1, 한 쌍만 지지하고 다른 쌍은 동점이면 0.5다. 표가 갈리거나 둘 다 동점인 국면은 순위 손실에서 제외한다. 기존 정책과의 KL 계산에는 모든 학습 국면을 유지한다.
- `report.json`의 `pairLabels`에는 사용한 두 반복의 체크섬과 가중치별 국면 수, 최초 결과와 방향이 뒤집힌 수가 기록된다. 나머지 반복으로 확인할 수 있는 것은 같은 국면에서의 재현성이다. 새 덱에서의 성능은 직접 대전 결과로 판단한다.

### 재사용 가능한 국면 자료

한 번 모은 대전을 보관하고 다른 모델의 입력으로 다시 만들 수 있다. 보관본은 Git 추적에서 제외된 `datasets/reinforcement/preferences/` 아래에 둔다. 명령은 위에서 설정한 `$py`, `$rl`을 사용한다.

#### 유형별 조회

```powershell
$archive = 'datasets/reinforcement/preferences/e13-7afe696'
& $py -B "$rl/list_preferences.py" $archive
& $py -B "$rl/list_preferences.py" $archive --by-archetype
& $py -B "$rl/list_preferences.py" $archive --kind attack-timing --tag cast
& $py -B "$rl/list_preferences.py" $archive --kind attack-target --tag hero-vs-unit --rows
```

[조회 도구](reinforcement/list_preferences.py)는 모델 없이 색인을 읽는다. 마지막 열은 학습 분할에서 첫 두 재대전의 표가 갈리지 않고 우세한 수가 있는 국면 수다. `--rows`는 국면별 JSON을 한 줄씩 출력한다. `twoPairWeight`가 `null`이면 해당 학습 국면에 2쌍 자료가 없고, 0이면 두 쌍의 우세가 상쇄되거나 두 쌍 모두 동점이다. 검증 국면에는 이 값이 없다.

`--by-archetype`은 판단한 쪽의 덱을 [전략 ID별 아키타입](reinforcement/preference/balance/archetypes.json)으로 묶는다. 변형 덱은 원본의 전략 ID를 따른다. 목록에 없는 전략은 각자 독립된 계열로 집계한다. 이 분류는 수집과 통계에만 사용한다.

[분류](reinforcement/preference/dataset/classify.ts)는 승패를 참조하지 않는다. 한 국면에는 대표 유형 하나와 복수 태그가 있다. `--kind`를 여러 번 주면 그중 하나에 해당하는 국면을, `--tag`를 여러 번 주면 모든 태그에 해당하는 국면을 고른다.

| 대표 유형 | 비교하는 두 수 |
|---|---|
| `placement` | 같은 하수인의 소환 칸 |
| `attack-target` / `attacker` | 같은 공격자의 타격 대상 / 서로 다른 공격자 |
| `effect-target` / `effect-option` / `multiple-choice` | 같은 효과의 대상 / 옵션 / 복수 선택 |
| `combined-choice` | 같은 출처에서 배치와 대상 등 여러 요소가 함께 바뀜 |
| `end-turn` | 다른 행동과 턴 종료 |
| `attack-timing` | 공격과 다른 행동 |
| `mana-token` / `hero-power` | 마나 결정 또는 영웅 능력과 다른 행동 |
| `card-selection` | 서로 다른 카드 인스턴스 |

두 행동의 출처가 다르면 턴 종료, 공격, 마나 결정, 영웅 능력, 카드 선택 순으로 대표 유형을 결정한다. 예를 들어 공격과 영웅 능력을 비교하면 대표 유형은 `attack-timing`이고 두 행동의 태그는 모두 남는다. `early`는 1~4턴, `middle`은 5~10턴, `late`는 11턴 이후다. `hero-vs-unit`은 영웅과 하수인 공격 대상을 비교한 국면이다.

#### 새 보관본 만들기

아래 명령은 새로 수집한 자료마다 한 번만 실행한다. `$value`는 자가 대전 폴더, `$run`은 E13 실험 폴더다. 반복 재대전이 없으면 `--repeats`를 생략한다. 출력 폴더는 매번 새 이름을 쓴다.

```powershell
node "$rl/preference/dataset/build.ts" $value "$run/data" 'datasets/reinforcement/preferences/new-run' --repeats "$run/repeat"
```

- [보관 도구](reinforcement/preference/dataset/build.ts)는 원본 경기와 대안 수순을 대조한다. `manifest.json`은 검사를 마친 뒤 마지막에 저장한다. 파일의 종류와 체크섬을 기록한다.
- `positions.jsonl`에는 시드·덱·선후공·판단 직전 수순·전체 후보와 비교 인덱스가 있다. `outcomes.jsonl`에 후속 수순·결과를, `index.jsonl`에 유형·태그·영웅·덱과 확인 가능한 내 행동 출처 카드를 둔다. 공통 `id`는 같은 전장과 행동 쌍에서 두 행동의 순서를 바꿔도 같다.
- 원래의 `schedule.json`, `policy.json`과 선택적인 `repeat/`가 포함된다. 모델 입력 생성은 현재 저장소의 호환되는 전투 규칙과 카드·영웅 데이터가 필요하다. 카탈로그, 복원 상태 또는 후보가 다르면 중단한다.

#### 부족한 유형 보충하기

같은 정책과 대진표로 생성한 원본 자가 대전 로그와 기존 보관본이 필요하다. 아래 예시는 각 유형에서 첫 두 재대전의 가중치가 0보다 큰 학습 국면을 10개씩 확보하는 것을 목표로 한다. 최초 비교는 최대 256건으로 제한한다. 목표를 채울 때까지 자동으로 반복하지 않는다.

```powershell
$pref = "$rl/preference"
$work = 'temp/preference-top-up'
$next = 'datasets/reinforcement/preferences/new-collection'
New-Item -ItemType Directory -Path $work
node "$pref/balance/scan.ts" $value $archive "$work/inventory.json"
& $py -B "$rl/plan_preferences.py" $archive "$work/inventory.json" "$work/plan.json" --minimum 10 --budget 256
node "$pref/collect.ts" $value "$work/data" --base $archive --plan "$work/plan.json" --directml $py
node "$pref/repeat.ts" $value "$work/data" "$work/repeat" --rounds 2 --directml $py
node "$pref/dataset/build.ts" $value "$work/data" "$work/extra" --plan "$work/plan.json" --repeats "$work/repeat"
node "$pref/dataset/merge.ts" $archive "$work/extra" $next
& $py -B "$rl/list_preferences.py" $next
```

1. [후보 조사](reinforcement/preference/balance/scan.ts)는 이미 쓴 대진 시드와 검증용 대진을 제외한다. 자기 턴에 후보를 모두 열거한 판단에서 실제 행동과 대안의 선택 확률이 각각 1% 이상이어야 한다. 점수가 거의 같으면 두 행동의 모델 입력을 대조한다. 같은 판단·유형에서는 구분할 수 있는 대안 중 가장 확률이 높은 하나만 남긴다.
2. [수집 계획](reinforcement/plan_preferences.py)은 유형별 부족분에 비례해 시도 횟수를 배분한다. 동률이면 후보가 적은 유형부터 고르고, 유형 안에서는 덱 전략을 번갈아 뽑는다. 대진당 한 국면만 쓰며 수집 전에는 새 대전의 승패를 보지 않는다. 특정 유형만 보충하려면 `--minimum 0 --target multiple-choice=10 --target attacker=10 --budget 128`처럼 지정한다.
3. [비교 수집](reinforcement/preference/collect.ts)은 계획 순서대로 진행한다. 모델이 두 행동을 같은 입력으로 읽으면 예비 후보로 넘어간다. 예비 후보가 모자라면 가능한 만큼 저장한다. 최초 비교의 승점이 다른 국면에만 [재대전](reinforcement/preference/repeat.ts)을 수행한다. 두 쌍이면 해당 국면마다 추가로 네 경로를 실행한다.
4. [통합](reinforcement/preference/dataset/merge.ts)은 기존 행 뒤에 새 학습 국면만 추가한다. 기존 보관본은 유지하며 통합본에는 두 자료에 공통으로 있는 앞쪽 재대전 회차만 남긴다. `manifest.json`의 `selection`과 `history`에서 각 계획의 목표, 부족분, 입력 충돌을 확인할 수 있다. 다음 수집에서는 `$archive = $next`로 바꾸고 작업 폴더와 출력 폴더를 새로 지정한다.

`--archetype-minimum 14`를 수집 계획에 추가하면 행동 유형을 먼저 고른 뒤 해당 유형에서 아키타입별 유효 표본 부족분에 비례해 기회를 배분한다. 계열별 수량은 모든 행동 유형을 합쳐 계산한다. 이미 목표를 채운 계열도 다른 후보가 적을 때 선택할 수 있다. 이 옵션을 생략하면 이전처럼 유형 안에서 덱 전략을 번갈아 뽑는다.

#### 새 자가 대전으로 국면 늘리기

원본 로그의 학습용 대진을 다 쓰면 [자가 대전 수집기](reinforcement/collectValue.ts)로 새 대진을 이어 붙인다. `$archive`는 직전 통합본, `$value`는 해당 대진에 사용한 자가 대전 폴더다. `reserved.json`은 이전 실험에서 제외한 시드와 덱 구성을 누적한 파일이다.

```powershell
$fresh = 'datasets/selfplay/new-run/extra-2048'
node "$rl/collectValue.ts" $fresh "$archive/policy.json" "$value/reserved.json" --extend-preferences $archive --games 2048 --directml $py
$value = $fresh
```

이어서 위의 **부족한 유형 보충하기**를 새 작업 폴더와 출력 폴더로 실행한다. 예를 들어 `--minimum 32 --archetype-minimum 14 --budget 1024`를 지정하면 기존 표본이 부족한 유형과 덱 계열에 먼저 기회를 준다.

- `--games`는 추가 경기 수이며 256의 배수로 지정한다. 대진 하나당 선후공 두 판을 생성하고 미리 정한 한쪽 시작 조건에서만 한 국면을 뽑는다. 검증용으로 배정된 시드는 제외한다. `--smoke`를 붙여 첫 32판만 확인한 뒤 같은 인자로 이 옵션을 빼고 이어갈 수 있다.
- [확장 대진표](reinforcement/preference/balance/extension.ts)는 과거 대진과 덱을 앞에 보존한다. 새 로그 폴더에는 이번에 생성한 경기 묶음만 저장한다. 기존 검증용 국면을 유지하며 최초 덱과 영웅만 바꾼 덱은 같은 카드 구성이 다시 나올 수 있다. 카드 교체 덱은 이전과 다른 구성을 사용한다.
- 확장한 보관본에는 누적 제외 목록도 들어 있다. 다음 확장에서는 최신 보관본을 `$archive`로 지정하고 `"$value/reserved.json"` 대신 `"$archive/reserved.json"`을 쓰면 예전 임시 폴더 없이도 새 대진을 생성할 수 있다.

#### 한 경기에서 여러 판단 국면 추출하기

기존 자가 대전 기록과 같은 정책에서 학습한 두 보정망이 필요하다. 학습용으로 배정된 대진마다 기존과 같은 선후공 한 판을 사용한다. 내부 검증 시드와 평가 대진은 제외한다. 이 단계에서는 재대전이나 학습을 실행하지 않는다.

```powershell
$sel = "$rl/preference/extraction"
$old = 'datasets/selfplay/e12-c/base'
$extra = 'datasets/selfplay/e12-c/extra-2048'
$before = 'temp/e13-compare-7afe696/cases93/head/head.json'
$after = 'temp/e13-compare-7afe696/cases164/head/head.json'
$rank = 'temp/position-ranks'
$pool = 'temp/position-pool'
$positions = 'datasets/reinforcement/positions/new-run'
node "$sel/rank.ts" $old "$rank/old" --before $before --after $after --directml $py
node "$sel/rank.ts" $extra "$rank/extra" --before $before --after $after --directml $py
node "$sel/build.ts" $pool $old "$rank/old" $extra "$rank/extra"
python -B "$rl/select_uniform.py" $pool $positions --budget 600
node "$sel/verify.ts" $positions
& $py -B "$rl/list_preferences.py" $positions --tag board-loss --tag late --rows
```

- [점수 비교](reinforcement/preference/extraction/rank.ts)는 후보를 모두 열거한 자기 턴 판단만 사용한다. 동결한 인코더를 한 번 실행하고 두 보정망이 고른 수를 비교한다. 두 수가 일치하면 기록된 행동과 그 외 기준 정책에서 가장 점수가 높은 구별 가능한 수를 짝짓는다. 기존 수집기의 최소 선택 확률 조건은 적용하지 않는다. 박빙은 CPU로 재확인한다. `--smoke`로 첫 64경기를 처리한 뒤 같은 명령에서 옵션을 빼면 검사가 끝난 묶음을 재사용한다.
- [추출](reinforcement/preference/extraction/build.ts)에는 새 출력 경로 다음에 원본 폴더와 점수 캐시를 묶어서 생성 순서대로 지정한다. 원본이 하나면 한 쌍만 쓴다. 조건이나 수집 비율을 바꿀 때는 이 단계부터 새 출력 경로로 다시 실행할 수 있다.
- [후보 수집](reinforcement/preference/extraction/sample.ts)은 한 경기에서 무작위 1개, 두 모델의 선택 불일치 1개, 마지막 두 턴 1개, 사건 2개, 초반·중반·후반 각 1개까지 뽑는다. 첫 턴부터 양쪽 턴을 세며 4턴까지 초반, 5~10턴이 중반이다. 무작위 표본을 먼저 뽑고 나머지는 가급적 다른 턴에서 고른다. 같은 턴과 행동 주체의 동일 출처 쌍은 순서가 달라도 한 번만 쓴다. 조건을 만족하는 판단이 부족하면 빈 몫을 남긴다.
- [균등 추출](reinforcement/select_uniform.py)은 `$pool`에서 전체 학습 표본을 정하고 새 `$positions`에 복원 가능한 보관본을 쓴다. 원본 경기가 자기 턴의 독립 행동만 담으므로 홀수 턴은 선공, 짝수 턴은 후공이다. 시점은 원본 태그를 사용하고 선별 이유나 이후 승패는 보지 않는다. 최종 시드마다 한 국면을 사용해 가중치는 1이다. `manifest.json`의 `selection.cells`에서 유형별 시점 분포를 확인한다.
- [사건](reinforcement/preference/extraction/criteria.ts)은 손패 2장 이하, 덱 3장 이하, 공개 전장에서 예상한 상대의 다음 턴 직접 공격력이 내 남은 생명력 이상인 경우와 [전장 우위 역전](reinforcement/preference/extraction/board.ts)을 포함한다. 두 진영의 생존 하수인 수·총공격력·총생명력 차이 중 두 항목 이상이 반대로 바뀌어야 한다. 각 항목의 최소 변동 폭은 2·4·4다. 중립을 거칠 때는 두 턴 이내의 변화만 잇는다. 가능한 경우 역전 직전의 대응과 상대의 직전 전개를 함께 남긴다.
- `positions.jsonl`에는 행동 직전까지의 수순, 후보와 비교할 두 수를 저장한다. `index.jsonl`의 `slot`은 선정 이유 하나, `reasons`는 겹치는 조건, `swings`는 관련 전장 변화다. `recorded`는 실제 행동, `before`와 `after`는 두 보정망의 최고점 행동 인덱스다. `weight`는 한 경기의 합을 1로 맞춘 표본 가중치다. 종료 시점과 이후의 전장 변화는 선별과 분석에만 쓴다.
- [복원 검사](reinforcement/preference/extraction/verify.ts)는 저장한 수순으로 전장, 후보 순서, 행동 유형, 선후공, 분할과 중복을 확인한다. 결과물은 `preference-positions-v1` 형식이다. 다음 단계에서 비교 승패를 국면 `id`로 연결한다.

#### 여러 판단을 재대전하고 기존 자료와 함께 학습하기

위의 `$positions`, `$old`, `$extra`와 같은 대진표의 기존 2쌍 보관본이 필요하다. 아래 `$priorCache`는 기존 보관본을 [인코딩](reinforcement/preference/dataset/encode.ts)한 폴더다. 캐시가 없다면 먼저 아래 **재가공과 학습**의 인코딩 명령을 실행한다.

```powershell
$archive = 'datasets/reinforcement/preferences/e13-expanded-2048-7afe696'
$priorCache = 'temp/e13-expansion-7afe696/new2048/encoded'
$labels = 'datasets/reinforcement/labels/new-run'
$training = 'temp/multiple-decisions'
$validation = 'temp/e12-c-rl/validation.json'
node "$rl/preference/multi/label.ts" $positions $archive $labels $old $extra --cache "$training/encoded" --directml $py
& $py -B "$rl/fit_preferences.py" $priorCache "$training/head" --two-pair-repeats "$archive/repeat" --additional $positions $labels "$training/encoded"
node "$rl/preference/duel.ts" $positions "$training/head" $validation "$training/duel" --directml $py
& $py -B "$rl/preference/summarize.py" "$training/duel"
```

- [수순 복원](reinforcement/preference/multi/positions.ts)은 기존 보관본에 같은 전장과 두 행동이 있으면 해당 비교를 재사용한다. 새 비교는 경기당 한 번만 수순을 따라가며 행동 직전 전장과 정책 난수를 복원한다. 원본 로그 폴더를 추출 때와 같은 순서로 지정한다.
- [재대전](reinforcement/preference/multi/rollouts.ts)은 실제 수가 포함되면 그 결과를 재사용하고 다른 수를 실행한다. 두 후보가 모두 실제 수와 다르면 두 경로를 전부 실행한다. 최초 승점이 다를 때만 같은 조건에서 독립된 난수 두 쌍으로 재검증한다. 학습 방향은 재검증만으로 정한다.
- [수집기](reinforcement/preference/multi/label.ts)는 32경기 단위로 승패와 수순을 `$labels`에, 입력을 `$training/encoded`에 저장한다. `--smoke`는 첫 묶음만 처리한다. 중단된 경우 같은 경로와 같은 인자로 재실행하면 검사를 통과한 묶음을 건너뛴다. 두 폴더를 함께 보존한다.
- [합치기](reinforcement/preference/multigame.py)는 기존 학습·검증 국면을 유지하고 기존 학습 시드에서 새로 뽑은 비교만 더한다. 같은 경기의 비교가 합쳐서 N개이면 각 기본 가중치는 1/N이다. 입력 정규화와 전체 행동의 KL 손실에도 적용한다. 순위 손실에는 두 표가 일치하면 1, 한 표만 있으면 0.5, 우열이 없으면 0을 추가로 곱한다. 검증 가중치는 유지한다.
- `--additional`은 필터 없이 두 쌍 자료로 학습할 때만 쓴다. `report.json`의 `pairLabels`는 이전 자료, `multiple`은 추가 자료, `train`은 합친 결과다. `train.labelWeight`에는 경기별 가중치가 반영되어 있다. 선정 이유, 이후의 역전 여부, 경기 결과는 정책 입력에 넣지 않는다.

#### 자기 턴 구간별 순위 학습 비율 변경

기존 입력 캐시와 재대전 결과를 그대로 사용해 새 보정망을 학습한다. 아래 예시는 자기 턴 1~4회, 5~7회, 8회 이후에 순위 손실 가중치의 25%, 35%, 40%를 각각 배정한다.

```powershell
& $py -B "$rl/fit_preferences.py" $priorCache "$training/head-turns" --two-pair-repeats "$archive/repeat" --additional $positions $labels "$training/encoded" --turn-shares 25 35 40
```

- [구간별 가중치 계산](reinforcement/preference/examples.py)은 양쪽의 턴을 합산하는 전투 기록에서 1·2턴을 각자의 첫 턴으로 본다. 세 구간은 전투 기록상 1~8턴, 9~14턴, 15턴 이후다. 추출 색인의 `early`, `middle`, `late`는 전투 전체 턴 기준이므로 경계가 다르다.
- 경기별 기본 가중치와 재대전 표를 반영한 뒤 각 구간에 일정한 배율을 곱한다. 전체 순위 가중치 합과 구간 안의 상대 비중은 유지한다. 입력 정규화, KL 손실, 검증 자료는 바꾸지 않는다. 실제 손실 크기와 기울기는 각 판단의 예측 오차에 따라 달라진다.
- 옵션을 생략하면 기존 학습 방식을 유지한다. 지정할 때는 합이 100인 양수 세 개가 필요하며, 유효 비교가 없는 구간이 있으면 학습을 중단한다. `report.json`의 `turnShares`에서 각 구간의 원래 가중치 합, 조정 후 합, 배율과 유효 비교 수를 확인한다.

#### 재가공과 학습

```powershell
$cache = 'temp/preference-cache'
node "$rl/preference/dataset/encode.ts" $archive $cache
& $py -B "$rl/fit_preferences.py" $cache 'temp/preference-head' --two-pair-repeats "$archive/repeat"
& $py -B "$rl/fit_preferences.py" $cache 'temp/preference-attack' --kind attack-timing --tag cast
```

- [재가공](reinforcement/preference/dataset/encode.ts)은 입력을 만들기 전에 [수순을 복원](reinforcement/preference/dataset/position.ts)한다. 기존 정책 인코더가 상대의 비공개 카드와 덱 순서를 가린다. 분류와 결과는 모델 입력에 넣지 않는다. 원본 정책에서는 최초 입력과 점수의 해시도 대조한다.
- 다른 호환 정책의 입력을 만들려면 새 캐시 경로와 `--model <policy.json>`을 지정한다. 승패는 원래의 후속 정책에서 관측한 값으로 유지된다. 두 행동의 표현이 같아지면 해당 ID를 캐시 `complete.json`의 `collisions`에 남긴다. 학습에서는 해당 쌍의 순위 손실을 0으로 두고 검증에서는 기존 분모를 유지한다.
- [유형 필터](reinforcement/preference/filters.py)는 학습용 국면에만 적용한다. 검증용 국면은 선택과 관계없이 전체를 유지한다. 필터 후 순위 학습에 쓸 수 있는 국면이 없으면 학습을 중단한다. `report.json`에서 원본과 입력 충돌 수, 필터를 지정한 경우 선택 조건과 유효 표본 수를 볼 수 있다.

## DAE로 대전 전체의 행동 기여도 학습

[DAE](https://arxiv.org/pdf/2109.06093)의 식 9를 종료 보상만 있는 두 플레이어의 대전에 적용한다. 한 경기에서 각 플레이어가 실제로 선택한 행동의 기여도를 합산해 그 플레이어의 최종 결과와 비교한다. 정책은 고정하고 [행동 보정망](reinforcement/preference/head.py)만 새로 학습한다. 별도 승률 예측기, 학습용 반사실 대전이나 사람 플레이 기록은 필요하지 않다.

### 입력 준비와 실행

저장소 루트의 `datasets/` 전체는 Git 추적에서 제외한다. 자가 대전 원본은 `datasets/selfplay/`, DAE용 후보와 학습 입력은 `datasets/dae/`에 보관한다. 모델과 실험 결과는 별도 실행 폴더에 쓴다.

E12-C 6,144판의 입력을 이미 보관하고 있다면 아래 명령으로 재사용할 수 있다. `$py`는 DirectML 환경의 Python이다. 실행할 때마다 결과를 저장할 새 경로를 지정한다.

```powershell
$rl = 'scripts/ai-training/reinforcement'
$data = 'datasets/dae/e12-c-6144'
& $py -B "$rl/fit_dae.py" "$data/encoded" "$data/inputs" 'temp/dae-rerun/head'
```

처음 입력을 준비할 때는 [자가 대전 수집기](reinforcement/collectValue.ts)로 같은 정책과 온도에서 생성한 원본 폴더를 지정한다. 아래 예시는 원본과 그 확장분을 함께 읽는다. 확장분이 없으면 두 준비 명령에서 `$extra`를 생략한다.

```powershell
$rl = 'scripts/ai-training/reinforcement'
$value = 'datasets/selfplay/e12-c/base'
$extra = 'datasets/selfplay/e12-c/extra-2048'
$data = 'datasets/dae/new-run'
$dae = 'temp/dae-run'
& $py -B "$rl/prepare_dae.py" "$data/encoded" $value $extra --pilot
& $py -B "$rl/fit_dae.py" "$data/encoded" "$dae/pilot-inputs" "$dae/pilot-head" --pilot --epochs 1
& $py -B "$rl/prepare_dae.py" "$data/encoded" $value $extra
& $py -B "$rl/fit_dae.py" "$data/encoded" "$data/inputs" "$dae/head"
```

- [로그 재생](reinforcement/dae/replay.ts)은 원본 학습 대진을 기존 선호 학습과 같은 시드 기준으로 다시 분할한다. 같은 대진의 양쪽 시작 순서를 한 분할에 두며, 별도 검증·시험용으로 수집해 둔 대진은 가져오지 않는다. 멀리건과 강제 행동은 기록된 수순대로 진행하고 선택지가 여럿인 판단을 사용한다. 상대 턴에 선택한 행동도 실제 선택자에게 귀속한다. 일부 후보만 열거한 경우에는 수집 당시 열거된 후보와 확률을 그대로 복원한다.
- [입력 생성](reinforcement/prepare_dae.py)은 64판 단위로 인코더 출력을 저장한다. `--pilot`은 첫 묶음을 CPU와 GPU로 전수 대조한다. 본실행도 첫 묶음은 전수 대조하고 이후 모든 판단에서 저장 점수와 일치하는지 확인한다. 같은 출력 폴더로 재실행하면 검증한 묶음을 재사용한다. 데이터나 인코더가 바뀌면 새 폴더를 사용한다.
- [학습](reinforcement/fit_dae.py)은 학습 분할만으로 정규화 통계를 계산하고 [압축된 입력](reinforcement/dae/dataset.py)을 만든다. `encoded`의 원본 후보는 저장한 보정망의 행동 변화와 출력 오차를 확인할 때도 필요하다. 같은 자료로 다시 학습할 때는 입력 폴더를 재사용하고 모델 폴더만 새로 지정한다. 예비 입력과 본학습 입력은 별도로 보관한다. 예비 자료에 학습 또는 검증 대진이 없으면 본실행으로 넘어간다.

### 손실과 결과 해석

각 판단에서 실제 선택한 수의 보정 점수와 수집 당시 확률로 계산한 후보 평균의 차이를 기여도로 사용한다. [경기별 손실](reinforcement/dae/fit.py)은 좌석별 기여도 합과 승리 +1, 무승부 0, 패배 −1 사이 제곱 오차의 양쪽 평균이다. 게임 길이로 나누지 않는다. 수집 당시의 선택 확률은 학습 중에도 고정한다.

- 기본값은 경기 단위 `--batch 32`, `--epochs 5`다. 매 에포크에 `epoch-N.json`을 남긴다. 초기 보정값이 0인 0에포크까지 포함해 내부 검증 오차가 가장 낮은 보정망을 `head.json`으로 저장한다. 동률이면 더 이른 모델을 고른다. `bestEpoch`가 0이면 기존 정책을 유지한 결과다.
- `report.json`의 `history`에서 선후공별 오차, 예측과 결과의 곱의 평균(`alignment`), 예측 제곱의 평균(`energy`)을 확인한다. `audit`은 [내보낸 보정망](reinforcement/dae/diagnostics.py)을 모든 검증 후보에 다시 적용한 결과다. `changed`와 `typeChanges`는 기존 정책의 최고점 행동 및 행동 종류가 달라진 횟수다. `kl`은 수집 온도에서 원래 분포와 보정한 분포의 평균 KL 발산이다.
- 실험용 추론은 [기존 정책 로더](reinforcement/preference/policy.ts)의 `preferencePolicy`에 원본 정책과 보정망 경로를 전달한다. 실제 승률은 학습과 분리한 대진에서 확인한다. 게임 설정이나 브라우저 번들은 자동으로 변경되지 않는다.

### DAE로 재대전할 행동 선별하기

E16 균등 추출 표본에서 **어떤 판단을 재대전하면 기존 정책의 실수를 많이 찾을 수 있는지** 비교한다. 이미 끝난 재대전 기록을 사용한다. 새 대전, 추가 학습, 게임 정책 변경은 없다. Node.js 24와 [균등 추출용 Python 환경](requirements-selection.txt)이 필요하다.

```powershell
$rl = 'scripts/ai-training/reinforcement'
$pool = 'datasets/reinforcement/positions/e16-uniform-faa3d43'
$labels = 'datasets/reinforcement/labels/e16-uniform-faa3d43'
$base = 'datasets/selfplay/e12-c/base/policy.json'
$heads = 'temp/e14-24064-e4adb5a'
$work = 'temp/dae-screen'
New-Item -ItemType Directory -Path $work
node "$rl/dae/screen.ts" $pool $base "$work/scores.json" 'temp/e14-dae/head' "$heads/B" "$heads/C" "$heads/D"
python -B "$rl/screen_dae.py" select "$work/scores.json" "$work/plan.json" datasets/dae/e12-c-6144/inputs datasets/dae/e12-c-24064/inputs --budget 120
python -B "$rl/screen_dae.py" audit "$work/scores.json" "$work/plan.json" $pool $labels "$work/report.json"
```

1. [후보 채점](reinforcement/dae/screen.ts)은 원본 수순으로 선택 직전의 모든 후보를 복원한다. E12-C가 두 후보 밖의 수를 고르면 제외한다. 비교 방향을 E12-C가 선택한 수에서 대안으로 맞춘다. 같은 국면에서는 기여도의 공통 평균이 상쇄되므로 대안의 보정 점수에서 기존 수의 보정 점수만 뺀다. A·B는 기본 DAE, C·D는 시작 유불리를 뺀 DAE다. A·C는 4,926판, B·D는 19,244판을 학습한 실험의 1에포크를 사용한다.
2. [선별](reinforcement/dae/screening.py)은 DAE 훈련·검증 시드와의 중복을 검사한다. 덱 유형·초중후반·선후공 조합별 공통 정원을 `plan.json`에 고정한다. 같은 정원 안에서 무작위, E12-C의 두 후보 점수 차이가 작은 순, A의 기여도 차이가 큰 순, 네 모델 중 대안을 지지하는 수가 많은 순으로 각각 뽑는다. 지지 수가 같으면 네 모델의 평균 순위, 그다음 국면 ID로 결정한다. 결과 파일 없이 실행할 수 있다.
3. [검증](reinforcement/screen_dae.py)은 선별 목록을 다시 확인한 뒤에만 저장된 결과를 읽는다. 처음 두 쌍과 추가 두 쌍에서 모두 대안이 앞선 국면을 `alternative`로 센다. 반대는 `current`, 우세 방향이 바뀌면 `reversed`, 동점이나 추가 검증 생략은 `inconclusive`다. `per100Pairs`는 실제 재대전 100쌍당 교정 후보 수다. `random.interval`은 같은 정원에서 무작위 비복원 추출을 반복할 때 예상되는 후보 수의 중앙 95% 범위다.

모든 출력은 새 파일에 쓴다. 검증 시 정원을 다시 최적화하지 않는다. 국면 폴더의 `manifest.json`과 `methods.tar.gz` 안의 `paired.mjs`로 결과의 출처를 확인한다. 압축본의 코드는 실행하지 않는다. 이 표본은 기존 모방 학습 기록 중 여러 정책의 선택이 갈린 국면으로 한정된다. 교정 후보 수만으로 미학습 대진의 승률 개선이나 특정 행동의 인과 효과를 확정할 수 없다.

### 상대 응수와 다음 내 턴 상태 예측

[E12 정책의 예측 학습](reinforcement/fit_future.py)은 자가 대전에서 실제로 선택한 수만 따라간다. [원본 수순 복원기](reinforcement/preference/extraction/source.ts)와 SQLite의 E13 비교 결과를 사용한다. 추출과 학습은 모두 오프라인에서 진행하며 새 대전을 만들지 않는다.

원본을 [카탈로그에 등록](#sqlite-대전-검색)한 뒤 저장소 루트에서 실행한다. `$py`는 위의 DirectML 환경이다. 실행마다 새 출력 경로를 지정한다.

```powershell
$rl = 'scripts/ai-training/reinforcement'
$source = 'datasets/selfplay/e12-c'
$data = 'datasets/future/pilot'
node "$rl/future/collect.ts" $data "$source/base" "$source/extra-2048" --pairs 16
& $py -B "$rl/fit_future.py" $data 'temp/future-probe' --probe-epochs 1
```

- [추출기](reinforcement/future/collect.ts)의 `--pairs`는 폴더마다 가져올 대진 시드 수다. 두 폴더에서 16개씩 선후공을 모두 수집하면 64판이다. 기존 SQLite 분할과 최종 전장 해시를 대조한다. 기본 DB는 `datasets/catalog.sqlite`이며 `--db`로 바꿀 수 있다. 시드 중복, 다른 정책, 다른 수집 온도를 거부한다.
- `--pairs`를 빼면 각 폴더의 전체 학습 풀을 읽는다. 전체 수집본을 사용할 때는 위 두 원본 뒤에 `weekly-20261225`의 개별 수집 디렉토리를 인자로 추가한다. 확장본에서 이미 등록된 앞부분은 다시 읽지 않는다. 입력과 정답은 선후공이 같은 블록에 있는 압축 파일로 저장한다. [로더](reinforcement/future/dataset.py)는 블록 단위로 무결성을 확인하고 학습과 검증을 분리한다.
- [정답 생성기](reinforcement/future/targets.ts)는 실제 전투에서 나에게 공개된 시점별 정보로 변화를 계산한다. 상대의 첫 일반 행동과 그 턴의 영웅 공격·하수인 공격·주문 사용 여부를 기록한다. 소환 배치와 효과 선택 때문에 넘어간 선택권은 상대의 첫 일반 행동으로 세지 않는다.
- 내 다음 턴에 시작 효과와 대기 중인 선택이 끝난 뒤, 첫 일반 행동 직전까지 양측 생명력·전장·패·덱·유폐·무덤·프로젝트·탈진 피해와 개별 하수인의 변화를 측정한다. 그 전에 대전이 끝나면 보조 정답에는 종료 결과만 남긴다. 상대의 비공개 패와 이후 결과는 행동 입력으로 쓰지 않는다.
- 기본값은 E12-C를 고정하고 예측 출력만 1에포크 학습한다. `report.json`의 `probe` 검증 결과에서 `firstCorrect`는 턴별로 가중한 상대 첫 행동 적중률이다. `eventMSE`는 응수 사건의 확률 오차, `stateMSE`와 `unitMSE`는 부호를 보존한 로그 변환 후 수치 오차다. `changed`는 저장된 원점수와 1순위가 달라진 판단 수로, 동점 부근의 반올림도 포함한다. 이 지표들로 실전 승률을 추정하지 않는다.

같은 초기 모델과 입력으로 행동 비교만 사용하는 대조군과 보조 학습을 켠 실험군을 비교한다.

```powershell
& $py -B "$rl/fit_future.py" $data 'temp/future-control' --epochs 1 --reply-weight 0 --state-weight 0
& $py -B "$rl/fit_future.py" $data 'temp/future-both' --epochs 1
```

- [미세 조정](reinforcement/future/train.py)은 고정 정책 진단을 마친 뒤 `--epochs` 횟수만큼 두 번째 객체 어텐션, 영역 풀링, 행동 채점층을 갱신한다. 첫 어텐션과 카드·상태 사전은 유지한다. `--rate`는 정책 학습률, `--probe-rate`는 예측 출력 학습률이다. GPU 메모리가 부족하면 `--micro-batch`를 줄인다.
- [손실](reinforcement/future/loss.py)은 기존 정책 분포와의 KL, E13 비교, 응수, 다음 상태로 나뉜다. 각각 `--kl-weight`, `--pair-weight`, `--reply-weight`, `--state-weight`로 조정한다. 한 턴의 여러 판단은 그 개수로 가중치를 나눈다. 후보 절단이 있는 판단은 저장된 후보 범위에서 처리해 `truncated`로 집계한다.
- 훈련용 비교는 최초 결과를 뺀 재대전의 평균 승점 차를 쓴다. 검증의 비교는 별도 시드의 최초 비교만 사용한다. `pairs`가 0인 검증 묶음의 `pairLoss`는 비어 있다. `tune` 단계의 `epoch-N.json`은 다시 불러와 CPU 출력과 대조한 기존 형식의 정책 파일이다. 예측 출력은 포함하지 않고, 인게임 모델도 자동 교체하지 않는다.

### 같은 기준으로 DAE 자료 규모와 시작 유불리 보정 비교

큰 수집본은 여러 묶음으로 [인코딩](reinforcement/prepare_dae.py)한 뒤 [통합](reinforcement/combine_dae.py)한다. 묶음별 `encoded` 폴더를 순서대로 지정한다. 통합 도구는 정책·카탈로그·온도·인코더와 개별 블록의 해시를 확인하고 중복 일정이나 시드를 거부한다. 같은 볼륨에서는 후보 파일을 하드 링크로 공유하므로 `block-*.npz`의 내용은 수정하지 않는다. 다른 볼륨에서는 복사한다. 각 묶음의 정규화 전 벡터에서 전체 훈련분의 통계를 다시 구해 새 `inputs`를 작성한다.

```powershell
$rl = 'scripts/ai-training/reinforcement'
$reference = 'datasets/dae/e12-c-6144/encoded'
$data = 'datasets/dae/e12-c-24064'
$db = 'datasets/catalog.sqlite'
$run = 'temp/dae-comparison'
$folders = @(Get-ChildItem -Directory datasets/selfplay/e12-c/weekly-20261225 | Sort-Object Name)
$parts = @()
for ($i=0; $i -lt 5; $i++) {
    $start = 7 * $i
    $group = @($folders[$start..($start+6)].FullName)
    $parts += "$run/shard-$i"
    & $py -B "$rl/prepare_dae.py" "$run/shard-$i" @group
    if ($LASTEXITCODE) { throw "Encoding failed for shard $i" }
}
& $py -B "$rl/combine_dae.py" $data $reference @parts
& $py -B scripts/ai-training/catalog/link_dae.py $data --db $db
```

예시의 기존 6,144판과 신규 17,920판에 해당하는 원본은 먼저 [DB에 등록](#sqlite-대전-검색)하고 기존 DAE 입력도 연결해 둔다. 기존 묶음만 다시 학습하려면 `$data`를 `datasets/dae/e12-c-6144`로 바꾼다. 통합 결과가 있으면 준비 단계는 생략한다.

```powershell
& $py -B "$rl/fit_dae.py" "$data/encoded" "$data/inputs" "$run/raw" --catalog $db --reference $reference --seed 62031
& $py -B "$rl/fit_dae.py" "$data/encoded" "$data/inputs" "$run/residual" --catalog $db --reference $reference --seed 62031 --residual
```

- `--reference`는 현재 입력에 전부 포함된 기준 자료의 `encoded` 경로다. `--catalog`와 함께 지정한다. 두 실험 모두 기준 자료의 검증 경기만 후보 선택에 사용한다. `--selection`으로 일부 시드만 선택하는 모드와는 분리된다.
- [시작 조건 추정](reinforcement/dae/opening.py)은 선후공과 양쪽 덱 계열 차이로 최종 보상 기댓값을 추정하고 −1~1로 제한한다. `--residual`을 주면 훈련 시드 전체를 다섯 그룹으로 나누고 각 그룹의 보상에서 나머지 네 그룹으로 추정한 값을 뺀다. 짝을 이룬 두 판은 같은 그룹에 속한다. 덱 정보는 이 계산에만 쓰고 정책에 전달하지 않는다.
- `validation.common.delta`는 기준 자료의 훈련분으로 추정한 시작 유불리에 행동 기여도를 더했을 때의 평균 제곱 오차 변화다. 가장 작은 에포크를 택하며 음수여야 0에포크를 이긴다. `validation.loss`는 원래 승패 보상 기준의 오차다. `step-*.json`은 기준 자료와 같은 업데이트 횟수에서 비교하는 진단용 저장본이다.
- 비교할 모델과 에포크를 확정한 뒤 [최종 확인](reinforcement/score_dae.py)에 `--confirmation`을 지정한다. 확장분의 검증 경기만 평가하고 양쪽 카드 구성이 모두 훈련에 없었던 대진도 따로 집계한다. 같은 시드의 두 경기를 함께 복원 추출해 95% 구간을 계산한다. 옵션을 빼면 기준 검증분만 확인한다.

```powershell
& $py -B "$rl/score_dae.py" "$data/encoded" "$data/inputs" "$run/residual/head.json" "$run/confirmation.json" --catalog $db --reference $reference --confirmation
```

## 그룹 상대 보상

```powershell
npm.cmd run ai:rl -- $root 1 --strategy group-relative --model $model --directml $py --pairs 16 --batch 16 --replay full
npm.cmd run ai:rl -- $root 2 --directml $py --batch 16 --replay full
```

PowerShell에서 `--` 뒤의 옵션이 그대로 전달되도록 `npm.cmd`를 사용한다. 각 명령은 한 세대를 실행한다. 이전 세대의 안정성 검사를 통과한 뒤 다음 번호로 이어간다. 첫 세대는 루트에, 다음 세대는 그 아래 `generation-2`, `generation-3` 등에 저장한다. 이미 있는 출력 디렉토리는 덮어쓰지 않는다.

- 한 대진의 선공과 후공을 분리하고 각각 4판씩 진행한다. 16대진이면 128판이다. 덱과 영웅, 시작 패, 전투 시드, 상대 정책을 그룹 안에서 고정하고 행동 선택 시드만 바꾼다. 행동이 달라지면 이후 난수 소비도 달라질 수 있다.
- 각 경기에서 자기 좌석의 승리 +1, 무승부 0, 패배 −1에 대해 나머지 세 경기의 평균을 뺀다. 자기 대전은 양쪽 좌석의 부호가 반대다. 같은 좌석에서 학습 대상이 된 모든 판단에 같은 값을 준다. 결정이 많은 경기의 기여가 크다.
- 동일 결과만 나온 그룹은 상대 보상이 0이고 기준 정책과의 KL 항은 남는다. 세대 전체에 상대 보상 신호가 없으면 갱신을 중단한다. 대진을 늘리거나 탐색 온도를 다시 정해 새 실험으로 시작한다.
- 이 방식은 leave-one-out 보상과 PPO의 확률비 제한을 결합한다. 별도 승패 예측기(Critic)는 사용하지 않는다. 빔은 대전 상대 중 하나로 참여하며 행동 정답을 제공하지 않는다.

## Critic을 쓰는 PPO

새 승률 예측기는 [value.py](reinforcement/value.py)의 `MODEL.hidden`에 지정된 은닉층을 사용한다. E11-D의 입력은 512차원이고, 은닉층은 128개와 64개의 ReLU 노드로 구성된다. 출력 하나에 시그모이드를 적용하면 승리 확률이 된다. 학습은 승리 1, 무승부 0.5, 패배 0을 목표로 경기별 총 가중치를 1로 맞춘 이진 교차 엔트로피를 사용한다. 기존 체크포인트를 읽거나 이어서 학습할 때는 파일에 저장된 층 구성을 유지한다.

기준 모델, 온도, 검증된 Critic 체크포인트가 일치해야 한다. 아래는 기존 E9 자료를 이용하는 예다. E11-D에는 해당 모델로 따로 준비한 Critic이 필요하다.

```powershell
$ppo = 'temp/rl-ppo'
$base = 'datasets/reinforcement/e9-46b9165-ppo-01/policy.json'
$critic = 'datasets/reinforcement/e9-46b9165-value-512/standard'
npm.cmd run ai:rl -- $ppo 1 --strategy ppo --model $base --train $critic --directml $py --pairs 16 --temperature 0.5
npm.cmd run ai:rl -- $ppo 2 --train $critic --directml $py
```

PPO는 매 세대 `--train`으로 Critic 디렉토리를 지정한다. `--gae-lambda`의 초기값은 0.95다. 새 실험은 Critic을 고정한다. `--refit`은 `games.jsonl`과 첫 갱신 폴더 `update-01`을 쓰는 기존 PPO 실험에서만 지원한다. 기존 `ai:ppo:generation`과 파일 기반 [ppo.py](reinforcement/ppo.py)도 유지한다.

### 같은 조건에서 비교하기

같은 모델과 `--temperature`, `--pairs`, `--decks`, 제외 시드로 출발하면 첫 세대에 동일 대진을 사용한다. 그룹의 첫 번째 표본이 PPO와 같은 행동 선택 시드를 쓴다. PPO는 16대진이면 32판이다. 총 경기 수를 128판으로 맞추려면 PPO는 64대진을 사용한다. 대진 수를 맞춘 비교와 연산량을 맞춘 비교를 구분한다.

## 덱 다양화와 실행 옵션

```powershell
npm.cmd run ai:rl -- temp/rl-varied 1 --strategy group-relative --model $model --directml $py --decks varied --pairs 16 --replay full
```

| 첫 세대에서 고정하는 옵션 | 의미 |
|---|---|
| `--strategy` | `ppo` 또는 `group-relative` |
| `--decks` | 기본 `original`은 원본 구성, `varied`는 기존 제한 풀, `coverage`는 전체 상대 계열과 편성 가능한 카드 사용 |
| `--pairs` | 선후공 교차 전의 대진 수. 1~64, 기본 16 |
| `--temperature` | 학습 행동 선택 온도. 양수, 기본 0.5 |
| `--exclude` | 기존 모드는 정수 시드 배열, `coverage`는 `seeds`·`compositions` 배열과 선택 항목 `runSeed`가 있는 JSON 파일 |

`coverage`에서는 [추가 대전 수집](diversity/coverage.ts)의 원본 20%, 영웅 교체 10%, 카드 교체 1~4장 35%, 5~7장 25%, 8~10장 10%를 선후공 쌍 단위로 반올림한다. 수집기가 생성한 제외 목록을 첫 세대에 `--decks coverage --exclude "$value/reserved.json"`으로 지정한다. `runSeed`는 덱 구성과 대전·행동 추첨을 바꾸며 옵티마이저 초기값과 업데이트 순서에는 영향을 주지 않는다.

[varied 덱 생성 규칙](reinforcement/strategies/decks.ts)은 대진을 원본 30%, 영웅만 교체 15%, 1~4장 30%, 5~7장 15%, 8~10장 10%로 나눈다. 대진 수에 따라 반올림하고 양쪽에 같은 구간을 적용한다. 변형 덱은 같은 세력의 플레이 가능한 영웅을 뽑는다. 영웅만 교체하는 경우 기존 영웅을 제외하고 지옥불 전용 NPC 영웅은 그대로 둔다. 일반 영웅을 사용하는 지옥불 덱은 변경할 수 있다.

카드 교체 시 같은 종류와 비용 차이 1 이하의 선호를 각각 70% 확률로 적용한다. 선호 조건을 충족하는 후보가 없으면 합법 카드 중에서 뽑는다. 미학습 덱 전용 카드와 예약한 구성은 제외한다. 난이도는 지옥불로 유지하고 부모 덱의 전략을 계승한다. 두 가지 구성의 비교에는 별도로 보관한 동일 시험 대진과 시드를 사용한다.

| 매 세대 지정할 수 있는 옵션 | 의미 |
|---|---|
| `--directml` | GPU용 Python 실행 파일. 메모리 직접 학습에 필수 |
| `--batch` | GPU 추론 한 묶음의 판단 수. 1~64, 기본 16. 그룹 크기와 별개 |
| `--replay` | 전투 재생 검증. `off`(학습 기본값), `full` 또는 1~100 정수 비율 |
| `--learning-rate` | 처음에는 0.00003, 이어갈 때는 직전 값. 변경해도 Adam 상태 유지 |
| `--reference-weight` | 초기 정책과의 KL 페널티 계수. 처음에는 0.02, 이어갈 때는 직전 값. 0으로 끄더라도 직전 정책 대비 KL 및 클리핑 안전 검사는 유지 |
| `--epochs` | 수집한 판단의 반복 학습 횟수. 처음에는 1, 이후 직전 값 |

## 결과와 검증

`ai:compare --policies`에 `--analyze baseline,candidate`를 추가하면 대전이 끝난 뒤 선택한 두 정책의 수순을 비교한다. 이름은 리그에 등록한 정책명으로 지정한다. 기존 기록도 [대전 분석 도구](../ai-analysis/README.md)로 다시 분석할 수 있다.

- `schedule.json`에 모델·카탈로그와 대진이 들어 있다. `matches.jsonl`에는 행동과 판단이 담기며 GPU 인코더 출력은 메모리에서만 전달된다.
- `update/actor.json`은 새 정책, `update/adam.npz`는 옵티마이저 상태다. 인코더와 정규화는 고정하고 행동 점수 계산층을 갱신한다.
- `update/actor-report.json`에서 `stable`, `after.kl`, `after.clipped`를 본다. 그룹 방식은 `groups`, `unanimousGroups`, `signalDecisions`도 확인한다. 안정성 통과가 승률 향상을 의미하지는 않는다.
- 아래 재검사는 해당 디렉토리에서 **경기를 생성한 정책**과 전투 기록을 대조한다. 학습 때 없던 상태 경로는 인코더 가중치가 없어 제외하고 이름을 `replay-audit.json`의 `unknown`에 남긴다. 원본 모델과 전투 데이터가 바뀌면 재생이 실패할 수 있다.

```powershell
node "$rl/audit.ts" $root
node "$rl/audit.ts" "$root/generation-2"
node --test tests/ai/rl-strategies.test.mjs tests/ai/ppo-calibration.test.mjs tests/ai/ppo-inference.test.mjs
& $py -B -m unittest discover -s scripts/ai-training -p 'test_*.py'
```

## 턴 단위 비교 학습

같은 시작 조건으로 여러 판 진행한 `group-relative`의 대전 기록을 사용한다. 미리 저장한 승패는 정답으로 쓰지 않는다. 기존 경기의 특정 턴을 복원한 뒤 새로 비교한 경로만 학습한다. 원본 기록과 같은 게임 데이터가 필요하다.

예시는 원본 덱으로 16대진씩 4세대를 수집한 `$root`와 위에서 지정한 `$model`, `$py`, `$rl`을 사용한다.

```powershell
$turns = 'temp/rl-turns'
npm.cmd run ai:turns -- $root $model $turns --directml $py --positions 128 --generations 4 --batch 16
node "$rl/turns/encode.ts" $turns
& $py -B "$rl/train_turns.py" $turns --rate 0.00002 --epochs 1
```

1. [국면 추출](reinforcement/turns/positions.ts)에서 대진과 선후공별 첫 경기만 사용한다. 승패와 무관하게 각 경기에서 최대 한 국면을 추출한다. 최대 마나 1~3, 4~7, 8 이상을 1대2대1 비율로 시도하고 해당 구간이 없으면 다른 턴을 사용한다. 중후반에는 후보 4개 이상인 국면을 우선한다. 16대진 4세대라면 최대 128개다.
2. [후보와 숨은 정보](reinforcement/turns/branches.ts)에서 턴 종료를 포함해 최대 4개 첫 수를 선택한다. 다른 출처부터 채우고 자리가 남으면 다른 대상과 배치도 허용한다. 두 조건에서 남은 덱 순서를 따로 섞고, 상대가 일반 드로우로 얻은 원본 카드 중 변경·공개되지 않은 카드만 덱과 교환 대상으로 삼는다. 초기 패와 비공개 전장 하수인은 보존한다. 이는 이전 행동에서 상대 패의 확률을 추론하는 모델은 아니다.
3. [대전 수집](reinforcement/turns/simulate.ts)은 같은 국면의 모든 후보에 동일한 두 조건을 적용한다. 첫 수 이후 양쪽 모두 고정 모델의 최고점 행동을 선택한다. 상대에게 넘어간 선택도 해당 주체가 처리한다. 두 조건 모두 같은 턴 종료 상태로 이어진 경로는 하나만 보존한다. 같은 명령으로 재실행하면 입력이 일치할 때 완료된 국면을 건너뛴다.
4. [재생과 인코딩](reinforcement/turns/encode.ts)은 저장한 행동을 재생해 턴 경계와 종료 상태를 대조한다. 비교한 턴의 본인 판단만 저장하며 강제 행동과 상대 선택, 다음 턴부터의 수순은 학습에서 뺀다.
5. [학습 전략](reinforcement/strategies/turn_relative.py)은 경로별로 두 결과를 평균한 후 다른 경로 평균과의 차이를 계산한다. 첫 수는 의도적으로 고른 대안이다. 따라서 실제 표집 확률을 추정하는 대신 초기 모델에 대한 행동 로그 확률 변화의 턴 평균을 사용한다. 두 조건과 각 경로를 같은 비중으로 반영하고 KL 항과 확률비 제한을 적용한다.

학습 결과는 `$turns/update/actor-report.json`과 `actor.json`에서 확인한다. `stable`이 거짓이면 평가 대상으로 채택하지 않는다. 같은 검증 자료로 다른 설정을 시험할 때는 `--output`으로 새 저장 경로를 지정한다. 매번 동일한 초기 모델에서 시작한다. 이 명령은 자체적으로 다음 세대를 생성하거나 인게임 모델을 교체하지 않는다.

## 구현 위치

- [대진과 난수](reinforcement/strategies/schedule.ts), [세대 설정과 복원](reinforcement/planGeneration.ts), [전투 병렬 처리](reinforcement/batchedGames.ts)
- [전략 선택](reinforcement/strategies/__init__.py), [기존 GAE](reinforcement/strategies/gae.py), [그룹 상대 보상](reinforcement/strategies/group_relative.py)
- [공용 학습과 저장](reinforcement/training/trainer.py), [확률비 제한 및 KL](reinforcement/training/clipped.py)
