# 여러 정책을 섞어 행동 비교 자료 만들기

게임 저장소 루트에서 Node.js 24로 실행한다. 이 명령은 대전 기록과 학습용 행동 비교 자료를 생성한다. 모델 학습, 게임 AI 교체, Drive 업로드는 별도로 관리한다. [학습 명령 목록](../../README.md)

## 모델 준비

[pool.json](pool.json)의 경로는 게임 저장소 루트 기준이다. 예시 설정은 E12-C 사전학습 1에포크와 E23·E24 각각의 656회 갱신본을 사용한다. 모델 파일은 비공개 저장소와 연구 보관본에서 준비하고 Git에는 올리지 않는다.

| 이름 | 원본 대전 좌석 비중 | 준비물 또는 설정 |
|---|---:|---|
| E12-C | 25% | `temp/e12-c-7600/models/policy-jixxwrkj/first.json` |
| E23 | 20% | `temp/e23-a-28eb6d8/final-656/` 아래의 `policy.json`, `head.json` |
| E24 | 20% | `temp/e24-a-28eb6d8/final-656/` 아래의 두 파일 |
| beam | 20% | 지옥불 기본 빔 |
| attack, trade, resource | 각 5% | 영웅 피해, 적 전장, 자원 평가에 각각 배율을 적용한 지옥불 빔 |

다른 조합은 설정을 복사하여 `--pool <파일>`로 지정한다. `players`의 각 항목에 고유한 `id`와 양의 정수 `weight`를 지정한다. 신경망에는 `policy`와 필요한 경우 `head`를 지정한다. 보정망에 기록된 본체 해시가 다르면 중단한다. 빔에는 `beam`으로 [공용 평가 가중치](../../../../src/constants/battle/ai.ts)의 배율을 지정한다. 빈 객체는 기본 빔이다. 신경망 선택 온도는 `temperature`로 정하며 기본값은 0.5다. `teacher`는 보정망이 없는 기준 정책의 이름이다. 비교 후보 전체는 이 정책으로 인코딩한다.

## 짧은 검증

아래 예시는 클라우드 Linux 셸 기준이다. **Windows PowerShell에서는 `npm` 대신 `npm.cmd`를 쓴다.** 일부 `npm.ps1`은 구분자 `--`를 누락해 수집 옵션이 npm에 전달된다. 두 환경 모두 `npm run ai:league --` 부분을 `node scripts/ai-training/reinforcement/league/cli.ts`로 대체할 수 있다. `--smoke`는 제외 목록 없이도 실행할 수 있는 시험용이다. 이 경로의 결과를 본학습에 합치지 않는다.

```sh
npm run ai:league -- plan temp/league-smoke --smoke --seed 62031
npm run ai:league -- collect temp/league-smoke --smoke --seed 62031 --workers 2
npm run ai:league -- verify temp/league-smoke --smoke --seed 62031 --workers 1
```

- `plan`은 모델·제외 목록·대진 생성을 점검하고 실행 해시를 출력한다. 대전과 파일 기록은 생략한다.
- `collect`는 새 경로에서 수집한다. 중단 시 같은 명령에 `--resume`을 붙인다. 원본 대전과 행동 비교마다 작업 기록의 요청 해시와 결과 해시를 확인한다. 코드·모델·데이터 버전과 실행 옵션은 유지하고 작업자 수만 바꿔 재개할 수 있다.
- `verify`는 저장된 작업 기록에 의존하지 않고 같은 입력으로 전체 대전과 분기를 다시 계산해 보관 파일과 대조한다. 수집과 비슷한 시간이 걸리므로 짧은 검증에 적합하다.
- 한 번에 짝수 2~1,024판, 작업자 1~8개를 지원한다. 기본은 1,024판과 작업자 1개이며 시험용은 기본 20판이다. 적은 판수로 비교 가능한 국면이 없으면 판수를 늘린다. 다른 경로에서 같은 시드와 제외 목록으로 `--fixed`를 붙여 실행하면 재대전에서 원본의 모델 조합을 유지하는 대조군을 만들 수 있다.

## 클라우드 B의 수집 이력 인계

현재 B가 쓰는 폴더는 읽기 전용으로 취급한다. 기존 수집이 끝난 뒤 새 저장소에서 인계한다. 마지막 배치의 `exclusions.json`은 그 배치를 시작하기 전의 목록이라 마지막 배치를 포함하지 않는다.

```sh
npm run ai:league -- reserve temp/league-reserved.json --history /workspace/e19-b-continuation
npm run ai:league -- plan temp/league-001 --seed 62041 --exclude temp/league-reserved.json
npm run ai:league -- collect temp/league-001 --seed 62041 --exclude temp/league-reserved.json --games 1024 --workers 4
npm run ai:league -- collect temp/league-002 --seed 62042 --exclude temp/league-001/archive/reserved.json --games 1024 --workers 4
```

`reserve`는 `inputs/base-exclusions.json`과 `e19-b-continuation-index.json`을 읽는다. 완료된 각 묶음의 업로드 영수증, `original/reserved.json`, `comparisons/selection.json`을 대조하고 시드·구성·국면과 누적 구간별 선택 수를 새 파일로 쓴다. 진행 중에는 `reserve`에도 `--smoke`를 붙인다. 이렇게 만든 제외 목록은 시험용으로 표시된다. 별도 제외 목록은 `seedHashes`, `compositionHashes`, `caseIds` 배열을 갖춰야 한다. 시드의 10진 문자열과 정렬한 카드 ID를 슬래시로 이은 구성 문자열은 각각 SHA-256으로 저장한다. 국면 키는 `seed/matchId/step`이다.

각 묶음은 직전 묶음의 누적 제외 목록을 사용한다. 같은 목록으로 동시에 만든 두 실험군은 비교에만 사용하고 그대로 합치지 않는다. E21의 주 대진 및 기존 진단 대진을 포함한 검증·시험 예약 목록을 유지한다. 사용자가 준비한 다른 목록은 해당 예약분이 포함됐는지 먼저 확인한다.

## 비교와 라벨

1. 16개 덱 계열을 순환하고 같은 계열의 부모 덱도 순환한다. 1~4장, 5~7장, 8~10장 교체를 비슷한 수로 배정한다. 영웅은 기존 덱 다양화 규칙을 사용한다. 시드마다 두 덱에 정책을 배정한 뒤 선후공을 바꿔 2판을 진행한다. 정수 배정의 나머지는 소수 부분이 큰 정책부터 채운다.
2. 기존 분할에서 훈련용으로 선택한 경기만 사용한다. 승패를 참조하지 않고 한 시드에서 최대 한 국면을 고른다. 덱 계열 16개, 전투 로그의 1~4턴·5~10턴·11턴 이후, 선후공을 조합한 96개 구간을 맞춘다. 비교 목표는 대진 시드 수의 75%다. 누적 수가 적은 구간부터 채우고 후보가 모자라면 다음 구간에 배정한다.
3. 시드와 구간별로 원래 행동을 한 정책을 제외한 제안자 하나를 가중 추첨한다. 대안을 찾은 모든 판단에 독립적인 무작위 우선순위를 부여해 하나를 남긴다. 신경망은 해당 행동을 낸 정책에서 확률 1% 이상인 수를 쓰고 빔은 실제로 선택한 수를 쓴다. 후보가 잘렸거나 강제 행동만 있거나 상대 턴에 하는 선택은 제외한다. 제안 과정은 원래 경기의 난수를 소비하지 않는다. 같은 수를 고르면 비교에서 빠지므로 제안자 비율은 좌석 비율과 달라질 수 있다.
4. 최초 비교는 원래 경기의 실제 수순과 같은 국면에서 대안으로 시작한 수순을 비교한다. 두 경우 모두 원래 모델 조합이 이어서 둔다. 첫 8개 국면은 원래 행동부터 정책을 재실행해 이후 수순·결과·턴 수가 같은지도 검사한다. 승점이 갈린 경우에만 독립 난수 두 쌍으로 다시 비교한다. 매 쌍은 두 경로에 동일한 모델 배치와 전투·행동 선택 난수 시작값을 적용한다. 쌍마다 모델 조합을 다시 뽑고 가능한 한 이전 조합을 피한다.
5. 최초 승점 차는 재대전 여부를 정할 때만 쓴다. 두 재대전에서 대안의 승점이 높으면 +1, 낮으면 −1, 같으면 0으로 세고 평균을 낸다. 부호가 선호 방향이고 절댓값이 학습 가중치다. 결과가 엇갈리거나 두 번 다 동점이면 0이다. 원본 정책의 확률과 학습 기준 정책의 점수는 구분한다.

## SQLite 등록

본수집 경로가 `datasets/league/` 아래면 수집 완료 후 자동으로 `datasets/catalog.sqlite`에 등록한다. `--skip-catalog`로 건너뛰거나 `--db`로 다른 DB를 지정할 수 있다. `temp/` 등 다른 위치에서는 `--db`가 있을 때만 등록한다. DB 등록은 파일 수집이 모두 끝난 뒤에 실행한다. DB 쓰기만 실패했다면 보관본을 다시 등록하면 된다.

```sh
npm run ai:catalog -- league temp/league-001/archive
npm run ai:catalog -- policies
npm run ai:catalog -- search --actor E23 --opponent-ai beam
npm run ai:catalog -- stats --proposer E24
```

시험용 자료는 별도 DB에 격리한다. 기본 DB로의 시험 등록과 시험·본수집 혼용은 거부한다. 아래 두 명령은 앞에서 생성한 시험 보관본으로 실행한다.

```sh
npm run ai:catalog -- league temp/league-smoke/archive --smoke --db temp/league-test.sqlite
npm run ai:catalog -- check --db temp/league-test.sqlite
```

실제 행동의 담당자는 대진 양쪽의 `seats`와 행동의 `owner`를 연결해 찾는다. 대안 제안자와 쌍별 재대전 담당자는 별도 기록한다. `policy.json`은 학습 기준 정책이다. [DB 명세](../../catalog/SCHEMA.md)와 [검색 조건](../../README.md#sqlite-대전-검색)을 참고한다.

## 보관과 학습 입력 확인

`source.json`에는 모델·카탈로그 해시와 대진·시드·좌석을, `work/`에는 재개용 작업을 저장한다. `archive/manifest.json`이 마지막에 기록된다. 장기 보관 시 `archive/` 전체와 실행 설정 및 모델 파일을 별도로 보존한다. 가중치와 인증 정보를 공개 저장소에 넣지 않는다.

- `archive/report.json`에 정책별 출전·제안·후속 배치, 96구간별 선택과 유효 비교 수, 턴 분포, 원본 수순 재현 수와 미학습 관측 열을 기록한다. 미학습 열이 있으면 대규모 수집 전에 호환성을 점검한다. Python에서 턴별 가중치를 추가로 조정할 때는 내 턴 1~4·5~7·8회 이후 구간에 각각 유효한 비교가 있어야 한다.
- `matches.jsonl`은 원본 경기, `positions.jsonl`은 선택 직전까지의 입력, `index.jsonl`은 분류 정보, `outcomes.jsonl`과 `repeat/`는 실제 결과와 재대전 기록이다. `labels.jsonl`에서 제안자와 최종 부호·가중치를 확인한다.
- 기존 [비교 자료 인코더](../preference/dataset/encode.ts)와 [Python 로더](../preference/examples.py)를 사용한다. 반드시 재대전 경로도 함께 넘긴다. 이 묶음은 훈련분만 담으므로 검증 자료는 별도로 유지한다. E21~E24에 고정한 33묶음과 단일 정책용 캐시를 덮어쓰지 않는다.

```sh
node scripts/ai-training/reinforcement/preference/dataset/encode.ts temp/league-smoke/archive temp/league-smoke/encoded
python -B -c "from pathlib import Path; import sys; sys.path[:0]=['scripts/ai-training/reinforcement','scripts/ai-training']; from preference.examples import load; p=Path('temp/league-smoke'); rows,meta,_=load(p/'encoded',p/'archive/repeat'); print(len(rows), meta['pairLabels'])"
```

## 재대전 결과의 신뢰도 비교

[가중치 모듈](../preference/league_weights.py)은 검증된 훈련용 `labels.jsonl`에서 순위 학습의 방향과 가중치를 계산한다. 수집기와 DB의 원본 라벨은 그대로 둔다. 여러 묶음을 합칠 때는 검증·시험 시드와 중복 국면을 제외한 뒤 훈련분 전체를 한 번에 전달한다. 각 국면을 한 번씩 사용하는 경우에 적용한다.

| 최초 비교와 두 차례 재대전 결과 | A · 기존 | B · 한 번만 뒤집힌 결과 제외 |
|---|---:|---:|
| 두 재대전에서 같은 행동이 우세 | 1 | 1 |
| 한 번 동률이고 다른 한 번은 최초 우세 행동이 승리 | 0.5 | 0.5 |
| 한 번 동률이고 다른 한 번은 최초 열세 행동이 승리 | 0.5 | 0 |
| 그 밖의 경우 | 0 | 0 |

아래 예제는 저장소 루트에서 실행한다. 한 묶음에 우열이 정해진 국면이 전혀 없으면 훈련분 전체를 확인한다.

```python
import json
from pathlib import Path
import sys

sys.path.insert(0, 'scripts/ai-training/reinforcement')
from preference.league_weights import Rule, weights

archive = Path("temp/league-001/archive")
with (archive / "labels.jsonl").open(encoding="utf-8") as source:
    labels = [json.loads(line) for line in source]

for rule in Rule:
    targets, density = weights(labels, rule)
    print(rule.value, sum(t.weight > 0 for t in targets), density)
```

`direction`은 대안이 우세하면 +1, 원래 수가 우세하면 −1이다. B에서 제외한 국면도 방향은 남기므로 반드시 `weight`를 곱한다. 두 조건 모두 배치의 가중 순위 손실 평균을 같은 `density`(A의 가중치 합 ÷ 전체 훈련 국면 수)로 나눈다. 기존 정책을 보존하는 KL 항은 가중치가 0인 국면을 포함해 모든 국면의 전체 후보에 적용한다.
