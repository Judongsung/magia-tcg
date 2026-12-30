# E36 베이스 모델 사전학습

[학습 실행 안내](../README.md) · [전체 대전 결과 학습](../reinforcement/fullGames/README.md) · [대진 수집](../reinforcement/league/README.md)

저장소 루트에서 Node.js 24, Python 3.12, NumPy와 PyTorch CPU 환경을 사용한다. 입력, 모델, 분석 결과는 비공개 작업 디렉토리에 보관한다. 이 명령은 게임 번들과 배포 모델을 변경하지 않는다.

## 학습 자료와 목적

- E12의 두 객체 어텐션 층, 영역 요약과 행동 채점망을 새로 초기화한다. 이전 정책, 정규화 수치, 행동 점수와 옵티마이저는 불러오지 않는다.
- `basic`은 지옥불 빔의 행동과 즉사 회피, 선택 뒤 전장 변화를 한 차례 학습한다. `joint`는 같은 빔 자료를 복습하고 나머지 적격 AI 경기를 한 번씩 사용한다. 혼합 대전의 행동 모방은 실제 빔 좌석에만 적용한다.
- 전장 변화는 선택 직후, 턴이 끝날 때, 다음 내 턴의 공개 수치와 종결·승패를 예측한다. 실제 선택의 32차원 표현을 사용하며 예측 손실 비중은 0.25다. 최종 행동 점수에 예측값을 더하지 않는다.
- 두 후보 `E36-A`와 `E36-H`는 `joint`의 같은 상태에서 같은 AI 복습과 두 행동의 순위 손실을 학습한다. 순위 손실 비중은 0.25다. H에만 직접 플레이한 선택의 모방 손실을 0.05배로 더한다. 학습 순서 해시가 다르면 실험이 중단된다.
- 초반·중반·후반과 선후공, 덱 유형으로 나눈 각 구간의 총 비중을 맞춘다. 구간 안에서 출처별 유효 경기 수의 제곱근에 비례해 배분한다. 비교 자료에서 같은 경기·좌석·시기의 여러 판단은 신뢰도 합계가 최대 1이 되게 조절한다.

## 입력 만들기

개인 기록이 있는 PC에서 아래 명령을 한 번 실행한다. `temp/e36-input`을 먼저 만든다. 이미 존재하는 출력 파일은 덮어쓰지 않는다.

```powershell
node scripts/ai-training/pretraining/human.mjs temp/ai-human-battles temp/e36-input/player.json.gz
```

양쪽 수순을 재생해 종료 상태를 검증한다. 플레이어가 직접 선택한 학습 분할의 행동만 수치로 변환하며 상대 턴 중 플레이어가 한 응답도 포함한다. 상대 행동, 개인 식별자, 경기 보상과 원본 기록은 전달하지 않는다. 검증·시험 대전도 시드의 해시는 예약한다. 변환된 파일 역시 공개 저장소에 올리지 않는다. `player-audit.json`의 `unknownFields`는 AI에서 관측되지 않아 생략한 관측값 수다.

AI 입력은 정규화한 원본 폴더와 그 안의 `manifest.json`을 사용한다. [입력 검사](corpus.py)와 [수순 변환기](bridge.mjs)가 계약을 공유한다.

| 필드 | 내용 |
|---|---|
| `version`, `catalog`, `heldOutSeeds` | 버전 1, 카탈로그 해시, 기존 검증·시험·평가 시드 배열 |
| `files[]` | 상대 경로 `path`, 압축 파일 SHA-256 `sha256`, 행 수 `count`, `kind`, `source` |
| `games` 행 | `match`, `actions`, 양쪽 `decks`, 빔 좌석 여부 `teachers`. E9·E11은 1부터 시작하는 `allowedSteps` 필수 |
| `pairs` 행 | `position`, `decks`, 대안 우세 +1 또는 기존 수 우세 −1을 나타내는 `direction`, 신뢰도 `weight` |

각 파일은 gzip으로 압축한 JSONL이다. 시드만 같은 선후공 짝과 원본의 재대전 비교를 유지한다. 중복 경기와 보류 시드는 제외하고 모든 수순은 처음부터 끝까지 재생한다. 판단 후보·발동 직후·종료 경계는 실행 중에 다시 생성한다.

## 평가 대진 예약과 실행

다음은 Linux Bash 예시다. `PRIOR`는 이전 평가와 수집에 사용한 `seedHashes`와 `compositionHashes`를 담은 파일이다. 뒤에 같은 형식의 파일을 더 넘길 수 있다. 모든 학습용 AI 입력과 보류 시드, 사용자 시드 해시까지 합친다.

```bash
T=scripts/ai-training
P=$T/pretraining
SRC=/path/to/e36-source
OUT=/path/to/e36
PLAYER=/path/to/player.json.gz
PRIOR=/path/to/archive/reserved.json
mkdir -p "$OUT"
node "$P/evaluate.mjs" ledger "$OUT/ledger.json" "$SRC" "$PLAYER" "$PRIOR"
node "$P/evaluate.mjs" reserve "$OUT/pilot" "$OUT/ledger.json"
node "$P/evaluate.mjs" reserve "$OUT/full" "$OUT/ledger.json"
cmp "$OUT/pilot/evaluation.json" "$OUT/full/evaluation.json"
python -Bu "$T/pretrain.py" "$SRC" "$OUT/pilot" --mode pilot --player "$PLAYER" --workers 2 --threads 2 --micro 16
python -Bu "$T/pretrain.py" "$SRC" "$OUT/full" --mode full --player "$PLAYER" --workers 2 --threads 2 --micro 16
```

예비 실행은 빔 256판과 나머지 여섯 출처에서 각 128판을 뽑는다. 비교 국면은 최대 128개다. 본실험은 별도 디렉토리에서 새로 시작한다. 첫 5%의 갱신에서 학습률을 0.001까지 올리고 이후 0.0001까지 코사인 형태로 내린다. 두 최종 후보는 0.0001로 고정한다. 유효 배치 목표는 512판단이며 큰 전장은 소배치 크기를 자동으로 낮춘다. CPU 스레드 수와 Node 재생 프로세스 수는 별개다.

`--scan-only`는 입력·통계 계산까지만 수행한다. `--limit-updates 4`를 붙이면 추가로 4회 갱신한 뒤 정상 중단한다. 중단 코드는 75이고, 완료 코드는 0이다. `--mode smoke`는 작은 로컬 검사용이며 검증 대진 예약과 96개 구간의 완전성 검사를 생략한다.

## 중단과 복구

- 같은 장비에서 중단되면 원래 명령을 그대로 실행한다. 중단 시험에 썼던 `--limit-updates` 또는 `--scan-only`는 제거한다. 데이터·코드·수치 환경·학습 조건이 달라지면 재개를 거절한다. 같은 디렉토리의 동시 실행은 잠금으로 막는다.
- 자료 변환은 16판 단위로 해시를 검사한다. 전수 검사는 완료한 묶음의 통계를 저장한다. 학습 중에는 32회 갱신 또는 180초 뒤 먼저 도달한 갱신, 단계 종료, 중간 지점과 정상 중단에 저장한다. `--save-every`로 갱신 간격을 바꿀 수 있다. 각 단계의 최근 두 저장본 중 검증에 성공한 최신본을 쓴다.
- `progress.json`에서 진행도를, `recovery.json`에서 휴대용 ZIP의 파일명과 SHA-256을 읽는다. ZIP은 두 슬롯에 번갈아 저장한다. 전수 검사 중에는 64개 묶음 진행 보고 시점에, 학습 중에는 체크포인트 시점에 30분 경과를 검사한다. 통계 완료와 학습 단계가 끝날 때도 저장한다. ZIP에는 개인별 학습 입력이나 AI 원본이 없다.
- 외부 저장은 실행 환경에서 별도로 처리한다. `recovery.json`의 SHA-256과 일치하는 ZIP과 그 해시를 보관한다. 새 파일을 원격에서 검증한 다음 이전 세대를 교체한다. 원본 폴더와 `player.json.gz`, 같은 코드와 실행 환경도 별도로 보존한다.
- 다른 디스크에는 신뢰하는 백업을 새 디렉토리에 복원한다. 재개할 때 원본 압축 자료에서 묶음을 다시 만들고 저장된 통계와 새 입력이 일치하는지 검사한다.

```bash
PYTHONPATH=scripts/ai-training python -B -m pretraining.recovery /path/to/recovery.zip EXPECTED_SHA256 "$OUT/recovered"
python -Bu "$T/pretrain.py" "$SRC" "$OUT/recovered" --mode full --player "$PLAYER" --workers 2 --threads 2 --micro 16
```

## 검증

각 단계의 `parity.json`에서 Python과 TypeScript의 행동 점수 오차와 근접 동점 여부를 확인한다. 아래는 기존 E12-C, E34 1배, 두 후보가 같은 지옥불 빔을 상대하는 비교다. 모델당 288개 시드에서 선후공을 바꿔 576판을 진행한다. 같은 명령은 완료한 대전을 재생 검증한다. `comparison.json`은 덱 유형·교체량을 유지한 선후공 쌍 재표집 2만 회로 차이의 95% 구간을 계산한다.

```bash
node "$P/evaluate.mjs" play "$OUT/full" /path/to/e12-policy.json /path/to/e34-root 0 1
PYTHONPATH=scripts/ai-training python -B -m pretraining.results "$OUT/full"
python -B -m unittest discover -s scripts/ai-training -p test_pretraining.py
```
