# AI 학습 실행 안내

모든 명령은 저장소 루트의 PowerShell에서 실행한다. 이 디렉토리는 오프라인 실험용이다. 학습 결과는 지정한 폴더에 저장하며 인게임 모델은 자동으로 교체하지 않는다.

## 준비

- Node.js 24와 프로젝트 의존성(`npm ci`)을 사용한다.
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
$value = 'temp/value-coverage'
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
$extra = 'temp/value-coverage-extra'
node scripts/ai-training/reinforcement/collectValue.ts $extra $model "$value/reserved.json" --directml $py --games 4096 --train-only
& $py -B scripts/ai-training/reinforcement/cached_value.py $value 'temp/critic-coverage-8192' --extra $extra
```

## 기존 자가 대전에서 1·2순위 행동 비교

[오프라인 학습기](reinforcement/fit_pairs.py)는 위 `collectValue.ts`로 완성한 세 분할을 사용한다. 저장된 수순을 재생하고 원래 정책을 고정한다. 새 대전을 만들거나 실전 정책을 교체하지 않는다.

```powershell
$value = 'temp/e12-c-rl/value'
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
